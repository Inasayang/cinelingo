use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use serde::Deserialize;
use std::{
    collections::HashMap,
    io::SeekFrom,
    net::SocketAddr,
    path::{Path as StdPath, PathBuf},
    sync::{Arc, RwLock},
};
use tokio::{
    fs::File,
    io::{AsyncReadExt, AsyncSeekExt},
    net::TcpListener,
};
use tokio_util::io::ReaderStream;
use uuid::Uuid;

#[derive(Default)]
struct MediaRegistry {
    id_to_path: HashMap<String, PathBuf>,
    path_to_id: HashMap<PathBuf, String>,
}

#[derive(Clone)]
pub struct MediaServerState {
    registry: Arc<RwLock<MediaRegistry>>,
    pub token: Arc<String>,
    pub port: u16,
}

impl MediaServerState {
    pub fn register_file(&self, path: PathBuf) -> String {
        if let Some(existing_id) = self
            .registry
            .read()
            .expect("media registry lock poisoned")
            .path_to_id
            .get(&path)
        {
            return existing_id.clone();
        }
        let mut guard = self.registry.write().expect("media registry lock poisoned");
        if let Some(existing_id) = guard.path_to_id.get(&path) {
            return existing_id.clone();
        }
        let id = Uuid::new_v4().to_string();
        guard.path_to_id.insert(path.clone(), id.clone());
        guard.id_to_path.insert(id.clone(), path);
        id
    }

    pub fn media_url(&self, id: &str) -> String {
        format!(
            "http://127.0.0.1:{}/media/{}?token={}",
            self.port, id, self.token
        )
    }
}

#[derive(Deserialize)]
struct AuthQuery {
    token: Option<String>,
}

pub async fn start_media_server() -> anyhow::Result<MediaServerState> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let addr: SocketAddr = listener.local_addr()?;
    let state = MediaServerState {
        registry: Arc::new(RwLock::new(MediaRegistry::default())),
        token: Arc::new(Uuid::new_v4().to_string()),
        port: addr.port(),
    };

    let app = build_router(state.clone());

    tokio::spawn(async move {
        if let Err(err) = axum::serve(listener, app).await {
            tracing::error!("local media server error: {err}");
        }
    });

    tracing::info!("Local HTTP Range media server listening on 127.0.0.1:{}", addr.port());
    Ok(state)
}

pub fn build_router(state: MediaServerState) -> Router {
    Router::new()
        .route("/media/{id}", get(serve_media).options(serve_options))
        .with_state(state)
}

async fn serve_options() -> Response {
    Response::builder()
        .status(StatusCode::NO_CONTENT)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range, Content-Type")
        .body(Body::empty())
        .unwrap()
}

async fn serve_media(
    State(state): State<MediaServerState>,
    Path(id): Path<String>,
    Query(query): Query<AuthQuery>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if query.token.as_deref() != Some(state.token.as_str()) {
        return (StatusCode::FORBIDDEN, "Invalid media access token").into_response();
    }

    let path = {
        let guard = state.registry.read().expect("media registry lock poisoned");
        guard.id_to_path.get(&id).cloned()
    };

    let Some(path) = path else {
        return (StatusCode::NOT_FOUND, "Media not found").into_response();
    };

    let mut file = match File::open(&path).await {
        Ok(f) => f,
        Err(err) => {
            return (
                StatusCode::NOT_FOUND,
                format!("Failed to open local media file: {err}"),
            )
                .into_response();
        }
    };

    let metadata = match file.metadata().await {
        Ok(m) => m,
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Failed to read media metadata: {err}"),
            )
                .into_response();
        }
    };

    let total_size = metadata.len();
    let content_type = detect_mime_type(&path);

    if let Some(range_val) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        match parse_range_header(range_val, total_size) {
            Some((start, end)) => {
                let chunk_len = end - start + 1;
                if let Err(err) = file.seek(SeekFrom::Start(start)).await {
                    return (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        format!("Seek failed: {err}"),
                    )
                        .into_response();
                }

                let body = if method == Method::HEAD {
                    Body::empty()
                } else {
                    let limited = file.take(chunk_len);
                    Body::from_stream(ReaderStream::with_capacity(limited, 256 * 1024))
                };

                Response::builder()
                    .status(StatusCode::PARTIAL_CONTENT)
                    .header(header::CONTENT_TYPE, HeaderValue::from_static(content_type))
                    .header(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"))
                    .header(
                        header::CONTENT_RANGE,
                        format!("bytes {start}-{end}/{total_size}"),
                    )
                    .header(header::CONTENT_LENGTH, chunk_len.to_string())
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .header(
                        header::ACCESS_CONTROL_EXPOSE_HEADERS,
                        "Content-Range, Content-Length, Accept-Ranges",
                    )
                    .body(body)
                    .unwrap()
            }
            None => Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{total_size}"))
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(Body::empty())
                .unwrap(),
        }
    } else {
        let body = if method == Method::HEAD {
            Body::empty()
        } else {
            Body::from_stream(ReaderStream::with_capacity(file, 256 * 1024))
        };

        Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, HeaderValue::from_static(content_type))
            .header(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"))
            .header(header::CONTENT_LENGTH, total_size.to_string())
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(body)
            .unwrap()
    }
}

pub fn parse_range_header(range: &str, total_size: u64) -> Option<(u64, u64)> {
    if total_size == 0 {
        return None;
    }
    let spec = range.strip_prefix("bytes=")?.trim();
    // Handle first range only (standard for HTML5 video seeking)
    let first = spec.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;

    if start_str.is_empty() {
        // Suffix range: bytes=-500
        let suffix: u64 = end_str.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_size.saturating_sub(suffix);
        return Some((start, total_size - 1));
    }

    let start: u64 = start_str.trim().parse().ok()?;
    if start >= total_size {
        return None;
    }

    let end = if end_str.trim().is_empty() {
        total_size - 1
    } else {
        let parsed_end: u64 = end_str.trim().parse().ok()?;
        if parsed_end < start {
            return None;
        }
        parsed_end.min(total_size - 1)
    };

    Some((start, end))
}

pub fn detect_mime_type(path: &StdPath) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    match ext.as_deref() {
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mov") => "video/quicktime",
        Some("mkv") => "video/x-matroska",
        Some("m4a") => "audio/mp4",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("ogg") => "audio/ogg",
        Some("flac") => "audio/flac",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_range_header() {
        assert_eq!(parse_range_header("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range_header("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_range_header("bytes=-200", 1000), Some((800, 999)));
        assert_eq!(parse_range_header("bytes=0-9999", 1000), Some((0, 999)));
        assert_eq!(parse_range_header("bytes=1000-1100", 1000), None);
        assert_eq!(parse_range_header("bytes=500-400", 1000), None);
        assert_eq!(parse_range_header("bytes=0-10", 0), None);
    }

    #[test]
    fn test_detect_mime_type() {
        assert_eq!(detect_mime_type(StdPath::new("lesson.MP4")), "video/mp4");
        assert_eq!(detect_mime_type(StdPath::new("clip.webm")), "video/webm");
        assert_eq!(detect_mime_type(StdPath::new("audio.m4a")), "audio/mp4");
    }
}
