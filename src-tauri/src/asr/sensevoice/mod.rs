pub mod fbank;

use crate::asr::{get_ort_env, AsrEngine, TranscribeSegmentResult, WordTimestamp};
use anyhow::{anyhow, Context, Result};
use fbank::{apply_lfr_and_cmvn, KaldiFbankExtractor};
use ort::{
    environment::Environment,
    session::{
        builder::{AutoDevicePolicy, GraphOptimizationLevel},
        Session,
    },
    value::TensorRef,
};
use std::{
    borrow::Cow,
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

struct SenseVoiceMetadata {
    lfr_m: usize,
    lfr_n: usize,
    scale_to_int16: bool,
    neg_mean: Option<Vec<f32>>,
    inv_stddev: Option<Vec<f32>>,
    lang_map: HashMap<String, i32>,
    with_itn: i32,
}

pub struct SenseVoiceEngine {
    model_path: PathBuf,
    threads: usize,
    session: Option<Session>,
    tokens: Vec<String>,
    meta: SenseVoiceMetadata,
    fbank: KaldiFbankExtractor,
    device_label: &'static str,
    using_gpu: bool,
}

fn build_cpu_session(env: &Environment, model_path: &Path, threads: usize) -> Result<Session> {
    Session::builder(env)
        .map_err(|e| anyhow!("{e}"))?
        .with_auto_device(AutoDevicePolicy::PreferCPU)
        .map_err(|e| anyhow!("{e}"))?
        .with_optimization_level(GraphOptimizationLevel::Level1)
        .map_err(|e| anyhow!("{e}"))?
        .with_disabled_optimizers("MatMulIntegerToFloatFusion")
        .map_err(|e| anyhow!("{e}"))?
        .with_intra_threads(threads)
        .map_err(|e| anyhow!("{e}"))?
        .with_inter_threads(1)
        .map_err(|e| anyhow!("{e}"))?
        .commit_from_file(model_path)
        .map_err(|e| anyhow!("加载 SenseVoice ONNX 模型失败 ({}): {e}", model_path.display()))
}

impl SenseVoiceEngine {
    pub fn load(model_dir: &Path, use_gpu: bool) -> Result<Self> {
        let model_path = if model_dir.join("model.int8.onnx").exists() {
            model_dir.join("model.int8.onnx")
        } else if model_dir.join("model.onnx").exists() {
            model_dir.join("model.onnx")
        } else if model_dir.is_file() {
            model_dir.to_path_buf()
        } else {
            return Err(anyhow!(
                "在目录 {} 中未找到 model.int8.onnx 或 model.onnx",
                model_dir.display()
            ));
        };

        let tokens_path = if model_dir.is_file() {
            model_dir
                .parent()
                .unwrap_or(Path::new("."))
                .join("tokens.txt")
        } else {
            model_dir.join("tokens.txt")
        };

        let tokens = load_tokens(&tokens_path)
            .with_context(|| format!("读取 SenseVoice tokens.txt 失败: {}", tokens_path.display()))?;

        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() / 2).clamp(2, 8))
            .unwrap_or(4);

        let env = get_ort_env()?;
        let mut using_gpu = false;

        let session = {
            #[cfg(feature = "directml")]
            {
                if use_gpu {
                    let dml = ort::ep::DirectML::default()
                        .with_performance_preference(
                            ort::ep::directml::PerformancePreference::HighPerformance,
                        )
                        .build()
                        .error_on_failure();
                    let dml_res = Session::builder(env)
                        .map_err(|e| anyhow!("{e}"))
                        .and_then(|b| {
                            b.with_optimization_level(GraphOptimizationLevel::Level1)
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| {
                            b.with_disabled_optimizers("MatMulIntegerToFloatFusion")
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| {
                            b.with_memory_pattern(false)
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| {
                            b.with_parallel_execution(false)
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| {
                            b.with_intra_threads(threads)
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| {
                            b.with_inter_threads(1)
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| {
                            b.with_execution_providers([dml])
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|mut b| {
                            b.commit_from_file(&model_path)
                                .map_err(|e| anyhow!("{e}"))
                        });

                    match dml_res {
                        Ok(s) => {
                            using_gpu = true;
                            s
                        }
                        Err(err) => {
                            tracing::warn!(
                                "SenseVoice DirectML GPU init failed ({err}), falling back to CPU"
                            );
                            build_cpu_session(env, &model_path, threads)?
                        }
                    }
                } else {
                    build_cpu_session(env, &model_path, threads)?
                }
            }
            #[cfg(not(feature = "directml"))]
            {
                let _ = use_gpu;
                build_cpu_session(env, &model_path, threads)?
            }
        };

        let meta = read_sensevoice_metadata(&session)?;
        tracing::info!(
            "Loaded SenseVoice-Small ({} tokens, gpu_directml={}, lfr=({}, {}), scale_int16={})",
            tokens.len(),
            using_gpu,
            meta.lfr_m,
            meta.lfr_n,
            meta.scale_to_int16
        );

        Ok(Self {
            model_path,
            threads,
            session: Some(session),
            tokens,
            meta,
            fbank: KaldiFbankExtractor::new(),
            device_label: if using_gpu { "GPU · DirectML" } else { "CPU" },
            using_gpu,
        })
    }

    fn fallback_to_cpu(&mut self) -> Result<()> {
        self.session = None;
        self.using_gpu = false;
        let env = get_ort_env()?;
        let cpu_session = build_cpu_session(env, &self.model_path, self.threads)
            .map_err(|e| anyhow!("SenseVoice 回退 CPU 加载失败: {e}"))?;
        self.session = Some(cpu_session);
        self.device_label = "CPU · 自动回退";
        Ok(())
    }

    fn resolve_language_id(&self, language: &str) -> i32 {
        let key = language.to_ascii_lowercase();
        if let Some(&id) = self.meta.lang_map.get(&key) {
            return id;
        }
        *self.meta.lang_map.get("auto").unwrap_or(&0)
    }
}

impl AsrEngine for SenseVoiceEngine {
    fn device_label(&self) -> &str {
        self.device_label
    }

    fn is_using_gpu(&self) -> bool {
        self.using_gpu
    }

    fn transcribe_chunk(
        &mut self,
        samples_16k: &[f32],
        offset_sec: f64,
        language: &str,
        cancel: &Arc<AtomicBool>,
    ) -> Result<Vec<TranscribeSegmentResult>> {
        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("识别已取消"));
        }
        if samples_16k.len() < 400 {
            return Ok(Vec::new());
        }

        let sanitized: Cow<'_, [f32]> = if samples_16k.iter().any(|s| !s.is_finite()) {
            Cow::Owned(
                samples_16k
                    .iter()
                    .map(|&s| if s.is_finite() { s } else { 0.0 })
                    .collect(),
            )
        } else {
            Cow::Borrowed(samples_16k)
        };

        let fb = self.fbank.compute(&sanitized, self.meta.scale_to_int16);
        if fb.is_empty() {
            return Ok(Vec::new());
        }

        let lfr_m = if self.meta.lfr_m > 0 {
            self.meta.lfr_m
        } else {
            7
        };
        let lfr_n = if self.meta.lfr_n > 0 {
            self.meta.lfr_n
        } else {
            6
        };

        let (lfr_data, num_frames, feat_dim) = apply_lfr_and_cmvn(
            &fb,
            lfr_m,
            lfr_n,
            self.meta.neg_mean.as_deref(),
            self.meta.inv_stddev.as_deref(),
        );
        if num_frames == 0 || feat_dim == 0 {
            return Ok(Vec::new());
        }

        let lang_val = self.resolve_language_id(language);
        let itn_val = self.meta.with_itn;
        let x_len_arr = [num_frames as i32];
        let lang_arr = [lang_val];
        let itn_arr = [itn_val];

        // Perform zero-copy input binding and in-place CTC greedy argmax directly over
        // ORT's output buffer, avoiding a ~30 MB per-chunk logits Vec clone.
        let run_once =
            |session: &mut Session, data: &[f32]| -> Result<(usize, Vec<(usize, usize)>)> {
                let x = TensorRef::from_array_view(([1usize, num_frames, feat_dim], data))
                    .map_err(|e| anyhow!("{e}"))?;
                let x_len = TensorRef::from_array_view(([1usize], x_len_arr.as_slice()))
                    .map_err(|e| anyhow!("{e}"))?;
                let lang_id = TensorRef::from_array_view(([1usize], lang_arr.as_slice()))
                    .map_err(|e| anyhow!("{e}"))?;
                let text_norm = TensorRef::from_array_view(([1usize], itn_arr.as_slice()))
                    .map_err(|e| anyhow!("{e}"))?;

                let outputs = session
                    .run(ort::inputs![
                        "x" => x,
                        "x_length" => x_len,
                        "language" => lang_id,
                        "text_norm" => text_norm,
                    ])
                    .map_err(|e| anyhow!("SenseVoice 推理失败: {e}"))?;

                let first_out = outputs
                    .values()
                    .next()
                    .ok_or_else(|| anyhow!("SenseVoice 模型未返回任何输出"))?;
                let (shape, logits) = first_out
                    .try_extract_tensor::<f32>()
                    .map_err(|e| anyhow!("{e}"))?;
                if shape.len() != 3 {
                    return Err(anyhow!("SenseVoice 输出维度异常: {:?}", shape));
                }
                let t_out = usize::try_from(shape[1])
                    .map_err(|_| anyhow!("SenseVoice 输出时间维度异常: {:?}", shape))?;
                let vocab_size = usize::try_from(shape[2])
                    .map_err(|_| anyhow!("SenseVoice 输出词表维度异常: {:?}", shape))?;
                if t_out == 0 || vocab_size == 0 {
                    return Err(anyhow!("SenseVoice 输出维度为空: {:?}", shape));
                }
                let required_len = t_out
                    .checked_mul(vocab_size)
                    .ok_or_else(|| anyhow!("SenseVoice 输出张量尺寸溢出: {:?}", shape))?;
                if logits.len() < required_len {
                    return Err(anyhow!(
                        "SenseVoice 输出数据长度不足: len={}, expected>={}",
                        logits.len(),
                        required_len
                    ));
                }

                let mut prev_id: usize = 0;
                let mut decoded_ids: Vec<(usize, usize)> = Vec::with_capacity(t_out / 2);
                for (t, row) in logits[..required_len].chunks_exact(vocab_size).enumerate() {
                    let mut best_id = 0usize;
                    let mut best_val = f32::NEG_INFINITY;
                    for (v, &val) in row.iter().enumerate() {
                        if val > best_val {
                            best_val = val;
                            best_id = v;
                        }
                    }
                    if best_id != 0 && best_id != prev_id {
                        decoded_ids.push((best_id, t));
                    }
                    prev_id = best_id;
                }
                Ok((t_out, decoded_ids))
            };

        let first_try = {
            let session = self
                .session
                .as_mut()
                .ok_or_else(|| anyhow!("SenseVoice 会话未初始化"))?;
            run_once(session, &lfr_data)
        };
        let (t_out, decoded_ids) = match first_try {
            Ok(out) => out,
            Err(err) if self.using_gpu => {
                tracing::warn!(
                    "SenseVoice DirectML runtime failed ({err}), automatically falling back to CPU"
                );
                self.fallback_to_cpu()?;
                let session = self
                    .session
                    .as_mut()
                    .ok_or_else(|| anyhow!("SenseVoice CPU 会话未初始化"))?;
                run_once(session, &lfr_data)?
            }
            Err(err) => return Err(err),
        };

        let mut timed_tokens: Vec<(&str, usize)> = Vec::with_capacity(decoded_ids.len());
        for (best_id, t) in decoded_ids {
            if let Some(tok) = self.tokens.get(best_id) {
                if !tok.is_empty() {
                    timed_tokens.push((tok.as_str(), t));
                }
            }
        }

        let chunk_duration = samples_16k.len() as f64 / 16_000.0;
        let frame_sec = (lfr_n as f64) * 0.01; // 6 * 10ms = 60ms per LFR frame
        let prefix_frames = t_out.saturating_sub(num_frames);

        let Some(seg) = build_sensevoice_segment(
            &timed_tokens,
            offset_sec,
            chunk_duration,
            frame_sec,
            prefix_frames,
        ) else {
            return Ok(Vec::new());
        };

        Ok(vec![seg])
    }
}

fn load_tokens(path: &Path) -> Result<Vec<String>> {
    let content = fs::read_to_string(path)?;
    let mut pairs: Vec<(usize, String)> = Vec::new();
    let mut max_id = 0usize;

    for line in content.lines() {
        let trimmed = line.trim_end_matches('\r');
        if trimmed.is_empty() {
            continue;
        }
        if let Some((tok, id_str)) = trimmed.rsplit_once(' ') {
            if let Ok(id) = id_str.trim().parse::<usize>() {
                max_id = max_id.max(id);
                pairs.push((id, tok.to_string()));
            }
        }
    }

    let mut tokens = vec![String::new(); max_id + 1];
    for (id, tok) in pairs {
        tokens[id] = tok;
    }
    Ok(tokens)
}

fn read_sensevoice_metadata(session: &Session) -> Result<SenseVoiceMetadata> {
    let meta = session.metadata().map_err(|e| anyhow!("{e}"))?;

    let parse_usize = |key: &str, default: usize| -> usize {
        meta.custom(key)
            .and_then(|v| v.trim().parse::<usize>().ok())
            .unwrap_or(default)
    };

    let parse_i32 = |key: &str, default: i32| -> i32 {
        meta.custom(key)
            .and_then(|v| v.trim().parse::<i32>().ok())
            .unwrap_or(default)
    };

    let parse_f32_vec = |key: &str| -> Option<Vec<f32>> {
        let s = meta.custom(key)?;
        let vals: Vec<f32> = s
            .split(',')
            .filter_map(|part| part.trim().parse::<f32>().ok())
            .collect();
        if vals.is_empty() {
            None
        } else {
            Some(vals)
        }
    };

    let normalize_samples = parse_i32("normalize_samples", 0);
    let mut lang_map = HashMap::new();
    lang_map.insert("auto".to_string(), parse_i32("lang_auto", 0));
    lang_map.insert("zh".to_string(), parse_i32("lang_zh", 3));
    lang_map.insert("en".to_string(), parse_i32("lang_en", 4));
    lang_map.insert("yue".to_string(), parse_i32("lang_yue", 7));
    lang_map.insert("ja".to_string(), parse_i32("lang_ja", 11));
    lang_map.insert("ko".to_string(), parse_i32("lang_ko", 12));

    let lfr_m = match parse_usize("lfr_window_size", 7) {
        0 => 7,
        v => v,
    };
    let lfr_n = match parse_usize("lfr_window_shift", 6) {
        0 => 6,
        v => v,
    };

    Ok(SenseVoiceMetadata {
        lfr_m,
        lfr_n,
        scale_to_int16: normalize_samples == 0,
        neg_mean: parse_f32_vec("neg_mean"),
        inv_stddev: parse_f32_vec("inv_stddev"),
        lang_map,
        with_itn: parse_i32("with_itn", 14),
    })
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct ParsedSenseVoice {
    pub text: String,
    pub language: Option<String>,
    pub emotion: Option<String>,
    pub event: Option<String>,
    pub is_nospeech: bool,
}

pub fn parse_sensevoice_output(raw: &str) -> ParsedSenseVoice {
    let mut result = ParsedSenseVoice::default();
    let normalized = raw.replace('\u{2581}', " ");

    let mut clean_text = String::with_capacity(normalized.len());
    let mut rest = normalized.as_str();

    while let Some(start) = rest.find("<|") {
        clean_text.push_str(&rest[..start]);
        let after_open = &rest[start + 2..];
        if let Some(end) = after_open.find("|>") {
            let tag = &after_open[..end];
            match tag {
                "zh" | "en" | "ja" | "ko" | "yue" => {
                    result.language = Some(tag.to_string());
                }
                "nospeech" => {
                    result.is_nospeech = true;
                }
                "HAPPY" | "SAD" | "ANGRY" | "NEUTRAL" | "FEARFUL" | "DISGUSTED" | "SURPRISED" => {
                    if tag != "NEUTRAL" {
                        result.emotion = Some(tag.to_string());
                    }
                }
                "BGM" | "Applause" | "Laughter" | "Cry" | "Sneeze" | "Breath" | "Cough" => {
                    result.event = Some(tag.to_string());
                }
                _ => {}
            }
            rest = &after_open[end + 2..];
        } else {
            clean_text.push_str(&rest[start..]);
            rest = "";
        }
    }
    clean_text.push_str(rest);

    let collapsed = clean_text.split_whitespace().collect::<Vec<_>>().join(" ");
    result.text = collapsed;
    result
}

fn is_standalone_punctuation(s: &str) -> bool {
    !s.is_empty()
        && s.chars().all(|c| {
            c.is_ascii_punctuation()
                || matches!(
                    c,
                    '，' | '。'
                        | '！'
                        | '？'
                        | '、'
                        | '；'
                        | '：'
                        | '“'
                        | '”'
                        | '‘'
                        | '’'
                        | '（'
                        | '）'
                        | '《'
                        | '》'
                        | '…'
                        | '—'
                        | '・'
                        | '「'
                        | '」'
                )
        })
}

fn has_cjk_char(s: &str) -> bool {
    s.chars().any(|c| {
        ('\u{4E00}'..='\u{9FFF}').contains(&c)
            || ('\u{3040}'..='\u{30FF}').contains(&c)
            || ('\u{AC00}'..='\u{D7AF}').contains(&c)
    })
}

/// Build a calibrated `TranscribeSegmentResult` (with 60ms CTC frame-aligned start/end
/// and clickable word/character timestamps) from CTC `(token, frame_idx)` pairs.
pub fn build_sensevoice_segment(
    timed_tokens: &[(&str, usize)],
    offset_sec: f64,
    chunk_duration: f64,
    frame_sec: f64,
    prefix_frames: usize,
) -> Option<TranscribeSegmentResult> {
    let mut raw_concat = String::new();
    let mut words: Vec<WordTimestamp> = Vec::new();
    let chunk_end = offset_sec + chunk_duration;

    for &(tok, frame_idx) in timed_tokens {
        raw_concat.push_str(tok);
        if tok.starts_with("<|") && tok.ends_with("|>") {
            continue;
        }

        let acoustic_frame = frame_idx.saturating_sub(prefix_frames);
        let tok_start = (offset_sec + acoustic_frame as f64 * frame_sec).clamp(offset_sec, chunk_end);
        let tok_end = (tok_start + frame_sec * 2.0).min(chunk_end).max(tok_start + 0.04);

        let starts_with_sp = tok.starts_with('\u{2581}') || tok.starts_with(' ');
        let piece = tok.replace('\u{2581}', " ");
        let trimmed = piece.trim();
        if trimmed.is_empty() {
            continue;
        }

        if is_standalone_punctuation(trimmed) {
            if let Some(last) = words.last_mut() {
                last.word.push_str(trimmed);
                last.end = last.end.max(tok_end);
                continue;
            }
        }

        let start_new_word = words.is_empty() || starts_with_sp || has_cjk_char(trimmed);
        if start_new_word {
            if let Some(prev) = words.last_mut() {
                prev.end = prev.end.min(tok_start).max(prev.start + 0.03);
            }
            words.push(WordTimestamp {
                word: trimmed.to_string(),
                start: tok_start,
                end: tok_end,
            });
        } else if let Some(last) = words.last_mut() {
            last.word.push_str(trimmed);
            last.end = last.end.max(tok_end);
        }
    }

    let parsed = parse_sensevoice_output(&raw_concat);
    if parsed.text.is_empty() || parsed.is_nospeech {
        return None;
    }

    let (cal_start, cal_end) = if let (Some(first), Some(last)) = (words.first(), words.last()) {
        let s = (first.start - 0.06).max(offset_sec);
        let e = (last.end + 0.12).min(chunk_end).max(s + 0.12);
        (s, e)
    } else {
        (offset_sec, chunk_end)
    };

    Some(TranscribeSegmentResult {
        start: cal_start,
        end: cal_end,
        text: parsed.text,
        language: parsed.language,
        emotion: parsed.emotion,
        event: parsed.event,
        words,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_sensevoice_tags() {
        let raw = "<|en|><|HAPPY|><|Laughter|><|withitn|>▁Hello▁world,▁welcome▁back!";
        let parsed = parse_sensevoice_output(raw);
        assert_eq!(parsed.language.as_deref(), Some("en"));
        assert_eq!(parsed.emotion.as_deref(), Some("HAPPY"));
        assert_eq!(parsed.event.as_deref(), Some("Laughter"));
        assert!(!parsed.is_nospeech);
        assert_eq!(parsed.text, "Hello world, welcome back!");
    }

    #[test]
    fn test_parse_sensevoice_nospeech() {
        let raw = "<|nospeech|><|EMO_UNKNOWN|><|BGM|><|woitn|>";
        let parsed = parse_sensevoice_output(raw);
        assert!(parsed.is_nospeech);
        assert!(parsed.text.is_empty());
    }

    #[test]
    fn test_build_sensevoice_ctc_calibrated_timestamps() {
        // Simulate 4 prefix tags at frames 0..4, then speech starting at acoustic frame 10 (0.60s)
        let timed = vec![
            ("<|en|>", 0),
            ("<|NEUTRAL|>", 1),
            ("<|Speech|>", 2),
            ("<|withitn|>", 3),
            ("▁Hello", 14), // acoustic frame 10 -> 10 * 0.06 = 0.60s
            ("▁world", 22), // acoustic frame 18 -> 18 * 0.06 = 1.08s
            ("!", 25),
        ];
        let seg = build_sensevoice_segment(&timed, 5.0, 3.0, 0.06, 4).unwrap();
        assert_eq!(seg.text, "Hello world!");
        assert_eq!(seg.words.len(), 2);
        assert_eq!(seg.words[0].word, "Hello");
        assert_eq!(seg.words[1].word, "world!");
        assert!((seg.words[0].start - 5.60).abs() < 0.02);
        assert!((seg.words[1].start - 6.08).abs() < 0.02);
        // Segment start trimmed leading 0.6s silence inside VAD chunk!
        assert!(seg.start >= 5.50 && seg.start <= 5.60);
        assert!(seg.end < 6.60);
    }
}
