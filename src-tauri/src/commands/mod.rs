use crate::{
    asr::{AsrManager, TranscribeRequest, TranscriptSegment},
    db::{
        compute_file_hash, CachedTranscriptMeta, Database, DecodedAudioInfo, RecentVideo,
        StoredSegment,
    },
    media::{
        audio_cache::AudioCacheManager,
        mp4_subtitles::{
            extract_mp4_subtitle_cues, list_mp4_subtitle_tracks as scan_mp4_subtitle_tracks,
            merge_bilingual_cues, EmbeddedSubtitleTrack,
        },
        range_server::MediaServerState,
    },
    models::{ModelDownloader, ModelRegistry, ModelStatusDto},
    nlp::furigana::{FuriganaEngine, FuriganaStatusDto, RubyToken},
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
    pub furigana: Arc<FuriganaEngine>,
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
