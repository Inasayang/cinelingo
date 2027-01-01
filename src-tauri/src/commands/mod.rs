use crate::{
    asr::{AsrEngineKind, AsrManager, TranscribeRequest, TranscriptSegment},
    db::{
        compute_file_hash, CachedTranscriptMeta, CustomModelRecord, Database, DecodedAudioInfo,
        ModelVersionRecord, RecentVideo, StoredSegment,
    },
    media::{
        audio_cache::AudioCacheManager,
        mp4_subtitles::{
            extract_mp4_subtitle_cues, list_mp4_subtitle_tracks as scan_mp4_subtitle_tracks,
            merge_bilingual_cues, EmbeddedSubtitleTrack,
        },
        range_server::MediaServerState,
    },
    models::{
        hf_hub::{
            build_hf_client, check_model_remote_version, format_size_label, infer_category,
            inspect_huggingface_repo as hf_inspect_repo, slugify_id_part, validate_hf_repo,
            validate_hf_revision, validate_relative_path, HfRepoInspectResult, ModelFileSnapshot,
        },
        ModelCategory, ModelDownloader, ModelFileSpec, ModelRegistry, ModelStatusDto,
    },
    nlp::furigana::{FuriganaEngine, FuriganaStatusDto, RubyToken},
};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path, sync::Arc};
use tauri::{AppHandle, State};

const SETTING_ASR_GPU_LOAD_LIMIT: &str = "asr_gpu_load_limit_percent";
const GITHUB_REPO_URL: &str = "https://github.com/Inasayang/cinelingo";
const GITHUB_RELEASES_PAGE_URL: &str = "https://github.com/Inasayang/cinelingo/releases";
const GITHUB_LATEST_RELEASE_API: &str =
    "https://api.github.com/repos/Inasayang/cinelingo/releases/latest";
const GITHUB_RELEASES_LIST_API: &str =
    "https://api.github.com/repos/Inasayang/cinelingo/releases?per_page=1";

#[derive(Debug, Clone, Serialize)]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub has_update: bool,
    pub release_url: String,
    pub repo_url: String,
    pub published_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GithubReleaseDto {
    tag_name: String,
    html_url: String,
    published_at: Option<String>,
}

pub struct AppState {
    pub media_server: MediaServerState,
    pub db: Arc<Database>,
    pub registry: Arc<ModelRegistry>,
    pub downloader: Arc<ModelDownloader>,
    pub audio_cache: Arc<AudioCacheManager>,
    pub asr: Arc<AsrManager>,
    pub furigana: Arc<FuriganaEngine>,
    pub minimize_to_tray: Arc<std::sync::atomic::AtomicBool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpenedMedia {
    pub media_url: String,
    pub file_path: String,
    pub file_name: String,
    pub file_hash: String,
    pub last_position_sec: f64,
    pub last_model_id: Option<String>,
    pub last_language: Option<String>,
    pub cached_models: Vec<String>,
    pub cached_transcripts: Vec<CachedTranscriptMeta>,
    pub is_browser_friendly: bool,
    pub decoded_audio: Option<DecodedAudioInfo>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelsOverview {
    pub models_dir: String,
    pub default_models_dir: String,
    pub is_custom_models_dir: bool,
    pub has_default_legacy_models: bool,
    pub whisper_compiled: bool,
    pub directml_enabled: bool,
    pub whisper_gpu_enabled: bool,
    pub models: Vec<ModelStatusDto>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AudioCacheDirInfo {
    pub cache_dir: String,
    pub default_cache_dir: String,
    pub is_custom_cache_dir: bool,
    pub has_default_legacy_cache: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct MigrationSummary {
    pub moved_items: usize,
    pub skipped_items: usize,
    pub moved_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelsDirApplyResult {
    pub overview: ModelsOverview,
    pub migration: MigrationSummary,
}

#[derive(Debug, Clone, Serialize)]
pub struct AudioCacheDirApplyResult {
    pub info: AudioCacheDirInfo,
    pub migration: MigrationSummary,
}

fn build_models_overview(registry: &ModelRegistry) -> ModelsOverview {
    ModelsOverview {
        models_dir: registry.base_dir().to_string_lossy().to_string(),
        default_models_dir: registry.default_dir().to_string_lossy().to_string(),
        is_custom_models_dir: registry.is_custom_base_dir(),
        has_default_legacy_models: registry.has_default_dir_legacy_models(),
        whisper_compiled: cfg!(feature = "whisper"),
        directml_enabled: cfg!(feature = "directml"),
        whisper_gpu_enabled: cfg!(any(feature = "cuda", feature = "vulkan")),
        models: registry.list_status(),
    }
}

fn build_audio_cache_dir_info(audio_cache: &AudioCacheManager) -> AudioCacheDirInfo {
    AudioCacheDirInfo {
        cache_dir: audio_cache.cache_dir().to_string_lossy().to_string(),
        default_cache_dir: audio_cache.default_dir().to_string_lossy().to_string(),
        is_custom_cache_dir: audio_cache.is_custom_cache_dir(),
        has_default_legacy_cache: audio_cache.has_default_dir_legacy_cache(),
    }
}

#[tauri::command]
pub async fn open_media_file(
    file_path: String,
    state: State<'_, AppState>,
) -> Result<OpenedMedia, String> {
    let path = Path::new(&file_path);
    if !path.exists() {
        return Err(format!("文件不存在: {file_path}"));
    }

    let hash_path = path.to_path_buf();
    let file_hash = tokio::task::spawn_blocking(move || compute_file_hash(&hash_path))
        .await
        .map_err(|e| format!("计算文件指纹失败: {e}"))?
        .map_err(|e| e.to_string())?;

    let media_id = state.media_server.register_file(path.to_path_buf());
    let media_url = state.media_server.media_url(&media_id);

    let recent = state
        .db
        .upsert_video_opened(&file_hash, &file_path)
        .map_err(|e| e.to_string())?;

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    let is_browser_friendly = matches!(
        ext.as_deref(),
        Some("mp4" | "m4v" | "webm" | "mov" | "m4a" | "mp3" | "wav" | "ogg" | "flac")
    );

    let decoded_audio = state
        .audio_cache
        .get_valid_cache(&file_hash, &state.db)
        .map_err(|e| e.to_string())?;

    let cached_transcripts = state
        .db
        .list_video_transcripts(&file_hash)
        .map_err(|e| e.to_string())?;

    Ok(OpenedMedia {
        media_url,
        file_path,
        file_name: recent.file_name,
        file_hash,
        last_position_sec: recent.last_position_sec,
        last_model_id: recent.last_model_id,
        last_language: recent.last_language,
        cached_models: recent.cached_models,
        cached_transcripts,
        is_browser_friendly,
        decoded_audio,
    })
}

#[tauri::command]
pub fn get_recent_videos(state: State<'_, AppState>) -> Result<Vec<RecentVideo>, String> {
    state.db.list_recent_videos(20).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_recent_video(
    file_hash: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .db
        .delete_recent_video(&file_hash)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_playback_position(
    file_hash: String,
    position_sec: f64,
    duration_sec: Option<f64>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .db
        .save_playback_position(&file_hash, position_sec, duration_sec)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn decode_media_audio(
    file_path: String,
    file_hash: String,
    force_redecode: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .audio_cache
        .start_decode(
            app,
            Arc::clone(&state.db),
            file_path,
            file_hash,
            force_redecode,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cancel_audio_decode(state: State<'_, AppState>) {
    state.audio_cache.cancel_current();
}

#[tauri::command]
pub fn get_decoded_audio_info(
    file_hash: String,
    state: State<'_, AppState>,
) -> Result<Option<DecodedAudioInfo>, String> {
    state
        .audio_cache
        .get_valid_cache(&file_hash, &state.db)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_decoded_audio_cache(
    file_hash: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .audio_cache
        .delete_cache(&file_hash, &state.db)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_audio_cache_dir_info(state: State<'_, AppState>) -> AudioCacheDirInfo {
    build_audio_cache_dir_info(&state.audio_cache)
}

#[tauri::command]
pub fn set_audio_cache_dir(
    dir_path: String,
    state: State<'_, AppState>,
) -> Result<AudioCacheDirInfo, String> {
    if state.audio_cache.has_active_decode() {
        return Err("当前有音频正在解码，请等待解码完成或取消后再修改缓存目录。".into());
    }
    state
        .audio_cache
        .set_cache_dir(Path::new(&dir_path))
        .map_err(|e| e.to_string())?;
    Ok(build_audio_cache_dir_info(&state.audio_cache))
}

#[tauri::command]
pub fn reset_audio_cache_dir(
    state: State<'_, AppState>,
) -> Result<AudioCacheDirInfo, String> {
    if state.audio_cache.has_active_decode() {
        return Err("当前有音频正在解码，请等待解码完成或取消后再恢复默认目录。".into());
    }
    state
        .audio_cache
        .reset_cache_dir()
        .map_err(|e| e.to_string())?;
    Ok(build_audio_cache_dir_info(&state.audio_cache))
}

#[tauri::command]
pub async fn apply_audio_cache_dir(
    dir_path: Option<String>,
    migrate: bool,
    state: State<'_, AppState>,
) -> Result<AudioCacheDirApplyResult, String> {
    if state.audio_cache.has_active_decode() {
        return Err("当前有音频正在解码，请等待解码完成或取消后再修改缓存目录。".into());
    }
    let audio_cache = Arc::clone(&state.audio_cache);
    let stats = tauri::async_runtime::spawn_blocking(move || match dir_path {
        Some(p) => audio_cache
            .set_cache_dir_with_migration(Path::new(&p), migrate)
            .map(|(_, stats)| stats),
        None => audio_cache
            .reset_cache_dir_with_migration(migrate)
            .map(|(_, stats)| stats),
    })
    .await
    .map_err(|e| format!("切换音频缓存目录任务失败: {e}"))?
    .map_err(|e| e.to_string())?;

    Ok(AudioCacheDirApplyResult {
        info: build_audio_cache_dir_info(&state.audio_cache),
        migration: MigrationSummary {
            moved_items: stats.moved_files,
            skipped_items: stats.skipped_files,
            moved_bytes: stats.moved_bytes,
        },
    })
}

#[tauri::command]
pub async fn migrate_audio_cache_from_default(
    state: State<'_, AppState>,
) -> Result<AudioCacheDirApplyResult, String> {
    if state.audio_cache.has_active_decode() {
        return Err("当前有音频正在解码，请等待解码完成或取消后再迁移缓存文件。".into());
    }
    let audio_cache = Arc::clone(&state.audio_cache);
    let stats = tauri::async_runtime::spawn_blocking(move || audio_cache.migrate_from_default_dir())
        .await
        .map_err(|e| format!("迁移音频缓存任务失败: {e}"))?
        .map_err(|e| e.to_string())?;

    Ok(AudioCacheDirApplyResult {
        info: build_audio_cache_dir_info(&state.audio_cache),
        migration: MigrationSummary {
            moved_items: stats.moved_files,
            skipped_items: stats.skipped_files,
            moved_bytes: stats.moved_bytes,
        },
    })
}

#[tauri::command]
pub fn list_system_fonts() -> Result<Vec<String>, String> {
    crate::media::fonts::list_system_fonts().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn start_transcription(
    req: TranscribeRequest,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state
        .asr
        .start_transcription(
            app,
            Arc::clone(&state.db),
            Arc::clone(&state.registry),
            Arc::clone(&state.audio_cache),
            req,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cancel_transcription(state: State<'_, AppState>) {
    state.asr.cancel_current();
}

#[tauri::command]
pub fn pause_transcription(app: AppHandle, state: State<'_, AppState>) {
    let _ = state.asr.pause_current(&app);
}

#[tauri::command]
pub fn resume_transcription(app: AppHandle, state: State<'_, AppState>) {
    let _ = state.asr.resume_current(&app);
}

#[tauri::command]
pub fn get_asr_gpu_load_limit(state: State<'_, AppState>) -> u8 {
    state.asr.gpu_load_limit_percent()
}

#[tauri::command]
pub fn set_asr_gpu_load_limit(
    percent: u8,
    state: State<'_, AppState>,
) -> Result<u8, String> {
    let clamped = state.asr.set_gpu_load_limit_percent(percent);
    state
        .db
        .set_setting(SETTING_ASR_GPU_LOAD_LIMIT, &clamped.to_string())
        .map_err(|e| e.to_string())?;
    Ok(clamped)
}

#[tauri::command]
pub fn load_cached_transcript(
    file_hash: String,
    model_id: String,
    language: String,
    state: State<'_, AppState>,
) -> Result<Option<Vec<TranscriptSegment>>, String> {
    state
        .db
        .load_transcript(&file_hash, &model_id, &language)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_video_transcripts(
    file_hash: String,
    state: State<'_, AppState>,
) -> Result<Vec<CachedTranscriptMeta>, String> {
    state
        .db
        .list_video_transcripts(&file_hash)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_cached_transcript(
    file_hash: String,
    model_id: String,
    language: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state
        .db
        .delete_transcript(&file_hash, &model_id, &language)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_video_active_model(
    file_hash: String,
    model_id: String,
    language: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .db
        .set_video_active_model(&file_hash, &model_id, &language)
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn update_segment(
    file_hash: String,
    model_id: String,
    language: String,
    segment_index: usize,
    text: String,
    bookmarked: bool,
    note: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .db
        .update_segment(
            &file_hash,
            &model_id,
            &language,
            segment_index,
            &text,
            bookmarked,
            &note,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_models(state: State<'_, AppState>) -> ModelsOverview {
    build_models_overview(&state.registry)
}

#[tauri::command]
pub fn set_models_dir(
    dir_path: String,
    state: State<'_, AppState>,
) -> Result<ModelsOverview, String> {
    if state.downloader.has_active_downloads() {
        return Err("当前有模型正在下载，请等待下载完成或取消后再修改安装目录。".into());
    }
    state
        .registry
        .set_base_dir(Path::new(&dir_path))
        .map_err(|e| e.to_string())?;
    Ok(build_models_overview(&state.registry))
}

#[tauri::command]
pub fn reset_models_dir(state: State<'_, AppState>) -> Result<ModelsOverview, String> {
    if state.downloader.has_active_downloads() {
        return Err("当前有模型正在下载，请等待下载完成或取消后再恢复默认目录。".into());
    }
    state
        .registry
        .reset_base_dir()
        .map_err(|e| e.to_string())?;
    Ok(build_models_overview(&state.registry))
}

#[tauri::command]
pub async fn apply_models_dir(
    dir_path: Option<String>,
    migrate: bool,
    state: State<'_, AppState>,
) -> Result<ModelsDirApplyResult, String> {
    if state.downloader.has_active_downloads() {
        return Err("当前有模型正在下载，请等待下载完成或取消后再修改安装目录。".into());
    }
    let registry = Arc::clone(&state.registry);
    let stats = tauri::async_runtime::spawn_blocking(move || match dir_path {
        Some(p) => registry
            .set_base_dir_with_migration(Path::new(&p), migrate)
            .map(|(_, stats)| stats),
        None => registry
            .reset_base_dir_with_migration(migrate)
            .map(|(_, stats)| stats),
    })
    .await
    .map_err(|e| format!("切换模型目录任务失败: {e}"))?
    .map_err(|e| e.to_string())?;

    Ok(ModelsDirApplyResult {
        overview: build_models_overview(&state.registry),
        migration: MigrationSummary {
            moved_items: stats.moved_models,
            skipped_items: stats.skipped_models,
            moved_bytes: stats.moved_bytes,
        },
    })
}

#[tauri::command]
pub async fn migrate_models_from_default(
    state: State<'_, AppState>,
) -> Result<ModelsDirApplyResult, String> {
    if state.downloader.has_active_downloads() {
        return Err("当前有模型正在下载，请等待下载完成或取消后再迁移模型。".into());
    }
    let registry = Arc::clone(&state.registry);
    let stats = tauri::async_runtime::spawn_blocking(move || registry.migrate_from_default_dir())
        .await
        .map_err(|e| format!("迁移模型任务失败: {e}"))?
        .map_err(|e| e.to_string())?;

    Ok(ModelsDirApplyResult {
        overview: build_models_overview(&state.registry),
        migration: MigrationSummary {
            moved_items: stats.moved_models,
            skipped_items: stats.skipped_models,
            moved_bytes: stats.moved_bytes,
        },
    })
}

#[tauri::command]
pub async fn download_model(
    model_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .downloader
        .start_download(app, Arc::clone(&state.registry), model_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cancel_model_download(model_id: String, state: State<'_, AppState>) {
    state.downloader.cancel(&model_id);
}

#[tauri::command]
pub fn delete_model(model_id: String, state: State<'_, AppState>) -> Result<(), String> {
    if state.asr.has_active_task() {
        return Err("当前有正在进行的字幕识别任务，请先暂停或停止后再删除模型。".into());
    }
    state.asr.evict_cached_engine(Some(&model_id));
    state
        .registry
        .delete_model(&model_id)
        .map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddHfModelRequest {
    pub suggested_id: Option<String>,
    pub name: String,
    pub engine: AsrEngineKind,
    pub precision: String,
    pub hf_repo: String,
    pub hf_revision: String,
    pub commit_sha: Option<String>,
    pub entry_file: String,
    pub files: Vec<ModelFileSpec>,
    pub file_snapshots: Option<Vec<ModelFileSnapshot>>,
    pub total_bytes: u64,
    pub default_language_hint: Option<String>,
    pub pin_version: bool,
    pub start_download: bool,
}

fn engine_slug(engine: &AsrEngineKind) -> &'static str {
    match engine {
        AsrEngineKind::WhisperRs => "whisper-rs",
        AsrEngineKind::SensevoiceSmall => "sensevoice-small",
        AsrEngineKind::ParakeetTdt => "parakeet-tdt",
        AsrEngineKind::Qwen3Asr => "qwen3-asr",
        AsrEngineKind::CohereTranscribe => "cohere-transcribe",
        AsrEngineKind::LlamaGguf => "llama-gguf",
        AsrEngineKind::TinyAsr => "tiny-asr",
    }
}

fn category_slug(category: &ModelCategory) -> &'static str {
    match category {
        ModelCategory::Small => "small",
        ModelCategory::Medium => "medium",
        ModelCategory::Large => "large",
        ModelCategory::Vad => "vad",
    }
}

#[tauri::command]
pub async fn inspect_huggingface_repo(
    input: String,
    revision: Option<String>,
) -> Result<HfRepoInspectResult, String> {
    hf_inspect_repo(&input, revision.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn add_huggingface_model(
    req: AddHfModelRequest,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ModelsOverview, String> {
    validate_hf_repo(&req.hf_repo).map_err(|e| e.to_string())?;
    let rev = if req.hf_revision.trim().is_empty() {
        "main".to_string()
    } else {
        req.hf_revision.trim().to_string()
    };
    validate_hf_revision(&rev).map_err(|e| e.to_string())?;

    if req.files.is_empty() {
        return Err("模型文件列表不能为空。".into());
    }
    for spec in &req.files {
        validate_hf_repo(&spec.hf_repo).map_err(|e| e.to_string())?;
        validate_relative_path(&spec.hf_path).map_err(|e| e.to_string())?;
        validate_relative_path(&spec.filename).map_err(|e| e.to_string())?;
    }
    if !req.entry_file.is_empty() {
        validate_relative_path(&req.entry_file).map_err(|e| e.to_string())?;
    }

    let raw_id = req
        .suggested_id
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(|s| {
            let slug = slugify_id_part(s);
            if slug.starts_with("hf-") {
                slug
            } else {
                format!("hf-{slug}")
            }
        })
        .unwrap_or_else(|| {
            let first_file = &req.files[0].filename;
            slugify_id_part(&format!("hf-{}-{first_file}", req.hf_repo))
        });

    if raw_id.is_empty() || raw_id == "hf-" {
        return Err("无法为该模型生成有效的 ID。".into());
    }

    let display_name = req.name.trim();
    let final_name = if display_name.is_empty() {
        req.files[0].filename.clone()
    } else {
        display_name.to_string()
    };

    let category = infer_category(req.total_bytes);
    let lang_hint = req
        .default_language_hint
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "auto")
        .map(ToOwned::to_owned);
    let short_lang_hint = match lang_hint.as_deref() {
        Some(code) => format!("HF · {}", code.to_uppercase()),
        None => "HF · 自定义".to_string(),
    };
    let supported_languages = match lang_hint.as_deref() {
        Some(code) => format!("HuggingFace 自定义模型（默认语言: {code}）"),
        None => "多语种 / 由模型自身决定".to_string(),
    };
    let ram_hint = match category {
        ModelCategory::Small => "0.3 - 0.9 GB",
        ModelCategory::Medium => "1.0 - 1.5 GB",
        ModelCategory::Large => "1.5 - 2.4 GB",
        ModelCategory::Vad => "< 0.2 GB",
    }
    .to_string();

    let now = chrono::Utc::now().to_rfc3339();
    let files_json = serde_json::to_string(&req.files).map_err(|e| e.to_string())?;
    let record = CustomModelRecord {
        id: raw_id.clone(),
        name: final_name,
        engine: engine_slug(&req.engine).to_string(),
        category: category_slug(&category).to_string(),
        precision: if req.precision.trim().is_empty() {
            "CUSTOM".to_string()
        } else {
            req.precision.trim().to_string()
        },
        supported_languages,
        short_lang_hint,
        default_language_hint: lang_hint,
        description: format!("来自 HuggingFace 仓库 {}（{}）。", req.hf_repo, rev),
        size_label: format_size_label(req.total_bytes),
        ram_hint,
        recommended_for: format!("来源: {}", req.hf_repo),
        entry_file: req.entry_file.clone(),
        files_json,
        hf_repo: req.hf_repo.clone(),
        hf_revision: rev.clone(),
        created_at: now.clone(),
    };

    state
        .registry
        .add_custom_model(record)
        .map_err(|e| e.to_string())?;

    // Seed version metadata row (preserving pin choice immediately)
    let installed_files_json = req
        .file_snapshots
        .as_ref()
        .and_then(|s| serde_json::to_string(s).ok())
        .unwrap_or_else(|| "[]".into());
    let ver = ModelVersionRecord {
        model_id: raw_id.clone(),
        hf_repo: req.hf_repo.clone(),
        tracked_revision: rev,
        pinned: req.pin_version,
        installed_commit_sha: if req.start_download {
            req.commit_sha.clone()
        } else {
            None
        },
        installed_files_json: if req.start_download {
            installed_files_json
        } else {
            "[]".into()
        },
        installed_at: now,
        backup_commit_sha: None,
        backup_dir_name: None,
        backup_bytes: 0,
        remote_commit_sha: req.commit_sha.clone(),
        remote_checked_at: None,
        has_update: false,
    };
    let _ = state.db.upsert_model_version(&ver);

    if req.start_download {
        state
            .downloader
            .start_download_pinned(
                app,
                Arc::clone(&state.registry),
                raw_id,
                req.commit_sha,
                req.file_snapshots,
            )
            .map_err(|e| e.to_string())?;
    }

    Ok(build_models_overview(&state.registry))
}

#[tauri::command]
pub fn remove_custom_model(
    model_id: String,
    state: State<'_, AppState>,
) -> Result<ModelsOverview, String> {
    if state.asr.has_active_task() {
        return Err("当前有正在进行的字幕识别任务，请先暂停或停止后再移除模型。".into());
    }
    state.downloader.cancel(&model_id);
    state.asr.evict_cached_engine(Some(&model_id));
    state
        .registry
        .remove_custom_model(&model_id, true)
        .map_err(|e| e.to_string())?;
    Ok(build_models_overview(&state.registry))
}

#[tauri::command]
pub async fn check_model_updates(
    model_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<ModelsOverview, String> {
    let client = build_hf_client().map_err(|e| e.to_string())?;
    let is_single = model_id.is_some();
    let targets = match model_id {
        Some(id) => state
            .registry
            .get_model(&id)
            .into_iter()
            .collect::<Vec<_>>(),
        None => state
            .registry
            .all_models()
            .into_iter()
            .filter(|m| m.hf_repo.is_some() && state.registry.is_model_ready(m).0)
            .collect::<Vec<_>>(),
    };

    let mut errors = Vec::new();
    for model in targets {
        let Some(hf_repo) = model.hf_repo.as_deref() else {
            continue;
        };
        let existing_ver = state.db.get_model_version(&model.id).ok().flatten();
        let tracked_rev = existing_ver
            .as_ref()
            .map(|v| v.tracked_revision.clone())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| model.hf_revision.clone());
        let pinned = existing_ver.as_ref().map(|v| v.pinned).unwrap_or(false);
        let installed_snaps: Option<Vec<ModelFileSnapshot>> = existing_ver
            .as_ref()
            .and_then(|v| serde_json::from_str(&v.installed_files_json).ok())
            .filter(|v: &Vec<ModelFileSnapshot>| !v.is_empty());
        let local_sizes = state.registry.list_model_file_sizes(&model.id);

        match check_model_remote_version(
            &client,
            hf_repo,
            &tracked_rev,
            &model.files,
            installed_snaps.as_deref(),
            &local_sizes,
            pinned,
        )
        .await
        {
            Ok(outcome) => {
                let now = chrono::Utc::now().to_rfc3339();
                let updated = ModelVersionRecord {
                    model_id: model.id.clone(),
                    hf_repo: hf_repo.to_string(),
                    tracked_revision: tracked_rev,
                    pinned,
                    installed_commit_sha: existing_ver
                        .as_ref()
                        .and_then(|v| v.installed_commit_sha.clone()),
                    installed_files_json: existing_ver
                        .as_ref()
                        .map(|v| v.installed_files_json.clone())
                        .unwrap_or_else(|| "[]".into()),
                    installed_at: existing_ver
                        .as_ref()
                        .map(|v| v.installed_at.clone())
                        .unwrap_or_else(|| now.clone()),
                    backup_commit_sha: existing_ver
                        .as_ref()
                        .and_then(|v| v.backup_commit_sha.clone()),
                    backup_dir_name: existing_ver
                        .as_ref()
                        .and_then(|v| v.backup_dir_name.clone()),
                    backup_bytes: existing_ver.as_ref().map(|v| v.backup_bytes).unwrap_or(0),
                    remote_commit_sha: Some(outcome.commit_sha),
                    remote_checked_at: Some(now),
                    has_update: outcome.has_update,
                };
                let _ = state.db.upsert_model_version(&updated);
            }
            Err(err) => {
                tracing::warn!("Failed to check HF update for {}: {}", model.id, err);
                errors.push(format!("{}: {}", model.name, err));
            }
        }
    }

    // If checking a single model explicitly failed, surface the error directly.
    if is_single && !errors.is_empty() {
        return Err(errors.remove(0));
    }

    Ok(build_models_overview(&state.registry))
}

#[tauri::command]
pub async fn upgrade_model(
    model_id: String,
    keep_backup: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ModelsOverview, String> {
    state
        .downloader
        .start_upgrade(
            app,
            Arc::clone(&state.registry),
            Arc::clone(&state.asr),
            model_id,
            keep_backup,
        )
        .map_err(|e| e.to_string())?;
    Ok(build_models_overview(&state.registry))
}

#[tauri::command]
pub fn set_model_version_pin(
    model_id: String,
    pinned: bool,
    state: State<'_, AppState>,
) -> Result<ModelsOverview, String> {
    state
        .registry
        .set_model_version_pin(&model_id, pinned)
        .map_err(|e| e.to_string())?;
    Ok(build_models_overview(&state.registry))
}

#[tauri::command]
pub fn rollback_model_version(
    model_id: String,
    state: State<'_, AppState>,
) -> Result<ModelsOverview, String> {
    if state.asr.has_active_task() {
        return Err("当前有正在进行的字幕识别任务，请先暂停或停止后再回滚模型。".into());
    }
    if state.downloader.has_active_downloads() {
        return Err("当前有模型正在下载，请等待下载完成或取消后再回滚。".into());
    }
    state.asr.evict_cached_engine(Some(&model_id));
    state
        .registry
        .rollback_model_version(&model_id)
        .map_err(|e| e.to_string())?;
    Ok(build_models_overview(&state.registry))
}

#[tauri::command]
pub fn cleanup_model_backup(
    model_id: String,
    state: State<'_, AppState>,
) -> Result<ModelsOverview, String> {
    state
        .registry
        .cleanup_model_backup(&model_id)
        .map_err(|e| e.to_string())?;
    Ok(build_models_overview(&state.registry))
}

#[tauri::command]
pub fn import_local_model(
    model_id: String,
    local_path: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .registry
        .set_custom_path(&model_id, Path::new(&local_path))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_transcript(
    save_path: String,
    format: String,
    title: String,
    segments: Vec<TranscriptSegment>,
) -> Result<(), String> {
    let content = match format.as_str() {
        "srt" => format_srt(&segments),
        "vtt" => format_vtt(&segments),
        "md" => format_markdown(&title, &segments),
        _ => format_txt(&segments),
    };
    fs::write(&save_path, content).map_err(|e| format!("写入导出文件失败: {e}"))
}

#[derive(Debug, Clone, Serialize)]
pub struct ExtractedSubtitleResult {
    pub model_id: String,
    pub language: String,
    pub segments: Vec<TranscriptSegment>,
    pub cached_transcripts: Vec<CachedTranscriptMeta>,
}

#[tauri::command]
pub async fn list_mp4_subtitle_tracks(
    file_path: String,
) -> Result<Vec<EmbeddedSubtitleTrack>, String> {
    tauri::async_runtime::spawn_blocking(move || scan_mp4_subtitle_tracks(Path::new(&file_path)))
        .await
        .map_err(|e| format!("探测 MP4 内嵌字幕任务失败: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn extract_mp4_subtitle_track(
    file_path: String,
    file_hash: String,
    track_index: usize,
    secondary_track_index: Option<usize>,
    state: State<'_, AppState>,
) -> Result<ExtractedSubtitleResult, String> {
    let db = Arc::clone(&state.db);
    tauri::async_runtime::spawn_blocking(move || -> anyhow::Result<ExtractedSubtitleResult> {
        let path = Path::new(&file_path);
        let (primary_track, primary_cues) = extract_mp4_subtitle_cues(path, track_index)?;

        let (model_id, cues) = match secondary_track_index.filter(|&s| s != track_index) {
            Some(sec_idx) => {
                let (_sec_track, sec_cues) = extract_mp4_subtitle_cues(path, sec_idx)?;
                let merged = merge_bilingual_cues(&primary_cues, &sec_cues);
                (
                    format!("embedded-bilingual-{track_index}-{sec_idx}"),
                    merged,
                )
            }
            None => (format!("embedded-track-{track_index}"), primary_cues),
        };

        if cues.is_empty() {
            anyhow::bail!("所选 MP4 字幕轨不包含有效文本字幕内容。");
        }

        let language = if primary_track.language.trim().is_empty() {
            "auto".to_string()
        } else {
            primary_track.language.clone()
        };

        let seg_lang = if language == "auto" {
            None
        } else {
            Some(language.clone())
        };

        let duration_sec = cues.last().map(|c| c.end).unwrap_or(0.0);
        let stored: Vec<StoredSegment> = cues
            .into_iter()
            .enumerate()
            .map(|(idx, cue)| StoredSegment {
                segment_index: idx,
                start: cue.start,
                end: cue.end,
                text: cue.text,
                language: seg_lang.clone(),
                emotion: None,
                event: None,
                words: Vec::new(),
            })
            .collect();

        db.save_transcript(
            &file_hash,
            &file_path,
            duration_sec,
            &model_id,
            &language,
            &stored,
        )?;
        let _ = db.set_video_active_model(&file_hash, &model_id, &language);

        let segments = db
            .load_transcript(&file_hash, &model_id, &language)?
            .unwrap_or_default();
        let cached_transcripts = db.list_video_transcripts(&file_hash)?;

        Ok(ExtractedSubtitleResult {
            model_id,
            language,
            segments,
            cached_transcripts,
        })
    })
    .await
    .map_err(|e| format!("提取 MP4 内嵌字幕任务失败: {e}"))?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_furigana_status(state: State<'_, AppState>) -> FuriganaStatusDto {
    state.furigana.status(&state.registry)
}

#[tauri::command]
pub async fn annotate_japanese_furigana(
    texts: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Vec<Vec<RubyToken>>, String> {
    let furigana = Arc::clone(&state.furigana);
    let registry = Arc::clone(&state.registry);
    tauri::async_runtime::spawn_blocking(move || furigana.annotate_batch(&registry, &texts))
        .await
        .map_err(|e| format!("日语振假名标注任务失败: {e}"))?
        .map_err(|e| e.to_string())
}

fn format_srt_time(sec: f64) -> String {
    let ms_total = (sec.max(0.0) * 1000.0).round() as u64;
    let h = ms_total / 3_600_000;
    let m = (ms_total % 3_600_000) / 60_000;
    let s = (ms_total % 60_000) / 1000;
    let ms = ms_total % 1000;
    format!("{h:02}:{m:02}:{s:02},{ms:03}")
}

fn format_vtt_time(sec: f64) -> String {
    format_srt_time(sec).replace(',', ".")
}

fn format_clock(sec: f64) -> String {
    let total = sec.max(0.0) as u64;
    let h = total / 3600;
    let m = (total % 3600) / 60;
    let s = total % 60;
    if h > 0 {
        format!("{h:02}:{m:02}:{s:02}")
    } else {
        format!("{m:02}:{s:02}")
    }
}

fn format_srt(segments: &[TranscriptSegment]) -> String {
    let mut out = String::new();
    for (idx, seg) in segments.iter().enumerate() {
        out.push_str(&format!(
            "{}\n{} --> {}\n{}\n\n",
            idx + 1,
            format_srt_time(seg.start),
            format_srt_time(seg.end),
            seg.text
        ));
    }
    out
}

fn format_vtt(segments: &[TranscriptSegment]) -> String {
    let mut out = String::from("WEBVTT\n\n");
    for seg in segments {
        out.push_str(&format!(
            "{} --> {}\n{}\n\n",
            format_vtt_time(seg.start),
            format_vtt_time(seg.end),
            seg.text
        ));
    }
    out
}

fn format_txt(segments: &[TranscriptSegment]) -> String {
    segments
        .iter()
        .map(|s| format!("[{}] {}", format_clock(s.start), s.text))
        .collect::<Vec<_>>()
        .join("\n")
}

fn format_markdown(title: &str, segments: &[TranscriptSegment]) -> String {
    let mut out = format!("# {title}\n\n");
    for seg in segments {
        let star = if seg.bookmarked { " ⭐" } else { "" };
        out.push_str(&format!(
            "- **{}**{} {}\n",
            format_clock(seg.start),
            star,
            seg.text
        ));
        if !seg.note.trim().is_empty() {
            out.push_str(&format!("  > 笔记：{}\n", seg.note.trim()));
        }
    }
    out
}

fn parse_semver_tuple(raw: &str) -> Option<(u64, u64, u64, bool)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    if trimmed.is_empty() {
        return None;
    }
    let (core, has_prerelease) = match trimmed.split_once('-') {
        Some((c, _)) => (c, true),
        None => (trimmed, false),
    };
    let core = core.split('+').next().unwrap_or(core);
    let mut parts = core.split('.');
    let major: u64 = parts.next()?.parse().ok()?;
    let minor: u64 = parts.next().unwrap_or("0").parse().ok()?;
    let patch: u64 = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch, has_prerelease))
}

fn is_newer_version(current: &str, latest: &str) -> bool {
    let (Some((cmaj, cmin, cpat, cpre)), Some((lmaj, lmin, lpat, lpre))) =
        (parse_semver_tuple(current), parse_semver_tuple(latest))
    else {
        return false;
    };
    match (lmaj, lmin, lpat).cmp(&(cmaj, cmin, cpat)) {
        std::cmp::Ordering::Greater => true,
        std::cmp::Ordering::Less => false,
        std::cmp::Ordering::Equal => cpre && !lpre,
    }
}

fn validate_external_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("仅支持打开 http:// 或 https:// 链接".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("链接包含非法空白或控制字符".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
pub async fn check_app_update(app: AppHandle) -> Result<AppUpdateInfo, String> {
    let current_version = app.package_info().version.to_string();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .user_agent(format!("CineLingo/{current_version}"))
        .build()
        .map_err(|e| format!("初始化网络客户端失败: {e}"))?;

    let resp = client
        .get(GITHUB_LATEST_RELEASE_API)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|e| format!("连接 GitHub 失败: {e}"))?;

    let release: Option<GithubReleaseDto> = if resp.status().is_success() {
        Some(
            resp.json::<GithubReleaseDto>()
                .await
                .map_err(|e| format!("解析最新版本信息失败: {e}"))?,
        )
    } else if resp.status() == reqwest::StatusCode::NOT_FOUND {
        // Fallback when only pre-releases exist or no stable release is published yet
        let list_resp = client
            .get(GITHUB_RELEASES_LIST_API)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .send()
            .await
            .map_err(|e| format!("连接 GitHub 失败: {e}"))?;
        if list_resp.status().is_success() {
            let items = list_resp
                .json::<Vec<GithubReleaseDto>>()
                .await
                .map_err(|e| format!("解析发行版列表失败: {e}"))?;
            items.into_iter().next()
        } else {
            None
        }
    } else {
        return Err(format!("GitHub API 返回异常状态: HTTP {}", resp.status().as_u16()));
    };

    if let Some(rel) = release {
        let latest_clean = rel
            .tag_name
            .trim()
            .trim_start_matches(['v', 'V'])
            .to_string();
        let has_update = is_newer_version(&current_version, &latest_clean);
        let release_url = validate_external_url(&rel.html_url)
            .unwrap_or_else(|_| GITHUB_RELEASES_PAGE_URL.to_string());
        Ok(AppUpdateInfo {
            current_version,
            latest_version: Some(latest_clean),
            has_update,
            release_url,
            repo_url: GITHUB_REPO_URL.to_string(),
            published_at: rel.published_at,
        })
    } else {
        Ok(AppUpdateInfo {
            current_version,
            latest_version: None,
            has_update: false,
            release_url: GITHUB_RELEASES_PAGE_URL.to_string(),
            repo_url: GITHUB_REPO_URL.to_string(),
            published_at: None,
        })
    }
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let valid_url = validate_external_url(&url)?;

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &valid_url])
            .spawn()
            .map_err(|e| format!("无法打开系统浏览器: {e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&valid_url)
            .spawn()
            .map_err(|e| format!("无法打开系统浏览器: {e}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&valid_url)
            .spawn()
            .map_err(|e| format!("无法打开系统浏览器: {e}"))?;
    }

    Ok(())
}

#[tauri::command]
pub fn get_minimize_to_tray(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state.minimize_to_tray.load(std::sync::atomic::Ordering::Relaxed))
}

#[tauri::command]
pub fn set_minimize_to_tray(enabled: bool, state: State<'_, AppState>) -> Result<bool, String> {
    state
        .db
        .set_setting("minimize_to_tray", if enabled { "true" } else { "false" })
        .map_err(|e| e.to_string())?;
    state
        .minimize_to_tray
        .store(enabled, std::sync::atomic::Ordering::Relaxed);
    Ok(enabled)
}

#[tauri::command]
pub async fn proofread_transcript_llm(
    request: crate::asr::post_correct::ProofreadRequest,
) -> Result<Vec<crate::asr::post_correct::ProofreadPatch>, String> {
    crate::asr::post_correct::proofread_segments_llm(request)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_newer_version_semver_comparison() {
        assert!(is_newer_version("0.3.0", "0.3.1"));
        assert!(is_newer_version("0.3.0", "v0.4.0"));
        assert!(is_newer_version("0.3.0", "1.0.0"));
        assert!(is_newer_version("0.3.0-beta.1", "0.3.0"));
        assert!(!is_newer_version("0.3.0", "0.3.0"));
        assert!(!is_newer_version("0.3.0", "v0.2.9"));
        assert!(!is_newer_version("1.0.0", "0.9.9"));
        assert!(!is_newer_version("0.3.0", "invalid"));
    }

    #[test]
    fn test_validate_external_url_security() {
        assert!(validate_external_url("https://github.com/Inasayang/cinelingo").is_ok());
        assert!(validate_external_url("https://github.com/Inasayang/cinelingo/releases/tag/v0.3.0").is_ok());
        assert!(validate_external_url("file:///C:/Windows/System32/calc.exe").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("https://example.com/a b").is_err());
    }
}
