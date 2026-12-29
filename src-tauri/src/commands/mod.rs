use crate::{
    asr::{AsrManager, TranscribeRequest, TranscriptSegment},
    db::{compute_file_hash, CachedTranscriptMeta, Database, DecodedAudioInfo, RecentVideo},
    media::{audio_cache::AudioCacheManager, range_server::MediaServerState},
    models::{ModelDownloader, ModelRegistry, ModelStatusDto},
};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path, sync::Arc};
use tauri::{AppHandle, State};

const SETTING_ASR_GPU_LOAD_LIMIT: &str = "asr_gpu_load_limit_percent";

pub struct AppState {
    pub media_server: MediaServerState,
    pub db: Arc<Database>,
    pub registry: Arc<ModelRegistry>,
    pub downloader: Arc<ModelDownloader>,
    pub audio_cache: Arc<AudioCacheManager>,
    pub asr: Arc<AsrManager>,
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
    pub whisper_compiled: bool,
    pub directml_enabled: bool,
    pub whisper_gpu_enabled: bool,
    pub models: Vec<ModelStatusDto>,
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
    ModelsOverview {
        models_dir: state.registry.base_dir().to_string_lossy().to_string(),
        default_models_dir: state.registry.default_dir().to_string_lossy().to_string(),
        is_custom_models_dir: state.registry.is_custom_base_dir(),
        whisper_compiled: cfg!(feature = "whisper"),
        directml_enabled: cfg!(feature = "directml"),
        whisper_gpu_enabled: cfg!(any(feature = "cuda", feature = "vulkan")),
        models: state.registry.list_status(),
    }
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
    Ok(list_models(state))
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
    Ok(list_models(state))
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
    state
        .registry
        .delete_model(&model_id)
        .map_err(|e| e.to_string())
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
