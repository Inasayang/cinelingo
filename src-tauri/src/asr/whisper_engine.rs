use crate::asr::{AsrEngine, TranscribeSegmentResult, WordTimestamp};
use anyhow::{anyhow, Context, Result};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

#[cfg(feature = "whisper")]
use whisper_rs::{
    FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperSegment,
    WhisperState,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WhisperDecodeOptions {
    pub use_beam_search: bool,
    pub beam_size: i32,
    pub temperature_fallback: bool,
    pub initial_prompt: Option<String>,
}

impl Default for WhisperDecodeOptions {
    fn default() -> Self {
        Self {
            use_beam_search: false,
            beam_size: 5,
            temperature_fallback: true,
            initial_prompt: None,
        }
    }
}

#[cfg(feature = "whisper")]
fn build_sampling_strategy(opts: &WhisperDecodeOptions) -> SamplingStrategy {
    if opts.use_beam_search {
        SamplingStrategy::BeamSearch {
            beam_size: opts.beam_size.clamp(1, 10),
            patience: -1.0,
        }
    } else {
        SamplingStrategy::Greedy { best_of: 1 }
    }
}

#[cfg(feature = "whisper")]
fn resolve_temperature_params(enable_fallback: bool) -> (f32, f32, f32, f32) {
    if enable_fallback {
        // Initial T=0.0, step +0.2 on high entropy (>2.4) or low logprob (<-1.0)
        (0.0, 0.2, 2.4, -1.0)
    } else {
        (0.0, 0.0, 2.4, -1.0)
    }
}

#[cfg(feature = "whisper")]
pub struct WhisperEngine {
    state: WhisperState,
    _ctx: WhisperContext,
    using_gpu: bool,
    decode_opts: WhisperDecodeOptions,
}

#[cfg(feature = "whisper")]
impl WhisperEngine {
    pub fn load(model_path: &Path, use_gpu: bool) -> Result<Self> {
        if !model_path.exists() {
            return Err(anyhow!("Whisper 模型文件不存在: {}", model_path.display()));
        }

        let using_gpu = use_gpu && cfg!(any(feature = "cuda", feature = "vulkan"));
        let mut params = WhisperContextParameters::default();
        params.use_gpu(using_gpu);

        let ctx = WhisperContext::new_with_params(
            model_path
                .to_str()
                .ok_or_else(|| anyhow!("模型路径包含非 UTF-8 字符"))?,
            params,
        )
        .with_context(|| format!("加载 whisper-rs 模型失败: {}", model_path.display()))?;

        let state = ctx
            .create_state()
            .context("创建 WhisperContext state 失败")?;

        tracing::info!("Loaded whisper-rs model from {}", model_path.display());
        Ok(Self {
            state,
            _ctx: ctx,
            using_gpu,
            decode_opts: WhisperDecodeOptions::default(),
        })
    }
}

#[cfg(feature = "whisper")]
impl AsrEngine for WhisperEngine {
    fn device_label(&self) -> &str {
        if self.using_gpu {
            if cfg!(feature = "cuda") {
                "GPU · CUDA"
            } else {
                "GPU · Vulkan"
            }
        } else {
            "CPU"
        }
    }

    fn is_using_gpu(&self) -> bool {
        self.using_gpu
    }

    fn configure_whisper(&mut self, opts: WhisperDecodeOptions) {
        self.decode_opts = opts;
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

        let mut params = FullParams::new(build_sampling_strategy(&self.decode_opts));
        let (temperature, temp_inc, entropy_thold, logprob_thold) =
            resolve_temperature_params(self.decode_opts.temperature_fallback);
        params.set_temperature(temperature);
        params.set_temperature_inc(temp_inc);
        params.set_entropy_thold(entropy_thold);
        params.set_logprob_thold(logprob_thold);
        if let Some(prompt) = self.decode_opts.initial_prompt.as_deref() {
            let safe_prompt = prompt.replace('\0', "").trim().to_string();
            if !safe_prompt.is_empty() {
                params.set_initial_prompt(&safe_prompt);
            }
        }

        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() * 3 / 4).clamp(2, 8) as i32)
            .unwrap_or(4);

        params.set_n_threads(threads);
        params.set_no_context(true);
        params.set_translate(false);
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_timestamps(false);
        params.set_token_timestamps(true);
        params.set_suppress_blank(true);
        params.set_suppress_nst(true);

        if language.eq_ignore_ascii_case("auto") || language.is_empty() {
            params.set_language(None);
        } else {
            params.set_language(Some(language));
        }

        // Work around an upstream type-confusion bug in whisper-rs 0.16.0's
        // `set_abort_callback_safe` (which boxes `Box<dyn FnMut() -> bool>` but
        // dispatches `trampoline::<F>`, reading garbage bytes as `true` and
        // aborting `whisper_encode_internal` with error code -6).
        unsafe {
            params.set_abort_callback(Some(whisper_abort_cb));
            params.set_abort_callback_user_data(Arc::as_ptr(cancel) as *mut std::ffi::c_void);
        }

        // Ensure chunk is at least 1.0s (16000 samples) to avoid short-audio mel edge cases,
        // and sanitize any non-finite samples before passing into whisper.cpp.
        let has_non_finite = samples_16k.iter().any(|s| !s.is_finite());
        let padded_buf;
        let audio_input: &[f32] = if samples_16k.len() < 16_000 || has_non_finite {
            let mut v = Vec::with_capacity(samples_16k.len().max(16_000));
            if has_non_finite {
                v.extend(
                    samples_16k
                        .iter()
                        .map(|&s| if s.is_finite() { s } else { 0.0 }),
                );
            } else {
                v.extend_from_slice(samples_16k);
            }
            if v.len() < 16_000 {
                v.resize(16_000, 0.0);
            }
            padded_buf = v;
            &padded_buf
        } else {
            samples_16k
        };

        self.state
            .full(params, audio_input)
            .map_err(|e| anyhow!("whisper-rs 推理失败: {e}"))?;

        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("识别已取消"));
        }

        let detected_lang = if language.eq_ignore_ascii_case("auto") {
            let lang_id = self.state.full_lang_id_from_state();
            whisper_rs::get_lang_str(lang_id).map(|s| s.to_string())
        } else {
            Some(language.to_string())
        };

        let mut results = Vec::new();
        for seg in self.state.as_iter() {
            let raw_text = seg
                .to_str_lossy()
                .map_err(|e| anyhow!("读取 Whisper 文本段失败: {e}"))?;
            let text = raw_text.trim().to_string();
            if text.is_empty() || is_whisper_hallucination_token(&text) {
                continue;
            }

            let t0 = seg.start_timestamp().max(0) as f64 * 0.01;
            let t1 = seg.end_timestamp().max(seg.start_timestamp()) as f64 * 0.01;

            let words = extract_words_for_segment(&seg, offset_sec);

            results.push(TranscribeSegmentResult {
                start: (offset_sec + t0).max(offset_sec),
                end: (offset_sec + t1).max(offset_sec + t0 + 0.1),
                text,
                language: detected_lang.clone(),
                emotion: None,
                event: None,
                words,
            });
        }

        Ok(results)
    }
}

#[cfg(feature = "whisper")]
unsafe extern "C" fn whisper_abort_cb(user_data: *mut std::ffi::c_void) -> bool {
    if user_data.is_null() {
        return false;
    }
    let flag = &*(user_data as *const AtomicBool);
    flag.load(Ordering::Relaxed)
}

#[cfg(feature = "whisper")]
fn extract_words_for_segment(seg: &WhisperSegment<'_>, offset_sec: f64) -> Vec<WordTimestamp> {
    let n_tokens = seg.n_tokens();
    let mut raw_tokens: Vec<(&[u8], f64, f64)> = Vec::with_capacity(n_tokens.max(0) as usize);

    for tok_idx in 0..n_tokens {
        let Some(tok) = seg.get_token(tok_idx) else {
            continue;
        };
        let Ok(bytes) = tok.to_bytes() else {
            continue;
        };
        if bytes.is_empty()
            || (bytes.starts_with(b"[") && bytes.ends_with(b"]"))
            || (bytes.starts_with(b"<|") && bytes.ends_with(b"|>"))
        {
            continue;
        }
        let data = tok.token_data();
        let start = offset_sec + data.t0.max(0) as f64 * 0.01;
        let end = (offset_sec + data.t1.max(data.t0) as f64 * 0.01).max(start + 0.02);
        raw_tokens.push((bytes, start, end));
    }

    assemble_whisper_words(&raw_tokens)
}

fn is_cjk_char(c: char) -> bool {
    ('\u{4E00}'..='\u{9FFF}').contains(&c)
        || ('\u{3040}'..='\u{30FF}').contains(&c)
        || ('\u{AC00}'..='\u{D7AF}').contains(&c)
}

fn is_trailing_punct(s: &str) -> bool {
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
                        | '（'
                        | '）'
                        | '「'
                        | '」'
                        | '…'
                        | '—'
                        | '・'
                )
        })
}

/// Assemble raw byte-level BPE tokens from Whisper into valid UTF-8 `WordTimestamp` entries.
/// Multi-byte UTF-8 characters (such as Japanese kanji or Chinese characters) are often split
/// across 2–3 Whisper BPE tokens; buffering raw bytes until valid UTF-8 prevents `U+FFFD` (``).
pub fn assemble_whisper_words(raw_tokens: &[(&[u8], f64, f64)]) -> Vec<WordTimestamp> {
    let mut words: Vec<WordTimestamp> = Vec::new();
    let mut pending_bytes: Vec<u8> = Vec::new();
    let mut pending_start: Option<f64> = None;
    let mut pending_end: f64 = 0.0;

    let mut push_decoded_piece = |piece: &str, start: f64, end: f64| {
        if piece.is_empty() {
            return;
        }
        let starts_with_space = piece.starts_with(' ');
        let trimmed = piece.trim();
        if trimmed.is_empty() {
            return;
        }

        if is_trailing_punct(trimmed) {
            if let Some(last) = words.last_mut() {
                last.word.push_str(trimmed);
                last.end = last.end.max(end);
                return;
            }
        }

        let contains_cjk = trimmed.chars().any(is_cjk_char);
        let start_new_word = words.is_empty() || starts_with_space || contains_cjk;
        if start_new_word {
            words.push(WordTimestamp {
                word: trimmed.to_string(),
                start,
                end,
            });
        } else if let Some(last) = words.last_mut() {
            // If previous word ended with CJK and this piece is ASCII/Latin (e.g. "236号" -> "A"),
            // start a new word; otherwise append Latin subword piece cleanly.
            if last.word.chars().last().is_some_and(is_cjk_char) {
                words.push(WordTimestamp {
                    word: trimmed.to_string(),
                    start,
                    end,
                });
            } else {
                last.word.push_str(trimmed);
                last.end = last.end.max(end);
            }
        }
    };

    for &(bytes, start, end) in raw_tokens {
        if pending_start.is_none() {
            pending_start = Some(start);
        }
        pending_end = pending_end.max(end);
        pending_bytes.extend_from_slice(bytes);

        loop {
            match std::str::from_utf8(&pending_bytes) {
                Ok(valid) => {
                    let s = pending_start.unwrap_or(start);
                    let e = pending_end.max(s + 0.02);
                    push_decoded_piece(valid, s, e);
                    pending_bytes.clear();
                    pending_start = None;
                    pending_end = 0.0;
                    break;
                }
                Err(err) => {
                    let valid_len = err.valid_up_to();
                    if valid_len > 0 {
                        let valid_str =
                            std::str::from_utf8(&pending_bytes[..valid_len]).unwrap_or("");
                        let s = pending_start.unwrap_or(start);
                        let e = pending_end.max(s + 0.02);
                        push_decoded_piece(valid_str, s, e);
                        pending_bytes.drain(..valid_len);
                        pending_start = Some(start);
                    }
                    if let Some(invalid_len) = err.error_len() {
                        // Truly invalid UTF-8 byte sequence (not just incomplete tail): skip it
                        pending_bytes.drain(..invalid_len);
                        if pending_bytes.is_empty() {
                            pending_start = None;
                            pending_end = 0.0;
                            break;
                        }
                    } else {
                        // Incomplete trailing multi-byte UTF-8 sequence: wait for next token!
                        break;
                    }
                }
            }
        }
    }

    words
}

fn is_whisper_hallucination_token(text: &str) -> bool {
    let t = text.trim();
    t == "[BLANK_AUDIO]" || t == "(blank audio)" || t == "[Silence]"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_assemble_whisper_words_handles_split_utf8_kanji() {
        // "礼" is UTF-8 [0xE7, 0xA4, 0xBC], split across two Whisper BPE tokens
        let rei = "礼".as_bytes();
        let raw: Vec<(&[u8], f64, f64)> = vec![
            ("失".as_bytes(), 1.00, 1.15),
            (&rei[..2], 1.15, 1.22),
            (&rei[2..], 1.22, 1.30),
            ("します".as_bytes(), 1.30, 1.65),
        ];

        let words = assemble_whisper_words(&raw);
        let joined: String = words.iter().map(|w| w.word.as_str()).collect();
        assert_eq!(joined, "失礼します");
        assert!(!joined.contains('\u{FFFD}'));
        assert_eq!(words.len(), 3);
        assert_eq!(words[1].word, "礼");
        assert!((words[1].start - 1.15).abs() < 1e-6);
        assert!((words[1].end - 1.30).abs() < 1e-6);
    }

    #[test]
    fn test_assemble_whisper_words_english_subwords() {
        let raw: Vec<(&[u8], f64, f64)> = vec![
            (b" Hel", 0.10, 0.25),
            (b"lo", 0.25, 0.40),
            (b",", 0.40, 0.45),
            (b" world", 0.50, 0.80),
            (b"!", 0.80, 0.85),
        ];
        let words = assemble_whisper_words(&raw);
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].word, "Hello,");
        assert_eq!(words[1].word, "world!");
    }

    #[cfg(feature = "whisper")]
    #[test]
    fn test_build_sampling_strategy_and_temp_fallback() {
        match build_sampling_strategy(&WhisperDecodeOptions::default()) {
            SamplingStrategy::Greedy { best_of } => assert_eq!(best_of, 1),
            _ => panic!("default should use Greedy"),
        }
        match build_sampling_strategy(&WhisperDecodeOptions {
            use_beam_search: true,
            beam_size: 25,
            temperature_fallback: true,
            initial_prompt: None,
        }) {
            SamplingStrategy::BeamSearch { beam_size, .. } => assert_eq!(beam_size, 10),
            _ => panic!("expected clamped BeamSearch"),
        }
        let (t0, inc, ent, lp) = resolve_temperature_params(true);
        assert_eq!((t0, inc, ent, lp), (0.0, 0.2, 2.4, -1.0));
        let (t0_off, inc_off, _, _) = resolve_temperature_params(false);
        assert_eq!((t0_off, inc_off), (0.0, 0.0));
    }
}

#[cfg(not(feature = "whisper"))]
pub struct WhisperEngine;

#[cfg(not(feature = "whisper"))]
impl WhisperEngine {
    pub fn load(_model_path: &Path, _use_gpu: bool) -> Result<Self> {
        Err(anyhow!(
            "当前构建未启用 whisper-rs feature，请使用 `--features whisper` 重新编译"
        ))
    }
}

#[cfg(not(feature = "whisper"))]
impl AsrEngine for WhisperEngine {
    fn transcribe_chunk(
        &mut self,
        _samples_16k: &[f32],
        _offset_sec: f64,
        _language: &str,
        _cancel: &Arc<AtomicBool>,
    ) -> Result<Vec<TranscribeSegmentResult>> {
        Err(anyhow!("whisper-rs 未启用"))
    }
}
