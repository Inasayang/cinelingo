pub mod asr;
pub mod commands;
pub mod db;
pub mod media;
pub mod models;
pub mod nlp;

use asr::AsrManager;
use commands::AppState;
use db::Database;
use media::{audio_cache::AudioCacheManager, range_server::start_media_server};
use models::{ModelDownloader, ModelRegistry};
use nlp::furigana::FuriganaEngine;
use std::sync::Arc;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "cine_lingo_lib=info,warn".into()),
        )
        .init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| dirs::data_local_dir().unwrap().join("CineLingo"));

            std::fs::create_dir_all(&app_data_dir)?;
            let db_path = app_data_dir.join("cinelingo.db");
            let models_dir = app_data_dir.join("models");
            let sherpa_runtime_dir = app_data_dir.join("sherpa-runtime");
            let audio_cache_dir = app_data_dir.join("audio-cache");

            let db = Arc::new(Database::open(&db_path)?);
            let registry =
                Arc::new(ModelRegistry::new(models_dir, sherpa_runtime_dir, Arc::clone(&db))?);
            let downloader = Arc::new(ModelDownloader::new());
            let audio_cache = Arc::new(AudioCacheManager::new(audio_cache_dir, Arc::clone(&db))?);
            let saved_gpu_load_limit = db
                .get_setting("asr_gpu_load_limit_percent")
                .ok()
                .flatten()
                .and_then(|v| v.parse::<u8>().ok())
                .unwrap_or(100);
            let asr = Arc::new(AsrManager::new_with_gpu_load_limit(saved_gpu_load_limit));
            let furigana = Arc::new(FuriganaEngine::new());

            let media_server = tauri::async_runtime::block_on(start_media_server())?;

            app.manage(AppState {
                media_server,
                db,
                registry,
                downloader,
                audio_cache,
                asr,
                furigana,
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_media_file,
            commands::get_recent_videos,
            commands::delete_recent_video,
            commands::save_playback_position,
            commands::decode_media_audio,
            commands::cancel_audio_decode,
            commands::get_decoded_audio_info,
            commands::delete_decoded_audio_cache,
            commands::get_audio_cache_dir_info,
            commands::set_audio_cache_dir,
            commands::reset_audio_cache_dir,
            commands::apply_audio_cache_dir,
            commands::migrate_audio_cache_from_default,
            commands::list_system_fonts,
            commands::start_transcription,
            commands::cancel_transcription,
            commands::pause_transcription,
            commands::resume_transcription,
            commands::get_asr_gpu_load_limit,
            commands::set_asr_gpu_load_limit,
            commands::load_cached_transcript,
            commands::list_video_transcripts,
            commands::delete_cached_transcript,
            commands::set_video_active_model,
            commands::update_segment,
            commands::list_models,
            commands::set_models_dir,
            commands::reset_models_dir,
            commands::apply_models_dir,
            commands::migrate_models_from_default,
            commands::download_model,
            commands::cancel_model_download,
            commands::delete_model,
            commands::import_local_model,
            commands::inspect_huggingface_repo,
            commands::add_huggingface_model,
            commands::remove_custom_model,
            commands::check_model_updates,
            commands::upgrade_model,
            commands::set_model_version_pin,
            commands::rollback_model_version,
            commands::cleanup_model_backup,
            commands::export_transcript,
            commands::get_furigana_status,
            commands::annotate_japanese_furigana,
            commands::list_mp4_subtitle_tracks,
            commands::extract_mp4_subtitle_track,
            commands::check_app_update,
            commands::open_external_url,
            commands::proofread_transcript_llm,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CineLingo");
}
