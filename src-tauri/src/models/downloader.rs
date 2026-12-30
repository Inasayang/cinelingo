use crate::{asr::AsrEngineKind, models::ModelRegistry};
use anyhow::{anyhow, Context, Result};
use futures_util::StreamExt;
use reqwest::header::RANGE;
use serde::Serialize;
use std::{
    collections::HashMap,
    path::PathBuf,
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
        let info = registry
            .get_model(&model_id)
            .ok_or_else(|| anyhow!("未知模型: {model_id}"))?
            .clone();

        let cancel = Arc::new(AtomicBool::new(false));
        {
            let mut guard = self.active_cancels.lock().unwrap();
            if let Some(old) = guard.insert(model_id.clone(), Arc::clone(&cancel)) {
                old.store(true, Ordering::Relaxed);
            }
        }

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
            let res = download_model_files(&app, &registry, &info.id, &cancel).await;
            downloader_ref
                .active_cancels
                .lock()
                .unwrap()
                .remove(&model_id);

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
        });

        Ok(())
    }
}

async fn download_model_files(
    app: &AppHandle,
    registry: &ModelRegistry,
    model_id: &str,
    cancel: &Arc<AtomicBool>,
) -> Result<()> {
    let info = registry
        .get_model(model_id)
        .ok_or_else(|| anyhow!("未知模型: {model_id}"))?;
    let target_dir = registry.model_dir(model_id);
    fs::create_dir_all(&target_dir).await?;

    let client = reqwest::Client::builder()
        .user_agent("CineLingo/0.1.0")
        .build()?;

    let total_files = info.files.len().max(1);
    for (idx, file_spec) in info.files.iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("已取消下载"));
        }

        let final_path = target_dir.join(&file_spec.filename);
        if let Some(parent) = final_path.parent() {
            fs::create_dir_all(parent).await?;
        }
        if final_path.exists()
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
            registry.build_download_url(file_spec)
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
            if final_path.exists() {
                let _ = fs::remove_file(&final_path).await;
            }
            fs::rename(&part_path, &final_path).await?;
        }
    }

    // For Qwen3-ASR, also ensure sherpa-onnx Windows runtime DLLs are installed in isolated folder
    if info.engine == AsrEngineKind::Qwen3Asr {
        ensure_sherpa_runtime(app, &client, registry, model_id, cancel).await?;
    }

    Ok(())
}

const SHERPA_RUNTIME_VERSION: &str = "v2.0.4";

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
