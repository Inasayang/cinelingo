use super::{AsrEngine, TranscribeSegmentResult, WordTimestamp};
use anyhow::{anyhow, Context, Result};
use flate2::read::GzDecoder;
use std::{
    fs::{self, File},
    io::{BufReader, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

pub struct TinyAsrEngine {
    models: tinyasr::Models,
    device_label: String,
}

impl TinyAsrEngine {
    pub fn load(model_path: &Path, fallback_vad_path: Option<&Path>) -> Result<Self> {
        let (asr_file, vad_file) = resolve_tinyasr_files(model_path, fallback_vad_path)?;

        let asr_bytes = read_maybe_gzipped(&asr_file)
            .with_context(|| format!("读取 TinyASR 模型失败: {}", asr_file.display()))?;
        let vad_bytes = read_maybe_gzipped(&vad_file)
            .with_context(|| format!("读取 TinyASR Silero VAD 失败: {}", vad_file.display()))?;

        let mut models = tinyasr::Models::load(tinyasr::Files {
            asr: &asr_bytes,
            vad: &vad_bytes,
        })
        .map_err(|e| anyhow!("加载 TinyASR 模型失败: {e}"))?;

        let threads = std::thread::available_parallelism()
            .map(|n| n.get().clamp(1, 8))
            .unwrap_or(4);
        models.set_threads(threads);

        tracing::info!(
            "Loaded TinyASR engine (langs={:?}, threads={}) from {}",
            models.langs(),
            threads,
            asr_file.display()
        );

        Ok(Self {
            models,
            device_label: "CPU (TinyASR SIMD)".into(),
        })
    }
}

impl AsrEngine for TinyAsrEngine {
    fn device_label(&self) -> &str {
        &self.device_label
    }

    fn is_using_gpu(&self) -> bool {
        false
    }

    fn transcribe_chunk(
        &mut self,
        samples_16k: &[f32],
        offset_sec: f64,
        language: &str,
        cancel: &Arc<AtomicBool>,
    ) -> Result<Vec<TranscribeSegmentResult>> {
        if samples_16k.is_empty() || cancel.load(Ordering::Relaxed) {
            return Ok(Vec::new());
        }

        let norm_lang = normalize_tinyasr_lang(language);
        let lang_ref = norm_lang.as_deref();
        let lang_slice: &[&str] = match &lang_ref {
            Some(code) => std::slice::from_ref(code),
            None => &[],
        };

        let mut transcription = tinyasr::Transcription::new(
            &self.models,
            samples_16k,
            lang_slice,
            tinyasr::DEFAULT_BEAM,
        );

        let mut results = Vec::new();
        while let Some(piece_words) = transcription.next() {
            if cancel.load(Ordering::Relaxed) {
                return Err(anyhow!("识别已取消"));
            }
            if piece_words.is_empty() {
                continue;
            }

            let detected_lang = transcription.lang().to_string();
            if let Some(seg) = build_segment_from_words(&piece_words, offset_sec, &detected_lang) {
                results.push(seg);
            }
        }

        Ok(results)
    }
}

fn normalize_tinyasr_lang(language: &str) -> Option<String> {
    let trimmed = language.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed == "auto" {
        return None;
    }
    Some(trimmed)
}

fn resolve_tinyasr_files(
    model_path: &Path,
    fallback_vad_path: Option<&Path>,
) -> Result<(PathBuf, PathBuf)> {
    let (asr_file, search_dir) = if model_path.is_file() {
        let parent = model_path
            .parent()
            .ok_or_else(|| anyhow!("无效的 TinyASR 模型路径: {}", model_path.display()))?;
        (model_path.to_path_buf(), parent.to_path_buf())
    } else if model_path.is_dir() {
        let mut candidates: Vec<PathBuf> = fs::read_dir(model_path)
            .with_context(|| format!("读取 TinyASR 模型目录失败: {}", model_path.display()))?
            .filter_map(|e| e.ok().map(|entry| entry.path()))
            .filter(|p| {
                if !p.is_file() {
                    return false;
                }
                let name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                name.ends_with(".tzf.gz") || name.ends_with(".tzf")
            })
            .collect();
        candidates.sort();
        let asr = candidates.into_iter().next().ok_or_else(|| {
            anyhow!(
                "在目录 {} 中未找到 TinyASR 模型文件 (*.tzf.gz / *.tzf)",
                model_path.display()
            )
        })?;
        (asr, model_path.to_path_buf())
    } else {
        return Err(anyhow!(
            "TinyASR 模型路径不存在: {}",
            model_path.display()
        ));
    };

    let local_vad_gz = search_dir.join("silero_vad.onnx.gz");
    let local_vad_onnx = search_dir.join("silero_vad.onnx");

    let vad_file = if local_vad_onnx.is_file() {
        local_vad_onnx
    } else if local_vad_gz.is_file() {
        local_vad_gz
    } else if let Some(fb) = fallback_vad_path.filter(|p| p.is_file()) {
        fb.to_path_buf()
    } else {
        return Err(anyhow!(
            "未找到 TinyASR 所需的 Silero VAD 文件（silero_vad.onnx.gz / silero_vad.onnx），请重新下载模型或在模型管理中下载 Silero VAD。"
        ));
    };

    Ok((asr_file, vad_file))
}

fn read_maybe_gzipped(path: &Path) -> Result<Vec<u8>> {
    let mut file = File::open(path)?;
    let file_len = file.metadata().map(|m| m.len() as usize).unwrap_or(0);
    let mut magic = [0u8; 2];
    let n = file.read(&mut magic)?;
    file.seek(SeekFrom::Start(0))?;

    if n == 2 && magic[0] == 0x1f && magic[1] == 0x8b {
        // Stream gzip decompression directly from buffered file I/O instead of holding
        // both the compressed and decompressed model payloads in RAM simultaneously.
        let reader = BufReader::with_capacity(256 * 1024, file);
        let mut decoder = GzDecoder::new(reader);
        let mut out = Vec::with_capacity(file_len.saturating_mul(2));
        decoder
            .read_to_end(&mut out)
            .with_context(|| format!("解压 gzip 文件失败: {}", path.display()))?;
        Ok(out)
    } else {
        let mut out = Vec::with_capacity(file_len);
        file.read_to_end(&mut out)?;
        Ok(out)
    }
}

fn build_segment_from_words(
    words: &[tinyasr::Word],
    offset_sec: f64,
    lang: &str,
) -> Option<TranscribeSegmentResult> {
    let est_bytes: usize = words.iter().map(|w| w.text.len() + 1).sum();
    let mut text = String::with_capacity(est_bytes);
    let mut timestamps = Vec::with_capacity(words.len());

    for w in words {
        let token = w.text.trim();
        if token.is_empty() {
            continue;
        }
        if !text.is_empty() && !w.join {
            text.push(' ');
        }
        text.push_str(token);
        timestamps.push(WordTimestamp {
            word: token.to_string(),
            start: offset_sec + f64::from(w.start),
            end: offset_sec + f64::from(w.end),
        });
    }

    if text.is_empty() || timestamps.is_empty() {
        return None;
    }

    let start = timestamps.first().map(|w| w.start).unwrap_or(offset_sec);
    let end = timestamps
        .last()
        .map(|w| w.end.max(start + 0.05))
        .unwrap_or(start + 0.1);

    Some(TranscribeSegmentResult {
        start,
        end,
        text,
        language: if lang.is_empty() {
            None
        } else {
            Some(lang.to_string())
        },
        emotion: None,
        event: None,
        words: timestamps,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::GzEncoder, Compression};
    use std::io::Write;

    #[test]
    fn test_build_segment_from_words_english_and_cjk() {
        let en_words = vec![
            tinyasr::Word {
                text: "Hello,".into(),
                start: 0.2,
                end: 0.5,
                join: false,
            },
            tinyasr::Word {
                text: "world!".into(),
                start: 0.55,
                end: 0.9,
                join: false,
            },
        ];
        let seg = build_segment_from_words(&en_words, 10.0, "en").expect("segment");
        assert_eq!(seg.text, "Hello, world!");
        assert!((seg.start - 10.2).abs() < 1e-4);
        assert!((seg.end - 10.9).abs() < 1e-4);
        assert_eq!(seg.language.as_deref(), Some("en"));
        assert_eq!(seg.words.len(), 2);

        let zh_words = vec![
            tinyasr::Word {
                text: "你".into(),
                start: 0.0,
                end: 0.2,
                join: true,
            },
            tinyasr::Word {
                text: "好".into(),
                start: 0.2,
                end: 0.4,
                join: true,
            },
            tinyasr::Word {
                text: "。".into(),
                start: 0.4,
                end: 0.5,
                join: true,
            },
        ];
        let zh_seg = build_segment_from_words(&zh_words, 0.0, "zh").expect("zh segment");
        assert_eq!(zh_seg.text, "你好。");
        assert_eq!(zh_seg.words.len(), 3);
    }

    #[test]
    fn test_read_maybe_gzipped_plain_and_gz() {
        let dir = std::env::temp_dir().join("cinelingo_tinyasr_test");
        let _ = fs::create_dir_all(&dir);

        let plain_path = dir.join("sample.tzf");
        fs::write(&plain_path, b"TZF7-plain-payload").unwrap();
        assert_eq!(read_maybe_gzipped(&plain_path).unwrap(), b"TZF7-plain-payload");

        let gz_path = dir.join("sample.tzf.gz");
        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(b"TZF7-gzipped-payload").unwrap();
        let compressed = encoder.finish().unwrap();
        fs::write(&gz_path, &compressed).unwrap();
        assert_eq!(read_maybe_gzipped(&gz_path).unwrap(), b"TZF7-gzipped-payload");

        let _ = fs::remove_dir_all(&dir);
    }
}
