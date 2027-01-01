use crate::asr::{AsrEngine, TranscribeSegmentResult};
use anyhow::{anyhow, Result};
use libloading::Library;
use serde::Deserialize;
use std::{
    ffi::{CStr, CString},
    os::raw::{c_char, c_float},
    path::{Path, PathBuf},
    ptr,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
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

type FnGetVersionStr = unsafe extern "C" fn() -> *const c_char;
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
    // Kept alive for process lifetime inside SHERPA_API so FreeLibrary is never invoked
    // on sherpa-onnx-c-api.dll or onnxruntime.dll. Field order drops _lib before _ort_lib
    // if a SherpaApi were ever dropped.
    _lib: Library,
    _ort_lib: Library,
    create_recognizer: FnCreateRecognizer,
    destroy_recognizer: FnDestroyRecognizer,
    create_stream: FnCreateStream,
    destroy_stream: FnDestroyStream,
    accept_waveform: FnAcceptWaveform,
    set_option: FnSetOption,
    decode_stream: FnDecodeStream,
    get_result_json: FnGetResultJson,
    destroy_result_json: FnDestroyResultJson,
}

static SHERPA_API: OnceLock<Arc<SherpaApi>> = OnceLock::new();
static SHERPA_API_INIT: Mutex<()> = Mutex::new(());

fn get_or_load_sherpa_api(runtime_dir: &Path) -> Result<Arc<SherpaApi>> {
    if let Some(api) = SHERPA_API.get() {
        return Ok(Arc::clone(api));
    }
    let _guard = SHERPA_API_INIT
        .lock()
        .map_err(|_| anyhow!("sherpa-onnx 运行库初始化锁异常"))?;
    if let Some(api) = SHERPA_API.get() {
        return Ok(Arc::clone(api));
    }

    let api = Arc::new(load_sherpa_api(runtime_dir)?);
    let _ = SHERPA_API.set(Arc::clone(&api));
    Ok(api)
}

fn load_sherpa_api(runtime_dir: &Path) -> Result<SherpaApi> {
    let ort_dll_raw = runtime_dir.join("onnxruntime.dll");
    let c_api_dll_raw = runtime_dir.join("sherpa-onnx-c-api.dll");

    for (name, path) in [
        ("onnxruntime.dll", &ort_dll_raw),
        ("sherpa-onnx-c-api.dll", &c_api_dll_raw),
    ] {
        let valid = std::fs::metadata(path)
            .map(|m| m.is_file() && m.len() > 0)
            .unwrap_or(false);
        if !valid {
            return Err(anyhow!(
                "缺少或损坏的 sherpa-onnx 运行库文件 `{name}` ({})。请在「模型管理」中重新下载 Qwen3-ASR 以补齐完整运行库。",
                path.display()
            ));
        }
    }

    let ort_dll_path = strip_verbatim_prefix(
        std::fs::canonicalize(&ort_dll_raw)
            .map_err(|e| anyhow!("无法解析运行库路径 {}: {e}", ort_dll_raw.display()))?,
    );
    let c_api_dll_path = strip_verbatim_prefix(
        std::fs::canonicalize(&c_api_dll_raw)
            .map_err(|e| anyhow!("无法解析运行库路径 {}: {e}", c_api_dll_raw.display()))?,
    );

    // Pre-load the companion onnxruntime.dll FIRST so Windows never silently falls back to
    // C:\Windows\System32\onnxruntime.dll, then load sherpa-onnx-c-api.dll with
    // LOAD_WITH_ALTERED_SEARCH_PATH (0x8).
    let ort_lib = load_sherpa_library(&ort_dll_path)?;
    let lib = load_sherpa_library(&c_api_dll_path)?;

    let get_version_str: FnGetVersionStr = unsafe {
        *lib.get(b"SherpaOnnxGetVersionStr\0").map_err(|e| {
            anyhow!("加载 SherpaOnnxGetVersionStr 失败（运行库版本可能不兼容）: {e}")
        })?
    };
    let version_ptr = unsafe { get_version_str() };
    let version_str = if version_ptr.is_null() {
        String::new()
    } else {
        unsafe { CStr::from_ptr(version_ptr) }
            .to_string_lossy()
            .into_owned()
    };
    if !version_str.starts_with("2.0.") {
        return Err(anyhow!(
            "sherpa-onnx 运行库 ABI 版本不匹配（检测到 `{version_str}`，需要 `2.0.x`）。请在「模型管理」中重新下载 Qwen3-ASR 以更新运行库。"
        ));
    }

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

    tracing::info!(
        "Loaded sherpa-onnx C API v{version_str} from {}",
        c_api_dll_path.display()
    );

    Ok(SherpaApi {
        _lib: lib,
        _ort_lib: ort_lib,
        create_recognizer,
        destroy_recognizer,
        create_stream,
        destroy_stream,
        accept_waveform,
        set_option,
        decode_stream,
        get_result_json,
        destroy_result_json,
    })
}

pub struct Qwen3AsrEngine {
    api: Arc<SherpaApi>,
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
    pub fn load(model_dir: &Path, runtime_dir: &Path, hotwords: Option<&str>) -> Result<Self> {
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

        let api = get_or_load_sherpa_api(runtime_dir)?;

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
        let c_hotwords = hotwords
            .map(|s| s.replace('\0', ""))
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .map(CString::new)
            .transpose()
            .map_err(|_| anyhow!("热词包含非法空字节"))?;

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
            hotwords: c_hotwords
                .as_ref()
                .map_or(ptr::null(), |s| s.as_ptr()),
        };
        cfg.decoding_method = c_decoding.as_ptr();
        cfg.max_active_paths = 4;

        let recognizer = unsafe { (api.create_recognizer)(&cfg) };
        if recognizer.is_null() {
            return Err(anyhow!(
                "初始化 Qwen3-ASR 识别器失败，请检查模型文件是否完整 ({})",
                model_dir.display()
            ));
        }

        tracing::info!("Loaded Qwen3-ASR-0.6B via sherpa-onnx C API from {}", model_dir.display());
        Ok(Self { api, recognizer })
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
        run_sherpa_chunk(&self.api, self.recognizer, samples_16k, offset_sec, language, cancel)
    }
}

fn run_sherpa_chunk(
    api: &SherpaApi,
    recognizer: *const OfflineRecognizer,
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

        let num_samples = i32::try_from(samples_16k.len()).map_err(|_| {
            anyhow!(
                "音频片段过长，超出 sherpa-onnx 单次输入长度上限 ({} samples)",
                samples_16k.len()
            )
        })?;

        struct StreamGuard<'a> {
            api: &'a SherpaApi,
            stream: *const OfflineStream,
        }

        impl Drop for StreamGuard<'_> {
            fn drop(&mut self) {
                if !self.stream.is_null() {
                    unsafe {
                        (self.api.destroy_stream)(self.stream);
                    }
                    self.stream = ptr::null();
                }
            }
        }

        let stream = unsafe { (api.create_stream)(recognizer) };
        if stream.is_null() {
            return Err(anyhow!("创建 Qwen3-ASR 音频流失败"));
        }
        let stream_guard = StreamGuard {
            api,
            stream,
        };

        if let Some(lang_cstr) = map_qwen3_language_cstr(language) {
            unsafe {
                (api.set_option)(
                    stream_guard.stream,
                    c"language".as_ptr(),
                    lang_cstr.as_ptr(),
                );
            }
        }

        let input_samples: std::borrow::Cow<'_, [f32]> =
            if samples_16k.iter().all(|s| s.is_finite()) {
                std::borrow::Cow::Borrowed(samples_16k)
            } else {
                std::borrow::Cow::Owned(
                    samples_16k
                        .iter()
                        .map(|&s| if s.is_finite() { s } else { 0.0 })
                        .collect(),
                )
            };

        unsafe {
            (api.accept_waveform)(
                stream_guard.stream,
                16_000,
                input_samples.as_ptr(),
                num_samples,
            );
            (api.decode_stream)(recognizer, stream_guard.stream);
        }

        struct JsonResultGuard<'a> {
            api: &'a SherpaApi,
            ptr: *const c_char,
        }

        impl Drop for JsonResultGuard<'_> {
            fn drop(&mut self) {
                if !self.ptr.is_null() {
                    unsafe {
                        (self.api.destroy_result_json)(self.ptr);
                    }
                    self.ptr = ptr::null();
                }
            }
        }

        let json_guard = JsonResultGuard {
            api,
            ptr: unsafe { (api.get_result_json)(stream_guard.stream) },
        };

        let parsed = if !json_guard.ptr.is_null() {
            let borrowed = unsafe { CStr::from_ptr(json_guard.ptr) }.to_string_lossy();
            parse_sherpa_json_result(&borrowed)?
        } else {
            SherpaJsonResult::default()
        };

        drop(json_guard);
        drop(stream_guard);

        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("识别已取消"));
        }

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

pub fn normalize_cohere_language(language: &str) -> &'static str {
    match language.trim().to_ascii_lowercase().as_str() {
        "ar" => "ar",
        "de" => "de",
        "el" => "el",
        "en" => "en",
        "es" => "es",
        "fr" => "fr",
        "it" => "it",
        "ja" => "ja",
        "ko" => "ko",
        "nl" => "nl",
        "pl" => "pl",
        "pt" => "pt",
        "vi" => "vi",
        "zh" | "yue" => "zh",
        _ => "en",
    }
}

pub struct CohereTranscribeEngine {
    api: SherpaApi,
    recognizer: *const OfflineRecognizer,
}

// SAFETY: Access is serialized behind Mutex<Option<CachedEngine>> in AsrManager.
unsafe impl Send for CohereTranscribeEngine {}

impl Drop for CohereTranscribeEngine {
    fn drop(&mut self) {
        if !self.recognizer.is_null() {
            unsafe { (self.api.destroy_recognizer)(self.recognizer); }
            self.recognizer = ptr::null();
        }
    }
}

impl CohereTranscribeEngine {
    pub fn load(model_dir: &Path, runtime_dir: &Path, language: &str) -> Result<Self> {
        let encoder_path = if model_dir.join("cohere-encoder.int8.onnx").exists() {
            model_dir.join("cohere-encoder.int8.onnx")
        } else if model_dir.join("encoder.int8.onnx").exists() {
            model_dir.join("encoder.int8.onnx")
        } else {
            model_dir.join("encoder.onnx")
        };
        let decoder_path = if model_dir.join("cohere-decoder.int8.onnx").exists() {
            model_dir.join("cohere-decoder.int8.onnx")
        } else if model_dir.join("decoder.int8.onnx").exists() {
            model_dir.join("decoder.int8.onnx")
        } else {
            model_dir.join("decoder.onnx")
        };
        let tokens_path = model_dir.join("tokens.txt");

        for (label, p) in [("encoder", &encoder_path), ("decoder", &decoder_path), ("tokens", &tokens_path)] {
            if !p.exists() {
                return Err(anyhow!("CohereTranscribe 模型目录缺少 {label} 文件: {}", p.display()));
            }
        }

        let api = load_sherpa_api(runtime_dir)?;
        let c_enc = CString::new(encoder_path.to_string_lossy().as_ref())?;
        let c_dec = CString::new(decoder_path.to_string_lossy().as_ref())?;
        let c_tokens = CString::new(tokens_path.to_string_lossy().as_ref())?;
        let c_provider = CString::new("cpu")?;
        let c_decoding = CString::new("greedy_search")?;
        let lang_code = normalize_cohere_language(language);
        let c_lang = CString::new(lang_code)?;

        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() * 3 / 4).clamp(2, 8) as i32)
            .unwrap_or(4);

        let mut cfg: OfflineRecognizerConfig = unsafe { std::mem::zeroed() };
        cfg.feat_config = FeatureConfig { sample_rate: 16_000, feature_dim: 128 };
        cfg.model_config.tokens = c_tokens.as_ptr();
        cfg.model_config.num_threads = threads;
        cfg.model_config.provider = c_provider.as_ptr();
        cfg.model_config.cohere_transcribe = OfflineCohereTranscribeModelConfig {
            encoder: c_enc.as_ptr(),
            decoder: c_dec.as_ptr(),
            language: c_lang.as_ptr(),
            use_punct: 1,
            use_itn: 1,
        };
        cfg.decoding_method = c_decoding.as_ptr();
        cfg.max_active_paths = 4;

        let recognizer = unsafe { (api.create_recognizer)(&cfg) };
        if recognizer.is_null() {
            return Err(anyhow!("初始化 CohereTranscribe 识别器失败，请检查模型文件是否完整 ({})", model_dir.display()));
        }

        tracing::info!("Loaded CohereTranscribe (lang={lang_code}) via sherpa-onnx C API from {}", model_dir.display());
        Ok(Self { api, recognizer })
    }
}

impl AsrEngine for CohereTranscribeEngine {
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
        run_sherpa_chunk(&self.api, self.recognizer, samples_16k, offset_sec, language, cancel)
    }
}

#[cfg(target_os = "windows")]
fn strip_verbatim_prefix(path: PathBuf) -> PathBuf {
    if let Some(s) = path.to_str() {
        if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{unc}"));
        }
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(stripped);
        }
    }
    path
}

#[cfg(not(target_os = "windows"))]
fn strip_verbatim_prefix(path: PathBuf) -> PathBuf {
    path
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

fn map_qwen3_language_cstr(code: &str) -> Option<&'static CStr> {
    match code.trim() {
        "zh" | "ZH" | "Zh" => Some(c"Chinese"),
        "en" | "EN" | "En" => Some(c"English"),
        "ja" | "JA" | "Ja" => Some(c"Japanese"),
        "ko" | "KO" | "Ko" => Some(c"Korean"),
        "yue" | "YUE" | "Yue" => Some(c"Cantonese"),
        "fr" | "FR" | "Fr" => Some(c"French"),
        "de" | "DE" | "De" => Some(c"German"),
        "es" | "ES" | "Es" => Some(c"Spanish"),
        other => match other.to_ascii_lowercase().as_str() {
            "zh" => Some(c"Chinese"),
            "en" => Some(c"English"),
            "ja" => Some(c"Japanese"),
            "ko" => Some(c"Korean"),
            "yue" => Some(c"Cantonese"),
            "fr" => Some(c"French"),
            "de" => Some(c"German"),
            "es" => Some(c"Spanish"),
            _ => None,
        },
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

    #[cfg(target_os = "windows")]
    #[test]
    fn test_strip_verbatim_prefix() {
        assert_eq!(
            strip_verbatim_prefix(PathBuf::from(r"\\?\C:\Users\demo\onnxruntime.dll")),
            PathBuf::from(r"C:\Users\demo\onnxruntime.dll")
        );
        assert_eq!(
            strip_verbatim_prefix(PathBuf::from(r"\\?\UNC\server\share\onnxruntime.dll")),
            PathBuf::from(r"\\server\share\onnxruntime.dll")
        );
        assert_eq!(
            strip_verbatim_prefix(PathBuf::from(r"C:\Users\demo\onnxruntime.dll")),
            PathBuf::from(r"C:\Users\demo\onnxruntime.dll")
        );
    }
}
