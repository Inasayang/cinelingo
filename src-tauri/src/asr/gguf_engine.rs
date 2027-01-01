//! Managed `llama-server` runtime for GGUF multimodal/audio ASR models (e.g. `ggml-org/*-GGUF`).
//!
//! Launches an isolated `llama-server` child process on an ephemeral loopback port using a main
//! `.gguf` model and its companion `mmproj-*.gguf` projector, then transcribes each VAD speech
//! chunk via the OpenAI-compatible `POST /v1/audio/transcriptions` endpoint.
//!
//! Zero new Cargo dependencies: encodes 16 kHz PCM16 WAV and multipart/form-data in pure Rust
//! and reuses `reqwest` (with blocking client on the ASR worker thread).

use crate::asr::{AsrEngine, TranscribeSegmentResult};
use anyhow::{anyhow, Context, Result};
use serde::Deserialize;
use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct LlamaGgufEngine {
    child: Child,
    port: u16,
    device_label: String,
}

impl Drop for LlamaGgufEngine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Debug, Deserialize)]
struct TranscriptionResponse {
    #[serde(default)]
    text: String,
}

impl LlamaGgufEngine {
    pub fn load(model_path: &Path, use_gpu: bool, runtime_dir: &Path) -> Result<Self> {
        let (main_gguf, mmproj_gguf) = resolve_gguf_pair(model_path)?;
        let server_bin = find_llama_server(runtime_dir).ok_or_else(|| {
            anyhow!(
                "未找到 llama-server 可执行文件。请将 llama.cpp 发行版解压到 {}，或将其加入系统 PATH 后重试。",
                runtime_dir.display()
            )
        })?;

        let port = pick_free_loopback_port()?;
        let mut cmd = Command::new(&server_bin);
        cmd.arg("--model")
            .arg(&main_gguf)
            .arg("--mmproj")
            .arg(&mmproj_gguf)
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(port.to_string())
            .arg("--n-gpu-layers")
            .arg(if use_gpu { "99" } else { "0" })
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .stdin(Stdio::null());

        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .with_context(|| format!("启动 llama-server 失败: {}", server_bin.display()))?;

        // Wait up to 90s for llama-server /health to report ready
        let start = Instant::now();
        let mut ready = false;
        while start.elapsed() < Duration::from_secs(90) {
            if let Ok(Some(status)) = child.try_wait() {
                return Err(anyhow!("llama-server 提前退出 (status={status})，请检查 GGUF 与 mmproj 文件是否匹配"));
            }
            if loopback_http_request(port, "GET", "/health", None, &[]).is_ok_and(|(code, _)| (200..300).contains(&code)) {
                ready = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(250));
        }

        if !ready {
            let _ = child.kill();
            let _ = child.wait();
            return Err(anyhow!("等待 llama-server 启动超时 (port={port})"));
        }

        tracing::info!(
            "Started llama-server GGUF engine on 127.0.0.1:{port} (main={}, mmproj={}, gpu={use_gpu})",
            main_gguf.display(),
            mmproj_gguf.display()
        );

        Ok(Self {
            child,
            port,
            device_label: if use_gpu {
                "GPU · llama-server (GGUF)".to_string()
            } else {
                "CPU · llama-server (GGUF)".to_string()
            },
        })
    }
}

impl AsrEngine for LlamaGgufEngine {
    fn device_label(&self) -> &str {
        &self.device_label
    }

    fn is_using_gpu(&self) -> bool {
        self.device_label.starts_with("GPU")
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
        if samples_16k.len() < 1600 {
            return Ok(Vec::new());
        }

        let wav_bytes = encode_pcm16_wav_16k(samples_16k);
        let boundary = "----CineLingoGgufBoundary7e9c2a";
        let lang_opt = if language.trim().is_empty() || language.eq_ignore_ascii_case("auto") {
            None
        } else {
            Some(language.trim())
        };
        let body = build_multipart_audio_body(boundary, &wav_bytes, lang_opt);

        let content_type = format!("multipart/form-data; boundary={boundary}");
        let (status, raw_text) = loopback_http_request(self.port, "POST", "/v1/audio/transcriptions", Some(&content_type), &body)?;
        if cancel.load(Ordering::Relaxed) { return Err(anyhow!("识别已取消")); }
        if !(200..300).contains(&status) { return Err(anyhow!("llama-server 返回错误 (HTTP {status})")); }
        let text = parse_transcription_text(&raw_text)?;
        if text.is_empty() {
            return Ok(Vec::new());
        }

        let dur = samples_16k.len() as f64 / 16_000.0;
        Ok(vec![TranscribeSegmentResult {
            start: offset_sec,
            end: offset_sec + dur,
            text,
            language: lang_opt.map(|s| s.to_string()),
            emotion: None,
            event: None,
            words: Vec::new(),
        }])
    }
}


pub(crate) fn loopback_http_request(port: u16, method: &str, path: &str, content_type: Option<&str>, body: &[u8]) -> Result<(u16, String)> {
    let mut stream = TcpStream::connect(("127.0.0.1", port))
        .with_context(|| format!("连接本机 llama-server 失败 (127.0.0.1:{port})"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(120)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));
    let mut req = format!("{method} {path} HTTP/1.1
Host: 127.0.0.1:{port}
Connection: close
");
    if let Some(ct) = content_type {
        req.push_str(&format!("Content-Type: {ct}
"));
    }
    if !body.is_empty() {
        req.push_str(&format!("Content-Length: {}
", body.len()));
    }
    req.push_str("
");
    stream.write_all(req.as_bytes())?;
    if !body.is_empty() {
        stream.write_all(body)?;
    }
    stream.flush()?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw)?;
    let resp = String::from_utf8_lossy(&raw);
    let (head, resp_body) = resp.split_once("

").unwrap_or((&resp, ""));
    let status = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|c| c.parse::<u16>().ok())
        .unwrap_or(500);
    Ok((status, resp_body.to_string()))
}

pub(crate) fn pick_free_loopback_port() -> Result<u16> {
    let listener = TcpListener::bind("127.0.0.1:0").context("无法分配本机空闲端口")?;
    Ok(listener.local_addr()?.port())
}

pub(crate) fn find_runtime_binary(runtime_dir: &Path, base_name: &str) -> Option<PathBuf> {
    let exe_name = if cfg!(target_os = "windows") { format!("{base_name}.exe") } else { base_name.to_string() };
    let direct = runtime_dir.join(&exe_name);
    if direct.is_file() { return Some(direct); }
    if let Ok(rd) = std::fs::read_dir(runtime_dir) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.is_dir() { let nested = p.join(&exe_name); if nested.is_file() { return Some(nested); } }
        }
    }
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) { let c = dir.join(&exe_name); if c.is_file() { return Some(c); } }
    None
}

fn find_llama_server(runtime_dir: &Path) -> Option<PathBuf> { find_runtime_binary(runtime_dir, "llama-server") }

/// Resolve `(main_model.gguf, mmproj-*.gguf)` from either a directory or a direct `.gguf` file path.
pub fn resolve_gguf_pair(path: &Path) -> Result<(PathBuf, PathBuf)> {
    let dir = if path.is_dir() {
        path
    } else {
        path.parent()
            .ok_or_else(|| anyhow!("无法确定 GGUF 模型目录: {}", path.display()))?
    };

    let mut main_gguf: Option<PathBuf> = None;
    let mut mmproj_gguf: Option<PathBuf> = None;

    if path.is_file() {
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if name.ends_with(".gguf") && !name.contains("mmproj") {
            main_gguf = Some(path.to_path_buf());
        }
    }

    for entry in std::fs::read_dir(dir).with_context(|| format!("读取 GGUF 模型目录失败: {}", dir.display()))? {
        let entry = entry?;
        let p = entry.path();
        if !p.is_file() { continue; }
        let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
        if !name.ends_with(".gguf") { continue; }
        if name.contains("mmproj") {
            if mmproj_gguf.is_none() { mmproj_gguf = Some(p); }
        } else if main_gguf.is_none() {
            main_gguf = Some(p);
        }
    }
    match (main_gguf, mmproj_gguf) {
        (Some(m), Some(mm)) => Ok((m, mm)),
        (None, _) => Err(anyhow!("目录 {} 中未找到主模型 .gguf 文件", dir.display())),
        (_, None) => Err(anyhow!("目录 {} 中未找到配套的 mmproj-*.gguf 音频投影文件", dir.display())),
    }
}

pub fn encode_pcm16_wav_16k(samples: &[f32]) -> Vec<u8> {
    let data_bytes = (samples.len() * 2) as u32;
    let mut buf = Vec::with_capacity(44 + data_bytes as usize);
    buf.extend_from_slice(b"RIFF");
    buf.extend_from_slice(&(36u32 + data_bytes).to_le_bytes());
    buf.extend_from_slice(b"WAVEfmt ");
    buf.extend_from_slice(&16u32.to_le_bytes());
    buf.extend_from_slice(&1u16.to_le_bytes());
    buf.extend_from_slice(&1u16.to_le_bytes());
    buf.extend_from_slice(&16_000u32.to_le_bytes());
    buf.extend_from_slice(&32_000u32.to_le_bytes());
    buf.extend_from_slice(&2u16.to_le_bytes());
    buf.extend_from_slice(&16u16.to_le_bytes());
    buf.extend_from_slice(b"data");
    buf.extend_from_slice(&data_bytes.to_le_bytes());
    for &s in samples {
        let c = if s.is_finite() { s.clamp(-1.0, 1.0) } else { 0.0 };
        buf.extend_from_slice(&((c * 32_767.0).round() as i16).to_le_bytes());
    }
    buf
}

fn build_multipart_audio_body(boundary: &str, wav_bytes: &[u8], language: Option<&str>) -> Vec<u8> {
    let mut body = Vec::with_capacity(wav_bytes.len() + 512);
    if let Some(lang) = language {
        body.extend_from_slice(format!("--{boundary}
Content-Disposition: form-data; name=\"language\"

{lang}
").as_bytes());
    }
    body.extend_from_slice(format!("--{boundary}
Content-Disposition: form-data; name=\"file\"; filename=\"chunk.wav\"
Content-Type: audio/wav

").as_bytes());
    body.extend_from_slice(wav_bytes);
    body.extend_from_slice(format!("
--{boundary}--
").as_bytes());
    body
}

fn parse_transcription_text(raw: &str) -> Result<String> {
    if let Ok(parsed) = serde_json::from_str::<TranscriptionResponse>(raw) {
        return Ok(parsed.text.trim().to_string());
    }
    Ok(raw.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn test_encode_pcm16_wav_16k() {
        let samples = vec![0.0_f32, 0.5, -0.5, f32::NAN, 2.0];
        let wav = encode_pcm16_wav_16k(&samples);
        assert_eq!(wav.len(), 44 + samples.len() * 2);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[36..40], b"data");
    }
    #[test]
    fn test_build_multipart_and_parse_response() {
        let body = build_multipart_audio_body("BOUND", b"WAVDATA", Some("en"));
        let s = String::from_utf8_lossy(&body);
        assert!(s.contains("name=\"language\""));
        assert!(s.contains("WAVDATA"));
        assert_eq!(parse_transcription_text("{\"text\":\"  Hello GGUF! \"}").unwrap(), "Hello GGUF!");
    }
}
