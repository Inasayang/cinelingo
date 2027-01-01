//! Isolated `whisper-server` child-process backend for GGML `.bin` Whisper models.

use crate::asr::{
    gguf_engine::{encode_pcm16_wav_16k, find_runtime_binary, loopback_http_request, pick_free_loopback_port},
    whisper_engine::WhisperDecodeOptions,
    AsrEngine, TranscribeSegmentResult, WordTimestamp,
};
use anyhow::{anyhow, Context, Result};
use serde::Deserialize;
use std::{
    path::Path,
    process::{Child, Command, Stdio},
    sync::{atomic::{AtomicBool, Ordering}, Arc},
    time::{Duration, Instant},
};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct WhisperServerEngine {
    child: Child,
    port: u16,
    device_label: String,
    decode_opts: WhisperDecodeOptions,
}

impl Drop for WhisperServerEngine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Debug, Deserialize)]
struct VerboseResponse {
    #[serde(default)]
    text: String,
    #[serde(default)]
    language: Option<String>,
    #[serde(default)]
    segments: Vec<VerboseSegment>,
}

#[derive(Debug, Deserialize)]
struct VerboseSegment {
    #[serde(default)]
    start: f64,
    #[serde(default)]
    end: f64,
    #[serde(default)]
    text: String,
    #[serde(default)]
    words: Vec<VerboseWord>,
}

#[derive(Debug, Deserialize)]
struct VerboseWord {
    #[serde(default)]
    word: String,
    #[serde(default)]
    start: f64,
    #[serde(default)]
    end: f64,
}

impl WhisperServerEngine {
    pub fn load(model_path: &Path, use_gpu: bool, runtime_dir: &Path, opts: WhisperDecodeOptions) -> Result<Self> {
        if !model_path.exists() {
            return Err(anyhow!("Whisper 模型文件不存在: {}", model_path.display()));
        }
        let bin = find_runtime_binary(runtime_dir, "whisper-server").ok_or_else(|| {
            anyhow!("未找到 whisper-server 可执行文件。请在 {} 放置 whisper-server.exe 或加入系统 PATH。", runtime_dir.display())
        })?;
        let port = pick_free_loopback_port()?;
        let mut cmd = Command::new(&bin);
        cmd.arg("--model").arg(model_path)
            .arg("--host").arg("127.0.0.1")
            .arg("--port").arg(port.to_string())
            .arg("-nc").arg("-sns")
            .arg("-et").arg("2.40")
            .arg("-lpt").arg("-1.00");
        if !use_gpu { cmd.arg("-ng"); }
        if opts.use_beam_search { cmd.arg("-bs").arg(opts.beam_size.clamp(1, 10).to_string()); }
        if !opts.temperature_fallback { cmd.arg("-nf"); }
        cmd.stdout(Stdio::null()).stderr(Stdio::null()).stdin(Stdio::null());
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd.spawn().with_context(|| format!("启动 whisper-server 失败: {}", bin.display()))?;
        let start = Instant::now();
        let mut ready = false;
        while start.elapsed() < Duration::from_secs(60) {
            if let Ok(Some(st)) = child.try_wait() {
                return Err(anyhow!("whisper-server 提前退出 (status={st})"));
            }
            if loopback_http_request(port, "GET", "/", None, &[]).is_ok() {
                ready = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        if !ready {
            let _ = child.kill();
            let _ = child.wait();
            return Err(anyhow!("等待 whisper-server 启动超时 (port={port})"));
        }
        tracing::info!("Started isolated whisper-server on 127.0.0.1:{port} (gpu={use_gpu}, model={})", model_path.display());
        Ok(Self {
            child,
            port,
            decode_opts: opts,
            device_label: if use_gpu { "GPU · whisper-server".to_string() } else { "CPU · whisper-server".to_string() },
        })
    }
}

impl AsrEngine for WhisperServerEngine {
    fn device_label(&self) -> &str { &self.device_label }
    fn is_using_gpu(&self) -> bool { self.device_label.starts_with("GPU") }
    fn configure_whisper(&mut self, opts: WhisperDecodeOptions) { self.decode_opts = opts; }
    fn transcribe_chunk(&mut self, samples_16k: &[f32], offset_sec: f64, language: &str, cancel: &Arc<AtomicBool>) -> Result<Vec<TranscribeSegmentResult>> {
        if cancel.load(Ordering::Relaxed) { return Err(anyhow!("识别已取消")); }
        if samples_16k.len() < 1600 { return Ok(Vec::new()); }
        let wav = encode_pcm16_wav_16k(samples_16k);
        let boundary = "----CineLingoWhisperBoundary5b1d3f";
        let lang_opt = if language.trim().is_empty() || language.eq_ignore_ascii_case("auto") { None } else { Some(language.trim()) };
        let prompt_opt = self.decode_opts.initial_prompt.as_deref().map(str::trim).filter(|s| !s.is_empty());
        let body = build_whisper_multipart(boundary, &wav, lang_opt, prompt_opt);
        let ct = format!("multipart/form-data; boundary={boundary}");
        let (status, raw) = loopback_http_request(self.port, "POST", "/inference", Some(&ct), &body)?;
        if cancel.load(Ordering::Relaxed) { return Err(anyhow!("识别已取消")); }
        if !(200..300).contains(&status) { return Err(anyhow!("whisper-server 返回错误 (HTTP {status})")); }
        Ok(parse_verbose_segments(&raw, offset_sec, lang_opt, samples_16k.len() as f64 / 16_000.0))
    }
}

fn build_whisper_multipart(boundary: &str, wav: &[u8], language: Option<&str>, prompt: Option<&str>) -> Vec<u8> {
    let mut body = Vec::with_capacity(wav.len() + 512);
    let mut push_field = |name: &str, val: &str| {
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{val}\r\n").as_bytes());
    };
    push_field("response_format", "verbose_json");
    if let Some(l) = language { push_field("language", l); }
    if let Some(p) = prompt { push_field("prompt", p); }
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"chunk.wav\"\r\nContent-Type: audio/wav\r\n\r\n").as_bytes());
    body.extend_from_slice(wav);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

pub fn parse_verbose_segments(raw: &str, offset_sec: f64, fallback_lang: Option<&str>, chunk_dur: f64) -> Vec<TranscribeSegmentResult> {
    let Ok(resp) = serde_json::from_str::<VerboseResponse>(raw) else {
        let t = raw.trim();
        return if t.is_empty() {
            Vec::new()
        } else {
            vec![TranscribeSegmentResult {
                start: offset_sec,
                end: offset_sec + chunk_dur,
                text: t.to_string(),
                language: fallback_lang.map(str::to_string),
                emotion: None,
                event: None,
                words: Vec::new(),
            }]
        };
    };
    let lang = resp.language.filter(|s| !s.is_empty()).or_else(|| fallback_lang.map(str::to_string));
    if resp.segments.is_empty() {
        let t = resp.text.trim();
        return if t.is_empty() {
            Vec::new()
        } else {
            vec![TranscribeSegmentResult {
                start: offset_sec,
                end: offset_sec + chunk_dur,
                text: t.to_string(),
                language: lang,
                emotion: None,
                event: None,
                words: Vec::new(),
            }]
        };
    }
    resp.segments
        .into_iter()
        .filter_map(|s| {
            let text = s.text.trim().to_string();
            if text.is_empty() {
                return None;
            }
            let words = s
                .words
                .into_iter()
                .filter_map(|w| {
                    let wt = w.word.trim().to_string();
                    if wt.is_empty() {
                        None
                    } else {
                        let ws = offset_sec + w.start.max(0.0);
                        Some(WordTimestamp {
                            word: wt,
                            start: ws,
                            end: (offset_sec + w.end.max(w.start)).max(ws + 0.02),
                        })
                    }
                })
                .collect();
            let ss = offset_sec + s.start.max(0.0);
            Some(TranscribeSegmentResult {
                start: ss,
                end: (offset_sec + s.end.max(s.start)).max(ss + 0.1),
                text,
                language: lang.clone(),
                emotion: None,
                event: None,
                words,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn test_parse_verbose_segments() {
        let json = "{\"language\":\"en\",\"segments\":[{\"start\":0.2,\"end\":1.5,\"text\":\" Hello world \",\"words\":[{\"word\":\"Hello\",\"start\":0.2,\"end\":0.7},{\"word\":\"world\",\"start\":0.8,\"end\":1.4}]}]}";
        let segs = parse_verbose_segments(json, 10.0, None, 2.0);
        assert_eq!(segs.len(), 1);
        assert_eq!(segs[0].text, "Hello world");
        assert!((segs[0].start - 10.2).abs() < 1e-6);
        assert_eq!(segs[0].words.len(), 2);
        assert_eq!(segs[0].words[1].word, "world");
    }
    #[test]
    fn test_build_whisper_multipart() {
        let body = build_whisper_multipart("B", b"WAV", Some("ja"), Some("CineLingo"));
        let s = String::from_utf8_lossy(&body);
        assert!(s.contains("verbose_json"));
        assert!(s.contains("ja"));
        assert!(s.contains("CineLingo"));
    }
}
