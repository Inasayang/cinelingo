use crate::asr::{TranscriptSegment, WordTimestamp};
use anyhow::{Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{
    borrow::Cow,
    collections::HashMap,
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
    sync::Mutex,
};

#[derive(Debug, Clone)]
pub struct StoredSegment {
    pub segment_index: usize,
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub language: Option<String>,
    pub emotion: Option<String>,
    pub event: Option<String>,
    pub words: Vec<WordTimestamp>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentVideo {
    pub file_hash: String,
    pub file_path: String,
    pub file_name: String,
    pub duration_sec: f64,
    pub last_position_sec: f64,
    pub last_model_id: Option<String>,
    pub last_language: Option<String>,
    pub last_opened_at: String,
    pub cached_models: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedTranscriptMeta {
    pub model_id: String,
    pub language: String,
    pub segment_count: usize,
    pub bookmarked_count: usize,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecodedAudioInfo {
    pub file_hash: String,
    pub wav_path: String,
    pub duration_sec: f64,
    pub source_sample_rate: u32,
    pub source_channels: usize,
    pub file_size_bytes: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomModelRecord {
    pub id: String,
    pub name: String,
    pub engine: String,
    pub category: String,
    pub precision: String,
    pub supported_languages: String,
    pub short_lang_hint: String,
    pub default_language_hint: Option<String>,
    pub description: String,
    pub size_label: String,
    pub ram_hint: String,
    pub recommended_for: String,
    pub entry_file: String,
    pub files_json: String,
    pub hf_repo: String,
    pub hf_revision: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelVersionRecord {
    pub model_id: String,
    pub hf_repo: String,
    pub tracked_revision: String,
    pub pinned: bool,
    pub installed_commit_sha: Option<String>,
    pub installed_files_json: String,
    pub installed_at: String,
    pub backup_commit_sha: Option<String>,
    pub backup_dir_name: Option<String>,
    pub backup_bytes: u64,
    pub remote_commit_sha: Option<String>,
    pub remote_checked_at: Option<String>,
    pub has_update: bool,
}

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(db_path: &Path) -> Result<Self> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(db_path)
            .with_context(|| format!("打开 SQLite 数据库失败: {}", db_path.display()))?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA temp_store = MEMORY;
            PRAGMA cache_size = -16384;
            PRAGMA mmap_size = 67108864;
            PRAGMA busy_timeout = 5000;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS videos (
                file_hash TEXT PRIMARY KEY,
                file_path TEXT NOT NULL,
                file_name TEXT NOT NULL,
                duration_sec REAL NOT NULL DEFAULT 0.0,
                last_position_sec REAL NOT NULL DEFAULT 0.0,
                last_model_id TEXT,
                last_language TEXT,
                last_opened_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS transcripts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                file_hash TEXT NOT NULL,
                model_id TEXT NOT NULL,
                language TEXT NOT NULL,
                created_at TEXT NOT NULL,
                UNIQUE(file_hash, model_id, language)
            );

            CREATE TABLE IF NOT EXISTS segments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                transcript_id INTEGER NOT NULL,
                segment_index INTEGER NOT NULL,
                start_sec REAL NOT NULL,
                end_sec REAL NOT NULL,
                text TEXT NOT NULL,
                language TEXT,
                emotion TEXT,
                event TEXT,
                words_json TEXT NOT NULL DEFAULT '[]',
                bookmarked INTEGER NOT NULL DEFAULT 0,
                note TEXT NOT NULL DEFAULT '',
                FOREIGN KEY(transcript_id) REFERENCES transcripts(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_segments_transcript ON segments(transcript_id, segment_index);
            CREATE INDEX IF NOT EXISTS idx_videos_last_opened ON videos(last_opened_at DESC);
            CREATE INDEX IF NOT EXISTS idx_transcripts_file_hash ON transcripts(file_hash);

            CREATE TABLE IF NOT EXISTS audio_cache (
                file_hash TEXT PRIMARY KEY,
                wav_path TEXT NOT NULL,
                duration_sec REAL NOT NULL,
                source_sample_rate INTEGER NOT NULL,
                source_channels INTEGER NOT NULL,
                file_size_bytes INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS custom_models (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                engine TEXT NOT NULL,
                category TEXT NOT NULL,
                precision TEXT NOT NULL,
                supported_languages TEXT NOT NULL,
                short_lang_hint TEXT NOT NULL,
                default_language_hint TEXT,
                description TEXT NOT NULL,
                size_label TEXT NOT NULL,
                ram_hint TEXT NOT NULL,
                recommended_for TEXT NOT NULL,
                entry_file TEXT NOT NULL,
                files_json TEXT NOT NULL,
                hf_repo TEXT NOT NULL,
                hf_revision TEXT NOT NULL DEFAULT 'main',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS model_versions (
                model_id TEXT PRIMARY KEY,
                hf_repo TEXT NOT NULL,
                tracked_revision TEXT NOT NULL DEFAULT 'main',
                pinned INTEGER NOT NULL DEFAULT 0,
                installed_commit_sha TEXT,
                installed_files_json TEXT NOT NULL,
                installed_at TEXT NOT NULL,
                backup_commit_sha TEXT,
                backup_dir_name TEXT,
                backup_bytes INTEGER NOT NULL DEFAULT 0,
                remote_commit_sha TEXT,
                remote_checked_at TEXT,
                has_update INTEGER NOT NULL DEFAULT 0
            );
            ",
        )?;

        Self::ensure_column_exists(
            &conn,
            "custom_models",
            "hf_revision",
            "TEXT NOT NULL DEFAULT 'main'",
        )?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn ensure_column_exists(
        conn: &Connection,
        table: &str,
        column: &str,
        definition: &str,
    ) -> Result<()> {
        let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
        let exists = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(|r| r.ok())
            .any(|name| name == column);
        drop(stmt);
        if !exists {
            conn.execute(
                &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
                [],
            )?;
        }
        Ok(())
    }

    pub fn list_custom_models(&self) -> Result<Vec<CustomModelRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, engine, category, precision, supported_languages,
                    short_lang_hint, default_language_hint, description, size_label,
                    ram_hint, recommended_for, entry_file, files_json, hf_repo,
                    hf_revision, created_at
             FROM custom_models
             ORDER BY created_at DESC, id ASC",
        )?;
        let rows = stmt
            .query_map([], |row| {
                Ok(CustomModelRecord {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    engine: row.get(2)?,
                    category: row.get(3)?,
                    precision: row.get(4)?,
                    supported_languages: row.get(5)?,
                    short_lang_hint: row.get(6)?,
                    default_language_hint: row.get(7)?,
                    description: row.get(8)?,
                    size_label: row.get(9)?,
                    ram_hint: row.get(10)?,
                    recommended_for: row.get(11)?,
                    entry_file: row.get(12)?,
                    files_json: row.get(13)?,
                    hf_repo: row.get(14)?,
                    hf_revision: row.get(15)?,
                    created_at: row.get(16)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn upsert_custom_model(&self, record: &CustomModelRecord) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO custom_models (
                id, name, engine, category, precision, supported_languages,
                short_lang_hint, default_language_hint, description, size_label,
                ram_hint, recommended_for, entry_file, files_json, hf_repo,
                hf_revision, created_at
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6,
                ?7, ?8, ?9, ?10,
                ?11, ?12, ?13, ?14, ?15,
                ?16, ?17
             )
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                engine = excluded.engine,
                category = excluded.category,
                precision = excluded.precision,
                supported_languages = excluded.supported_languages,
                short_lang_hint = excluded.short_lang_hint,
                default_language_hint = excluded.default_language_hint,
                description = excluded.description,
                size_label = excluded.size_label,
                ram_hint = excluded.ram_hint,
                recommended_for = excluded.recommended_for,
                entry_file = excluded.entry_file,
                files_json = excluded.files_json,
                hf_repo = excluded.hf_repo,
                hf_revision = excluded.hf_revision",
            params![
                record.id,
                record.name,
                record.engine,
                record.category,
                record.precision,
                record.supported_languages,
                record.short_lang_hint,
                record.default_language_hint,
                record.description,
                record.size_label,
                record.ram_hint,
                record.recommended_for,
                record.entry_file,
                record.files_json,
                record.hf_repo,
                record.hf_revision,
                record.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn delete_custom_model(&self, model_id: &str) -> Result<bool> {
        let conn = self.conn.lock().unwrap();
        let affected = conn.execute("DELETE FROM custom_models WHERE id = ?1", params![model_id])?;
        Ok(affected > 0)
    }

    pub fn get_model_version(&self, model_id: &str) -> Result<Option<ModelVersionRecord>> {
        let conn = self.conn.lock().unwrap();
        let row = conn
            .query_row(
                "SELECT model_id, hf_repo, tracked_revision, pinned, installed_commit_sha,
                        installed_files_json, installed_at, backup_commit_sha, backup_dir_name,
                        backup_bytes, remote_commit_sha, remote_checked_at, has_update
                 FROM model_versions
                 WHERE model_id = ?1",
                params![model_id],
                |row| {
                    Ok(ModelVersionRecord {
                        model_id: row.get(0)?,
                        hf_repo: row.get(1)?,
                        tracked_revision: row.get(2)?,
                        pinned: row.get::<_, i64>(3)? != 0,
                        installed_commit_sha: row.get(4)?,
                        installed_files_json: row.get(5)?,
                        installed_at: row.get(6)?,
                        backup_commit_sha: row.get(7)?,
                        backup_dir_name: row.get(8)?,
                        backup_bytes: row.get::<_, i64>(9)?.max(0) as u64,
                        remote_commit_sha: row.get(10)?,
                        remote_checked_at: row.get(11)?,
                        has_update: row.get::<_, i64>(12)? != 0,
                    })
                },
            )
            .optional()?;
        Ok(row)
    }

    pub fn list_model_versions(&self) -> Result<Vec<ModelVersionRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT model_id, hf_repo, tracked_revision, pinned, installed_commit_sha,
                    installed_files_json, installed_at, backup_commit_sha, backup_dir_name,
                    backup_bytes, remote_commit_sha, remote_checked_at, has_update
             FROM model_versions",
        )?;
        let rows = stmt
            .query_map([], |row| {
                Ok(ModelVersionRecord {
                    model_id: row.get(0)?,
                    hf_repo: row.get(1)?,
                    tracked_revision: row.get(2)?,
                    pinned: row.get::<_, i64>(3)? != 0,
                    installed_commit_sha: row.get(4)?,
                    installed_files_json: row.get(5)?,
                    installed_at: row.get(6)?,
                    backup_commit_sha: row.get(7)?,
                    backup_dir_name: row.get(8)?,
                    backup_bytes: row.get::<_, i64>(9)?.max(0) as u64,
                    remote_commit_sha: row.get(10)?,
                    remote_checked_at: row.get(11)?,
                    has_update: row.get::<_, i64>(12)? != 0,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn upsert_model_version(&self, record: &ModelVersionRecord) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO model_versions (
                model_id, hf_repo, tracked_revision, pinned, installed_commit_sha,
                installed_files_json, installed_at, backup_commit_sha, backup_dir_name,
                backup_bytes, remote_commit_sha, remote_checked_at, has_update
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5,
                ?6, ?7, ?8, ?9,
                ?10, ?11, ?12, ?13
             )
             ON CONFLICT(model_id) DO UPDATE SET
                hf_repo = excluded.hf_repo,
                tracked_revision = excluded.tracked_revision,
                pinned = excluded.pinned,
                installed_commit_sha = excluded.installed_commit_sha,
                installed_files_json = excluded.installed_files_json,
                installed_at = excluded.installed_at,
                backup_commit_sha = excluded.backup_commit_sha,
                backup_dir_name = excluded.backup_dir_name,
                backup_bytes = excluded.backup_bytes,
                remote_commit_sha = excluded.remote_commit_sha,
                remote_checked_at = excluded.remote_checked_at,
                has_update = excluded.has_update",
            params![
                record.model_id,
                record.hf_repo,
                record.tracked_revision,
                if record.pinned { 1_i64 } else { 0_i64 },
                record.installed_commit_sha,
                record.installed_files_json,
                record.installed_at,
                record.backup_commit_sha,
                record.backup_dir_name,
                record.backup_bytes as i64,
                record.remote_commit_sha,
                record.remote_checked_at,
                if record.has_update { 1_i64 } else { 0_i64 },
            ],
        )?;
        Ok(())
    }

    pub fn delete_model_version(&self, model_id: &str) -> Result<bool> {
        let conn = self.conn.lock().unwrap();
        let affected = conn.execute(
            "DELETE FROM model_versions WHERE model_id = ?1",
            params![model_id],
        )?;
        Ok(affected > 0)
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        let val = conn
            .query_row(
                "SELECT value FROM app_settings WHERE key = ?1",
                params![key],
                |row| row.get::<_, String>(0),
            )
            .optional()?;
        Ok(val)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn delete_setting(&self, key: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM app_settings WHERE key = ?1", params![key])?;
        Ok(())
    }

    pub fn get_audio_cache(&self, file_hash: &str) -> Result<Option<DecodedAudioInfo>> {
        let conn = self.conn.lock().unwrap();
        let info = conn
            .query_row(
                "SELECT file_hash, wav_path, duration_sec, source_sample_rate,
                        source_channels, file_size_bytes, created_at
                 FROM audio_cache
                 WHERE file_hash = ?1",
                params![file_hash],
                |row| {
                    Ok(DecodedAudioInfo {
                        file_hash: row.get(0)?,
                        wav_path: row.get(1)?,
                        duration_sec: row.get(2)?,
                        source_sample_rate: row.get::<_, i64>(3)?.max(0) as u32,
                        source_channels: row.get::<_, i64>(4)?.max(0) as usize,
                        file_size_bytes: row.get::<_, i64>(5)?.max(0) as u64,
                        created_at: row.get(6)?,
                    })
                },
            )
            .optional()?;
        Ok(info)
    }

    pub fn upsert_audio_cache(&self, info: &DecodedAudioInfo) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO audio_cache
                 (file_hash, wav_path, duration_sec, source_sample_rate, source_channels, file_size_bytes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(file_hash) DO UPDATE SET
                 wav_path = excluded.wav_path,
                 duration_sec = excluded.duration_sec,
                 source_sample_rate = excluded.source_sample_rate,
                 source_channels = excluded.source_channels,
                 file_size_bytes = excluded.file_size_bytes,
                 created_at = excluded.created_at",
            params![
                info.file_hash,
                info.wav_path,
                info.duration_sec,
                info.source_sample_rate as i64,
                info.source_channels as i64,
                info.file_size_bytes as i64,
                info.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn delete_audio_cache(&self, file_hash: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM audio_cache WHERE file_hash = ?1",
            params![file_hash],
        )?;
        Ok(())
    }

    pub fn update_audio_cache_path(&self, file_hash: &str, new_wav_path: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE audio_cache SET wav_path = ?1 WHERE file_hash = ?2",
            params![new_wav_path, file_hash],
        )?;
        Ok(())
    }

    pub fn upsert_video_opened(&self, file_hash: &str, file_path: &str) -> Result<RecentVideo> {
        let now = chrono::Utc::now().to_rfc3339();
        let file_name = Path::new(file_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();

        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO videos (file_hash, file_path, file_name, last_opened_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(file_hash) DO UPDATE SET
               file_path = excluded.file_path,
               file_name = excluded.file_name,
               last_opened_at = excluded.last_opened_at",
            params![file_hash, file_path, file_name, now],
        )?;

        let cached_models = query_cached_models(&conn, file_hash)?;
        let video = conn.query_row(
            "SELECT file_hash, file_path, file_name, duration_sec, last_position_sec,
                    last_model_id, last_language, last_opened_at
             FROM videos WHERE file_hash = ?1",
            params![file_hash],
            |row| {
                Ok(RecentVideo {
                    file_hash: row.get(0)?,
                    file_path: row.get(1)?,
                    file_name: row.get(2)?,
                    duration_sec: row.get(3)?,
                    last_position_sec: row.get(4)?,
                    last_model_id: row.get(5)?,
                    last_language: row.get(6)?,
                    last_opened_at: row.get(7)?,
                    cached_models: cached_models.clone(),
                })
            },
        )?;
        Ok(video)
    }

    pub fn save_playback_position(
        &self,
        file_hash: &str,
        position_sec: f64,
        duration_sec: Option<f64>,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        if let Some(dur) = duration_sec {
            conn.execute(
                "UPDATE videos SET last_position_sec = ?1, duration_sec = ?2 WHERE file_hash = ?3",
                params![position_sec, dur, file_hash],
            )?;
        } else {
            conn.execute(
                "UPDATE videos SET last_position_sec = ?1 WHERE file_hash = ?2",
                params![position_sec, file_hash],
            )?;
        }
        Ok(())
    }

    pub fn list_recent_videos(&self, limit: usize) -> Result<Vec<RecentVideo>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare_cached(
            "SELECT file_hash, file_path, file_name, duration_sec, last_position_sec,
                    last_model_id, last_language, last_opened_at
             FROM videos
             ORDER BY last_opened_at DESC
             LIMIT ?1",
        )?;

        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok(RecentVideo {
                file_hash: row.get(0)?,
                file_path: row.get(1)?,
                file_name: row.get(2)?,
                duration_sec: row.get(3)?,
                last_position_sec: row.get(4)?,
                last_model_id: row.get(5)?,
                last_language: row.get(6)?,
                last_opened_at: row.get(7)?,
                cached_models: Vec::new(),
            })
        })?;

        let mut list = Vec::new();
        for item in rows {
            list.push(item?);
        }
        if list.is_empty() {
            return Ok(list);
        }

        // Fetch cached models for all recent videos in a single batch query (eliminates N+1)
        let placeholders = std::iter::repeat("?")
            .take(list.len())
            .collect::<Vec<_>>()
            .join(", ");
        let sql = format!(
            "SELECT DISTINCT file_hash, model_id FROM transcripts WHERE file_hash IN ({placeholders})"
        );
        let mut models_stmt = conn.prepare(&sql)?;
        let hash_params: Vec<&dyn rusqlite::ToSql> = list
            .iter()
            .map(|v| &v.file_hash as &dyn rusqlite::ToSql)
            .collect();
        let model_rows = models_stmt.query_map(hash_params.as_slice(), |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;

        let mut models_by_hash: HashMap<String, Vec<String>> = HashMap::with_capacity(list.len());
        for row in model_rows {
            let (hash, model_id) = row?;
            models_by_hash.entry(hash).or_default().push(model_id);
        }

        for video in &mut list {
            if let Some(models) = models_by_hash.remove(&video.file_hash) {
                video.cached_models = models;
            }
        }
        Ok(list)
    }

    pub fn save_transcript(
        &self,
        file_hash: &str,
        file_path: &str,
        duration_sec: f64,
        model_id: &str,
        language: &str,
        segments: &[StoredSegment],
    ) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        let file_name = Path::new(file_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();

        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;

        tx.execute(
            "INSERT INTO videos (file_hash, file_path, file_name, duration_sec, last_model_id, last_language, last_opened_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(file_hash) DO UPDATE SET
               file_path = excluded.file_path,
               duration_sec = CASE WHEN excluded.duration_sec > 0 THEN excluded.duration_sec ELSE videos.duration_sec END,
               last_model_id = excluded.last_model_id,
               last_language = excluded.last_language,
               last_opened_at = excluded.last_opened_at",
            params![file_hash, file_path, file_name, duration_sec, model_id, language, now],
        )?;

        tx.execute(
            "DELETE FROM transcripts WHERE file_hash = ?1 AND model_id = ?2 AND language = ?3",
            params![file_hash, model_id, language],
        )?;

        tx.execute(
            "INSERT INTO transcripts (file_hash, model_id, language, created_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![file_hash, model_id, language, now],
        )?;
        let transcript_id = tx.last_insert_rowid();

        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO segments
                 (transcript_id, segment_index, start_sec, end_sec, text, language, emotion, event, words_json, bookmarked, note)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, '')",
            )?;
            for seg in segments {
                let words_json: Cow<'_, str> = if seg.words.is_empty() {
                    Cow::Borrowed("[]")
                } else {
                    Cow::Owned(serde_json::to_string(&seg.words)?)
                };
                stmt.execute(params![
                    transcript_id,
                    seg.segment_index as i64,
                    seg.start,
                    seg.end,
                    seg.text,
                    seg.language,
                    seg.emotion,
                    seg.event,
                    words_json.as_ref(),
                ])?;
            }
        }

        tx.commit()?;
        Ok(())
    }

    pub fn load_transcript(
        &self,
        file_hash: &str,
        model_id: &str,
        language: &str,
    ) -> Result<Option<Vec<TranscriptSegment>>> {
        let conn = self.conn.lock().unwrap();
        let transcript_id: Option<i64> = conn
            .query_row(
                "SELECT id FROM transcripts WHERE file_hash = ?1 AND model_id = ?2 AND language = ?3",
                params![file_hash, model_id, language],
                |row| row.get(0),
            )
            .optional()?;

        let Some(transcript_id) = transcript_id else {
            return Ok(None);
        };

        let mut stmt = conn.prepare_cached(
            "SELECT id, segment_index, start_sec, end_sec, text, language, emotion, event, words_json, bookmarked, note
             FROM segments
             WHERE transcript_id = ?1
             ORDER BY segment_index ASC",
        )?;

        let rows = stmt.query_map(params![transcript_id], |row| {
            let words_json: String = row.get(8)?;
            let words: Vec<WordTimestamp> = if words_json.is_empty() || words_json == "[]" {
                Vec::new()
            } else {
                serde_json::from_str(&words_json).unwrap_or_default()
            };
            Ok(TranscriptSegment {
                id: row.get(0)?,
                segment_index: row.get::<_, i64>(1)? as usize,
                start: row.get(2)?,
                end: row.get(3)?,
                text: row.get(4)?,
                language: row.get(5)?,
                emotion: row.get(6)?,
                event: row.get(7)?,
                words,
                bookmarked: row.get::<_, i64>(9)? != 0,
                note: row.get(10)?,
            })
        })?;

        let mut out = Vec::new();
        for seg in rows {
            out.push(seg?);
        }
        Ok(Some(out))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_segment(
        &self,
        file_hash: &str,
        model_id: &str,
        language: &str,
        segment_index: usize,
        text: &str,
        bookmarked: bool,
        note: &str,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE segments
             SET text = ?1, bookmarked = ?2, note = ?3
             WHERE segment_index = ?4
               AND transcript_id = (
                 SELECT id FROM transcripts
                 WHERE file_hash = ?5 AND model_id = ?6 AND language = ?7
               )",
            params![
                text,
                if bookmarked { 1i64 } else { 0i64 },
                note,
                segment_index as i64,
                file_hash,
                model_id,
                language
            ],
        )?;
        Ok(())
    }

    pub fn list_video_transcripts(&self, file_hash: &str) -> Result<Vec<CachedTranscriptMeta>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare_cached(
            "SELECT t.model_id,
                    t.language,
                    COUNT(s.id) AS segment_count,
                    COALESCE(SUM(CASE WHEN s.bookmarked != 0 THEN 1 ELSE 0 END), 0) AS bookmarked_count,
                    t.created_at
             FROM transcripts t
             LEFT JOIN segments s ON s.transcript_id = t.id
             WHERE t.file_hash = ?1
             GROUP BY t.id
             ORDER BY t.created_at DESC, t.id DESC",
        )?;

        let rows = stmt.query_map(params![file_hash], |row| {
            Ok(CachedTranscriptMeta {
                model_id: row.get(0)?,
                language: row.get(1)?,
                segment_count: row.get::<_, i64>(2)?.max(0) as usize,
                bookmarked_count: row.get::<_, i64>(3)?.max(0) as usize,
                created_at: row.get(4)?,
            })
        })?;

        let mut list = Vec::new();
        for item in rows {
            list.push(item?);
        }
        Ok(list)
    }

    pub fn delete_transcript(
        &self,
        file_hash: &str,
        model_id: &str,
        language: &str,
    ) -> Result<bool> {
        let conn = self.conn.lock().unwrap();
        let affected = conn.execute(
            "DELETE FROM transcripts WHERE file_hash = ?1 AND model_id = ?2 AND language = ?3",
            params![file_hash, model_id, language],
        )?;
        Ok(affected > 0)
    }

    pub fn set_video_active_model(
        &self,
        file_hash: &str,
        model_id: &str,
        language: &str,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE videos SET last_model_id = ?1, last_language = ?2 WHERE file_hash = ?3",
            params![model_id, language, file_hash],
        )?;
        Ok(())
    }

    pub fn delete_recent_video(&self, file_hash: &str) -> Result<bool> {
        let conn = self.conn.lock().unwrap();
        let affected = conn.execute(
            "DELETE FROM videos WHERE file_hash = ?1",
            params![file_hash],
        )?;
        Ok(affected > 0)
    }
}

fn query_cached_models(conn: &Connection, file_hash: &str) -> Result<Vec<String>> {
    let mut stmt =
        conn.prepare_cached("SELECT DISTINCT model_id FROM transcripts WHERE file_hash = ?1")?;
    let rows = stmt.query_map(params![file_hash], |row| row.get::<_, String>(0))?;
    let mut models = Vec::new();
    for m in rows {
        models.push(m?);
    }
    Ok(models)
}

/// Fast partial BLAKE3 fingerprint: hashes file length + head/middle/tail 64KB chunks.
pub fn compute_file_hash(path: &Path) -> Result<String> {
    let mut file = File::open(path)
        .with_context(|| format!("读取文件指纹失败: {}", path.display()))?;
    let len = file.metadata()?.len();
    let mut hasher = blake3::Hasher::new();
    hasher.update(&len.to_le_bytes());

    let sample_size = 64 * 1024usize;
    let mut buf = vec![0u8; sample_size];

    let offsets = if len <= (sample_size as u64) * 3 {
        vec![0u64]
    } else {
        vec![0, len / 2, len.saturating_sub(sample_size as u64)]
    };

    for offset in offsets {
        file.seek(SeekFrom::Start(offset))?;
        let n = file.read(&mut buf)?;
        hasher.update(&buf[..n]);
    }

    Ok(hasher.finalize().to_hex().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_db_roundtrip_and_update() {
        let tmp = std::env::temp_dir().join(format!(
            "cinelingo_test_{}.db",
            uuid::Uuid::new_v4()
        ));
        let db = Database::open(&tmp).unwrap();

        let segs = vec![
            StoredSegment {
                segment_index: 0,
                start: 0.5,
                end: 2.3,
                text: "Hello world".into(),
                language: Some("en".into()),
                emotion: None,
                event: None,
                words: vec![],
            },
            StoredSegment {
                segment_index: 1,
                start: 2.5,
                end: 4.8,
                text: "CineLingo".into(),
                language: Some("en".into()),
                emotion: Some("HAPPY".into()),
                event: None,
                words: vec![],
            },
        ];

        db.save_transcript(
            "hash123",
            "C:/demo/video.mp4",
            120.0,
            "sensevoice-small-int8",
            "auto",
            &segs,
        )
        .unwrap();

        db.update_segment(
            "hash123",
            "sensevoice-small-int8",
            "auto",
            1,
            "CineLingo!",
            true,
            "great sentence",
        )
        .unwrap();

        let loaded = db
            .load_transcript("hash123", "sensevoice-small-int8", "auto")
            .unwrap()
            .unwrap();
        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded[1].text, "CineLingo!");
        assert!(loaded[1].bookmarked);
        assert_eq!(loaded[1].note, "great sentence");

        drop(db);
        let _ = std::fs::remove_file(&tmp);
    }

    #[test]
    fn test_audio_cache_crud() {
        let tmp = std::env::temp_dir().join(format!(
            "cinelingo_audio_cache_test_{}.db",
            uuid::Uuid::new_v4()
        ));
        let db = Database::open(&tmp).unwrap();

        assert!(db.get_audio_cache("hash_abc").unwrap().is_none());

        let info = DecodedAudioInfo {
            file_hash: "hash_abc".into(),
            wav_path: "C:/cache/hash_abc.wav".into(),
            duration_sec: 42.5,
            source_sample_rate: 48_000,
            source_channels: 2,
            file_size_bytes: 1_360_044,
            created_at: "2026-01-01T00:00:00Z".into(),
        };
        db.upsert_audio_cache(&info).unwrap();

        let fetched = db.get_audio_cache("hash_abc").unwrap().unwrap();
        assert_eq!(fetched.file_hash, info.file_hash);
        assert_eq!(fetched.wav_path, info.wav_path);
        assert!((fetched.duration_sec - info.duration_sec).abs() < 1e-6);
        assert_eq!(fetched.source_sample_rate, 48_000);
        assert_eq!(fetched.source_channels, 2);
        assert_eq!(fetched.file_size_bytes, 1_360_044);
        assert_eq!(fetched.created_at, info.created_at);

        let updated = DecodedAudioInfo {
            duration_sec: 43.0,
            file_size_bytes: 1_376_044,
            created_at: "2026-01-02T00:00:00Z".into(),
            ..info
        };
        db.upsert_audio_cache(&updated).unwrap();

        let fetched2 = db.get_audio_cache("hash_abc").unwrap().unwrap();
        assert!((fetched2.duration_sec - 43.0).abs() < 1e-6);
        assert_eq!(fetched2.file_size_bytes, 1_376_044);
        assert_eq!(fetched2.created_at, "2026-01-02T00:00:00Z");

        db.delete_audio_cache("hash_abc").unwrap();
        assert!(db.get_audio_cache("hash_abc").unwrap().is_none());

        drop(db);
        let _ = std::fs::remove_file(&tmp);
    }

    #[test]
    fn test_multi_model_and_multi_language_transcripts() {
        let tmp = std::env::temp_dir().join(format!(
            "cinelingo_multi_transcript_test_{}.db",
            uuid::Uuid::new_v4()
        ));
        let db = Database::open(&tmp).unwrap();
        let hash = "multi_hash_001";
        let path = "C:/demo/multi.mp4";

        let segs_a_auto = vec![
            StoredSegment {
                segment_index: 0,
                start: 0.0,
                end: 1.5,
                text: "Model A auto 0".into(),
                language: Some("en".into()),
                emotion: None,
                event: None,
                words: vec![],
            },
            StoredSegment {
                segment_index: 1,
                start: 1.6,
                end: 3.0,
                text: "Model A auto 1".into(),
                language: Some("en".into()),
                emotion: None,
                event: None,
                words: vec![],
            },
        ];
        let segs_a_ja = vec![StoredSegment {
            segment_index: 0,
            start: 0.0,
            end: 2.0,
            text: "モデルA 日本語".into(),
            language: Some("ja".into()),
            emotion: None,
            event: None,
            words: vec![],
        }];
        let segs_b_auto = vec![
            StoredSegment {
                segment_index: 0,
                start: 0.1,
                end: 1.0,
                text: "Model B auto 0".into(),
                language: Some("en".into()),
                emotion: None,
                event: None,
                words: vec![],
            },
            StoredSegment {
                segment_index: 1,
                start: 1.1,
                end: 2.0,
                text: "Model B auto 1".into(),
                language: Some("en".into()),
                emotion: None,
                event: None,
                words: vec![],
            },
            StoredSegment {
                segment_index: 2,
                start: 2.1,
                end: 3.5,
                text: "Model B auto 2".into(),
                language: Some("en".into()),
                emotion: None,
                event: None,
                words: vec![],
            },
        ];

        db.save_transcript(hash, path, 60.0, "model-a", "auto", &segs_a_auto)
            .unwrap();
        db.save_transcript(hash, path, 60.0, "model-a", "ja", &segs_a_ja)
            .unwrap();
        db.save_transcript(hash, path, 60.0, "model-b", "auto", &segs_b_auto)
            .unwrap();

        db.update_segment(
            hash,
            "model-a",
            "auto",
            0,
            "Model A auto 0 (edited)",
            true,
            "bookmarked note",
        )
        .unwrap();

        let metas = db.list_video_transcripts(hash).unwrap();
        assert_eq!(metas.len(), 3);

        let meta_a_auto = metas
            .iter()
            .find(|m| m.model_id == "model-a" && m.language == "auto")
            .unwrap();
        assert_eq!(meta_a_auto.segment_count, 2);
        assert_eq!(meta_a_auto.bookmarked_count, 1);

        let meta_a_ja = metas
            .iter()
            .find(|m| m.model_id == "model-a" && m.language == "ja")
            .unwrap();
        assert_eq!(meta_a_ja.segment_count, 1);
        assert_eq!(meta_a_ja.bookmarked_count, 0);

        let meta_b_auto = metas
            .iter()
            .find(|m| m.model_id == "model-b" && m.language == "auto")
            .unwrap();
        assert_eq!(meta_b_auto.segment_count, 3);
        assert_eq!(meta_b_auto.bookmarked_count, 0);

        let loaded_a_auto = db.load_transcript(hash, "model-a", "auto").unwrap().unwrap();
        assert_eq!(loaded_a_auto.len(), 2);
        assert_eq!(loaded_a_auto[0].text, "Model A auto 0 (edited)");
        assert!(loaded_a_auto[0].bookmarked);
        assert_eq!(loaded_a_auto[0].note, "bookmarked note");
        assert!(!loaded_a_auto[1].bookmarked);

        let loaded_a_ja = db.load_transcript(hash, "model-a", "ja").unwrap().unwrap();
        assert_eq!(loaded_a_ja.len(), 1);
        assert_eq!(loaded_a_ja[0].text, "モデルA 日本語");
        assert!(!loaded_a_ja[0].bookmarked);

        let loaded_b_auto = db.load_transcript(hash, "model-b", "auto").unwrap().unwrap();
        assert_eq!(loaded_b_auto.len(), 3);
        assert_eq!(loaded_b_auto[2].text, "Model B auto 2");

        assert!(db.delete_transcript(hash, "model-a", "ja").unwrap());
        assert!(!db.delete_transcript(hash, "model-a", "ja").unwrap());
        assert!(db.load_transcript(hash, "model-a", "ja").unwrap().is_none());

        let remaining = db.list_video_transcripts(hash).unwrap();
        assert_eq!(remaining.len(), 2);
        assert!(remaining
            .iter()
            .any(|m| m.model_id == "model-a" && m.language == "auto" && m.segment_count == 2 && m.bookmarked_count == 1));
        assert!(remaining
            .iter()
            .any(|m| m.model_id == "model-b" && m.language == "auto" && m.segment_count == 3 && m.bookmarked_count == 0));

        // Verify CASCADE removed orphaned child segments
        let total_segments: i64 = db
            .conn
            .lock()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM segments", [], |row| row.get(0))
            .unwrap();
        assert_eq!(total_segments, 5);

        // Verify set_video_active_model mutates last_model_id & last_language
        db.set_video_active_model(hash, "model-a", "auto").unwrap();
        let opened_a = db.upsert_video_opened(hash, path).unwrap();
        assert_eq!(opened_a.last_model_id.as_deref(), Some("model-a"));
        assert_eq!(opened_a.last_language.as_deref(), Some("auto"));

        db.set_video_active_model(hash, "model-b", "auto").unwrap();
        let opened_b = db.upsert_video_opened(hash, path).unwrap();
        assert_eq!(opened_b.last_model_id.as_deref(), Some("model-b"));
        assert_eq!(opened_b.last_language.as_deref(), Some("auto"));

        // Verify delete_recent_video removes only the recent history row, keeping transcripts intact
        assert!(db.delete_recent_video(hash).unwrap());
        assert!(!db.delete_recent_video(hash).unwrap());
        assert!(db.list_recent_videos(20).unwrap().is_empty());
        assert_eq!(db.list_video_transcripts(hash).unwrap().len(), 2);

        drop(db);
        let _ = std::fs::remove_file(&tmp);
    }

    #[test]
    fn test_custom_models_and_model_versions_crud_and_migration() {
        let tmp = std::env::temp_dir().join(format!(
            "cinelingo_db_hf_test_{}.db",
            uuid::Uuid::new_v4()
        ));

        // Simulate a legacy DB whose custom_models table predates hf_revision
        {
            let conn = Connection::open(&tmp).unwrap();
            conn.execute_batch(
                "CREATE TABLE custom_models (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    engine TEXT NOT NULL,
                    category TEXT NOT NULL,
                    precision TEXT NOT NULL,
                    supported_languages TEXT NOT NULL,
                    short_lang_hint TEXT NOT NULL,
                    default_language_hint TEXT,
                    description TEXT NOT NULL,
                    size_label TEXT NOT NULL,
                    ram_hint TEXT NOT NULL,
                    recommended_for TEXT NOT NULL,
                    entry_file TEXT NOT NULL,
                    files_json TEXT NOT NULL,
                    hf_repo TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );",
            )
            .unwrap();
        }

        let db = Database::open(&tmp).unwrap();

        let rec = CustomModelRecord {
            id: "hf-test-whisper".into(),
            name: "Test Whisper".into(),
            engine: "whisper-rs".into(),
            category: "small".into(),
            precision: "Q5_0".into(),
            supported_languages: "Multilingual".into(),
            short_lang_hint: "Multi".into(),
            default_language_hint: Some("en".into()),
            description: "desc".into(),
            size_label: "~100 MB".into(),
            ram_hint: "0.5 GB".into(),
            recommended_for: "testing".into(),
            entry_file: "ggml-test.bin".into(),
            files_json: "[]".into(),
            hf_repo: "ggerganov/whisper.cpp".into(),
            hf_revision: "v1.7.0".into(),
            created_at: "2026-12-31T00:00:00Z".into(),
        };
        db.upsert_custom_model(&rec).unwrap();

        let list = db.list_custom_models().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, "hf-test-whisper");
        assert_eq!(list[0].hf_revision, "v1.7.0");

        let mut updated = rec.clone();
        updated.name = "Test Whisper Updated".into();
        updated.hf_revision = "main".into();
        db.upsert_custom_model(&updated).unwrap();
        assert_eq!(db.list_custom_models().unwrap()[0].name, "Test Whisper Updated");
        assert_eq!(db.list_custom_models().unwrap()[0].hf_revision, "main");

        let ver = ModelVersionRecord {
            model_id: "hf-test-whisper".into(),
            hf_repo: "ggerganov/whisper.cpp".into(),
            tracked_revision: "main".into(),
            pinned: false,
            installed_commit_sha: Some("7a3f9c2".repeat(5) + "12345"),
            installed_files_json: "[{\"hf_path\":\"ggml-test.bin\",\"filename\":\"ggml-test.bin\",\"oid\":\"abc\",\"size\":123}]".into(),
            installed_at: "2026-12-31T00:00:00Z".into(),
            backup_commit_sha: Some("1111111".into()),
            backup_dir_name: Some(".backup-1111111".into()),
            backup_bytes: 1024,
            remote_commit_sha: Some("2222222".into()),
            remote_checked_at: Some("2026-12-31T01:00:00Z".into()),
            has_update: true,
        };
        db.upsert_model_version(&ver).unwrap();

        let loaded = db.get_model_version("hf-test-whisper").unwrap().unwrap();
        assert!(loaded.has_update);
        assert!(!loaded.pinned);
        assert_eq!(loaded.backup_bytes, 1024);
        assert_eq!(loaded.backup_dir_name.as_deref(), Some(".backup-1111111"));
        assert_eq!(db.list_model_versions().unwrap().len(), 1);

        assert!(db.delete_model_version("hf-test-whisper").unwrap());
        assert!(!db.delete_model_version("hf-test-whisper").unwrap());
        assert!(db.get_model_version("hf-test-whisper").unwrap().is_none());

        assert!(db.delete_custom_model("hf-test-whisper").unwrap());
        assert!(!db.delete_custom_model("hf-test-whisper").unwrap());
        assert!(db.list_custom_models().unwrap().is_empty());

        drop(db);
        let _ = std::fs::remove_file(&tmp);
    }
}
