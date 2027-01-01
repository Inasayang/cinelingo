use crate::{
    asr::{AsrEngineKind, AsrManager},
    db::ModelVersionRecord,
    models::{
        hf_hub::{
            build_hf_client, fetch_repo_commit_and_tree, is_sha256_hex, sha256_file, short_sha,
            ModelFileSnapshot,
        },
        ModelRegistry,
    },
};
use anyhow::{anyhow, Context, Result};
use futures_util::StreamExt;
use reqwest::header::RANGE;
use serde::Serialize;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Instant,
};
use tauri::{AppHandle, Emitter};
use tokio::{
    fs::{self, OpenOptions},
    io::AsyncWriteExt,
};

#[derive(Debug, Clone, Serialize)]
pub struct ModelDownloadProgressEvent {
    pub model_id: String,
    pub file_name: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub progress: f64,
    pub speed_bps: f64,
    pub status: String, // "downloading" | "done" | "cancelled" | "error"
    pub error: Option<String>,
}

pub struct ModelDownloader {
    active_cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl ModelDownloader {
    pub fn new() -> Self {
        Self {
            active_cancels: Mutex::new(HashMap::new()),
        }
    }

    pub fn cancel(&self, model_id: &str) {
        if let Some(flag) = self.active_cancels.lock().unwrap().get(model_id) {
            flag.store(true, Ordering::Relaxed);
        }
    }

    pub fn has_active_downloads(&self) -> bool {
        !self.active_cancels.lock().unwrap().is_empty()
    }

    pub fn start_download(
        self: &Arc<Self>,
        app: AppHandle,
        registry: Arc<ModelRegistry>,
        model_id: String,
    ) -> Result<()> {
        self.start_download_pinned(app, registry, model_id, None, None)
    }

    pub fn start_download_pinned(
        self: &Arc<Self>,
        app: AppHandle,
        registry: Arc<ModelRegistry>,
        model_id: String,
        pinned_commit_sha: Option<String>,
        pinned_snapshots: Option<Vec<ModelFileSnapshot>>,
    ) -> Result<()> {
        let info = registry
            .get_model(&model_id)
            .ok_or_else(|| anyhow!("未知模型: {model_id}"))?;

        let cancel = self.register_active_cancel(&model_id);
        let downloader_ref = Arc::clone(self);
        let initial_model_id = model_id.clone();
        let _ = app.emit(
            "model:download-progress",
            ModelDownloadProgressEvent {
                model_id: initial_model_id,
                file_name: info
                    .files
                    .first()
                    .map(|f| f.filename.clone())
                    .unwrap_or_default(),
                downloaded_bytes: 0,
                total_bytes: 0,
                progress: 0.0,
                speed_bps: 0.0,
                status: "downloading".into(),
                error: None,
            },
        );

        tauri::async_runtime::spawn(async move {
            let res = download_model_files(
                &app,
                &registry,
                &info.id,
                &cancel,
                pinned_commit_sha,
                pinned_snapshots,
            )
            .await;
            downloader_ref
                .active_cancels
                .lock()
                .unwrap()
                .remove(&model_id);
            emit_terminal_download_event(&app, model_id, &cancel, res);
        });

        Ok(())
    }

    pub fn start_upgrade(
        self: &Arc<Self>,
        app: AppHandle,
        registry: Arc<ModelRegistry>,
        asr: Arc<AsrManager>,
        model_id: String,
        keep_backup: bool,
    ) -> Result<()> {
        if asr.has_active_task() {
            return Err(anyhow!(
                "当前有正在进行的字幕识别任务，请先暂停或停止后再升级模型。"
            ));
        }
        let info = registry
            .get_model(&model_id)
            .ok_or_else(|| anyhow!("未知模型: {model_id}"))?;
        if info.hf_repo.is_none() {
            return Err(anyhow!("该模型不是 HuggingFace 模型，暂不支持自动升级。"));
        }

        let cancel = self.register_active_cancel(&model_id);
        let downloader_ref = Arc::clone(self);
        let initial_model_id = model_id.clone();
        let _ = app.emit(
            "model:download-progress",
            ModelDownloadProgressEvent {
                model_id: initial_model_id,
                file_name: info
                    .files
                    .first()
                    .map(|f| f.filename.clone())
                    .unwrap_or_default(),
                downloaded_bytes: 0,
                total_bytes: 0,
                progress: 0.0,
                speed_bps: 0.0,
                status: "downloading".into(),
                error: None,
            },
        );

        tauri::async_runtime::spawn(async move {
            let res = upgrade_model_staged(&app, &registry, &asr, &model_id, keep_backup, &cancel).await;
            downloader_ref
                .active_cancels
                .lock()
                .unwrap()
                .remove(&model_id);
            emit_terminal_download_event(&app, model_id, &cancel, res);
        });

        Ok(())
    }

    fn register_active_cancel(&self, model_id: &str) -> Arc<AtomicBool> {
        let cancel = Arc::new(AtomicBool::new(false));
        let mut guard = self.active_cancels.lock().unwrap();
        if let Some(old) = guard.insert(model_id.to_string(), Arc::clone(&cancel)) {
            old.store(true, Ordering::Relaxed);
        }
        cancel
    }
}

fn emit_terminal_download_event(
    app: &AppHandle,
    model_id: String,
    cancel: &Arc<AtomicBool>,
    res: Result<()>,
) {
    match res {
        Ok(()) => {
            let _ = app.emit(
                "model:download-progress",
                ModelDownloadProgressEvent {
                    model_id,
                    file_name: String::new(),
                    downloaded_bytes: 0,
                    total_bytes: 0,
                    progress: 1.0,
                    speed_bps: 0.0,
                    status: "done".into(),
                    error: None,
                },
            );
        }
        Err(err) => {
            let is_cancelled = cancel.load(Ordering::Relaxed);
            let _ = app.emit(
                "model:download-progress",
                ModelDownloadProgressEvent {
                    model_id,
                    file_name: String::new(),
                    downloaded_bytes: 0,
                    total_bytes: 0,
                    progress: 0.0,
                    speed_bps: 0.0,
                    status: if is_cancelled { "cancelled" } else { "error" }.into(),
                    error: if is_cancelled {
                        None
                    } else {
                        Some(err.to_string())
                    },
                },
            );
        }
    }
}

async fn resolve_hf_download_metadata(
    registry: &ModelRegistry,
    model_id: &str,
    info: &crate::models::ModelInfo,
    pinned_commit_sha: Option<String>,
    pinned_snapshots: Option<Vec<ModelFileSnapshot>>,
) -> (Option<String>, Vec<ModelFileSnapshot>, String) {
    let existing_ver = registry.db().get_model_version(model_id).ok().flatten();
    let tracked_rev = existing_ver
        .as_ref()
        .map(|v| v.tracked_revision.clone())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| info.hf_revision.clone());

    if let (Some(sha), Some(snaps)) = (pinned_commit_sha.clone(), pinned_snapshots) {
        return (Some(sha), snaps, tracked_rev);
    }
    let Some(hf_repo) = info.hf_repo.as_deref() else {
        return (None, Vec::new(), tracked_rev);
    };
    let resolve_ref = pinned_commit_sha.as_deref().unwrap_or(&tracked_rev);
    if let Ok(client) = build_hf_client() {
        if let Ok((sha, tree)) = fetch_repo_commit_and_tree(&client, hf_repo, resolve_ref).await {
            let tree_map: HashMap<&str, _> = tree.iter().map(|e| (e.path.as_str(), e)).collect();
            let mut snaps = Vec::new();
            for spec in &info.files {
                if let Some(entry) = tree_map.get(spec.hf_path.as_str()) {
                    snaps.push(ModelFileSnapshot {
                        hf_path: entry.path.clone(),
                        filename: spec.filename.clone(),
                        oid: entry.oid.clone(),
                        size: entry.size,
                    });
                }
            }
            return (Some(sha), snaps, tracked_rev);
        }
    }
    (pinned_commit_sha, Vec::new(), tracked_rev)
}

async fn download_files_to_dir(
    app: &AppHandle,
    client: &reqwest::Client,
    registry: &ModelRegistry,
    model_id: &str,
    files: &[crate::models::ModelFileSpec],
    target_dir: &Path,
    revision_or_sha: &str,
    snapshots_by_path: &HashMap<String, ModelFileSnapshot>,
    skip_existing: bool,
    cancel: &Arc<AtomicBool>,
) -> Result<()> {
    fs::create_dir_all(target_dir).await?;
    let total_files = files.len().max(1);

    for (idx, file_spec) in files.iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("已取消下载"));
        }

        let final_path = target_dir.join(&file_spec.filename);
        if let Some(parent) = final_path.parent() {
            fs::create_dir_all(parent).await?;
        }
        if skip_existing
            && final_path.exists()
            && fs::metadata(&final_path)
                .await
                .map(|m| m.len() > 0)
                .unwrap_or(false)
        {
            continue;
        }

        let url = if file_spec.hf_path.starts_with("https://")
            || file_spec.hf_path.starts_with("http://")
        {
            file_spec.hf_path.clone()
        } else {
            registry.build_download_url_for_revision(file_spec, revision_or_sha)
        };
        let url_without_query = url.split('?').next().unwrap_or(&url);
        let needs_tar_xz_extract = url_without_query.ends_with(".tar.xz")
            && !file_spec.filename.ends_with(".tar.xz");

        let part_path = if needs_tar_xz_extract {
            PathBuf::from(format!("{}.tar.xz.part", final_path.display()))
        } else {
            PathBuf::from(format!("{}.part", final_path.display()))
        };
        let existing_len = fs::metadata(&part_path)
            .await
            .map(|m| m.len())
            .unwrap_or(0);

        let mut req = client.get(&url);
        if existing_len > 0 {
            req = req.header(RANGE, format!("bytes={existing_len}-"));
        }

        let resp = req
            .send()
            .await
            .with_context(|| format!("连接模型下载源失败: {url}"))?;

        if !resp.status().is_success() && resp.status() != reqwest::StatusCode::PARTIAL_CONTENT {
            return Err(anyhow!(
                "下载失败 (HTTP {}): {}",
                resp.status().as_u16(),
                url
            ));
        }

        let is_resume = resp.status() == reqwest::StatusCode::PARTIAL_CONTENT;
        let content_len = resp.content_length().unwrap_or(0);
        let total_bytes = if is_resume {
            existing_len + content_len
        } else {
            content_len
        };

        let mut file = if is_resume {
            OpenOptions::new()
                .create(true)
                .append(true)
                .open(&part_path)
                .await?
        } else {
            OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&part_path)
                .await?
        };

        let mut downloaded = if is_resume { existing_len } else { 0 };
        let started = Instant::now();
        let mut last_emit = Instant::now();
        let mut stream = resp.bytes_stream();

        while let Some(chunk_res) = stream.next().await {
            if cancel.load(Ordering::Relaxed) {
                file.flush().await?;
                return Err(anyhow!("已取消下载"));
            }

            let chunk = chunk_res.context("读取下载数据流失败")?;
            file.write_all(&chunk).await?;
            downloaded += chunk.len() as u64;

            if last_emit.elapsed().as_millis() >= 150 || downloaded == total_bytes {
                last_emit = Instant::now();
                let elapsed = started.elapsed().as_secs_f64().max(0.05);
                let session_bytes = downloaded.saturating_sub(if is_resume { existing_len } else { 0 });
                let speed_bps = session_bytes as f64 / elapsed;
                let file_progress = if total_bytes > 0 {
                    (downloaded as f64 / total_bytes as f64).clamp(0.0, 1.0)
                } else {
                    0.0
                };
                let overall = (idx as f64 + file_progress) / total_files as f64;

                let _ = app.emit(
                    "model:download-progress",
                    ModelDownloadProgressEvent {
                        model_id: model_id.to_string(),
                        file_name: file_spec.filename.clone(),
                        downloaded_bytes: downloaded,
                        total_bytes,
                        progress: overall,
                        speed_bps,
                        status: "downloading".into(),
                        error: None,
                    },
                );
            }
        }

        file.flush().await?;
        drop(file);

        if needs_tar_xz_extract {
            if cancel.load(Ordering::Relaxed) {
                return Err(anyhow!("已取消下载"));
            }
            let archive_clone = part_path.clone();
            let final_clone = final_path.clone();
            let target_filename = file_spec.filename.clone();
            tokio::task::spawn_blocking(move || {
                extract_file_from_tar_xz(&archive_clone, &final_clone, &target_filename)
            })
            .await
            .map_err(|e| anyhow!("解压 .tar.xz 归档任务失败: {e}"))??;
        } else {
            // Verify byte size and LFS SHA-256 checksum when metadata is available
            if let Some(snap) = snapshots_by_path.get(&file_spec.hf_path) {
                let actual_size = fs::metadata(&part_path).await?.len();
                if snap.size > 0 && actual_size != snap.size {
                    let _ = fs::remove_file(&part_path).await;
                    return Err(anyhow!(
                        "文件 `{}` 大小校验失败：期望 {} 字节，实际 {} 字节",
                        file_spec.filename,
                        snap.size,
                        actual_size
                    ));
                }
                if is_sha256_hex(&snap.oid) {
                    let check_path = part_path.clone();
                    let expected_oid = snap.oid.to_ascii_lowercase();
                    let fname_clone = file_spec.filename.clone();
                    let actual_hash =
                        tokio::task::spawn_blocking(move || sha256_file(&check_path))
                            .await
                            .map_err(|e| anyhow!("SHA-256 校验任务失败: {e}"))??;
                    if actual_hash != expected_oid {
                        let _ = fs::remove_file(&part_path).await;
                        return Err(anyhow!(
                            "文件 `{fname_clone}` LFS SHA-256 校验失败，已清理损坏临时文件"
                        ));
                    }
                }
            }
            if final_path.exists() {
                let _ = fs::remove_file(&final_path).await;
            }
            fs::rename(&part_path, &final_path).await?;
        }
    }

    Ok(())
}

async fn download_model_files(
    app: &AppHandle,
    registry: &ModelRegistry,
    model_id: &str,
    cancel: &Arc<AtomicBool>,
    pinned_commit_sha: Option<String>,
    pinned_snapshots: Option<Vec<ModelFileSnapshot>>,
) -> Result<()> {
    let info = registry
        .get_model(model_id)
        .ok_or_else(|| anyhow!("未知模型: {model_id}"))?;
    let target_dir = registry.model_dir(model_id);

    let (resolved_sha, resolved_snaps, tracked_rev) =
        resolve_hf_download_metadata(registry, model_id, &info, pinned_commit_sha, pinned_snapshots)
            .await;
    let effective_rev = resolved_sha
        .as_deref()
        .unwrap_or(&tracked_rev)
        .to_string();
    let snaps_by_path: HashMap<String, ModelFileSnapshot> = resolved_snaps
        .iter()
        .map(|s| (s.hf_path.clone(), s.clone()))
        .collect();

    let client = reqwest::Client::builder()
        .user_agent(format!("CineLingo/{}", env!("CARGO_PKG_VERSION")))
        .build()?;

    download_files_to_dir(
        app,
        &client,
        registry,
        model_id,
        &info.files,
        &target_dir,
        &effective_rev,
        &snaps_by_path,
        true,
        cancel,
    )
    .await?;

    // For Qwen3-ASR, also ensure sherpa-onnx Windows runtime DLLs are installed in isolated folder
    if info.engine == AsrEngineKind::Qwen3Asr || info.engine == AsrEngineKind::CohereTranscribe {
        ensure_sherpa_runtime(app, &client, registry, model_id, cancel).await?;
    }
    if info.engine == AsrEngineKind::LlamaGguf {
        ensure_zip_runtime(app, &client, registry, model_id, cancel, "llama-runtime", "llama-server.exe", "b13880", "https://github.com/ggml-org/llama.cpp/releases/download/b13880/llama-b13880-bin-win-cpu-x64.zip").await?;
    }
    if info.engine == AsrEngineKind::WhisperRs && !cfg!(feature = "whisper") {
        ensure_zip_runtime(app, &client, registry, model_id, cancel, "whisper-runtime", "whisper-server.exe", "b5907", "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-blas-bin-x64.zip").await?;
    }

    if let Some(hf_repo) = info.hf_repo.as_deref() {
        let existing = registry.db().get_model_version(model_id).ok().flatten();
        let now = chrono::Utc::now().to_rfc3339();
        let installed_files_json =
            serde_json::to_string(&resolved_snaps).unwrap_or_else(|_| "[]".into());
        let record = ModelVersionRecord {
            model_id: model_id.to_string(),
            hf_repo: hf_repo.to_string(),
            tracked_revision: tracked_rev,
            pinned: existing.as_ref().map(|v| v.pinned).unwrap_or(false),
            installed_commit_sha: resolved_sha.clone(),
            installed_files_json,
            installed_at: now.clone(),
            backup_commit_sha: existing.as_ref().and_then(|v| v.backup_commit_sha.clone()),
            backup_dir_name: existing.as_ref().and_then(|v| v.backup_dir_name.clone()),
            backup_bytes: existing.as_ref().map(|v| v.backup_bytes).unwrap_or(0),
            remote_commit_sha: resolved_sha,
            remote_checked_at: Some(now),
            has_update: false,
        };
        let _ = registry.db().upsert_model_version(&record);
    }

    Ok(())
}

async fn upgrade_model_staged(
    app: &AppHandle,
    registry: &ModelRegistry,
    asr: &AsrManager,
    model_id: &str,
    keep_backup: bool,
    cancel: &Arc<AtomicBool>,
) -> Result<()> {
    let info = registry
        .get_model(model_id)
        .ok_or_else(|| anyhow!("未知模型: {model_id}"))?;
    let hf_repo = info
        .hf_repo
        .clone()
        .ok_or_else(|| anyhow!("该模型不是 HuggingFace 模型，无法自动升级"))?;
    let existing_ver = registry.db().get_model_version(model_id)?;
    let tracked_rev = existing_ver
        .as_ref()
        .map(|v| v.tracked_revision.clone())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| info.hf_revision.clone());

    let meta_client = build_hf_client()?;
    let (new_commit_sha, remote_tree) =
        fetch_repo_commit_and_tree(&meta_client, &hf_repo, &tracked_rev).await?;
    let tree_map: HashMap<&str, _> = remote_tree.iter().map(|e| (e.path.as_str(), e)).collect();

    let mut new_snaps = Vec::with_capacity(info.files.len());
    let mut total_download_bytes = 0u64;
    for spec in &info.files {
        let entry = tree_map.get(spec.hf_path.as_str()).ok_or_else(|| {
            anyhow!(
                "远端版本 {} 中未找到模型文件 `{}`",
                short_sha(&new_commit_sha),
                spec.hf_path
            )
        })?;
        total_download_bytes = total_download_bytes.saturating_add(entry.size);
        new_snaps.push(ModelFileSnapshot {
            hf_path: entry.path.clone(),
            filename: spec.filename.clone(),
            oid: entry.oid.clone(),
            size: entry.size,
        });
    }

    // Disk space safety check when keeping a backup alongside the new weights
    if keep_backup && total_download_bytes > 0 {
        const SAFETY_MARGIN: u64 = 64 * 1024 * 1024;
        let required = total_download_bytes.saturating_add(SAFETY_MARGIN);
        let model_dir = registry.model_dir(model_id);
        let _ = fs::create_dir_all(&model_dir).await;
        if let Some(free_bytes) = query_free_disk_bytes(&model_dir) {
            if free_bytes < required {
                return Err(anyhow!(
                    "磁盘可用空间不足（需要约 {} MB，当前剩余 {} MB），请关闭「保留旧版备份」或先清理旧备份后重试。",
                    required / (1024 * 1024),
                    free_bytes / (1024 * 1024)
                ));
            }
        }
    }

    let staging_dir = registry
        .model_dir(model_id)
        .join(format!(".staging-{}", short_sha(&new_commit_sha)));
    let snaps_by_path: HashMap<String, ModelFileSnapshot> = new_snaps
        .iter()
        .map(|s| (s.hf_path.clone(), s.clone()))
        .collect();

    let dl_client = reqwest::Client::builder()
        .user_agent(format!("CineLingo/{}", env!("CARGO_PKG_VERSION")))
        .build()?;

    download_files_to_dir(
        app,
        &dl_client,
        registry,
        model_id,
        &info.files,
        &staging_dir,
        &new_commit_sha,
        &snaps_by_path,
        true,
        cancel,
    )
    .await?;

    if info.engine == AsrEngineKind::Qwen3Asr || info.engine == AsrEngineKind::CohereTranscribe {
        ensure_sherpa_runtime(app, &dl_client, registry, model_id, cancel).await?;
    }
    if info.engine == AsrEngineKind::LlamaGguf {
        ensure_zip_runtime(app, &dl_client, registry, model_id, cancel, "llama-runtime", "llama-server.exe", "b13880", "https://github.com/ggml-org/llama.cpp/releases/download/b13880/llama-b13880-bin-win-cpu-x64.zip").await?;
    }
    if info.engine == AsrEngineKind::WhisperRs && !cfg!(feature = "whisper") {
        ensure_zip_runtime(app, &dl_client, registry, model_id, cancel, "whisper-runtime", "whisper-server.exe", "b5907", "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-blas-bin-x64.zip").await?;
    }

    if asr.has_active_task() {
        return Err(anyhow!(
            "当前有正在进行的字幕识别任务，新版本已暂存校验完成，请在任务结束后重试升级。"
        ));
    }

    // Release any open .bin/.onnx handles held by the cached engine on Windows before swapping
    asr.evict_cached_engine(Some(model_id));

    registry.apply_staged_upgrade(model_id, &staging_dir, &new_commit_sha, &new_snaps, keep_backup)?;
    Ok(())
}

#[cfg(target_os = "windows")]
fn query_free_disk_bytes(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            lp_directory_name: *const u16,
            lp_free_bytes_available_to_caller: *mut u64,
            lp_total_number_of_bytes: *mut u64,
            lp_total_number_of_free_bytes: *mut u64,
        ) -> i32;
    }
    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut avail: u64 = 0;
    let mut total: u64 = 0;
    let mut free: u64 = 0;
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut avail, &mut total, &mut free) };
    if ok != 0 {
        Some(avail)
    } else {
        None
    }
}

#[cfg(not(target_os = "windows"))]
fn query_free_disk_bytes(_path: &Path) -> Option<u64> {
    None
}

const SHERPA_RUNTIME_VERSION: &str = "v2.0.4";


async fn ensure_zip_runtime(
    app: &AppHandle,
    client: &reqwest::Client,
    registry: &ModelRegistry,
    model_id: &str,
    cancel: &Arc<AtomicBool>,
    folder_name: &str,
    exe_name: &str,
    version_tag: &str,
    url: &str,
) -> Result<()> {
    let runtime_dir = registry
        .sherpa_runtime_dir()
        .parent()
        .unwrap_or(registry.sherpa_runtime_dir())
        .join(folder_name);
    let version_ok = fs::read_to_string(runtime_dir.join(".version"))
        .await
        .map(|s| s.trim() == version_tag)
        .unwrap_or(false);
    if version_ok && crate::asr::gguf_engine::find_runtime_binary(&runtime_dir, exe_name.trim_end_matches(".exe")).is_some() {
        return Ok(());
    }
    if cancel.load(Ordering::Relaxed) {
        return Err(anyhow!("已取消下载"));
    }
    fs::create_dir_all(&runtime_dir).await?;
    let archive_path = runtime_dir.join("runtime.zip.part");
    let resp = client.get(url).send().await.map_err(|e| anyhow!("下载运行库失败 ({url}): {e}"))?;
    if !resp.status().is_success() {
        return Err(anyhow!("下载运行库失败: HTTP {} ({url})", resp.status().as_u16()));
    }
    let total = resp.content_length().unwrap_or(0);
    let mut stream = resp.bytes_stream();
    let mut file = fs::File::create(&archive_path).await?;
    let mut downloaded: u64 = 0;
    let started = Instant::now();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            drop(file);
            let _ = fs::remove_file(&archive_path).await;
            return Err(anyhow!("已取消下载"));
        }
        let bytes = chunk.map_err(|e| anyhow!("读取运行库数据失败: {e}"))?;
        file.write_all(&bytes).await?;
        downloaded += bytes.len() as u64;
        let speed = downloaded as f64 / started.elapsed().as_secs_f64().max(0.05);
        let progress = if total > 0 { (downloaded as f64 / total as f64).clamp(0.0, 0.99) } else { 0.5 };
        let _ = app.emit("model:download-progress", ModelDownloadProgressEvent { model_id: model_id.to_string(), file_name: exe_name.to_string(), downloaded_bytes: downloaded, total_bytes: total, progress, speed_bps: speed, status: "downloading".into(), error: None });
    }
    file.flush().await?;
    drop(file);
    let archive_clone = archive_path.clone();
    let dir_clone = runtime_dir.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<()> {
        let mut cmd = std::process::Command::new("tar");
        cmd.arg("-xf").arg(&archive_clone).arg("-C").arg(&dir_clone);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let status = cmd.status().map_err(|e| anyhow!("调用系统 tar 解压运行库失败: {e}"))?;
        if !status.success() {
            return Err(anyhow!("解压运行库失败 (tar exit={status})"));
        }
        Ok(())
    }).await.map_err(|e| anyhow!("解压任务异常: {e}"))??;
    let _ = fs::remove_file(&archive_path).await;
    fs::write(runtime_dir.join(".version"), version_tag).await?;
    Ok(())
}

async fn ensure_sherpa_runtime(
    app: &AppHandle,
    client: &reqwest::Client,
    registry: &ModelRegistry,
    model_id: &str,
    cancel: &Arc<AtomicBool>,
) -> Result<()> {
    let runtime_dir = registry.sherpa_runtime_dir().to_path_buf();
    let c_api_ok = fs::metadata(runtime_dir.join("sherpa-onnx-c-api.dll"))
        .await
        .map(|m| m.is_file() && m.len() > 0)
        .unwrap_or(false);
    let ort_ok = fs::metadata(runtime_dir.join("onnxruntime.dll"))
        .await
        .map(|m| m.is_file() && m.len() > 0)
        .unwrap_or(false);
    let version_ok = fs::read_to_string(runtime_dir.join(".version"))
        .await
        .map(|s| s.trim() == SHERPA_RUNTIME_VERSION)
        .unwrap_or(false);
    if c_api_ok && ort_ok && version_ok {
        return Ok(());
    }

    fs::create_dir_all(&runtime_dir).await?;
    let archive_name = format!(
        "sherpa-onnx-{SHERPA_RUNTIME_VERSION}-win-x64-shared-MD-Release-no-tts-lib.tar.bz2"
    );
    let github_url = format!(
        "https://github.com/k2-fsa/sherpa-onnx/releases/download/{SHERPA_RUNTIME_VERSION}/{archive_name}"
    );
    let urls = vec![github_url];

    let archive_path = runtime_dir.join(format!("{archive_name}.part"));
    let mut last_err: Option<anyhow::Error> = None;
    let mut downloaded_ok = false;

    for url in urls {
        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("已取消下载"));
        }
        let resp = match client.get(&url).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                last_err = Some(anyhow!("HTTP {} ({url})", r.status().as_u16()));
                continue;
            }
            Err(e) => {
                last_err = Some(anyhow!("{e} ({url})"));
                continue;
            }
        };

        let total_bytes = resp.content_length().unwrap_or(0);
        let mut file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&archive_path)
            .await?;

        let mut downloaded = 0u64;
        let started = Instant::now();
        let mut last_emit = Instant::now();
        let mut stream = resp.bytes_stream();

        while let Some(chunk_res) = stream.next().await {
            if cancel.load(Ordering::Relaxed) {
                return Err(anyhow!("已取消下载"));
            }
            let chunk = chunk_res.context("读取 sherpa-onnx 运行库数据流失败")?;
            file.write_all(&chunk).await?;
            downloaded += chunk.len() as u64;

            if last_emit.elapsed().as_millis() >= 150 || downloaded == total_bytes {
                last_emit = Instant::now();
                let elapsed = started.elapsed().as_secs_f64().max(0.05);
                let _ = app.emit(
                    "model:download-progress",
                    ModelDownloadProgressEvent {
                        model_id: model_id.to_string(),
                        file_name: "sherpa-onnx 运行库 (~7.8 MB)".into(),
                        downloaded_bytes: downloaded,
                        total_bytes,
                        progress: 0.96,
                        speed_bps: downloaded as f64 / elapsed,
                        status: "downloading".into(),
                        error: None,
                    },
                );
            }
        }
        file.flush().await?;
        drop(file);
        downloaded_ok = true;
        break;
    }

    if !downloaded_ok {
        return Err(anyhow!(
            "下载 sherpa-onnx 运行库失败: {}",
            last_err
                .map(|e| e.to_string())
                .unwrap_or_else(|| "未知网络错误".into())
        ));
    }

    // Extract .dll files from .tar.bz2 into runtime_dir on a blocking thread
    let archive_clone = archive_path.clone();
    let runtime_clone = runtime_dir.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<()> {
        use std::io::Write as _;

        let tar_file = std::fs::File::open(&archive_clone)?;
        let decoder = bzip2::read::BzDecoder::new(tar_file);
        let mut archive = tar::Archive::new(decoder);
        for entry in archive.entries()? {
            let mut entry = entry?;
            if !entry.header().entry_type().is_file() {
                continue;
            }
            let path = entry.path()?.into_owned();
            if path.extension().and_then(|e| e.to_str()) == Some("dll") {
                if let Some(fname) = path.file_name() {
                    let dest = runtime_clone.join(fname);
                    let mut tmp_name = fname.to_os_string();
                    tmp_name.push(".tmp");
                    let tmp_dest = runtime_clone.join(tmp_name);

                    let copy_res = (|| -> Result<u64> {
                        let mut out = std::fs::File::create(&tmp_dest)?;
                        let written = std::io::copy(&mut entry, &mut out)?;
                        out.flush()?;
                        Ok(written)
                    })();
                    let written = match copy_res {
                        Ok(n) => n,
                        Err(e) => {
                            let _ = std::fs::remove_file(&tmp_dest);
                            return Err(e);
                        }
                    };

                    let actual_len = std::fs::metadata(&tmp_dest)
                        .map(|m| m.len())
                        .unwrap_or(0);
                    if written == 0 || actual_len == 0 {
                        let _ = std::fs::remove_file(&tmp_dest);
                        return Err(anyhow!(
                            "解压 sherpa-onnx 运行库文件 `{}` 得到空文件",
                            fname.to_string_lossy()
                        ));
                    }

                    if dest.exists() {
                        if let Err(e) = std::fs::remove_file(&dest) {
                            let _ = std::fs::remove_file(&tmp_dest);
                            return Err(e).with_context(|| {
                                format!(
                                    "无法替换旧运行库文件 `{}`（可能正被占用，请重启应用后重试）",
                                    dest.display()
                                )
                            });
                        }
                    }
                    if let Err(e) = std::fs::rename(&tmp_dest, &dest) {
                        let _ = std::fs::remove_file(&tmp_dest);
                        return Err(e).with_context(|| {
                            format!("重命名运行库文件 `{}` 失败", dest.display())
                        });
                    }
                }
            }
        }

        for required in ["sherpa-onnx-c-api.dll", "onnxruntime.dll"] {
            let p = runtime_clone.join(required);
            let ok = std::fs::metadata(&p)
                .map(|m| m.is_file() && m.len() > 0)
                .unwrap_or(false);
            if !ok {
                return Err(anyhow!(
                    "解压后的 sherpa-onnx 运行库缺少关键文件 `{required}`"
                ));
            }
        }

        std::fs::write(runtime_clone.join(".version"), SHERPA_RUNTIME_VERSION)
            .context("写入 sherpa-onnx 运行库版本标记失败")?;
        let _ = std::fs::remove_file(&archive_clone);
        Ok(())
    })
    .await
    .map_err(|e| anyhow!("解压 sherpa-onnx 运行库失败: {e}"))??;

    Ok(())
}

fn extract_file_from_tar_xz(
    archive_path: &std::path::Path,
    final_path: &std::path::Path,
    target_filename: &str,
) -> Result<()> {
    use std::io::Write as _;

    let target_basename = std::path::Path::new(target_filename)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(target_filename);

    let mut input = std::io::BufReader::new(
        std::fs::File::open(archive_path)
            .with_context(|| format!("打开归档文件失败: {}", archive_path.display()))?,
    );
    let mut tar_bytes = Vec::new();
    if let Err(e) = lzma_rs::xz_decompress(&mut input, &mut tar_bytes) {
        drop(input);
        let _ = std::fs::remove_file(archive_path);
        return Err(anyhow!("解压 .tar.xz 归档失败: {e}"));
    }
    drop(input);

    let mut archive = tar::Archive::new(std::io::Cursor::new(tar_bytes));
    let extract_part_path = PathBuf::from(format!("{}.part", final_path.display()));
    let mut found = false;

    for entry in archive.entries().context("读取 tar 归档条目失败")? {
        let mut entry = entry.context("解析 tar 归档条目失败")?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let entry_path = entry.path().context("读取 tar 条目路径失败")?.into_owned();
        let entry_name = entry_path.file_name().and_then(|n| n.to_str());
        if entry_name != Some(target_basename) {
            continue;
        }

        let copy_res = (|| -> Result<u64> {
            let mut out = std::fs::File::create(&extract_part_path).with_context(|| {
                format!("创建解压临时文件失败: {}", extract_part_path.display())
            })?;
            let written = std::io::copy(&mut entry, &mut out)
                .context("写入解压目标文件失败")?;
            out.flush()?;
            Ok(written)
        })();

        let written = match copy_res {
            Ok(n) => n,
            Err(e) => {
                let _ = std::fs::remove_file(&extract_part_path);
                return Err(e);
            }
        };

        let actual_len = std::fs::metadata(&extract_part_path)
            .map(|m| m.len())
            .unwrap_or(0);
        if written == 0 || actual_len == 0 {
            let _ = std::fs::remove_file(&extract_part_path);
            return Err(anyhow!("从归档解压出的文件 `{target_filename}` 为空"));
        }

        if final_path.exists() {
            if let Err(e) = std::fs::remove_file(final_path) {
                let _ = std::fs::remove_file(&extract_part_path);
                return Err(e).with_context(|| {
                    format!("无法替换已有文件 `{}`", final_path.display())
                });
            }
        }
        if let Err(e) = std::fs::rename(&extract_part_path, final_path) {
            let _ = std::fs::remove_file(&extract_part_path);
            return Err(e).with_context(|| {
                format!("原子重命名解压文件 `{}` 失败", final_path.display())
            });
        }

        found = true;
        break;
    }

    let _ = std::fs::remove_file(archive_path);

    if !found {
        return Err(anyhow!(
            "归档 `{}` 中未找到目标文件 `{target_filename}`",
            archive_path.display()
        ));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_reqwest_client_builds_without_panic() {
        let client = reqwest::Client::builder()
            .user_agent("CineLingo/0.1.0")
            .build();
        assert!(client.is_ok(), "reqwest client failed to build: {:?}", client.err());
    }

    #[test]
    fn test_extract_file_from_tar_xz() {
        let base_tmp = std::env::temp_dir().join(format!(
            "cinelingo_tar_xz_test_{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&base_tmp).unwrap();

        let payload = b"mock-vibrato-system-dic-zst-bytes";
        let mut tar_buf = Vec::new();
        {
            let mut builder = tar::Builder::new(&mut tar_buf);
            let mut header = tar::Header::new_gnu();
            header.set_size(payload.len() as u64);
            header.set_cksum();
            builder
                .append_data(
                    &mut header,
                    "unidic-cwj-3_1_1+compact/system.dic.zst",
                    &payload[..],
                )
                .unwrap();
            builder.finish().unwrap();
        }

        let final_path = base_tmp.join("system.dic.zst");
        let archive_path = PathBuf::from(format!("{}.tar.xz.part", final_path.display()));
        {
            let mut xz_out = std::fs::File::create(&archive_path).unwrap();
            let mut tar_reader = std::io::Cursor::new(tar_buf);
            lzma_rs::xz_compress(&mut tar_reader, &mut xz_out).unwrap();
        }

        extract_file_from_tar_xz(&archive_path, &final_path, "system.dic.zst").unwrap();

        assert!(!archive_path.exists(), "temp .tar.xz.part should be removed");
        assert!(final_path.exists(), "extracted system.dic.zst should exist");
        assert_eq!(std::fs::read(&final_path).unwrap(), payload);

        let _ = std::fs::remove_dir_all(&base_tmp);
    }
}
