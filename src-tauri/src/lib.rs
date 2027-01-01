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
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};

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
            let saved_minimize_to_tray = db
                .get_setting("minimize_to_tray")
                .ok()
                .flatten()
                .map(|v| v == "true")
                .unwrap_or(false);
            let minimize_to_tray = Arc::new(AtomicBool::new(saved_minimize_to_tray));

            let media_server = tauri::async_runtime::block_on(start_media_server())?;

            app.manage(AppState {
                media_server,
                db,
                registry,
                downloader,
                audio_cache,
                asr,
                furigana,
                minimize_to_tray,
            });

            // Build system tray icon (left-click restores window; right-click menu Show/Quit)
            let show_item = MenuItem::with_id(app, "show", "显示 CineLingo", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .tooltip("CineLingo")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::Resized(_) = event {
                let state = window.state::<AppState>();
                if state.minimize_to_tray.load(Ordering::Relaxed)
                    && window.is_minimized().unwrap_or(false)
                {
                    let _ = window.hide();
                }
            }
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
            commands::get_minimize_to_tray,
            commands::set_minimize_to_tray,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CineLingo");
}
