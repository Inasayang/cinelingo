use crate::asr::{AsrEngine, TranscribeSegmentResult};
use anyhow::{anyhow, Result};
use libloading::Library;
use serde::Deserialize;
use std::{
    ffi::{CStr, CString},
    os::raw::{c_char, c_float},
    path::Path,
    ptr,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

// Exact C ABI structs matching sherpa-onnx v2.0.4 (sherpa-onnx-c-api.dll)
#[repr(C)]
#[derive(Copy, Clone)]
struct FeatureConfig {
    sample_rate: i32,
    feature_dim: i32,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct HomophoneReplacerConfig {
    dict_dir: *const c_char,
    lexicon: *const c_char,
    rule_fsts: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct KaldiModelConfig {
    model_dir: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineTransducerModelConfig {
    encoder: *const c_char,
    decoder: *const c_char,
    joiner: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineParaformerModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineNemoEncDecCtcModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineWhisperModelConfig {
    encoder: *const c_char,
    decoder: *const c_char,
    language: *const c_char,
    task: *const c_char,
    tail_paddings: i32,
    enable_token_timestamps: i32,
    enable_segment_timestamps: i32,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineCanaryModelConfig {
    encoder: *const c_char,
    decoder: *const c_char,
    src_lang: *const c_char,
    tgt_lang: *const c_char,
    use_pnc: i32,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineFireRedAsrModelConfig {
    encoder: *const c_char,
    decoder: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineMoonshineModelConfig {
    preprocessor: *const c_char,
    encoder: *const c_char,
    uncached_decoder: *const c_char,
    cached_decoder: *const c_char,
    merged_decoder: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineTdnnModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineLMConfig {
    model: *const c_char,
    scale: c_float,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineSenseVoiceModelConfig {
    model: *const c_char,
    language: *const c_char,
    use_itn: i32,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineDolphinModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineZipformerCtcModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineWenetCtcModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineOmnilingualAsrCtcModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineFunASRNanoModelConfig {
    encoder_adaptor: *const c_char,
    llm: *const c_char,
    embedding: *const c_char,
    tokenizer: *const c_char,
    system_prompt: *const c_char,
    user_prompt: *const c_char,
    max_new_tokens: i32,
    temperature: c_float,
    top_p: c_float,
    seed: i32,
    language: *const c_char,
    itn: i32,
    hotwords: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineMedAsrCtcModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineFireRedAsrCtcModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineQwen3ASRModelConfig {
    conv_frontend: *const c_char,
    encoder: *const c_char,
    decoder: *const c_char,
    tokenizer: *const c_char,
    max_total_len: i32,
    max_new_tokens: i32,
    temperature: c_float,
    top_p: c_float,
    seed: i32,
    hotwords: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineCohereTranscribeModelConfig {
    encoder: *const c_char,
    decoder: *const c_char,
    language: *const c_char,
    use_punct: i32,
    use_itn: i32,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineW2vBertCtcModelConfig {
    model: *const c_char,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineModelConfig {
    transducer: OfflineTransducerModelConfig,
    paraformer: OfflineParaformerModelConfig,
    nemo_ctc: OfflineNemoEncDecCtcModelConfig,
    whisper: OfflineWhisperModelConfig,
    tdnn: OfflineTdnnModelConfig,

    tokens: *const c_char,
    num_threads: i32,
    debug: i32,
    provider: *const c_char,
    model_type: *const c_char,
    modeling_unit: *const c_char,
    bpe_vocab: *const c_char,
    telespeech_ctc: *const c_char,

    sense_voice: OfflineSenseVoiceModelConfig,
    moonshine: OfflineMoonshineModelConfig,
    fire_red_asr: OfflineFireRedAsrModelConfig,
    dolphin: OfflineDolphinModelConfig,
    zipformer_ctc: OfflineZipformerCtcModelConfig,
    canary: OfflineCanaryModelConfig,
    wenet_ctc: OfflineWenetCtcModelConfig,
    omnilingual: OfflineOmnilingualAsrCtcModelConfig,
    medasr: OfflineMedAsrCtcModelConfig,
    funasr_nano: OfflineFunASRNanoModelConfig,
    fire_red_asr_ctc: OfflineFireRedAsrCtcModelConfig,
    qwen3_asr: OfflineQwen3ASRModelConfig,
    cohere_transcribe: OfflineCohereTranscribeModelConfig,
    w2v_bert_ctc: OfflineW2vBertCtcModelConfig,
    kaldi: KaldiModelConfig,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineCtcFstDecoderConfig {
    graph: *const c_char,
    max_active: i32,
}

#[repr(C)]
#[derive(Copy, Clone)]
struct OfflineRecognizerConfig {
    feat_config: FeatureConfig,
    model_config: OfflineModelConfig,
    lm_config: OfflineLMConfig,

    decoding_method: *const c_char,
    max_active_paths: i32,
    hotwords_file: *const c_char,
    hotwords_score: c_float,
    rule_fsts: *const c_char,
    rule_fars: *const c_char,
    blank_penalty: c_float,
    hr: HomophoneReplacerConfig,
    ctc_fst_decoder_config: OfflineCtcFstDecoderConfig,
}

#[repr(C)]
struct OfflineRecognizer {
    _private: [u8; 0],
}

#[repr(C)]
struct OfflineStream {
    _private: [u8; 0],
}

type FnCreateRecognizer =
    unsafe extern "C" fn(*const OfflineRecognizerConfig) -> *const OfflineRecognizer;
type FnDestroyRecognizer = unsafe extern "C" fn(*const OfflineRecognizer);
type FnCreateStream = unsafe extern "C" fn(*const OfflineRecognizer) -> *const OfflineStream;
type FnDestroyStream = unsafe extern "C" fn(*const OfflineStream);
type FnAcceptWaveform = unsafe extern "C" fn(*const OfflineStream, i32, *const f32, i32);
type FnSetOption = unsafe extern "C" fn(*const OfflineStream, *const c_char, *const c_char);
type FnDecodeStream = unsafe extern "C" fn(*const OfflineRecognizer, *const OfflineStream);
type FnGetResultJson = unsafe extern "C" fn(*const OfflineStream) -> *const c_char;
type FnDestroyResultJson = unsafe extern "C" fn(*const c_char);

struct SherpaApi {
    _lib: Library,
    destroy_recognizer: FnDestroyRecognizer,
    create_stream: FnCreateStream,
    destroy_stream: FnDestroyStream,
    accept_waveform: FnAcceptWaveform,
    set_option: FnSetOption,
    decode_stream: FnDecodeStream,
    get_result_json: FnGetResultJson,
    destroy_result_json: FnDestroyResultJson,
}

pub struct Qwen3AsrEngine {
    api: SherpaApi,
    recognizer: *const OfflineRecognizer,
}

// SAFETY: Access to Qwen3AsrEngine is serialized behind Mutex<Option<CachedEngine>> in AsrManager.
unsafe impl Send for Qwen3AsrEngine {}

impl Drop for Qwen3AsrEngine {
    fn drop(&mut self) {
        if !self.recognizer.is_null() {
            unsafe {
                (self.api.destroy_recognizer)(self.recognizer);
            }
            self.recognizer = ptr::null();
        }
    }
}

impl Qwen3AsrEngine {
    pub fn load(model_dir: &Path, runtime_dir: &Path) -> Result<Self> {
        let conv_path = model_dir.join("conv_frontend.onnx");
        let encoder_path = if model_dir.join("encoder.int8.onnx").exists() {
            model_dir.join("encoder.int8.onnx")
        } else {
            model_dir.join("encoder.onnx")
        };
        let decoder_path = if model_dir.join("decoder.int8.onnx").exists() {
            model_dir.join("decoder.int8.onnx")
        } else {
            model_dir.join("decoder.onnx")
        };
        let tokenizer_dir = model_dir.join("tokenizer");

        for (label, p) in [
            ("conv_frontend.onnx", &conv_path),
            ("encoder.int8.onnx", &encoder_path),
            ("decoder.int8.onnx", &decoder_path),
            ("tokenizer/", &tokenizer_dir),
        ] {
            if !p.exists() {
                return Err(anyhow!(
                    "Qwen3-ASR 模型目录缺少必要文件 `{label}` ({})",
                    p.display()
                ));
            }
        }

        let dll_path = runtime_dir.join("sherpa-onnx-c-api.dll");
        if !dll_path.exists() {
            return Err(anyhow!(
                "缺少 sherpa-onnx 运行库 ({})。请在「模型管理」中点击 Qwen3-ASR 的下载按钮自动补齐运行库。",
                dll_path.display()
            ));
        }

        // Load isolated sherpa-onnx-c-api.dll with LOAD_WITH_ALTERED_SEARCH_PATH (0x8)
        // so it resolves its own companion onnxruntime.dll inside `runtime_dir`
        // without conflicting with the statically linked ort/DirectML runtime.
        let lib = load_sherpa_library(&dll_path)?;

        let create_recognizer: FnCreateRecognizer = unsafe {
            *lib.get(b"SherpaOnnxCreateOfflineRecognizer\0")
                .map_err(|e| anyhow!("加载 SherpaOnnxCreateOfflineRecognizer 失败: {e}"))?
        };
        let destroy_recognizer: FnDestroyRecognizer = unsafe {
            *lib.get(b"SherpaOnnxDestroyOfflineRecognizer\0")
                .map_err(|e| anyhow!("加载 SherpaOnnxDestroyOfflineRecognizer 失败: {e}"))?
        };
        let create_stream: FnCreateStream = unsafe {
            *lib.get(b"SherpaOnnxCreateOfflineStream\0")
                .map_err(|e| anyhow!("加载 SherpaOnnxCreateOfflineStream 失败: {e}"))?
        };
        let destroy_stream: FnDestroyStream = unsafe {
            *lib.get(b"SherpaOnnxDestroyOfflineStream\0")
                .map_err(|e| anyhow!("加载 SherpaOnnxDestroyOfflineStream 失败: {e}"))?
        };
        let accept_waveform: FnAcceptWaveform = unsafe {
            *lib.get(b"SherpaOnnxAcceptWaveformOffline\0")
                .map_err(|e| anyhow!("加载 SherpaOnnxAcceptWaveformOffline 失败: {e}"))?
        };
        let set_option: FnSetOption = unsafe {
            *lib.get(b"SherpaOnnxOfflineStreamSetOption\0")
                .map_err(|e| anyhow!("加载 SherpaOnnxOfflineStreamSetOption 失败: {e}"))?
        };
        let decode_stream: FnDecodeStream = unsafe {
            *lib.get(b"SherpaOnnxDecodeOfflineStream\0")
                .map_err(|e| anyhow!("加载 SherpaOnnxDecodeOfflineStream 失败: {e}"))?
        };
        let get_result_json: FnGetResultJson = unsafe {
            *lib.get(b"SherpaOnnxGetOfflineStreamResultAsJson\0")
                .map_err(|e| anyhow!("加载 SherpaOnnxGetOfflineStreamResultAsJson 失败: {e}"))?
        };
        let destroy_result_json: FnDestroyResultJson = unsafe {
            *lib.get(b"SherpaOnnxDestroyOfflineStreamResultJson\0")
                .map_err(|e| anyhow!("加载 SherpaOnnxDestroyOfflineStreamResultJson 失败: {e}"))?
        };

        let c_conv = CString::new(conv_path.to_string_lossy().as_ref())?;
        let c_enc = CString::new(encoder_path.to_string_lossy().as_ref())?;
        let c_dec = CString::new(decoder_path.to_string_lossy().as_ref())?;
        let c_tok = CString::new(tokenizer_dir.to_string_lossy().as_ref())?;
        let c_provider = CString::new("cpu")?;
        let c_decoding = CString::new("greedy_search")?;

        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() * 3 / 4).clamp(2, 8) as i32)
            .unwrap_or(4);

        let mut cfg: OfflineRecognizerConfig = unsafe { std::mem::zeroed() };
        cfg.feat_config = FeatureConfig {
            sample_rate: 16_000,
            feature_dim: 128,
        };
        cfg.model_config.num_threads = threads;
        cfg.model_config.provider = c_provider.as_ptr();
        cfg.model_config.qwen3_asr = OfflineQwen3ASRModelConfig {
            conv_frontend: c_conv.as_ptr(),
            encoder: c_enc.as_ptr(),
            decoder: c_dec.as_ptr(),
            tokenizer: c_tok.as_ptr(),
            max_total_len: 512,
            max_new_tokens: 128,
            temperature: 1e-6,
            top_p: 0.8,
            seed: 42,
            hotwords: ptr::null(),
        };
        cfg.decoding_method = c_decoding.as_ptr();
        cfg.max_active_paths = 4;

        let recognizer = unsafe { create_recognizer(&cfg) };
        if recognizer.is_null() {
            return Err(anyhow!(
                "初始化 Qwen3-ASR 识别器失败，请检查模型文件是否完整 ({})",
                model_dir.display()
            ));
        }

        tracing::info!("Loaded Qwen3-ASR-0.6B via sherpa-onnx C API from {}", model_dir.display());
        Ok(Self {
            api: SherpaApi {
                _lib: lib,
                destroy_recognizer,
                create_stream,
                destroy_stream,
                accept_waveform,
                set_option,
                decode_stream,
                get_result_json,
                destroy_result_json,
            },
            recognizer,
        })
    }
}

impl AsrEngine for Qwen3AsrEngine {
    fn device_label(&self) -> &str {
        "CPU · sherpa-onnx"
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

        let stream = unsafe { (self.api.create_stream)(self.recognizer) };
        if stream.is_null() {
            return Err(anyhow!("创建 Qwen3-ASR 音频流失败"));
        }

        if let Some(lang_name) = map_qwen3_language(language) {
            if let (Ok(k), Ok(v)) = (CString::new("language"), CString::new(lang_name)) {
                unsafe {
                    (self.api.set_option)(stream, k.as_ptr(), v.as_ptr());
                }
            }
        }

        unsafe {
            (self.api.accept_waveform)(stream, 16_000, samples_16k.as_ptr(), samples_16k.len() as i32);
            (self.api.decode_stream)(self.recognizer, stream);
        }

        let json_ptr = unsafe { (self.api.get_result_json)(stream) };
        let json_str = if !json_ptr.is_null() {
            let s = unsafe { CStr::from_ptr(json_ptr) }
                .to_string_lossy()
                .into_owned();
            unsafe { (self.api.destroy_result_json)(json_ptr) };
            s
        } else {
            String::new()
        };

        unsafe { (self.api.destroy_stream)(stream) };

        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("识别已取消"));
        }

        let parsed = parse_sherpa_json_result(&json_str)?;
        if parsed.text.is_empty() {
            return Ok(Vec::new());
        }

        let chunk_duration = samples_16k.len() as f64 / 16_000.0;
        Ok(vec![TranscribeSegmentResult {
            start: offset_sec,
            end: offset_sec + chunk_duration,
            text: parsed.text,
            language: if parsed.lang.is_empty() {
                None
            } else {
                Some(parsed.lang)
            },
            emotion: None,
            event: None,
            words: Vec::new(),
        }])
    }
}

#[cfg(target_os = "windows")]
fn load_sherpa_library(dll_path: &Path) -> Result<Library> {
    use libloading::os::windows::Library as WinLibrary;
    const LOAD_WITH_ALTERED_SEARCH_PATH: u32 = 0x0000_0008;
    let win_lib = unsafe { WinLibrary::load_with_flags(dll_path, LOAD_WITH_ALTERED_SEARCH_PATH) }
        .map_err(|e| anyhow!("加载 {} 失败: {e}", dll_path.display()))?;
    Ok(win_lib.into())
}

#[cfg(not(target_os = "windows"))]
fn load_sherpa_library(dll_path: &Path) -> Result<Library> {
    unsafe { Library::new(dll_path) }
        .map_err(|e| anyhow!("加载 {} 失败: {e}", dll_path.display()))
}

pub fn map_qwen3_language(code: &str) -> Option<&'static str> {
    match code.to_ascii_lowercase().as_str() {
        "zh" => Some("Chinese"),
        "en" => Some("English"),
        "ja" => Some("Japanese"),
        "ko" => Some("Korean"),
        "yue" => Some("Cantonese"),
        "fr" => Some("French"),
        "de" => Some("German"),
        "es" => Some("Spanish"),
        _ => None,
    }
}

#[derive(Debug, Default, Deserialize)]
pub struct SherpaJsonResult {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub lang: String,
}

pub fn parse_sherpa_json_result(raw: &str) -> Result<SherpaJsonResult> {
    if raw.trim().is_empty() {
        return Ok(SherpaJsonResult::default());
    }
    let mut parsed: SherpaJsonResult = serde_json::from_str(raw)?;
    parsed.text = parsed.text.trim().to_string();
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_qwen3_language_mapping_and_json_parse() {
        assert_eq!(map_qwen3_language("zh"), Some("Chinese"));
        assert_eq!(map_qwen3_language("en"), Some("English"));
        assert_eq!(map_qwen3_language("ja"), Some("Japanese"));
        assert_eq!(map_qwen3_language("auto"), None);

        let res = parse_sherpa_json_result(r#"{"text": "  Hello 世界! ", "lang": "en"}"#).unwrap();
        assert_eq!(res.text, "Hello 世界!");
        assert_eq!(res.lang, "en");
    }
}
