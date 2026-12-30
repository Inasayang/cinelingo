use crate::{
    db::{Database, DecodedAudioInfo},
    media::decoder::{AudioDecoder, SymphoniaAudioDecoder, TARGET_SAMPLE_RATE},
};
use anyhow::{anyhow, Context, Result};
use serde::Serialize;
use std::{
    fs::{self, File},
    io::{BufReader, BufWriter, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, RwLock,
    },
};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

const WAV_HEADER_SIZE: u64 = 44;

#[derive(Debug, Clone, Serialize)]
pub struct AudioDecodeStatusEvent {
    pub task_id: String,
    pub file_hash: String,
    pub stage: String,
    pub message: String,
    pub progress: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AudioDecodeDoneEvent {
    pub task_id: String,
    pub file_hash: String,
    pub info: DecodedAudioInfo,
    pub from_cache: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AudioDecodeErrorEvent {
    pub task_id: String,
    pub file_hash: String,
    pub message: String,
}

struct DecodeCleanupGuard {
    active_cancel: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    cancel: Arc<AtomicBool>,
}

impl Drop for DecodeCleanupGuard {
    fn drop(&mut self) {
        let mut slot = self.active_cancel.lock().unwrap();
        if let Some(current) = slot.as_ref() {
            if Arc::ptr_eq(current, &self.cancel) {
                *slot = None;
            }
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct AudioCacheMigrationStats {
    pub moved_files: usize,
    pub skipped_files: usize,
    pub moved_bytes: u64,
}

struct CachedPcmEntry {
    file_hash: String,
    wav_path: String,
    samples: Arc<Vec<f32>>,
}

pub struct AudioCacheManager {
    default_dir: PathBuf,
    cache_dir: RwLock<PathBuf>,
    db: Arc<Database>,
    active_cancel: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    hot_pcm: Arc<Mutex<Option<CachedPcmEntry>>>,
}

impl AudioCacheManager {
    pub fn new(default_dir: PathBuf, db: Arc<Database>) -> Result<Self> {
        let configured_dir = db
            .get_setting("audio_cache_dir")
            .ok()
            .flatten()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);

        let active_dir = match configured_dir {
            Some(dir) if fs::create_dir_all(&dir).is_ok() => dir,
            _ => {
                fs::create_dir_all(&default_dir).with_context(|| {
                    format!("创建音频缓存目录失败: {}", default_dir.display())
                })?;
                default_dir.clone()
            }
        };

        Ok(Self {
            default_dir,
            cache_dir: RwLock::new(active_dir),
            db,
            active_cancel: Arc::new(Mutex::new(None)),
            hot_pcm: Arc::new(Mutex::new(None)),
        })
    }

    pub fn cache_dir(&self) -> PathBuf {
        self.cache_dir
            .read()
            .expect("cache_dir lock poisoned")
            .clone()
    }

    pub fn default_dir(&self) -> &Path {
        &self.default_dir
    }

    pub fn is_custom_cache_dir(&self) -> bool {
        self.cache_dir() != self.default_dir
    }

    pub fn has_default_dir_legacy_cache(&self) -> bool {
        if !self.is_custom_cache_dir() || paths_equal(&self.cache_dir(), &self.default_dir) {
            return false;
        }
        let Ok(entries) = fs::read_dir(&self.default_dir) else {
            return false;
        };
        entries.flatten().any(|entry| {
            let path = entry.path();
            let is_wav = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("wav"))
                .unwrap_or(false);
            is_wav
                && path.is_file()
                && fs::metadata(&path)
                    .map(|m| m.len() > WAV_HEADER_SIZE)
                    .unwrap_or(false)
        })
    }

    pub fn has_active_decode(&self) -> bool {
        self.active_cancel.lock().unwrap().is_some()
    }

    pub fn set_cache_dir(&self, new_dir: &Path) -> Result<PathBuf> {
        self.set_cache_dir_with_migration(new_dir, false)
            .map(|(path, _)| path)
    }

    pub fn set_cache_dir_with_migration(
        &self,
        new_dir: &Path,
        migrate: bool,
    ) -> Result<(PathBuf, AudioCacheMigrationStats)> {
        let trimmed = new_dir.to_string_lossy().trim().to_string();
        if trimmed.is_empty() {
            return Err(anyhow!("音频缓存目录不能为空"));
        }
        let target = PathBuf::from(trimmed);
        fs::create_dir_all(&target).map_err(|e| {
            anyhow!(
                "无法创建或访问所选目录 ({}): {e}",
                target.display()
            )
        })?;

        let probe = target.join(format!(".cinelingo_write_test_{}", Uuid::new_v4()));
        fs::write(&probe, b"ok").map_err(|e| {
            anyhow!(
                "所选目录没有写入权限 ({}): {e}",
                target.display()
            )
        })?;
        let _ = fs::remove_file(&probe);

        let old_dir = self.cache_dir();
        let stats = if migrate && !paths_equal(&old_dir, &target) {
            self.migrate_cache_between(&old_dir, &target)?
        } else {
            AudioCacheMigrationStats::default()
        };

        self.db
            .set_setting("audio_cache_dir", &target.to_string_lossy())?;
        *self.cache_dir.write().expect("cache_dir lock poisoned") = target.clone();
        Ok((target, stats))
    }

    pub fn reset_cache_dir(&self) -> Result<PathBuf> {
        self.reset_cache_dir_with_migration(false)
            .map(|(path, _)| path)
    }

    pub fn reset_cache_dir_with_migration(
        &self,
        migrate: bool,
    ) -> Result<(PathBuf, AudioCacheMigrationStats)> {
        fs::create_dir_all(&self.default_dir).with_context(|| {
            format!("创建音频缓存目录失败: {}", self.default_dir.display())
        })?;
        let old_dir = self.cache_dir();
        let stats = if migrate && !paths_equal(&old_dir, &self.default_dir) {
            self.migrate_cache_between(&old_dir, &self.default_dir)?
        } else {
            AudioCacheMigrationStats::default()
        };
        self.db.delete_setting("audio_cache_dir")?;
        *self.cache_dir.write().expect("cache_dir lock poisoned") = self.default_dir.clone();
        Ok((self.default_dir.clone(), stats))
    }

    pub fn migrate_from_default_dir(&self) -> Result<AudioCacheMigrationStats> {
        if !self.is_custom_cache_dir() {
            return Ok(AudioCacheMigrationStats::default());
        }
        let target = self.cache_dir();
        self.migrate_cache_between(&self.default_dir, &target)
    }

    fn migrate_cache_between(
        &self,
        from_dir: &Path,
        to_dir: &Path,
    ) -> Result<AudioCacheMigrationStats> {
        if !from_dir.is_dir() || paths_equal(from_dir, to_dir) {
            return Ok(AudioCacheMigrationStats::default());
        }
        fs::create_dir_all(to_dir)
            .with_context(|| format!("创建目标音频缓存目录失败: {}", to_dir.display()))?;

        let mut stats = AudioCacheMigrationStats::default();
        for entry in fs::read_dir(from_dir)
            .with_context(|| format!("读取源音频缓存目录失败: {}", from_dir.display()))?
        {
            let entry = entry?;
            let src_wav = entry.path();
            if !entry.file_type()?.is_file() {
                continue;
            }
            let is_wav = src_wav
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("wav"))
                .unwrap_or(false);
            if !is_wav {
                continue;
            }
            let src_len = fs::metadata(&src_wav)?.len();
            if src_len <= WAV_HEADER_SIZE {
                continue;
            }

            let dst_wav = to_dir.join(entry.file_name());
            let file_hash = src_wav.file_stem().and_then(|s| s.to_str());
            let dst_exists_valid = dst_wav.is_file()
                && fs::metadata(&dst_wav)
                    .map(|m| m.len() > WAV_HEADER_SIZE)
                    .unwrap_or(false);

            if dst_exists_valid {
                stats.skipped_files += 1;
                if let Some(hash) = file_hash {
                    self.db
                        .update_audio_cache_path(hash, &dst_wav.to_string_lossy())?;
                }
            } else {
                let part_path = part_path_for(&dst_wav);
                let copied = match fs::copy(&src_wav, &part_path) {
                    Ok(n) => n,
                    Err(e) => {
                        let _ = fs::remove_file(&part_path);
                        return Err(anyhow!(
                            "复制缓存音频文件失败 ({} -> {}): {e}",
                            src_wav.display(),
                            dst_wav.display()
                        ));
                    }
                };
                if copied != src_len {
                    let _ = fs::remove_file(&part_path);
                    return Err(anyhow!(
                        "缓存音频文件复制完整性校验失败 ({}): 期望 {} 字节，实际 {} 字节",
                        dst_wav.display(),
                        src_len,
                        copied
                    ));
                }
                if dst_wav.exists() {
                    let _ = fs::remove_file(&dst_wav);
                }
                if let Err(e) = fs::rename(&part_path, &dst_wav) {
                    let _ = fs::remove_file(&part_path);
                    return Err(anyhow!(
                        "原子替换缓存音频文件失败 ({} -> {}): {e}",
                        part_path.display(),
                        dst_wav.display()
                    ));
                }
                if let Some(hash) = file_hash {
                    self.db
                        .update_audio_cache_path(hash, &dst_wav.to_string_lossy())?;
                }
                fs::remove_file(&src_wav).with_context(|| {
                    format!("清理源缓存音频文件失败: {}", src_wav.display())
                })?;
                stats.moved_files += 1;
                stats.moved_bytes += copied;
            }
        }

        Ok(stats)
    }

    fn wav_path_for(&self, file_hash: &str) -> PathBuf {
        self.cache_dir().join(format!("{file_hash}.wav"))
    }

    pub fn get_valid_cache(
        &self,
        file_hash: &str,
        db: &Database,
    ) -> Result<Option<DecodedAudioInfo>> {
        get_valid_cache_entry(file_hash, db)
    }

    pub fn load_samples_16k(&self, wav_path: &Path) -> Result<Vec<f32>> {
        let file = File::open(wav_path)
            .with_context(|| format!("无法打开缓存 WAV 文件: {}", wav_path.display()))?;
        let mut reader = BufReader::with_capacity(256 * 1024, file);

        let mut riff_header = [0u8; 12];
        reader
            .read_exact(&mut riff_header)
            .with_context(|| format!("读取 WAV 文件头失败: {}", wav_path.display()))?;

        if &riff_header[0..4] != b"RIFF" || &riff_header[8..12] != b"WAVE" {
            return Err(anyhow!("无效的 WAV 文件头: {}", wav_path.display()));
        }

        let mut chunk_header = [0u8; 8];
        let mut fmt_checked = false;

        loop {
            match reader.read_exact(&mut chunk_header) {
                Ok(()) => {}
                Err(err) if err.kind() == std::io::ErrorKind::UnexpectedEof => {
                    return Err(anyhow!("WAV 文件缺少 data 块: {}", wav_path.display()));
                }
                Err(err) => {
                    return Err(err)
                        .with_context(|| format!("读取 WAV 块头失败: {}", wav_path.display()));
                }
            }

            let chunk_id = &chunk_header[0..4];
            let chunk_size = u32::from_le_bytes([
                chunk_header[4],
                chunk_header[5],
                chunk_header[6],
                chunk_header[7],
            ]);

            if chunk_id == b"fmt " {
                if chunk_size < 16 {
                    return Err(anyhow!("WAV fmt 块大小无效: {chunk_size}"));
                }
                let mut fmt_buf = vec![0u8; chunk_size as usize];
                reader
                    .read_exact(&mut fmt_buf)
                    .with_context(|| format!("读取 WAV fmt 块失败: {}", wav_path.display()))?;

                let audio_format = u16::from_le_bytes([fmt_buf[0], fmt_buf[1]]);
                let channels = u16::from_le_bytes([fmt_buf[2], fmt_buf[3]]);
                let sample_rate =
                    u32::from_le_bytes([fmt_buf[4], fmt_buf[5], fmt_buf[6], fmt_buf[7]]);
                let bits_per_sample = u16::from_le_bytes([fmt_buf[14], fmt_buf[15]]);

                if audio_format != 1 {
                    return Err(anyhow!(
                        "不支持的 WAV 编码格式 (期望 PCM=1，实际 {audio_format})"
                    ));
                }
                if channels != 1 {
                    return Err(anyhow!("期望单声道 16kHz 缓存 WAV，实际声道数: {channels}"));
                }
                if sample_rate != TARGET_SAMPLE_RATE {
                    return Err(anyhow!(
                        "期望 {}Hz 缓存 WAV，实际采样率: {}Hz",
                        TARGET_SAMPLE_RATE,
                        sample_rate
                    ));
                }
                if bits_per_sample != 16 {
                    return Err(anyhow!("期望 16-bit 缓存 WAV，实际位深: {bits_per_sample}"));
                }

                fmt_checked = true;
                if chunk_size % 2 == 1 {
                    reader.seek(SeekFrom::Current(1))?;
                }
            } else if chunk_id == b"data" {
                if !fmt_checked {
                    return Err(anyhow!(
                        "WAV 文件在 data 块之前缺少 fmt 块: {}",
                        wav_path.display()
                    ));
                }

                let byte_len = (chunk_size as usize) & !1;
                let num_samples = byte_len / 2;
                let mut samples = Vec::with_capacity(num_samples);
                let mut buf = vec![0u8; 256 * 1024];
                let mut remaining = byte_len;
                const INV_I16_SCALE: f32 = 1.0_f32 / 32768.0_f32;

                while remaining > 0 {
                    let to_read = remaining.min(buf.len());
                    reader
                        .read_exact(&mut buf[..to_read])
                        .with_context(|| format!("读取 WAV PCM 数据失败: {}", wav_path.display()))?;
                    samples.extend(buf[..to_read].chunks_exact(2).map(|pair| {
                        let sample = i16::from_le_bytes([pair[0], pair[1]]);
                        (sample as f32) * INV_I16_SCALE
                    }));
                    remaining -= to_read;
                }

                return Ok(samples);
            } else {
                let skip_bytes = (chunk_size as i64) + ((chunk_size % 2) as i64);
                reader
                    .seek(SeekFrom::Current(skip_bytes))
                    .with_context(|| format!("跳过 WAV 扩展块失败: {}", wav_path.display()))?;
            }
        }
    }

    pub fn decode_and_save_sync(
        &self,
        db: &Database,
        file_path: &Path,
        file_hash: &str,
        force_redecode: bool,
        cancel: &Arc<AtomicBool>,
        on_progress: &mut dyn FnMut(f64, Option<f64>),
    ) -> Result<(Arc<Vec<f32>>, DecodedAudioInfo, bool)> {
        self.decode_and_save_streaming_sync(
            db,
            file_path,
            file_hash,
            force_redecode,
            cancel,
            on_progress,
            &mut |_| Ok(()),
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn decode_and_save_streaming_sync(
        &self,
        db: &Database,
        file_path: &Path,
        file_hash: &str,
        force_redecode: bool,
        cancel: &Arc<AtomicBool>,
        on_progress: &mut dyn FnMut(f64, Option<f64>),
        on_16k_chunk: &mut dyn FnMut(&[f32]) -> Result<()>,
    ) -> Result<(Arc<Vec<f32>>, DecodedAudioInfo, bool)> {
        if !force_redecode {
            if let Some(info) = self.get_valid_cache(file_hash, db)? {
                if cancel.load(Ordering::Relaxed) {
                    return Err(anyhow!("任务已取消"));
                }
                if let Some(cached) = self.hot_pcm.lock().unwrap().as_ref().and_then(|entry| {
                    if entry.file_hash == file_hash && entry.wav_path == info.wav_path {
                        Some(Arc::clone(&entry.samples))
                    } else {
                        None
                    }
                }) {
                    return Ok((cached, info, true));
                }
                let samples = Arc::new(self.load_samples_16k(Path::new(&info.wav_path))?);
                *self.hot_pcm.lock().unwrap() = Some(CachedPcmEntry {
                    file_hash: file_hash.to_string(),
                    wav_path: info.wav_path.clone(),
                    samples: Arc::clone(&samples),
                });
                return Ok((samples, info, true));
            }
        }

        let decoder = SymphoniaAudioDecoder;
        let decoded =
            decoder.decode_to_16k_mono_streaming(file_path, cancel, on_progress, on_16k_chunk)?;

        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("任务已取消"));
        }

        let wav_path = self.wav_path_for(file_hash);
        let file_size_bytes = write_pcm16_wav_atomic(&wav_path, &decoded.samples_16k)?;

        let info = DecodedAudioInfo {
            file_hash: file_hash.to_string(),
            wav_path: wav_path.to_string_lossy().to_string(),
            duration_sec: decoded.duration_sec,
            source_sample_rate: decoded.source_sample_rate,
            source_channels: decoded.source_channels,
            file_size_bytes,
            created_at: chrono::Utc::now().to_rfc3339(),
        };
        db.upsert_audio_cache(&info)?;

        let samples = Arc::new(decoded.samples_16k);
        *self.hot_pcm.lock().unwrap() = Some(CachedPcmEntry {
            file_hash: file_hash.to_string(),
            wav_path: info.wav_path.clone(),
            samples: Arc::clone(&samples),
        });

        Ok((samples, info, false))
    }

    pub fn start_decode(
        &self,
        app: AppHandle,
        db: Arc<Database>,
        file_path: String,
        file_hash: String,
        force_redecode: bool,
    ) -> Result<String> {
        self.cancel_current();

        let task_id = Uuid::new_v4().to_string();
        let cancel = Arc::new(AtomicBool::new(false));
        *self.active_cancel.lock().unwrap() = Some(Arc::clone(&cancel));

        let cache_dir = self.cache_dir();
        let task_id_clone = task_id.clone();
        let active_cancel = Arc::clone(&self.active_cancel);
        let hot_pcm = Arc::clone(&self.hot_pcm);

        tauri::async_runtime::spawn_blocking(move || {
            let _cleanup = DecodeCleanupGuard {
                active_cancel,
                cancel: Arc::clone(&cancel),
            };

            let result = run_decode_task(
                &app,
                &db,
                &cache_dir,
                &hot_pcm,
                &task_id_clone,
                &file_path,
                &file_hash,
                force_redecode,
                &cancel,
            );

            if let Err(err) = result {
                if cancel.load(Ordering::Relaxed) {
                    let _ = app.emit(
                        "audio:decode-status",
                        AudioDecodeStatusEvent {
                            task_id: task_id_clone,
                            file_hash,
                            stage: "cancelled".into(),
                            message: "已取消音频解码".into(),
                            progress: 0.0,
                        },
                    );
                } else {
                    tracing::error!("Audio decode task failed: {err:#}");
                    let _ = app.emit(
                        "audio:decode-error",
                        AudioDecodeErrorEvent {
                            task_id: task_id_clone,
                            file_hash,
                            message: err.to_string(),
                        },
                    );
                }
            }
        });

        Ok(task_id)
    }

    pub fn cancel_current(&self) {
        if let Some(flag) = self.active_cancel.lock().unwrap().as_ref() {
            flag.store(true, Ordering::Relaxed);
        }
    }

    pub fn delete_cache(&self, file_hash: &str, db: &Database) -> Result<()> {
        let default_wav = self.wav_path_for(file_hash);

        if let Some(info) = db.get_audio_cache(file_hash)? {
            let stored_path = PathBuf::from(&info.wav_path);
            if stored_path.exists() {
                fs::remove_file(&stored_path).with_context(|| {
                    format!("删除缓存音频文件失败: {}", stored_path.display())
                })?;
            }
        }

        if default_wav.exists() {
            fs::remove_file(&default_wav)
                .with_context(|| format!("删除缓存音频文件失败: {}", default_wav.display()))?;
        }

        let part_path = part_path_for(&default_wav);
        if part_path.exists() {
            let _ = fs::remove_file(&part_path);
        }

        if let Ok(mut hot) = self.hot_pcm.lock() {
            if hot.as_ref().is_some_and(|e| e.file_hash == file_hash) {
                *hot = None;
            }
        }

        db.delete_audio_cache(file_hash)?;
        Ok(())
    }
}

fn paths_equal(a: &Path, b: &Path) -> bool {
    if a == b {
        return true;
    }
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(ca), Ok(cb)) => ca == cb,
        _ => false,
    }
}

fn part_path_for(path: &Path) -> PathBuf {
    let mut part_os = path.as_os_str().to_os_string();
    part_os.push(".part");
    PathBuf::from(part_os)
}

fn get_valid_cache_entry(file_hash: &str, db: &Database) -> Result<Option<DecodedAudioInfo>> {
    let Some(info) = db.get_audio_cache(file_hash)? else {
        return Ok(None);
    };

    let wav_path = Path::new(&info.wav_path);
    let valid = wav_path.is_file()
        && fs::metadata(wav_path)
            .map(|m| m.len() > WAV_HEADER_SIZE)
            .unwrap_or(false);

    if valid {
        Ok(Some(info))
    } else {
        db.delete_audio_cache(file_hash)?;
        Ok(None)
    }
}

#[allow(clippy::too_many_arguments)]
fn run_decode_task(
    app: &AppHandle,
    db: &Arc<Database>,
    cache_dir: &Path,
    hot_pcm: &Arc<Mutex<Option<CachedPcmEntry>>>,
    task_id: &str,
    file_path: &str,
    file_hash: &str,
    force_redecode: bool,
    cancel: &Arc<AtomicBool>,
) -> Result<()> {
    if !force_redecode {
        if let Some(info) = get_valid_cache_entry(file_hash, db)? {
            let _ = app.emit(
                "audio:decode-done",
                AudioDecodeDoneEvent {
                    task_id: task_id.to_string(),
                    file_hash: file_hash.to_string(),
                    info,
                    from_cache: true,
                },
            );
            return Ok(());
        }
    }

    let _ = app.emit(
        "audio:decode-status",
        AudioDecodeStatusEvent {
            task_id: task_id.to_string(),
            file_hash: file_hash.to_string(),
            stage: "decoding".into(),
            message: "正在解码并提取 16kHz 音频...".into(),
            progress: 0.05,
        },
    );

    let decoder = SymphoniaAudioDecoder;
    let decoded = decoder.decode_to_16k_mono(Path::new(file_path), cancel, &mut |cur_sec, total_sec| {
        let (progress, message) = match total_sec {
            Some(total) if total > 0.0 => {
                let ratio = (cur_sec / total).clamp(0.0, 1.0);
                let progress = 0.05 + ratio * 0.85;
                (
                    progress,
                    format!("正在解码音频 {:.0}s / {:.0}s", cur_sec, total),
                )
            }
            _ => {
                let progress = (0.05 + (cur_sec / 600.0).min(0.80)).min(0.85);
                (progress, format!("正在解码音频 {:.0}s", cur_sec))
            }
        };

        let _ = app.emit(
            "audio:decode-status",
            AudioDecodeStatusEvent {
                task_id: task_id.to_string(),
                file_hash: file_hash.to_string(),
                stage: "decoding".into(),
                message,
                progress,
            },
        );
    })?;

    if cancel.load(Ordering::Relaxed) {
        return Err(anyhow!("任务已取消"));
    }

    let _ = app.emit(
        "audio:decode-status",
        AudioDecodeStatusEvent {
            task_id: task_id.to_string(),
            file_hash: file_hash.to_string(),
            stage: "decoding".into(),
            message: "正在写入 16kHz 音频缓存...".into(),
            progress: 0.95,
        },
    );

    let wav_path = cache_dir.join(format!("{file_hash}.wav"));
    let file_size_bytes = write_pcm16_wav_atomic(&wav_path, &decoded.samples_16k)?;

    if cancel.load(Ordering::Relaxed) {
        return Err(anyhow!("任务已取消"));
    }

    let info = DecodedAudioInfo {
        file_hash: file_hash.to_string(),
        wav_path: wav_path.to_string_lossy().to_string(),
        duration_sec: decoded.duration_sec,
        source_sample_rate: decoded.source_sample_rate,
        source_channels: decoded.source_channels,
        file_size_bytes,
        created_at: chrono::Utc::now().to_rfc3339(),
    };
    db.upsert_audio_cache(&info)?;

    if let Ok(mut hot) = hot_pcm.lock() {
        *hot = Some(CachedPcmEntry {
            file_hash: file_hash.to_string(),
            wav_path: info.wav_path.clone(),
            samples: Arc::new(decoded.samples_16k),
        });
    }

    let _ = app.emit(
        "audio:decode-done",
        AudioDecodeDoneEvent {
            task_id: task_id.to_string(),
            file_hash: file_hash.to_string(),
            info,
            from_cache: false,
        },
    );

    Ok(())
}

pub fn write_pcm16_wav_atomic(path: &Path, samples_16k: &[f32]) -> Result<u64> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("创建音频缓存目录失败: {}", parent.display()))?;
    }

    let num_channels: u16 = 1;
    let sample_rate: u32 = TARGET_SAMPLE_RATE;
    let bits_per_sample: u16 = 16;
    let byte_rate: u32 = sample_rate * (num_channels as u32) * (bits_per_sample as u32 / 8);
    let block_align: u16 = num_channels * (bits_per_sample / 8);
    let data_bytes_u64 = (samples_16k.len() as u64) * 2;
    if data_bytes_u64 > (u32::MAX as u64 - 36) {
        return Err(anyhow!("音频数据超过标准 WAV 4GB 大小限制"));
    }
    let data_bytes = data_bytes_u64 as u32;
    let riff_size = 36u32 + data_bytes;

    let part_path = part_path_for(path);

    let write_res: Result<()> = (|| {
        let file = File::create(&part_path)
            .with_context(|| format!("创建临时 WAV 文件失败: {}", part_path.display()))?;
        let mut writer = BufWriter::with_capacity(256 * 1024, file);

        let mut header = [0u8; 44];
        header[0..4].copy_from_slice(b"RIFF");
        header[4..8].copy_from_slice(&riff_size.to_le_bytes());
        header[8..12].copy_from_slice(b"WAVE");
        header[12..16].copy_from_slice(b"fmt ");
        header[16..20].copy_from_slice(&16u32.to_le_bytes());
        header[20..22].copy_from_slice(&1u16.to_le_bytes()); // PCM
        header[22..24].copy_from_slice(&num_channels.to_le_bytes());
        header[24..28].copy_from_slice(&sample_rate.to_le_bytes());
        header[28..32].copy_from_slice(&byte_rate.to_le_bytes());
        header[32..34].copy_from_slice(&block_align.to_le_bytes());
        header[34..36].copy_from_slice(&bits_per_sample.to_le_bytes());
        header[36..40].copy_from_slice(b"data");
        header[40..44].copy_from_slice(&data_bytes.to_le_bytes());
        writer.write_all(&header)?;

        const CHUNK_SAMPLES: usize = 65_536;
        let mut byte_buf = vec![0u8; CHUNK_SAMPLES * 2];
        for chunk in samples_16k.chunks(CHUNK_SAMPLES) {
            let out_slice = &mut byte_buf[..chunk.len() * 2];
            for (&sample, dst) in chunk.iter().zip(out_slice.chunks_exact_mut(2)) {
                let quantized = (sample.clamp(-1.0, 1.0) * 32767.0).round() as i16;
                let le = quantized.to_le_bytes();
                dst[0] = le[0];
                dst[1] = le[1];
            }
            writer.write_all(out_slice)?;
        }

        writer.flush()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&part_path);
        return Err(err);
    }

    if path.exists() {
        fs::remove_file(path)
            .with_context(|| format!("移除旧音频缓存文件失败: {}", path.display()))?;
    }

    fs::rename(&part_path, path).with_context(|| {
        format!(
            "原子替换音频缓存文件失败: {} -> {}",
            part_path.display(),
            path.display()
        )
    })?;

    Ok(WAV_HEADER_SIZE + data_bytes_u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_test_dir(prefix: &str) -> PathBuf {
        std::env::temp_dir().join(format!("{prefix}_{}", Uuid::new_v4()))
    }

    #[test]
    fn test_write_and_load_pcm16_wav_roundtrip() {
        let dir = temp_test_dir("cinelingo_wav_rt");
        let db = Arc::new(Database::open(&dir.join("test.db")).unwrap());
        let manager = AudioCacheManager::new(dir.join("cache"), Arc::clone(&db)).unwrap();
        let wav_path = dir.join("roundtrip.wav");

        let input: Vec<f32> = (0..1600)
            .map(|i| {
                let t = i as f32 / TARGET_SAMPLE_RATE as f32;
                (2.0 * std::f32::consts::PI * 440.0 * t).sin() * 0.85
            })
            .chain([-1.5_f32, -1.0, 0.0, 1.0, 1.5])
            .collect();

        let written_size = write_pcm16_wav_atomic(&wav_path, &input).unwrap();
        assert_eq!(written_size, WAV_HEADER_SIZE + (input.len() as u64) * 2);
        assert_eq!(fs::metadata(&wav_path).unwrap().len(), written_size);

        let loaded = manager.load_samples_16k(&wav_path).unwrap();
        assert_eq!(loaded.len(), input.len());

        for (orig, got) in input.iter().zip(loaded.iter()) {
            let expected = orig.clamp(-1.0, 1.0);
            assert!(
                (expected - got).abs() < 1e-3,
                "sample mismatch: expected {expected}, got {got}"
            );
        }

        // Verify atomic overwrite replaces existing target cleanly
        let shorter = vec![0.25_f32; 32];
        let overwritten_size = write_pcm16_wav_atomic(&wav_path, &shorter).unwrap();
        assert_eq!(overwritten_size, WAV_HEADER_SIZE + 64);
        let loaded2 = manager.load_samples_16k(&wav_path).unwrap();
        assert_eq!(loaded2.len(), 32);

        drop(manager);
        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_load_samples_16k_skips_non_data_chunks() {
        let dir = temp_test_dir("cinelingo_wav_junk");
        let db = Arc::new(Database::open(&dir.join("test.db")).unwrap());
        let manager = AudioCacheManager::new(dir.join("cache"), Arc::clone(&db)).unwrap();
        let wav_path = dir.join("with_junk.wav");

        let junk = b"abc"; // odd length (3 bytes + 1 pad byte)
        let samples_i16: [i16; 4] = [0, 16384, -16384, 32767];
        let data_bytes = (samples_i16.len() * 2) as u32;
        let riff_size = 4 + (8 + 16) + (8 + 4) + (8 + data_bytes);

        let mut f = File::create(&wav_path).unwrap();
        f.write_all(b"RIFF").unwrap();
        f.write_all(&riff_size.to_le_bytes()).unwrap();
        f.write_all(b"WAVE").unwrap();
        f.write_all(b"fmt ").unwrap();
        f.write_all(&16u32.to_le_bytes()).unwrap();
        f.write_all(&1u16.to_le_bytes()).unwrap();
        f.write_all(&1u16.to_le_bytes()).unwrap();
        f.write_all(&TARGET_SAMPLE_RATE.to_le_bytes()).unwrap();
        f.write_all(&(TARGET_SAMPLE_RATE * 2).to_le_bytes()).unwrap();
        f.write_all(&2u16.to_le_bytes()).unwrap();
        f.write_all(&16u16.to_le_bytes()).unwrap();
        f.write_all(b"JUNK").unwrap();
        f.write_all(&(junk.len() as u32).to_le_bytes()).unwrap();
        f.write_all(junk).unwrap();
        f.write_all(&[0u8]).unwrap(); // pad byte
        f.write_all(b"data").unwrap();
        f.write_all(&data_bytes.to_le_bytes()).unwrap();
        for s in samples_i16 {
            f.write_all(&s.to_le_bytes()).unwrap();
        }
        drop(f);

        let loaded = manager.load_samples_16k(&wav_path).unwrap();
        assert_eq!(loaded.len(), 4);
        assert!((loaded[0] - 0.0).abs() < 1e-6);
        assert!((loaded[1] - 0.5).abs() < 1e-6);
        assert!((loaded[2] + 0.5).abs() < 1e-6);
        assert!((loaded[3] - (32767.0 / 32768.0)).abs() < 1e-6);

        drop(manager);
        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_get_valid_cache_and_delete_cache() {
        let dir = temp_test_dir("cinelingo_cache_mgr");
        let db_path = dir.join("test.db");
        let cache_dir = dir.join("audio_cache");

        let db = Arc::new(Database::open(&db_path).unwrap());
        let manager = AudioCacheManager::new(cache_dir.clone(), Arc::clone(&db)).unwrap();

        let hash = "deadbeef01";
        let wav_path = cache_dir.join(format!("{hash}.wav"));
        let size = write_pcm16_wav_atomic(&wav_path, &[0.1, -0.1, 0.2, -0.2]).unwrap();

        let info = DecodedAudioInfo {
            file_hash: hash.into(),
            wav_path: wav_path.to_string_lossy().to_string(),
            duration_sec: 4.0 / TARGET_SAMPLE_RATE as f64,
            source_sample_rate: 44_100,
            source_channels: 2,
            file_size_bytes: size,
            created_at: "2026-01-01T00:00:00Z".into(),
        };
        db.upsert_audio_cache(&info).unwrap();

        // Valid cache hit
        let hit = manager.get_valid_cache(hash, &db).unwrap();
        assert!(hit.is_some());
        assert_eq!(hit.unwrap().file_size_bytes, size);

        // Delete cache removes both file and DB row
        manager.delete_cache(hash, &db).unwrap();
        assert!(!wav_path.exists());
        assert!(db.get_audio_cache(hash).unwrap().is_none());

        // Stale DB row (missing file) is cleaned up by get_valid_cache
        db.upsert_audio_cache(&info).unwrap();
        assert!(manager.get_valid_cache(hash, &db).unwrap().is_none());
        assert!(db.get_audio_cache(hash).unwrap().is_none());

        // Header-only (<= 44 bytes) file is treated as invalid and cleaned up from DB
        fs::write(&wav_path, [0u8; 44]).unwrap();
        db.upsert_audio_cache(&info).unwrap();
        assert!(manager.get_valid_cache(hash, &db).unwrap().is_none());
        assert!(db.get_audio_cache(hash).unwrap().is_none());

        drop(manager);
        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_custom_audio_cache_dir_persistence_and_reset() {
        let base_tmp = temp_test_dir("cinelingo_audio_cache_dir");
        let db_path = base_tmp.join("test.db");
        let default_dir = base_tmp.join("default_audio_cache");
        let custom_dir = base_tmp.join("custom_audio_cache");

        let db = Arc::new(Database::open(&db_path).unwrap());
        let manager = AudioCacheManager::new(default_dir.clone(), Arc::clone(&db)).unwrap();
        assert_eq!(manager.cache_dir(), default_dir);
        assert_eq!(manager.default_dir(), default_dir.as_path());
        assert!(!manager.is_custom_cache_dir());
        assert!(!manager.has_active_decode());

        // Reject empty path
        assert!(manager.set_cache_dir(Path::new("   ")).is_err());

        // Set custom cache dir
        let set_res = manager.set_cache_dir(&custom_dir).unwrap();
        assert_eq!(set_res, custom_dir);
        assert_eq!(manager.cache_dir(), custom_dir);
        assert!(manager.is_custom_cache_dir());
        assert_eq!(
            manager.wav_path_for("abc123"),
            custom_dir.join("abc123.wav")
        );

        // Reload manager with same DB to verify persistence
        let reloaded = AudioCacheManager::new(default_dir.clone(), Arc::clone(&db)).unwrap();
        assert_eq!(reloaded.cache_dir(), custom_dir);
        assert!(reloaded.is_custom_cache_dir());

        // Reset back to default
        let reset_res = reloaded.reset_cache_dir().unwrap();
        assert_eq!(reset_res, default_dir);
        assert_eq!(reloaded.cache_dir(), default_dir);
        assert!(!reloaded.is_custom_cache_dir());

        // Reload again to confirm reset persisted
        let reloaded_after_reset =
            AudioCacheManager::new(default_dir.clone(), Arc::clone(&db)).unwrap();
        assert_eq!(reloaded_after_reset.cache_dir(), default_dir);
        assert!(!reloaded_after_reset.is_custom_cache_dir());

        drop(reloaded_after_reset);
        drop(reloaded);
        drop(manager);
        drop(db);
        let _ = fs::remove_dir_all(&base_tmp);
    }

    #[test]
    fn test_audio_cache_dir_migration_updates_sqlite_paths() {
        let base_tmp = temp_test_dir("cinelingo_audio_cache_migrate");
        let db_path = base_tmp.join("test.db");
        let default_dir = base_tmp.join("default_audio_cache");
        let custom_dir = base_tmp.join("custom_audio_cache");

        let db = Arc::new(Database::open(&db_path).unwrap());
        let manager = AudioCacheManager::new(default_dir.clone(), Arc::clone(&db)).unwrap();

        let hash_a = "migrate_hash_a";
        let wav_a_old = default_dir.join(format!("{hash_a}.wav"));
        let size_a = write_pcm16_wav_atomic(&wav_a_old, &[0.1, -0.2, 0.3, -0.4]).unwrap();
        db.upsert_audio_cache(&DecodedAudioInfo {
            file_hash: hash_a.into(),
            wav_path: wav_a_old.to_string_lossy().to_string(),
            duration_sec: 4.0 / TARGET_SAMPLE_RATE as f64,
            source_sample_rate: 48_000,
            source_channels: 2,
            file_size_bytes: size_a,
            created_at: "2026-01-01T00:00:00Z".into(),
        })
        .unwrap();

        // Migrate to custom_dir
        let (new_dir, stats) = manager
            .set_cache_dir_with_migration(&custom_dir, true)
            .unwrap();
        assert_eq!(new_dir, custom_dir);
        assert_eq!(stats.moved_files, 1);
        assert_eq!(stats.skipped_files, 0);
        assert_eq!(stats.moved_bytes, size_a);

        let wav_a_new = custom_dir.join(format!("{hash_a}.wav"));
        assert!(wav_a_new.is_file());
        assert!(!wav_a_old.exists());

        let hit_a = manager.get_valid_cache(hash_a, &db).unwrap().unwrap();
        assert_eq!(hit_a.wav_path, wav_a_new.to_string_lossy());
        assert!(!manager.has_default_dir_legacy_cache());

        // Simulate legacy cache file remaining in default_dir while custom_dir is active
        let hash_b = "migrate_hash_b";
        let wav_b_old = default_dir.join(format!("{hash_b}.wav"));
        let size_b = write_pcm16_wav_atomic(&wav_b_old, &[0.5, -0.5, 0.25, -0.25]).unwrap();
        db.upsert_audio_cache(&DecodedAudioInfo {
            file_hash: hash_b.into(),
            wav_path: wav_b_old.to_string_lossy().to_string(),
            duration_sec: 4.0 / TARGET_SAMPLE_RATE as f64,
            source_sample_rate: 44_100,
            source_channels: 1,
            file_size_bytes: size_b,
            created_at: "2026-01-02T00:00:00Z".into(),
        })
        .unwrap();

        assert!(manager.has_default_dir_legacy_cache());

        let legacy_stats = manager.migrate_from_default_dir().unwrap();
        assert_eq!(legacy_stats.moved_files, 1);
        assert_eq!(legacy_stats.skipped_files, 0);
        assert_eq!(legacy_stats.moved_bytes, size_b);
        assert!(!manager.has_default_dir_legacy_cache());

        let wav_b_new = custom_dir.join(format!("{hash_b}.wav"));
        assert!(wav_b_new.is_file());
        assert!(!wav_b_old.exists());
        let hit_b = manager.get_valid_cache(hash_b, &db).unwrap().unwrap();
        assert_eq!(hit_b.wav_path, wav_b_new.to_string_lossy());

        drop(manager);
        drop(db);
        let _ = fs::remove_dir_all(&base_tmp);
    }
}
