pub mod parakeet_engine;
pub mod qwen3_engine;
pub mod sensevoice;
pub mod vad;
pub mod whisper_engine;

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
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::Instant,
};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

static ORT_ENV: OnceLock<Environment> = OnceLock::new();

pub fn get_ort_env() -> Result<&'static Environment> {
    if let Some(env) = ORT_ENV.get() {
        return Ok(env);
    }
    let env = ort::init()
        .with_name("CineLingo")
        .build()
        .map_err(|e| anyhow!("初始化 ONNX Runtime 环境失败: {e}"))?;
    let _ = ORT_ENV.set(env);
    Ok(ORT_ENV.get().expect("ORT_ENV initialized"))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum AsrEngineKind {
    WhisperRs,
    SensevoiceSmall,
    ParakeetTdt,
    Qwen3Asr,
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
}

struct CachedEngine {
    model_id: String,
    model_path: PathBuf,
    use_gpu: bool,
    engine: Box<dyn AsrEngine>,
}

pub struct AsrManager {
    active_cancel: Mutex<Option<Arc<AtomicBool>>>,
    active_task_id: Mutex<Option<String>>,
    cached_engine: Arc<Mutex<Option<CachedEngine>>>,
}

impl AsrManager {
    pub fn new() -> Self {
        Self {
            active_cancel: Mutex::new(None),
            active_task_id: Mutex::new(None),
            cached_engine: Arc::new(Mutex::new(None)),
        }
    }

    pub fn cancel_current(&self) {
        if let Some(flag) = self.active_cancel.lock().unwrap().as_ref() {
            flag.store(true, Ordering::Relaxed);
        }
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

        let task_id = Uuid::new_v4().to_string();
        let cancel = Arc::new(AtomicBool::new(false));
        *self.active_cancel.lock().unwrap() = Some(Arc::clone(&cancel));
        *self.active_task_id.lock().unwrap() = Some(task_id.clone());

        let cached_engine = Arc::clone(&self.cached_engine);
        let task_id_clone = task_id.clone();

        tauri::async_runtime::spawn_blocking(move || {
            let started_at = Instant::now();
            if let Err(err) = run_pipeline(
                &app,
                &db,
                &registry,
                &audio_cache,
                &cached_engine,
                &task_id_clone,
                &req,
                &cancel,
                started_at,
            ) {
                if cancel.load(Ordering::Relaxed) {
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
    task_id: &str,
    req: &TranscribeRequest,
    cancel: &Arc<AtomicBool>,
    started_at: Instant,
) -> Result<()> {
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

    // 3. Load cached decoded audio, or decode & immediately save to cache if missing
    if audio_cache.get_valid_cache(&req.file_hash, db)?.is_some() {
        emit_status(
            app,
            task_id,
            "loading_audio",
            "已命中已解码音频缓存，跳过解码直接进入识别...",
            0.15,
        );
    } else {
        emit_status(
            app,
            task_id,
            "decoding",
            "未找到音频缓存，正在解码并保存到本地缓存...",
            0.05,
        );
    }

    let (samples_16k, audio_info, audio_from_cache) = audio_cache.decode_and_save_sync(
        db,
        Path::new(&req.file_path),
        &req.file_hash,
        false,
        cancel,
        &mut |cur, total| {
            let ratio = total
                .map(|t| (cur / t.max(0.1)).clamp(0.0, 1.0))
                .unwrap_or(0.5);
            emit_status(
                app,
                task_id,
                "decoding",
                &format!("正在解码音频 ({:.0}s)...", cur),
                0.05 + ratio * 0.15,
            );
        },
    )?;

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

    if cancel.load(Ordering::Relaxed) {
        return Err(anyhow!("识别已取消"));
    }

    // 4. VAD segmentation (Silero VAD ONNX if installed, else adaptive energy VAD)
    emit_status(app, task_id, "vad", "正在执行语音端点检测与断句 (VAD)...", 0.22);
    let silero_path = registry.resolve_silero_vad_path();
    let speech_chunks = vad::detect_speech_segments(
        &samples_16k,
        silero_path.as_deref(),
        &vad::VadConfig::default(),
    )?;

    if speech_chunks.is_empty() {
        let _ = app.emit(
            "asr:done",
            AsrDoneEvent {
                task_id: task_id.to_string(),
                total_segments: 0,
                elapsed_sec: started_at.elapsed().as_secs_f64(),
                from_cache: false,
            },
        );
        return Ok(());
    }

    // 5. Load or reuse ASR engine
    emit_status(
        app,
        task_id,
        "loading_model",
        &format!(
            "正在加载模型 {} ({})...",
            model_info.name,
            if req.use_gpu { "GPU 优先" } else { "CPU" }
        ),
        0.28,
    );

    let mut engine_guard = cached_engine.lock().unwrap();
    let needs_reload = match engine_guard.as_ref() {
        Some(cached) => {
            cached.model_id != req.model_id
                || cached.model_path != model_path
                || cached.use_gpu != req.use_gpu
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
            )?),
            AsrEngineKind::WhisperRs => {
                Box::new(whisper_engine::WhisperEngine::load(&model_path, req.use_gpu)?)
            }
        };
        *engine_guard = Some(CachedEngine {
            model_id: req.model_id.clone(),
            model_path: model_path.clone(),
            use_gpu: req.use_gpu,
            engine: loaded,
        });
    }

    let engine = &mut engine_guard.as_mut().unwrap().engine;
    let effective_language = if req.language.eq_ignore_ascii_case("auto") {
        model_info
            .default_language_hint
            .as_deref()
            .unwrap_or(&req.language)
    } else {
        req.language.as_str()
    };

    // 6. Stream transcription segment by segment
    let total_chunks = speech_chunks.len();
    let mut stored_segments: Vec<StoredSegment> = Vec::new();
    let mut next_index = 0usize;

    for (chunk_idx, chunk) in speech_chunks.iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("识别已取消"));
        }

        let audio_slice = &samples_16k[chunk.start_sample..chunk.end_sample];
        let segs =
            engine.transcribe_chunk(audio_slice, chunk.start_sec(), effective_language, cancel)?;

        for seg in segs {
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

        let progress = 0.30 + ((chunk_idx + 1) as f64 / total_chunks as f64) * 0.68;
        emit_status(
            app,
            task_id,
            "transcribing",
            &format!(
                "正在识别 [{}] ({}/{}) · {:.0}%",
                engine.device_label(),
                chunk_idx + 1,
                total_chunks,
                progress * 100.0
            ),
            progress,
        );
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

    emit_status(app, task_id, "done", "识别完成", 1.0);
    let _ = app.emit(
        "asr:done",
        AsrDoneEvent {
            task_id: task_id.to_string(),
            total_segments: stored_segments.len(),
            elapsed_sec: started_at.elapsed().as_secs_f64(),
            from_cache: false,
        },
    );

    Ok(())
}

fn emit_status(app: &AppHandle, task_id: &str, stage: &str, message: &str, progress: f64) {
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
