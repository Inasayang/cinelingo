pub mod alignment;
pub mod denoise;
pub mod diarization;
pub mod gguf_engine;
pub mod hallucination;
pub mod overlap;
pub mod parakeet_engine;
pub mod post_correct;
pub mod postprocess;
pub mod qwen3_engine;
pub mod sensevoice;
pub mod tinyasr_engine;
pub mod vad;
pub mod vocal_sep;
pub mod whisper_engine;
pub mod whisper_server_engine;

use crate::{
    db::{Database, StoredSegment},
    media::audio_cache::{AudioCacheManager, AudioDecodeDoneEvent},
    models::ModelRegistry,
};
use anyhow::{anyhow, Result};
use ort::environment::Environment;
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering},
        Arc, Condvar, Mutex, OnceLock,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

static ORT_ENV: OnceLock<std::result::Result<Environment, String>> = OnceLock::new();

pub fn get_ort_env() -> Result<&'static Environment> {
    let res = ORT_ENV.get_or_init(|| {
        ort::init()
            .with_name("CineLingo")
            .build()
            .map_err(|e| format!("初始化 ONNX Runtime 环境失败: {e}"))
    });
    res.as_ref().map_err(|msg| anyhow!("{msg}"))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum AsrEngineKind {
    WhisperRs,
    SensevoiceSmall,
    ParakeetTdt,
    Qwen3Asr,
    CohereTranscribe,
    LlamaGguf,
    TinyAsr,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WordTimestamp {
    pub word: String,
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscribeSegmentResult {
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub language: Option<String>,
    pub emotion: Option<String>,
    pub event: Option<String>,
    pub words: Vec<WordTimestamp>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub id: i64,
    pub segment_index: usize,
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub language: Option<String>,
    pub emotion: Option<String>,
    pub event: Option<String>,
    pub words: Vec<WordTimestamp>,
    pub bookmarked: bool,
    pub note: String,
}

fn default_use_gpu() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscribeRequest {
    pub file_path: String,
    pub file_hash: String,
    pub model_id: String,
    pub language: String,
    pub force_retranscribe: bool,
    #[serde(default = "default_use_gpu")]
    pub use_gpu: bool,
    #[serde(default)]
    pub gpu_load_limit_percent: Option<u8>,
    #[serde(default)]
    pub whisper_beam_search: bool,
    #[serde(default)]
    pub hotwords: String,
    #[serde(default)]
    pub denoise_enabled: bool,
    #[serde(default)]
    pub denoise_model_id: String,
    #[serde(default)]
    pub vocal_sep_enabled: bool,
    #[serde(default)]
    pub vocal_sep_model_id: String,
    #[serde(default)]
    pub diarization_enabled: bool,
    #[serde(default)]
    pub diarization_model_id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AsrStatusEvent {
    pub task_id: String,
    pub stage: String,
    pub message: String,
    pub progress: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AsrSegmentEvent {
    pub task_id: String,
    pub segment: TranscriptSegment,
}

#[derive(Debug, Clone, Serialize)]
pub struct AsrDoneEvent {
    pub task_id: String,
    pub total_segments: usize,
    pub elapsed_sec: f64,
    pub from_cache: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AsrErrorEvent {
    pub task_id: String,
    pub message: String,
}

pub trait AsrEngine: Send {
    fn transcribe_chunk(
        &mut self,
        samples_16k: &[f32],
        offset_sec: f64,
        language: &str,
        cancel: &Arc<AtomicBool>,
    ) -> Result<Vec<TranscribeSegmentResult>>;

    fn device_label(&self) -> &str {
        "CPU"
    }

    fn is_using_gpu(&self) -> bool {
        false
    }

    fn configure_whisper(&mut self, _opts: whisper_engine::WhisperDecodeOptions) {}
}

pub fn compute_throttle_sleep(infer_elapsed: Duration, load_limit_percent: u8) -> Duration {
    let p = load_limit_percent.clamp(10, 100);
    if p >= 100 || infer_elapsed.is_zero() {
        return Duration::ZERO;
    }
    let secs = (infer_elapsed.as_secs_f64() * (100 - p) as f64 / p as f64).min(15.0);
    Duration::from_secs_f64(secs)
}

struct PauseState {
    paused: bool,
    waiting: bool,
}

pub struct TaskControl {
    cancel: Arc<AtomicBool>,
    pause_state: Mutex<PauseState>,
    condvar: Condvar,
    last_progress_bits: AtomicU64,
    status_emit_lock: Mutex<()>,
}

impl TaskControl {
    pub fn new() -> Self {
        Self {
            cancel: Arc::new(AtomicBool::new(false)),
            pause_state: Mutex::new(PauseState {
                paused: false,
                waiting: false,
            }),
            condvar: Condvar::new(),
            last_progress_bits: AtomicU64::new(0.0_f64.to_bits()),
            status_emit_lock: Mutex::new(()),
        }
    }

    pub fn cancel_flag(&self) -> &Arc<AtomicBool> {
        &self.cancel
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    pub fn is_paused(&self) -> bool {
        self.pause_state.lock().unwrap().paused
    }

    pub fn set_progress(&self, progress: f64) {
        self.last_progress_bits
            .store(progress.to_bits(), Ordering::Relaxed);
    }

    pub fn progress(&self) -> f64 {
        f64::from_bits(self.last_progress_bits.load(Ordering::Relaxed))
    }

    pub fn request_cancel(&self) {
        let mut state = self.pause_state.lock().unwrap();
        self.cancel.store(true, Ordering::SeqCst);
        state.paused = false;
        self.condvar.notify_all();
    }

    pub fn request_pause(&self) -> bool {
        let mut state = self.pause_state.lock().unwrap();
        if self.is_cancelled() || state.paused {
            return false;
        }
        state.paused = true;
        self.condvar.notify_all();
        true
    }

    pub fn request_resume(&self) -> bool {
        self.request_resume_inner().is_some()
    }

    fn request_resume_inner(&self) -> Option<bool> {
        let mut state = self.pause_state.lock().unwrap();
        if !state.paused {
            return None;
        }
        let was_waiting = state.waiting;
        state.paused = false;
        self.condvar.notify_all();
        Some(was_waiting)
    }

    pub fn notify_throttle_changed(&self) {
        let _guard = self.pause_state.lock().unwrap();
        self.condvar.notify_all();
    }

    fn lock_status_emit(&self) -> std::sync::MutexGuard<'_, ()> {
        self.status_emit_lock.lock().unwrap()
    }

    pub fn wait_if_paused(
        &self,
        mut on_pause_entered: impl FnMut(),
        mut on_resumed: impl FnMut(),
    ) -> Option<Duration> {
        if self.is_cancelled() {
            return None;
        }

        let should_wait = {
            let mut state = self.pause_state.lock().unwrap();
            if !state.paused || self.is_cancelled() {
                false
            } else {
                state.waiting = true;
                true
            }
        };

        if !should_wait {
            return if self.is_cancelled() {
                None
            } else {
                Some(Duration::ZERO)
            };
        }

        let pause_started = Instant::now();
        on_pause_entered();

        {
            let mut state = self.pause_state.lock().unwrap();
            while state.paused && !self.is_cancelled() {
                state = self.condvar.wait(state).unwrap();
            }
            state.waiting = false;
        }

        if self.is_cancelled() {
            return None;
        }

        let paused_duration = pause_started.elapsed();
        on_resumed();
        Some(paused_duration)
    }

    pub fn wait_throttle(&self, infer_elapsed: Duration, load_limit: &Arc<AtomicU8>) -> bool {
        let sleep_start = Instant::now();
        let mut state = self.pause_state.lock().unwrap();
        loop {
            if self.is_cancelled() {
                return false;
            }
            if state.paused {
                return true;
            }
            let limit = load_limit.load(Ordering::Relaxed);
            let target = compute_throttle_sleep(infer_elapsed, limit);
            let elapsed = sleep_start.elapsed();
            if elapsed >= target {
                return true;
            }
            let remaining = target - elapsed;
            let (guard, _) = self.condvar.wait_timeout(state, remaining).unwrap();
            state = guard;
        }
    }
}

impl Default for TaskControl {
    fn default() -> Self {
        Self::new()
    }
}

struct CachedEngine {
    model_id: String,
    model_path: PathBuf,
    use_gpu: bool,
    qwen3_hotwords: Option<String>,
    cohere_language: Option<String>,
    engine: Box<dyn AsrEngine>,
}

/// Normalize user-provided hotwords / proper nouns (split on commas, semicolons, or newlines;
/// strip null bytes; deduplicate preserving order; cap total length for prompt safety).
pub fn normalize_hotwords(raw: &str) -> Option<String> {
    let cleaned = raw.replace('\0', "");
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    let mut total_chars = 0usize;
    const MAX_HOTWORDS_CHARS: usize = 1000;

    for token in cleaned.split(|c| matches!(c, ',' | '，' | ';' | '；' | '\n' | '\r')) {
        let term = token.trim();
        if term.is_empty() || !seen.insert(term.to_string()) {
            continue;
        }
        let add_len = term.chars().count() + if out.is_empty() { 0 } else { 2 };
        if total_chars + add_len > MAX_HOTWORDS_CHARS {
            break;
        }
        total_chars += add_len;
        out.push(term);
    }

    if out.is_empty() {
        None
    } else {
        Some(out.join(", "))
    }
}

struct ActiveTask {
    task_id: String,
    control: Arc<TaskControl>,
}

struct ActiveTaskCleanupGuard {
    active_task: Arc<Mutex<Option<ActiveTask>>>,
    task_id: String,
}

impl Drop for ActiveTaskCleanupGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.active_task.lock() {
            if guard.as_ref().is_some_and(|t| t.task_id == self.task_id) {
                *guard = None;
            }
        }
    }
}

struct CachedVadResult {
    file_hash: String,
    samples_len: usize,
    max_segment_sec_bits: u64,
    silero_path: Option<PathBuf>,
    segments: Arc<Vec<vad::SpeechSegment>>,
}

pub struct AsrManager {
    active_task: Arc<Mutex<Option<ActiveTask>>>,
    cached_engine: Arc<Mutex<Option<CachedEngine>>>,
    cached_vad: Arc<Mutex<Option<CachedVadResult>>>,
    gpu_load_limit: Arc<AtomicU8>,
}

impl Default for AsrManager {
    fn default() -> Self {
        Self::new()
    }
}

impl AsrManager {
    pub fn new() -> Self {
        Self::new_with_gpu_load_limit(100)
    }

    pub fn new_with_gpu_load_limit(limit_percent: u8) -> Self {
        Self {
            active_task: Arc::new(Mutex::new(None)),
            cached_engine: Arc::new(Mutex::new(None)),
            cached_vad: Arc::new(Mutex::new(None)),
            gpu_load_limit: Arc::new(AtomicU8::new(limit_percent.clamp(10, 100))),
        }
    }

    pub fn cancel_current(&self) {
        if let Some(task) = self.active_task.lock().unwrap().as_ref() {
            task.control.request_cancel();
        }
    }

    pub fn has_active_task(&self) -> bool {
        self.active_task.lock().unwrap().is_some()
    }

    /// Drops cached in-memory model engine handles (releasing Windows file locks on
    /// `.bin` / `.onnx` weights) without ever calling `FreeLibrary` on runtime DLLs.
    pub fn evict_cached_engine(&self, model_id: Option<&str>) {
        let mut guard = self.cached_engine.lock().unwrap();
        let should_drop = match (guard.as_ref(), model_id) {
            (Some(_), None) => true,
            (Some(cached), Some(target)) => cached.model_id == target,
            (None, _) => false,
        };
        if should_drop {
            *guard = None;
        }
    }

    pub fn pause_current(&self, app: &AppHandle) -> bool {
        let task = {
            let guard = self.active_task.lock().unwrap();
            guard
                .as_ref()
                .map(|t| (t.task_id.clone(), Arc::clone(&t.control)))
        };

        let Some((task_id, control)) = task else {
            return false;
        };

        let _emit_guard = control.lock_status_emit();
        if !control.request_pause() {
            return false;
        }

        let _ = app.emit(
            "asr:status",
            AsrStatusEvent {
                task_id,
                stage: "pausing".into(),
                message: "正在暂停（等待当前分片完成）...".into(),
                progress: control.progress(),
            },
        );
        true
    }

    pub fn resume_current(&self, app: &AppHandle) -> bool {
        let task = {
            let guard = self.active_task.lock().unwrap();
            guard
                .as_ref()
                .map(|t| (t.task_id.clone(), Arc::clone(&t.control)))
        };

        let Some((task_id, control)) = task else {
            return false;
        };

        let _emit_guard = control.lock_status_emit();
        let Some(was_waiting) = control.request_resume_inner() else {
            return false;
        };

        if !was_waiting {
            let _ = app.emit(
                "asr:status",
                AsrStatusEvent {
                    task_id,
                    stage: "transcribing".into(),
                    message: "已取消暂停，继续识别...".into(),
                    progress: control.progress(),
                },
            );
        }
        true
    }

    pub fn gpu_load_limit_percent(&self) -> u8 {
        self.gpu_load_limit.load(Ordering::Relaxed)
    }

    pub fn set_gpu_load_limit_percent(&self, percent: u8) -> u8 {
        let clamped = percent.clamp(10, 100);
        self.gpu_load_limit.store(clamped, Ordering::SeqCst);
        if let Some(task) = self.active_task.lock().unwrap().as_ref() {
            task.control.notify_throttle_changed();
        }
        clamped
    }

    pub fn start_transcription(
        &self,
        app: AppHandle,
        db: Arc<Database>,
        registry: Arc<ModelRegistry>,
        audio_cache: Arc<AudioCacheManager>,
        req: TranscribeRequest,
    ) -> Result<String> {
        // Cancel any previously running task cleanly
        self.cancel_current();

        if let Some(limit) = req.gpu_load_limit_percent {
            self.set_gpu_load_limit_percent(limit);
        }

        let task_id = Uuid::new_v4().to_string();
        let control = Arc::new(TaskControl::new());
        *self.active_task.lock().unwrap() = Some(ActiveTask {
            task_id: task_id.clone(),
            control: Arc::clone(&control),
        });

        let active_task = Arc::clone(&self.active_task);
        let cached_engine = Arc::clone(&self.cached_engine);
        let cached_vad = Arc::clone(&self.cached_vad);
        let gpu_load_limit = Arc::clone(&self.gpu_load_limit);
        let task_id_clone = task_id.clone();

        tauri::async_runtime::spawn_blocking(move || {
            let _cleanup = ActiveTaskCleanupGuard {
                active_task,
                task_id: task_id_clone.clone(),
            };
            let started_at = Instant::now();
            if let Err(err) = run_pipeline(
                &app,
                &db,
                &registry,
                &audio_cache,
                &cached_engine,
                &cached_vad,
                &gpu_load_limit,
                &task_id_clone,
                &req,
                &control,
                started_at,
            ) {
                if control.is_cancelled() {
                    let _ = app.emit(
                        "asr:status",
                        AsrStatusEvent {
                            task_id: task_id_clone,
                            stage: "cancelled".into(),
                            message: "已取消识别任务".into(),
                            progress: 0.0,
                        },
                    );
                } else {
                    tracing::error!("ASR pipeline failed: {err:#}");
                    let _ = app.emit(
                        "asr:error",
                        AsrErrorEvent {
                            task_id: task_id_clone,
                            message: err.to_string(),
                        },
                    );
                }
            }
        });

        Ok(task_id)
    }
}

#[allow(clippy::too_many_arguments)]
fn run_pipeline(
    app: &AppHandle,
    db: &Arc<Database>,
    registry: &Arc<ModelRegistry>,
    audio_cache: &Arc<AudioCacheManager>,
    cached_engine: &Arc<Mutex<Option<CachedEngine>>>,
    cached_vad: &Arc<Mutex<Option<CachedVadResult>>>,
    gpu_load_limit: &Arc<AtomicU8>,
    task_id: &str,
    req: &TranscribeRequest,
    control: &Arc<TaskControl>,
    started_at: Instant,
) -> Result<()> {
    let mut total_paused = Duration::ZERO;

    // 1. Check SQLite cache unless user explicitly forced re-transcribe
    if !req.force_retranscribe {
        if let Some(cached_segments) =
            db.load_transcript(&req.file_hash, &req.model_id, &req.language)?
        {
            if !cached_segments.is_empty() {
                for seg in &cached_segments {
                    let _ = app.emit(
                        "asr:segment",
                        AsrSegmentEvent {
                            task_id: task_id.to_string(),
                            segment: seg.clone(),
                        },
                    );
                }
                let _ = app.emit(
                    "asr:done",
                    AsrDoneEvent {
                        task_id: task_id.to_string(),
                        total_segments: cached_segments.len(),
                        elapsed_sec: started_at.elapsed().as_secs_f64(),
                        from_cache: true,
                    },
                );
                return Ok(());
            }
        }
    }

    // 2. Verify model availability
    let model_info = registry
        .get_model(&req.model_id)
        .ok_or_else(|| anyhow!("未知的模型 ID: {}", req.model_id))?;
    let model_path = registry.resolve_model_entry_path(&req.model_id)?;
    if !model_path.exists() {
        return Err(anyhow!(
            "模型「{}」尚未下载或本地路径无效，请先在右上角「模型管理」中下载或导入模型。",
            model_info.name
        ));
    }

    // 3. Load cached decoded audio, or decode & save in parallel with streaming Silero VAD
    let silero_path = registry.resolve_silero_vad_path();
    let mut vad_config = vad::VadConfig::default();
    if req.use_gpu && gpu_load_limit.load(Ordering::Relaxed).clamp(10, 100) < 100 {
        vad_config.max_segment_sec = 10.0;
    }

    let has_audio_cache = audio_cache.get_valid_cache(&req.file_hash, db)?.is_some();
    let mut pipelined_vad_tx: Option<std::sync::mpsc::SyncSender<Vec<f32>>> = None;
    let mut pipelined_vad_handle: Option<std::thread::JoinHandle<Result<vad::StreamingVad>>> =
        None;

    if has_audio_cache {
        emit_status(
            app,
            task_id,
            control,
            "loading_audio",
            "已命中已解码音频缓存，跳过解码直接进入识别...",
            0.15,
        );
    } else {
        emit_status(
            app,
            task_id,
            control,
            "decoding",
            "未找到音频缓存，正在并行解码音频与语音端点检测...",
            0.05,
        );
        // Spawn a producer-consumer Silero VAD worker that processes 16kHz chunks
        // concurrently while the decoder reads the video and writes the WAV cache.
        let (tx, rx) = std::sync::mpsc::sync_channel::<Vec<f32>>(16);
        let vad_model_for_thread = silero_path.clone();
        let cancel_for_vad = Arc::clone(control.cancel_flag());
        pipelined_vad_tx = Some(tx);
        pipelined_vad_handle = Some(std::thread::spawn(move || {
            let mut streaming_vad = vad::StreamingVad::new(vad_model_for_thread.as_deref());
            while let Ok(chunk) = rx.recv() {
                if cancel_for_vad.load(Ordering::Relaxed) {
                    return Err(anyhow!("识别已取消"));
                }
                streaming_vad.feed(&chunk, &cancel_for_vad)?;
            }
            Ok(streaming_vad)
        }));
    }

    let decode_res = audio_cache.decode_and_save_streaming_sync(
        db,
        Path::new(&req.file_path),
        &req.file_hash,
        false,
        control.cancel_flag(),
        &mut |cur, total| {
            let ratio = total
                .map(|t| (cur / t.max(0.1)).clamp(0.0, 1.0))
                .unwrap_or(0.5);
            let progress = 0.05 + ratio * 0.15;
            let _g = control.lock_status_emit();
            if control.is_paused() {
                control.set_progress(progress);
            } else if !control.is_cancelled() {
                emit_status(
                    app,
                    task_id,
                    control,
                    "decoding",
                    &format!("正在解码音频 ({:.0}s)...", cur),
                    progress,
                );
            }
        },
        &mut |chunk_16k| {
            if let Some(ref tx) = pipelined_vad_tx {
                // If receiver exited early (e.g. cancelled), ignore send error so decode exits cleanly
                let _ = tx.send(chunk_16k.to_vec());
            }
            Ok(())
        },
    );

    // Close channel so the pipelined VAD worker finishes processing all queued chunks
    drop(pipelined_vad_tx);

    let (samples_16k, audio_info, audio_from_cache) = match decode_res {
        Ok(res) => res,
        Err(err) => {
            if let Some(handle) = pipelined_vad_handle.take() {
                let _ = handle.join();
            }
            return Err(err);
        }
    };

    if !audio_from_cache {
        let _ = app.emit(
            "audio:decode-done",
            AudioDecodeDoneEvent {
                task_id: task_id.to_string(),
                file_hash: req.file_hash.clone(),
                info: audio_info.clone(),
                from_cache: false,
            },
        );
    }

    if control.is_cancelled() {
        if let Some(handle) = pipelined_vad_handle.take() {
            let _ = handle.join();
        }
        return Err(anyhow!("识别已取消"));
    }

    // Check pause before VAD finalization
    let Some(paused_dur) = control.wait_if_paused(
        || {
            let _g = control.lock_status_emit();
            if !control.is_cancelled() {
                emit_status(
                    app,
                    task_id,
                    control,
                    "paused",
                    "已暂停（等待继续语音端点检测）",
                    control.progress(),
                );
            }
        },
        || {
            let _g = control.lock_status_emit();
            if !control.is_cancelled() {
                emit_status(
                    app,
                    task_id,
                    control,
                    "vad",
                    "已恢复，正在执行语音端点检测与断句 (VAD)...",
                    control.progress(),
                );
            }
        },
    ) else {
        if let Some(handle) = pipelined_vad_handle.take() {
            let _ = handle.join();
        }
        return Err(anyhow!("识别已取消"));
    };
    total_paused += paused_dur;

    // 4. VAD segmentation (reuse cached segments, finalize pipelined VAD, or run batch VAD)
    let max_seg_bits = vad_config.max_segment_sec.to_bits();
    let cached_segments = if audio_from_cache {
        cached_vad.lock().unwrap().as_ref().and_then(|entry| {
            if entry.file_hash == req.file_hash
                && entry.samples_len == samples_16k.len()
                && entry.max_segment_sec_bits == max_seg_bits
                && entry.silero_path == silero_path
            {
                Some(Arc::clone(&entry.segments))
            } else {
                None
            }
        })
    } else {
        None
    };

    let speech_chunks = if let Some(chunks) = cached_segments {
        emit_status(
            app,
            task_id,
            control,
            "vad",
            "已命中语音端点检测缓存，直接进入模型加载...",
            0.26,
        );
        chunks
    } else if !audio_from_cache && pipelined_vad_handle.is_some() {
        emit_status(
            app,
            task_id,
            control,
            "vad",
            "正在完成并行语音端点检测与断句 (VAD)...",
            0.24,
        );
        let handle = pipelined_vad_handle.take().unwrap();
        let streaming_vad = handle
            .join()
            .map_err(|_| anyhow!("并行 VAD 工作线程异常退出"))??;
        let chunks = Arc::new(streaming_vad.finish(
            &samples_16k,
            &vad_config,
            control.cancel_flag(),
        )?);
        *cached_vad.lock().unwrap() = Some(CachedVadResult {
            file_hash: req.file_hash.clone(),
            samples_len: samples_16k.len(),
            max_segment_sec_bits: max_seg_bits,
            silero_path: silero_path.clone(),
            segments: Arc::clone(&chunks),
        });
        chunks
    } else {
        if let Some(handle) = pipelined_vad_handle.take() {
            let _ = handle.join();
        }
        emit_status(
            app,
            task_id,
            control,
            "vad",
            "正在执行语音端点检测与断句 (VAD)...",
            0.22,
        );
        let chunks = Arc::new(vad::detect_speech_segments(
            &samples_16k,
            silero_path.as_deref(),
            &vad_config,
            control.cancel_flag(),
        )?);
        *cached_vad.lock().unwrap() = Some(CachedVadResult {
            file_hash: req.file_hash.clone(),
            samples_len: samples_16k.len(),
            max_segment_sec_bits: max_seg_bits,
            silero_path: silero_path.clone(),
            segments: Arc::clone(&chunks),
        });
        chunks
    };

    if speech_chunks.is_empty() {
        let _ = app.emit(
            "asr:done",
            AsrDoneEvent {
                task_id: task_id.to_string(),
                total_segments: 0,
                elapsed_sec: started_at
                    .elapsed()
                    .saturating_sub(total_paused)
                    .as_secs_f64(),
                from_cache: false,
            },
        );
        return Ok(());
    }

    // Check pause before loading model
    let Some(paused_dur) = control.wait_if_paused(
        || {
            let _g = control.lock_status_emit();
            if !control.is_cancelled() {
                emit_status(
                    app,
                    task_id,
                    control,
                    "paused",
                    "已暂停（等待继续加载模型）",
                    control.progress(),
                );
            }
        },
        || {
            let _g = control.lock_status_emit();
            if !control.is_cancelled() {
                emit_status(
                    app,
                    task_id,
                    control,
                    "loading_model",
                    &format!(
                        "已恢复，正在加载模型 {} ({})...",
                        model_info.name,
                        if req.use_gpu { "GPU 优先" } else { "CPU" }
                    ),
                    control.progress(),
                );
            }
        },
    ) else {
        return Err(anyhow!("识别已取消"));
    };
    total_paused += paused_dur;

    // 5. Load or reuse ASR engine
    emit_status(
        app,
        task_id,
        control,
        "loading_model",
        &format!(
            "正在加载模型 {} ({})...",
            model_info.name,
            if req.use_gpu { "GPU 优先" } else { "CPU" }
        ),
        0.28,
    );

    let normalized_hotwords = normalize_hotwords(&req.hotwords);
    let desired_qwen3_hotwords = if model_info.engine == AsrEngineKind::Qwen3Asr {
        normalized_hotwords.clone()
    } else {
        None
    };

    let desired_cohere_language = if model_info.engine == AsrEngineKind::CohereTranscribe {
        Some(qwen3_engine::normalize_cohere_language(&req.language).to_string())
    } else {
        None
    };

    let mut engine_guard = cached_engine.lock().unwrap();
    let needs_reload = match engine_guard.as_ref() {
        Some(cached) => {
            cached.model_id != req.model_id
                || cached.model_path != model_path
                || cached.use_gpu != req.use_gpu
                || cached.qwen3_hotwords != desired_qwen3_hotwords
                || cached.cohere_language != desired_cohere_language
        }
        None => true,
    };

    if needs_reload {
        // Drop old engine first to free memory/VRAM before loading the new one
        *engine_guard = None;
        let loaded: Box<dyn AsrEngine> = match model_info.engine {
            AsrEngineKind::SensevoiceSmall => {
                Box::new(sensevoice::SenseVoiceEngine::load(&model_path, req.use_gpu)?)
            }
            AsrEngineKind::ParakeetTdt => {
                Box::new(parakeet_engine::ParakeetTdtEngine::load(&model_path, req.use_gpu)?)
            }
            AsrEngineKind::Qwen3Asr => Box::new(qwen3_engine::Qwen3AsrEngine::load(
                &model_path,
                registry.sherpa_runtime_dir(),
                desired_qwen3_hotwords.as_deref(),
            )?),
            AsrEngineKind::CohereTranscribe => Box::new(qwen3_engine::CohereTranscribeEngine::load(
                &model_path,
                registry.sherpa_runtime_dir(),
                desired_cohere_language.as_deref().unwrap_or("en"),
            )?),
            AsrEngineKind::LlamaGguf => {
                let llama_dir = registry.sherpa_runtime_dir().parent().unwrap_or(registry.sherpa_runtime_dir()).join("llama-runtime");
                Box::new(gguf_engine::LlamaGgufEngine::load(&model_path, req.use_gpu, &llama_dir)?)
            }
            AsrEngineKind::TinyAsr => Box::new(tinyasr_engine::TinyAsrEngine::load(
                &model_path,
                silero_path.as_deref(),
            )?),
            AsrEngineKind::WhisperRs => {
                if cfg!(feature = "whisper") {
                    Box::new(whisper_engine::WhisperEngine::load(&model_path, req.use_gpu)?)
                } else {
                    let wdir = registry.sherpa_runtime_dir().parent().unwrap_or(registry.sherpa_runtime_dir()).join("whisper-runtime");
                    let init_opts = whisper_engine::WhisperDecodeOptions {
                        use_beam_search: req.whisper_beam_search,
                        beam_size: 5,
                        temperature_fallback: true,
                        initial_prompt: normalized_hotwords.clone(),
                    };
                    Box::new(whisper_server_engine::WhisperServerEngine::load(&model_path, req.use_gpu, &wdir, init_opts)?)
                }
            }
        };
        *engine_guard = Some(CachedEngine {
            model_id: req.model_id.clone(),
            model_path: model_path.clone(),
            use_gpu: req.use_gpu,
            qwen3_hotwords: desired_qwen3_hotwords,
            cohere_language: desired_cohere_language,
            engine: loaded,
        });
    }

    let engine = &mut engine_guard.as_mut().unwrap().engine;
    if model_info.engine == AsrEngineKind::WhisperRs {
        engine.configure_whisper(whisper_engine::WhisperDecodeOptions {
            use_beam_search: req.whisper_beam_search,
            beam_size: 5,
            temperature_fallback: true,
            initial_prompt: normalized_hotwords,
        });
    }
    let effective_language = if req.language.eq_ignore_ascii_case("auto") {
        model_info
            .default_language_hint
            .as_deref()
            .unwrap_or(&req.language)
    } else {
        req.language.as_str()
    };

    let vocal_sep_model_path: Option<PathBuf> = if req.vocal_sep_enabled {
        let model_id = if req.vocal_sep_model_id.trim().is_empty() {
            "uvr-mdx-voc-ft"
        } else {
            req.vocal_sep_model_id.trim()
        };
        match registry.resolve_model_entry_path(model_id) {
            Ok(p) if p.is_file() => Some(p),
            _ => {
                tracing::warn!(
                    "Requested vocal separation model '{model_id}' is not downloaded; proceeding without vocal separation"
                );
                None
            }
        }
    } else {
        None
    };

    let denoise_model_path: Option<PathBuf> = if req.denoise_enabled {
        let model_id = if req.denoise_model_id.trim().is_empty() {
            "gtcrn-simple"
        } else {
            req.denoise_model_id.trim()
        };
        match registry.resolve_model_entry_path(model_id) {
            Ok(p) if p.is_file() => Some(p),
            _ => {
                tracing::warn!(
                    "Requested denoise model '{model_id}' is not downloaded; proceeding without neural denoising"
                );
                None
            }
        }
    } else {
        None
    };

    let diarization_model_path: Option<PathBuf> = if req.diarization_enabled {
        let model_id = if req.diarization_model_id.trim().is_empty() {
            "campplus-zh-en"
        } else {
            req.diarization_model_id.trim()
        };
        match registry.resolve_model_entry_path(model_id) {
            Ok(p) if p.is_file() => Some(p),
            _ => {
                tracing::warn!(
                    "Requested diarization model '{model_id}' is not downloaded; proceeding without speaker diarization"
                );
                None
            }
        }
    } else {
        None
    };
    let mut speaker_clusterer = diarization::OnlineSpeakerClusterer::default();

    // 6. Stream transcription segment by segment
    let total_chunks = speech_chunks.len();
    let mut stored_segments: Vec<StoredSegment> = Vec::new();
    let mut next_index = 0usize;
    let mut hallucination_filter = hallucination::HallucinationFilter::new();
    let mut prev_chunk_end_sample: Option<usize> = None;
    let mut prev_emitted_seg: Option<TranscribeSegmentResult> = None;

    for (chunk_idx, chunk) in speech_chunks.iter().enumerate() {
        let device_label = engine.device_label().to_string();
        let Some(paused_dur) = control.wait_if_paused(
            || {
                let _g = control.lock_status_emit();
                if !control.is_cancelled() {
                    let p = control.progress();
                    emit_status(
                        app,
                        task_id,
                        control,
                        "paused",
                        &format!(
                            "已暂停 [{}] ({}/{}) · {:.0}%",
                            device_label,
                            chunk_idx,
                            total_chunks,
                            p * 100.0
                        ),
                        p,
                    );
                }
            },
            || {
                let _g = control.lock_status_emit();
                if !control.is_cancelled() {
                    let p = control.progress();
                    emit_status(
                        app,
                        task_id,
                        control,
                        "transcribing",
                        &format!(
                            "已恢复识别 [{}] ({}/{}) · {:.0}%",
                            device_label,
                            chunk_idx,
                            total_chunks,
                            p * 100.0
                        ),
                        p,
                    );
                }
            },
        ) else {
            return Err(anyhow!("识别已取消"));
        };
        total_paused += paused_dur;

        if control.is_cancelled() {
            return Err(anyhow!("识别已取消"));
        }

        let raw_audio_slice = &samples_16k[chunk.start_sample..chunk.end_sample];
        let separated_buf;
        let post_sep_slice: &[f32] = if let Some(ref sep_p) = vocal_sep_model_path {
            match vocal_sep::separate_vocals_16k(sep_p, raw_audio_slice, req.use_gpu) {
                Ok(vocals) => {
                    separated_buf = vocals;
                    &separated_buf
                }
                Err(err) => {
                    tracing::warn!(
                        "Vocal separation failed on chunk {chunk_idx} ({err}), using raw audio"
                    );
                    raw_audio_slice
                }
            }
        } else {
            raw_audio_slice
        };
        let denoised_buf;
        let audio_slice: &[f32] = if let Some(ref model_p) = denoise_model_path {
            match denoise::enhance_speech_16k(model_p, post_sep_slice) {
                Ok(enhanced) => {
                    denoised_buf = enhanced;
                    &denoised_buf
                }
                Err(err) => {
                    tracing::warn!("GTCRN denoise failed on chunk {chunk_idx} ({err}), using previous stage audio");
                    post_sep_slice
                }
            }
        } else {
            post_sep_slice
        };
        let chunk_rms = hallucination::compute_rms(audio_slice);
        let chunk_speaker_label: Option<String> = if let Some(ref spk_p) = diarization_model_path {
            match diarization::extract_speaker_embedding(spk_p, audio_slice) {
                Ok(emb) => Some(speaker_clusterer.assign(&emb)),
                Err(_) => speaker_clusterer.last_label(),
            }
        } else {
            None
        };
        let chunk_start = Instant::now();
        let segs = engine.transcribe_chunk(
            audio_slice,
            chunk.start_sec(),
            effective_language,
            control.cancel_flag(),
        )?;
        let infer_elapsed = chunk_start.elapsed();

        let is_overlapping_chunk = prev_chunk_end_sample
            .is_some_and(|prev_end| chunk.start_sample < prev_end);
        for seg in segs {
            let Some(seg) = hallucination_filter.filter_segment(seg, chunk_rms) else {
                continue;
            };
            let seg = if is_overlapping_chunk {
                if let Some(ref prev_seg) = prev_emitted_seg {
                    let Some(trimmed) = overlap::trim_overlap_against_prev(prev_seg, seg) else {
                        continue;
                    };
                    trimmed
                } else {
                    seg
                }
            } else {
                seg
            };
            let seg = postprocess::postprocess_segment(seg);
            let mut seg = alignment::refine_segment_alignment(seg, audio_slice, chunk.start_sec());
            if let Some(ref spk) = chunk_speaker_label {
                seg.text = format!("[{spk}] {}", seg.text);
            }
            prev_emitted_seg = Some(seg.clone());
            let segment_index = next_index;
            next_index += 1;

            let stored = StoredSegment {
                segment_index,
                start: seg.start,
                end: seg.end,
                text: seg.text.clone(),
                language: seg.language.clone(),
                emotion: seg.emotion.clone(),
                event: seg.event.clone(),
                words: seg.words.clone(),
            };
            stored_segments.push(stored);

            let _ = app.emit(
                "asr:segment",
                AsrSegmentEvent {
                    task_id: task_id.to_string(),
                    segment: TranscriptSegment {
                        id: -(segment_index as i64 + 1),
                        segment_index,
                        start: seg.start,
                        end: seg.end,
                        text: seg.text,
                        language: seg.language,
                        emotion: seg.emotion,
                        event: seg.event,
                        words: seg.words,
                        bookmarked: false,
                        note: String::new(),
                    },
                },
            );
        }
        prev_chunk_end_sample = Some(chunk.end_sample);

        let progress = 0.30 + ((chunk_idx + 1) as f64 / total_chunks as f64) * 0.68;
        let limit = gpu_load_limit.load(Ordering::Relaxed).clamp(10, 100);
        let status_msg = if engine.is_using_gpu() && limit < 100 {
            format!(
                "正在识别 [{} · 限流 {}%] ({}/{}) · {:.0}%",
                engine.device_label(),
                limit,
                chunk_idx + 1,
                total_chunks,
                progress * 100.0
            )
        } else {
            format!(
                "正在识别 [{}] ({}/{}) · {:.0}%",
                engine.device_label(),
                chunk_idx + 1,
                total_chunks,
                progress * 100.0
            )
        };
        {
            let _g = control.lock_status_emit();
            if control.is_paused() {
                control.set_progress(progress);
            } else if !control.is_cancelled() {
                emit_status(app, task_id, control, "transcribing", &status_msg, progress);
            }
        }

        if chunk_idx + 1 < total_chunks
            && engine.is_using_gpu()
            && !control.wait_throttle(infer_elapsed, gpu_load_limit)
        {
            return Err(anyhow!("识别已取消"));
        }
    }

    // 7. Save full transcript into SQLite cache
    db.save_transcript(
        &req.file_hash,
        &req.file_path,
        audio_info.duration_sec,
        &req.model_id,
        &req.language,
        &stored_segments,
    )?;

    emit_status(app, task_id, control, "done", "识别完成", 1.0);
    let _ = app.emit(
        "asr:done",
        AsrDoneEvent {
            task_id: task_id.to_string(),
            total_segments: stored_segments.len(),
            elapsed_sec: started_at
                .elapsed()
                .saturating_sub(total_paused)
                .as_secs_f64(),
            from_cache: false,
        },
    );

    Ok(())
}

fn emit_status(
    app: &AppHandle,
    task_id: &str,
    control: &TaskControl,
    stage: &str,
    message: &str,
    progress: f64,
) {
    control.set_progress(progress);
    let _ = app.emit(
        "asr:status",
        AsrStatusEvent {
            task_id: task_id.to_string(),
            stage: stage.to_string(),
            message: message.to_string(),
            progress,
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn test_compute_throttle_sleep() {
        let eps = 1e-6;

        // 100% and >100% -> zero sleep
        assert_eq!(
            compute_throttle_sleep(Duration::from_secs(2), 100),
            Duration::ZERO
        );
        assert_eq!(
            compute_throttle_sleep(Duration::from_secs(2), 150),
            Duration::ZERO
        );

        // Zero duration -> zero sleep
        assert_eq!(compute_throttle_sleep(Duration::ZERO, 50), Duration::ZERO);

        // 75%: 3s * 25 / 75 = 1.0s
        let d75 = compute_throttle_sleep(Duration::from_secs(3), 75);
        assert!((d75.as_secs_f64() - 1.0).abs() < eps);

        // 50%: 2s * 50 / 50 = 2.0s
        let d50 = compute_throttle_sleep(Duration::from_secs(2), 50);
        assert!((d50.as_secs_f64() - 2.0).abs() < eps);

        // 25%: 1s * 75 / 25 = 3.0s
        let d25 = compute_throttle_sleep(Duration::from_secs(1), 25);
        assert!((d25.as_secs_f64() - 3.0).abs() < eps);

        // Clamped <10%: 0% and 5% both clamp to 10% -> 1s * 90 / 10 = 9.0s
        let d0 = compute_throttle_sleep(Duration::from_secs(1), 0);
        let d5 = compute_throttle_sleep(Duration::from_secs(1), 5);
        assert!((d0.as_secs_f64() - 9.0).abs() < eps);
        assert!((d5.as_secs_f64() - 9.0).abs() < eps);

        // Capped at 15.0s
        let d_cap_10 = compute_throttle_sleep(Duration::from_secs(10), 10);
        let d_cap_25 = compute_throttle_sleep(Duration::from_secs(10), 25);
        assert!((d_cap_10.as_secs_f64() - 15.0).abs() < eps);
        assert!((d_cap_25.as_secs_f64() - 15.0).abs() < eps);
    }

    #[test]
    fn test_task_control_pause_and_resume() {
        let control = Arc::new(TaskControl::new());
        assert!(!control.is_paused());
        assert!(control.request_pause());
        assert!(!control.request_pause()); // already paused
        assert!(control.is_paused());

        let (entered_tx, entered_rx) = mpsc::channel();
        let (resumed_tx, resumed_rx) = mpsc::channel();

        let worker_control = Arc::clone(&control);
        let handle = std::thread::spawn(move || {
            worker_control.wait_if_paused(
                || {
                    let _ = entered_tx.send(());
                },
                || {
                    let _ = resumed_tx.send(());
                },
            )
        });

        entered_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("worker should enter paused state");

        // Verify worker remains blocked while paused
        assert!(
            resumed_rx
                .recv_timeout(Duration::from_millis(80))
                .is_err(),
            "worker must stay blocked while paused"
        );

        assert!(control.request_resume());
        assert!(!control.request_resume()); // already resumed
        assert!(!control.is_paused());

        resumed_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("worker should resume after request_resume");

        let paused_dur = handle
            .join()
            .expect("worker thread should not panic")
            .expect("wait_if_paused should return Some(duration) on resume");
        assert!(paused_dur >= Duration::from_millis(50));
    }

    #[test]
    fn test_task_control_pause_then_cancel() {
        let control = Arc::new(TaskControl::new());
        assert!(control.request_pause());

        let (entered_tx, entered_rx) = mpsc::channel();
        let resumed_called = Arc::new(AtomicBool::new(false));

        let worker_control = Arc::clone(&control);
        let worker_resumed = Arc::clone(&resumed_called);
        let handle = std::thread::spawn(move || {
            worker_control.wait_if_paused(
                || {
                    let _ = entered_tx.send(());
                },
                || {
                    worker_resumed.store(true, Ordering::SeqCst);
                },
            )
        });

        entered_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("worker should enter paused state");

        control.request_cancel();

        let result = handle.join().expect("worker thread should not panic");
        assert!(result.is_none(), "cancelled wait_if_paused should return None");
        assert!(control.is_cancelled());
        assert!(!control.is_paused());
        assert!(!resumed_called.load(Ordering::SeqCst));
        assert!(!control.request_pause());
    }

    #[test]
    fn test_task_control_wait_throttle_dynamic_wakeup() {
        let control = Arc::new(TaskControl::new());
        let limit = Arc::new(AtomicU8::new(25));

        // At 25% with 2s inference, full throttle sleep would be 6s.
        // Raising limit to 100% after 80ms should wake wait_throttle immediately.
        let notifier_control = Arc::clone(&control);
        let notifier_limit = Arc::clone(&limit);
        let notifier = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            notifier_limit.store(100, Ordering::SeqCst);
            notifier_control.notify_throttle_changed();
        });

        let start = Instant::now();
        let keep_going = control.wait_throttle(Duration::from_secs(2), &limit);
        let elapsed = start.elapsed();

        notifier.join().expect("notifier thread should not panic");
        assert!(keep_going);
        assert!(
            elapsed < Duration::from_secs(1),
            "expected dynamic wake-up well before 6s sleep, got {:?}",
            elapsed
        );

        // Also verify cancel wakes wait_throttle immediately and returns false.
        limit.store(25, Ordering::SeqCst);
        let cancel_control = Arc::clone(&control);
        let canceller = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(50));
            cancel_control.request_cancel();
        });

        let cancel_start = Instant::now();
        let after_cancel = control.wait_throttle(Duration::from_secs(2), &limit);
        let cancel_elapsed = cancel_start.elapsed();

        canceller.join().expect("canceller thread should not panic");
        assert!(!after_cancel);
        assert!(
            cancel_elapsed < Duration::from_secs(1),
            "expected cancel wake-up well before 6s sleep, got {:?}",
            cancel_elapsed
        );
    }

    #[test]
    fn test_normalize_hotwords() {
        assert_eq!(normalize_hotwords(""), None);
        assert_eq!(normalize_hotwords("  , ， ; \n \0  "), None);
        assert_eq!(
            normalize_hotwords("CineLingo，Whisper; Qwen3\nCineLingo,  Rust\0"),
            Some("CineLingo, Whisper, Qwen3, Rust".to_string())
        );
    }
}
