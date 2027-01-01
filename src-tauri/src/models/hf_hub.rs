use crate::{
    asr::AsrEngineKind,
    models::{ModelCategory, ModelFileSpec},
};
use anyhow::{anyhow, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    fs::File,
    io::{BufReader, Read},
    path::Path,
    time::Duration,
};

const HF_API_BASE: &str = "https://huggingface.co/api/models";
const HF_WEB_BASE: &str = "https://huggingface.co";
const MIN_WHISPER_BIN_BYTES: u64 = 1024 * 1024; // 1 MB
const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/// Pure-Rust FIPS 180-4 streaming SHA-256 hasher (zero extra crate dependencies).
pub struct Sha256 {
    state: [u32; 8],
    bit_len: u64,
    buffer: [u8; 64],
    buf_len: usize,
}

impl Sha256 {
    pub fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
                0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
            ],
            bit_len: 0,
            buffer: [0u8; 64],
            buf_len: 0,
        }
    }

    pub fn update(&mut self, mut data: &[u8]) {
        self.bit_len = self.bit_len.wrapping_add((data.len() as u64).wrapping_mul(8));
        if self.buf_len > 0 {
            let take = (64 - self.buf_len).min(data.len());
            self.buffer[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            data = &data[take..];
            if self.buf_len == 64 {
                let block = self.buffer;
                Self::compress(&mut self.state, &block);
                self.buf_len = 0;
            }
        }
        while data.len() >= 64 {
            let block: [u8; 64] = data[..64].try_into().unwrap();
            Self::compress(&mut self.state, &block);
            data = &data[64..];
        }
        if !data.is_empty() {
            self.buffer[..data.len()].copy_from_slice(data);
            self.buf_len = data.len();
        }
    }

    pub fn finalize_hex(mut self) -> String {
        let bit_len = self.bit_len;
        self.buffer[self.buf_len] = 0x80;
        self.buf_len += 1;
        if self.buf_len > 56 {
            self.buffer[self.buf_len..64].fill(0);
            let block = self.buffer;
            Self::compress(&mut self.state, &block);
            self.buf_len = 0;
        }
        self.buffer[self.buf_len..56].fill(0);
        self.buffer[56..64].copy_from_slice(&bit_len.to_be_bytes());
        let block = self.buffer;
        Self::compress(&mut self.state, &block);

        let mut out = String::with_capacity(64);
        for word in self.state {
            use std::fmt::Write as _;
            let _ = write!(out, "{word:08x}");
        }
        out
    }

    fn compress(state: &mut [u32; 8], block: &[u8; 64]) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                block[i * 4],
                block[i * 4 + 1],
                block[i * 4 + 2],
                block[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }
}

impl Default for Sha256 {
    fn default() -> Self {
        Self::new()
    }
}

pub fn sha256_file(path: &Path) -> Result<String> {
    let file = File::open(path)
        .with_context(|| format!("打开文件计算 SHA-256 失败: {}", path.display()))?;
    let mut reader = BufReader::with_capacity(256 * 1024, file);
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = reader
            .read(&mut buf)
            .with_context(|| format!("读取文件计算 SHA-256 失败: {}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize_hex())
}

pub fn is_sha256_hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn short_sha(sha: &str) -> &str {
    let end = sha.len().min(7);
    &sha[..end]
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HfTarget {
    pub repo_id: String,
    pub revision: String,
    pub subpath: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelFileSnapshot {
    pub hf_path: String,
    pub filename: String,
    /// Prefers lfs.oid (real SHA-256), falls back to git blob oid.
    pub oid: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HfTreeEntry {
    pub path: String,
    pub oid: String,
    pub size: u64,
    pub is_lfs: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HfModelCandidate {
    pub suggested_id: String,
    pub suggested_name: String,
    pub engine: AsrEngineKind,
    pub precision: String,
    pub category: ModelCategory,
    pub total_bytes: u64,
    pub size_label: String,
    pub entry_file: String,
    pub files: Vec<ModelFileSpec>,
    pub file_snapshots: Vec<ModelFileSnapshot>,
    pub hf_repo: String,
    pub hf_revision: String,
    pub commit_sha: String,
    pub is_direct_match: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HfRepoInspectResult {
    pub repo_id: String,
    pub revision: String,
    pub commit_sha: String,
    pub repo_url: String,
    pub candidates: Vec<HfModelCandidate>,
}

#[derive(Debug, Clone)]
pub struct RemoteVersionCheckOutcome {
    pub commit_sha: String,
    pub remote_files: Vec<ModelFileSnapshot>,
    pub has_update: bool,
}

pub fn validate_hf_repo(repo_id: &str) -> Result<()> {
    let trimmed = repo_id.trim();
    let mut parts = trimmed.split('/');
    let (Some(owner), Some(name), None) = (parts.next(), parts.next(), parts.next()) else {
        return Err(anyhow!(
            "HuggingFace 仓库格式无效，请输入 owner/repo（例如 ggerganov/whisper.cpp）"
        ));
    };
    for part in [owner, name] {
        if part.is_empty()
            || part == "."
            || part == ".."
            || !part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
        {
            return Err(anyhow!("HuggingFace 仓库名称包含非法字符: {repo_id}"));
        }
    }
    Ok(())
}

pub fn validate_hf_revision(rev: &str) -> Result<()> {
    let trimmed = rev.trim();
    if trimmed.is_empty() {
        return Err(anyhow!("HuggingFace 分支/标签/Commit 不能为空"));
    }
    if trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed.contains('?')
        || trimmed.contains('#')
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(anyhow!("HuggingFace revision 包含非法字符: {rev}"));
    }
    Ok(())
}

pub fn validate_relative_path(path: &str) -> Result<()> {
    if path.is_empty() {
        return Err(anyhow!("文件路径不能为空"));
    }
    if path.starts_with('/')
        || path.starts_with('\\')
        || path.contains('\\')
        || path.chars().any(|c| c.is_control())
    {
        return Err(anyhow!("检测到非法文件路径: {path}"));
    }
    // Reject Windows drive letter prefixes such as "C:"
    let bytes = path.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(anyhow!("不允许绝对驱动器路径: {path}"));
    }
    for seg in path.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(anyhow!("检测到路径穿越或空路径段: {path}"));
        }
    }
    Ok(())
}

fn strip_query_and_fragment(raw: &str) -> &str {
    let no_frag = raw.split('#').next().unwrap_or(raw);
    no_frag.split('?').next().unwrap_or(no_frag)
}

pub fn parse_hf_input(input: &str, revision_override: Option<&str>) -> Result<HfTarget> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(anyhow!("请输入 HuggingFace 仓库 ID 或链接"));
    }

    let raw_path = if let Some(rest) = trimmed
        .strip_prefix("https://huggingface.co/")
        .or_else(|| trimmed.strip_prefix("http://huggingface.co/"))
        .or_else(|| trimmed.strip_prefix("https://www.huggingface.co/"))
        .or_else(|| trimmed.strip_prefix("http://www.huggingface.co/"))
        .or_else(|| trimmed.strip_prefix("huggingface.co/"))
    {
        strip_query_and_fragment(rest).trim_matches('/')
    } else if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return Err(anyhow!("仅支持 huggingface.co 的仓库或文件链接"));
    } else {
        strip_query_and_fragment(trimmed).trim_matches('/')
    };

    let segments: Vec<&str> = raw_path.split('/').filter(|s| !s.is_empty()).collect();
    if segments.len() < 2 {
        return Err(anyhow!(
            "HuggingFace 输入格式无效，请输入 owner/repo 或完整 huggingface.co 链接"
        ));
    }

    let repo_id = format!("{}/{}", segments[0], segments[1]);
    validate_hf_repo(&repo_id)?;

    let mut revision = "main".to_string();
    let mut subpath: Option<String> = None;

    if segments.len() >= 3 {
        let mode = segments[2];
        if mode == "tree" || mode == "blob" || mode == "resolve" {
            if segments.len() >= 4 {
                revision = segments[3].to_string();
            }
            if segments.len() >= 5 {
                let joined = segments[4..].join("/");
                validate_relative_path(&joined)?;
                subpath = Some(joined);
            }
        } else {
            return Err(anyhow!(
                "无法识别的 HuggingFace 链接段 `{mode}`，请使用仓库主页、tree、blob 或 resolve 链接"
            ));
        }
    }

    if let Some(ov) = revision_override.map(str::trim).filter(|s| !s.is_empty()) {
        revision = ov.to_string();
    }
    validate_hf_revision(&revision)?;

    Ok(HfTarget {
        repo_id,
        revision,
        subpath,
    })
}

pub fn build_hf_client() -> Result<reqwest::Client> {
    let ua = format!("CineLingo/{}", env!("CARGO_PKG_VERSION"));
    reqwest::Client::builder()
        .user_agent(ua)
        .timeout(Duration::from_secs(15))
        .build()
        .context("初始化 HuggingFace HTTP 客户端失败")
}

fn encode_revision_segment(rev: &str) -> String {
    rev.replace('%', "%25")
        .replace('/', "%2F")
        .replace('+', "%2B")
}

fn format_hf_http_error(status: reqwest::StatusCode, context: &str) -> anyhow::Error {
    match status.as_u16() {
        401 | 403 => anyhow!("{context}：该仓库可能是私有或受限（gated）仓库，需要访问权限 (HTTP {})", status.as_u16()),
        404 => anyhow!("{context}：未找到对应的 HuggingFace 仓库或分支/标签 (HTTP 404)"),
        429 => anyhow!("{context}：HuggingFace API 请求过于频繁，请稍后重试 (HTTP 429)"),
        code => anyhow!("{context}：HuggingFace 返回异常状态码 HTTP {code}"),
    }
}

pub async fn fetch_repo_commit_and_tree(
    client: &reqwest::Client,
    repo_id: &str,
    revision: &str,
) -> Result<(String, Vec<HfTreeEntry>)> {
    validate_hf_repo(repo_id)?;
    validate_hf_revision(revision)?;

    let encoded_rev = encode_revision_segment(revision);
    let rev_url = format!("{HF_API_BASE}/{repo_id}/revision/{encoded_rev}");
    let rev_resp = client.get(&rev_url).send().await.map_err(|e| {
        if e.is_timeout() {
            anyhow!("连接 HuggingFace 超时，请检查网络或代理设置")
        } else {
            anyhow!("请求 HuggingFace 仓库元信息失败: {e}")
        }
    })?;
    if !rev_resp.status().is_success() {
        return Err(format_hf_http_error(
            rev_resp.status(),
            &format!("查询仓库 {repo_id}@{revision} 失败"),
        ));
    }
    let rev_json: serde_json::Value = rev_resp
        .json()
        .await
        .context("解析 HuggingFace revision 响应失败")?;
    let mut commit_sha = rev_json
        .get("sha")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| anyhow!("HuggingFace revision 响应缺少 commit sha"))?;

    let tree_url = format!(
        "{HF_API_BASE}/{repo_id}/tree/{}?recursive=true",
        encode_revision_segment(&commit_sha)
    );
    let tree_resp = client.get(&tree_url).send().await.map_err(|e| {
        if e.is_timeout() {
            anyhow!("读取 HuggingFace 文件树超时，请稍后重试")
        } else {
            anyhow!("请求 HuggingFace 文件树失败: {e}")
        }
    })?;
    if !tree_resp.status().is_success() {
        return Err(format_hf_http_error(
            tree_resp.status(),
            &format!("读取仓库 {repo_id}@{commit_sha} 文件树失败"),
        ));
    }
    if let Some(hdr_sha) = tree_resp
        .headers()
        .get("x-repo-commit")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        commit_sha = hdr_sha.to_string();
    }

    let raw_entries: Vec<serde_json::Value> = tree_resp
        .json()
        .await
        .context("解析 HuggingFace 文件树 JSON 失败")?;

    let mut files = Vec::new();
    for item in raw_entries {
        if item.get("type").and_then(|v| v.as_str()) != Some("file") {
            continue;
        }
        let Some(path) = item.get("path").and_then(|v| v.as_str()) else {
            continue;
        };
        if validate_relative_path(path).is_err() {
            continue;
        }
        let lfs = item.get("lfs");
        let is_lfs = lfs.is_some();
        let oid = lfs
            .and_then(|l| l.get("oid"))
            .and_then(|v| v.as_str())
            .or_else(|| item.get("oid").and_then(|v| v.as_str()))
            .unwrap_or("")
            .to_string();
        let size = lfs
            .and_then(|l| l.get("size"))
            .and_then(|v| v.as_u64())
            .or_else(|| item.get("size").and_then(|v| v.as_u64()))
            .unwrap_or(0);

        files.push(HfTreeEntry {
            path: path.to_string(),
            oid,
            size,
            is_lfs,
        });
    }

    Ok((commit_sha, files))
}

pub fn format_size_label(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = 1024.0 * 1024.0;
    const GB: f64 = 1024.0 * 1024.0 * 1024.0;
    let b = bytes as f64;
    if b >= GB {
        format!("~{:.2} GB", b / GB)
    } else if b >= MB {
        format!("~{:.0} MB", b / MB)
    } else if b >= KB {
        format!("~{:.0} KB", b / KB)
    } else {
        format!("~{bytes} B")
    }
}

pub fn infer_category(bytes: u64) -> ModelCategory {
    const MB: u64 = 1024 * 1024;
    if bytes < 400 * MB {
        ModelCategory::Small
    } else if bytes < 800 * MB {
        ModelCategory::Medium
    } else {
        ModelCategory::Large
    }
}

pub fn infer_precision(name: &str, engine: &AsrEngineKind) -> String {
    let lower = name.to_ascii_lowercase();
    for (needle, label) in [
        ("q4_k_m", "Q4_K_M"),
        ("q4_k_s", "Q4_K_S"),
        ("q4_k", "Q4_K"),
        ("q5_k_m", "Q5_K_M"),
        ("q5_k_s", "Q5_K_S"),
        ("q5_k", "Q5_K"),
        ("q6_k", "Q6_K"),
        ("q2_k", "Q2_K"),
        ("q3_k", "Q3_K"),
        ("q4_0", "Q4_0"),
        ("q4_1", "Q4_1"),
        ("q5_0", "Q5_0"),
        ("q5_1", "Q5_1"),
        ("q8_0", "Q8_0"),
        ("q8_1", "Q8_1"),
        ("int4", "INT4"),
        ("int8", "INT8"),
        ("fp16", "FP16"),
        ("bf16", "BF16"),
        ("f16", "FP16"),
        ("f32", "FP32"),
    ] {
        if lower.contains(needle) {
            return label.to_string();
        }
    }
    match engine {
        AsrEngineKind::TinyAsr => "INT4".to_string(),
        AsrEngineKind::WhisperRs => "GGML".to_string(),
        _ => "ONNX".to_string(),
    }
}

pub fn slugify_id_part(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.len() > 64 {
        out.truncate(64);
        while out.ends_with('-') {
            out.pop();
        }
    }
    out
}

fn file_basename(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn parent_dir(path: &str) -> &str {
    match path.rsplit_once('/') {
        Some((dir, _)) => dir,
        None => "",
    }
}

fn relative_to_dir(path: &str, dir: &str) -> String {
    if dir.is_empty() {
        path.to_string()
    } else if let Some(rest) = path.strip_prefix(dir).and_then(|s| s.strip_prefix('/')) {
        rest.to_string()
    } else {
        file_basename(path).to_string()
    }
}

fn build_snapshot(entry: &HfTreeEntry, filename: String) -> (ModelFileSpec, ModelFileSnapshot) {
    // Wait — caller supplies repo_id separately
    let spec = ModelFileSpec {
        filename: filename.clone(),
        hf_repo: String::new(),
        hf_path: entry.path.clone(),
    };
    let snap = ModelFileSnapshot {
        hf_path: entry.path.clone(),
        filename,
        oid: entry.oid.clone(),
        size: entry.size,
    };
    (spec, snap)
}

fn make_package_candidate(
    repo_id: &str,
    revision: &str,
    commit_sha: &str,
    dir: &str,
    engine: AsrEngineKind,
    entries: &[&HfTreeEntry],
    label_suffix: &str,
    target_subpath: Option<&str>,
) -> HfModelCandidate {
    let mut files = Vec::with_capacity(entries.len());
    let mut snaps = Vec::with_capacity(entries.len());
    let mut total_bytes = 0u64;
    let mut is_direct_match = false;

    for e in entries {
        let rel = relative_to_dir(&e.path, dir);
        let (mut spec, snap) = build_snapshot(e, rel);
        spec.hf_repo = repo_id.to_string();
        if let Some(sub) = target_subpath {
            if e.path == sub || (!dir.is_empty() && dir == sub) {
                is_direct_match = true;
            }
        }
        total_bytes = total_bytes.saturating_add(e.size);
        files.push(spec);
        snaps.push(snap);
    }

    let raw_slug = if dir.is_empty() {
        format!("hf-{repo_id}-{label_suffix}")
    } else {
        format!("hf-{repo_id}-{dir}-{label_suffix}")
    };
    let suggested_id = slugify_id_part(&raw_slug);
    let precision = infer_precision(
        &format!(
            "{} {}",
            label_suffix,
            files
                .iter()
                .map(|f| f.filename.as_str())
                .collect::<Vec<_>>()
                .join(" ")
        ),
        &engine,
    );
    let category = infer_category(total_bytes);
    let display_scope = if dir.is_empty() {
        repo_id.to_string()
    } else {
        format!("{repo_id}/{dir}")
    };

    HfModelCandidate {
        suggested_id,
        suggested_name: format!("{display_scope} ({label_suffix})"),
        engine,
        precision,
        category,
        total_bytes,
        size_label: format_size_label(total_bytes),
        entry_file: String::new(),
        files,
        file_snapshots: snaps,
        hf_repo: repo_id.to_string(),
        hf_revision: revision.to_string(),
        commit_sha: commit_sha.to_string(),
        is_direct_match,
    }
}

pub fn detect_candidates_from_tree(
    repo_id: &str,
    revision: &str,
    commit_sha: &str,
    entries: &[HfTreeEntry],
    target_subpath: Option<&str>,
) -> Vec<HfModelCandidate> {
    let mut candidates = Vec::new();
    let mut dir_groups: BTreeMap<String, Vec<&HfTreeEntry>> = BTreeMap::new();
    for entry in entries {
        dir_groups
            .entry(parent_dir(&entry.path).to_string())
            .or_default()
            .push(entry);
    }

    // 1. Directory-package engines: Qwen3Asr, ParakeetTdt, SensevoiceSmall
    for (dir, files) in &dir_groups {
        let lower_name = |e: &&HfTreeEntry| file_basename(&e.path).to_ascii_lowercase();

        // Check Qwen3-ASR package: conv_frontend.onnx + encoder*.onnx + decoder*.onnx + tokenizer/*
        let conv = files.iter().copied().find(|e| lower_name(&e) == "conv_frontend.onnx");
        let qwen_encoders: Vec<&HfTreeEntry> = files
            .iter()
            .copied()
            .filter(|e| {
                let n = lower_name(&e);
                n.starts_with("encoder") && n.ends_with(".onnx")
            })
            .collect();
        let qwen_decoders: Vec<&HfTreeEntry> = files
            .iter()
            .copied()
            .filter(|e| {
                let n = lower_name(&e);
                n.starts_with("decoder") && !n.starts_with("decoder_joint") && n.ends_with(".onnx")
            })
            .collect();
        let tok_prefix = if dir.is_empty() {
            "tokenizer/".to_string()
        } else {
            format!("{dir}/tokenizer/")
        };
        let tokenizer_files: Vec<&HfTreeEntry> = entries
            .iter()
            .filter(|e| e.path.starts_with(&tok_prefix))
            .collect();

        if let Some(conv_entry) = conv {
            if !qwen_encoders.is_empty() && !qwen_decoders.is_empty() && !tokenizer_files.is_empty() {
                let pick_variant = |want_int8: bool| -> Option<Vec<&HfTreeEntry>> {
                    let enc = qwen_encoders.iter().copied().find(|e| {
                        let is_i8 = lower_name(&e).contains("int8");
                        is_i8 == want_int8
                    })?;
                    let dec = qwen_decoders.iter().copied().find(|e| {
                        let is_i8 = lower_name(&e).contains("int8");
                        is_i8 == want_int8
                    })?;
                    let mut pack = vec![conv_entry, enc, dec];
                    for e in files {
                        let n = lower_name(&e);
                        if n.ends_with(".onnx.data")
                            && (n.starts_with("encoder") || n.starts_with("decoder"))
                            && (n.contains("int8") == want_int8)
                        {
                            pack.push(e);
                        }
                    }
                    pack.extend(tokenizer_files.iter().copied());
                    Some(pack)
                };

                let mut emitted = false;
                if let Some(pack) = pick_variant(true) {
                    candidates.push(make_package_candidate(
                        repo_id,
                        revision,
                        commit_sha,
                        dir,
                        AsrEngineKind::Qwen3Asr,
                        &pack,
                        "Qwen3 INT8",
                        target_subpath,
                    ));
                    emitted = true;
                }
                if let Some(pack) = pick_variant(false) {
                    candidates.push(make_package_candidate(
                        repo_id,
                        revision,
                        commit_sha,
                        dir,
                        AsrEngineKind::Qwen3Asr,
                        &pack,
                        "Qwen3 FP",
                        target_subpath,
                    ));
                    emitted = true;
                }
                if !emitted {
                    let mut pack = vec![conv_entry, qwen_encoders[0], qwen_decoders[0]];
                    pack.extend(tokenizer_files.iter().copied());
                    candidates.push(make_package_candidate(
                        repo_id,
                        revision,
                        commit_sha,
                        dir,
                        AsrEngineKind::Qwen3Asr,
                        &pack,
                        "Qwen3",
                        target_subpath,
                    ));
                }
                continue;
            }
        }

        // Check Parakeet TDT package: encoder*.onnx + decoder_joint*.onnx + vocab.txt
        let vocab = files.iter().copied().find(|e| lower_name(&e) == "vocab.txt");
        let parakeet_encoders: Vec<&HfTreeEntry> = files
            .iter()
            .copied()
            .filter(|e| {
                let n = lower_name(&e);
                n.starts_with("encoder") && n.ends_with(".onnx")
            })
            .collect();
        let parakeet_decoders: Vec<&HfTreeEntry> = files
            .iter()
            .copied()
            .filter(|e| {
                let n = lower_name(&e);
                n.starts_with("decoder_joint") && n.ends_with(".onnx")
            })
            .collect();
        let config_json = files.iter().copied().find(|e| lower_name(&e) == "config.json");

        if let Some(vocab_entry) = vocab {
            if !parakeet_encoders.is_empty() && !parakeet_decoders.is_empty() {
                let pick_variant = |want_int8: bool| -> Option<Vec<&HfTreeEntry>> {
                    let enc = parakeet_encoders
                        .iter()
                        .copied()
                        .find(|e| lower_name(&e).contains("int8") == want_int8)?;
                    let dec = parakeet_decoders
                        .iter()
                        .copied()
                        .find(|e| lower_name(&e).contains("int8") == want_int8)?;
                    let mut pack = vec![enc, dec, vocab_entry];
                    if let Some(cfg) = config_json {
                        pack.push(cfg);
                    }
                    for e in files {
                        let n = lower_name(&e);
                        if n.ends_with(".onnx.data") && n.contains("int8") == want_int8 {
                            pack.push(e);
                        }
                    }
                    Some(pack)
                };

                let mut emitted = false;
                if let Some(pack) = pick_variant(true) {
                    candidates.push(make_package_candidate(
                        repo_id,
                        revision,
                        commit_sha,
                        dir,
                        AsrEngineKind::ParakeetTdt,
                        &pack,
                        "Parakeet INT8",
                        target_subpath,
                    ));
                    emitted = true;
                }
                if let Some(pack) = pick_variant(false) {
                    candidates.push(make_package_candidate(
                        repo_id,
                        revision,
                        commit_sha,
                        dir,
                        AsrEngineKind::ParakeetTdt,
                        &pack,
                        "Parakeet FP",
                        target_subpath,
                    ));
                    emitted = true;
                }
                if !emitted {
                    let mut pack = vec![parakeet_encoders[0], parakeet_decoders[0], vocab_entry];
                    if let Some(cfg) = config_json {
                        pack.push(cfg);
                    }
                    candidates.push(make_package_candidate(
                        repo_id,
                        revision,
                        commit_sha,
                        dir,
                        AsrEngineKind::ParakeetTdt,
                        &pack,
                        "Parakeet",
                        target_subpath,
                    ));
                }
                continue;
            }
        }

        // Check SenseVoice-Small package: model*.onnx + tokens.txt
        let tokens = files.iter().copied().find(|e| lower_name(&e) == "tokens.txt");
        let sv_models: Vec<&HfTreeEntry> = files
            .iter()
            .copied()
            .filter(|e| {
                let n = lower_name(&e);
                n.starts_with("model") && n.ends_with(".onnx")
            })
            .collect();

        if let Some(tokens_entry) = tokens {
            if !sv_models.is_empty() {
                for model_entry in sv_models {
                    let fname = file_basename(&model_entry.path);
                    let mut pack = vec![model_entry, tokens_entry];
                    let data_name = format!("{fname}.data").to_ascii_lowercase();
                    if let Some(data_entry) =
                        files.iter().copied().find(|e| lower_name(&e) == data_name)
                    {
                        pack.push(data_entry);
                    }
                    let label = if fname.to_ascii_lowercase().contains("int8") {
                        "SenseVoice INT8"
                    } else {
                        "SenseVoice"
                    };
                    candidates.push(make_package_candidate(
                        repo_id,
                        revision,
                        commit_sha,
                        dir,
                        AsrEngineKind::SensevoiceSmall,
                        &pack,
                        label,
                        target_subpath,
                    ));
                }
            }
        }
    }

    // Check if the repository ships a Silero VAD gzip bundle for TinyASR
    let bundled_tinyasr_vad = entries.iter().find(|e| {
        let lower = e.path.to_ascii_lowercase();
        lower == "models/silero_vad.onnx.gz" || lower == "silero_vad.onnx.gz"
    });

    // 1.5. Paired GGUF audio models (main .gguf + mmproj-*.gguf) -> LlamaGguf (llama-server)
    let mmproj_gguf = entries.iter().find(|e| {
        let ln = file_basename(&e.path).to_ascii_lowercase();
        ln.ends_with(".gguf") && ln.contains("mmproj") && e.size >= MIN_WHISPER_BIN_BYTES
    });
    if let Some(mmproj_entry) = mmproj_gguf {
        let mmproj_fname = file_basename(&mmproj_entry.path).to_string();
        for entry in entries {
            let fname = file_basename(&entry.path);
            let lower_name = fname.to_ascii_lowercase();
            if !lower_name.ends_with(".gguf") || lower_name.contains("mmproj") || entry.size < MIN_WHISPER_BIN_BYTES { continue; }
            let (mut main_spec, main_snap) = build_snapshot(entry, fname.to_string());
            main_spec.hf_repo = repo_id.to_string();
            let (mut mm_spec, mm_snap) = build_snapshot(mmproj_entry, mmproj_fname.clone());
            mm_spec.hf_repo = repo_id.to_string();
            let total = entry.size + mmproj_entry.size;
            let stem = fname.strip_suffix(".gguf").unwrap_or(fname);
            candidates.push(HfModelCandidate {
                suggested_id: slugify_id_part(&format!("hf-{repo_id}-{stem}")),
                suggested_name: format!("{fname} ({repo_id})"),
                engine: AsrEngineKind::LlamaGguf,
                precision: infer_precision(fname, &AsrEngineKind::LlamaGguf),
                category: infer_category(total),
                total_bytes: total,
                size_label: format_size_label(total),
                entry_file: "".into(),
                files: vec![main_spec, mm_spec],
                file_snapshots: vec![main_snap, mm_snap],
                hf_repo: repo_id.to_string(),
                hf_revision: revision.to_string(),
                commit_sha: commit_sha.to_string(),
                is_direct_match: target_subpath.is_some_and(|s| s == entry.path),
            });
        }
    }

    // 2. Single-file engines: WhisperRs (.bin >= 1 MB) and TinyAsr (.tzf / .tzf.gz)
    for entry in entries {
        let lower_path = entry.path.to_ascii_lowercase();
        if lower_path.contains("/tokenizer/") || lower_path.starts_with("tokenizer/") {
            continue;
        }
        let fname = file_basename(&entry.path);
        let lower_name = fname.to_ascii_lowercase();

        if lower_name.ends_with(".bin") && entry.size >= MIN_WHISPER_BIN_BYTES {
            let (mut spec, snap) = build_snapshot(entry, fname.to_string());
            spec.hf_repo = repo_id.to_string();
            let precision = infer_precision(fname, &AsrEngineKind::WhisperRs);
            let is_direct = target_subpath.is_some_and(|s| s == entry.path);
            let stem = fname.strip_suffix(".bin").unwrap_or(fname);
            candidates.push(HfModelCandidate {
                suggested_id: slugify_id_part(&format!("hf-{repo_id}-{stem}")),
                suggested_name: format!("{fname} ({repo_id})"),
                engine: AsrEngineKind::WhisperRs,
                precision,
                category: infer_category(entry.size),
                total_bytes: entry.size,
                size_label: format_size_label(entry.size),
                entry_file: fname.to_string(),
                files: vec![spec],
                file_snapshots: vec![snap],
                hf_repo: repo_id.to_string(),
                hf_revision: revision.to_string(),
                commit_sha: commit_sha.to_string(),
                is_direct_match: is_direct,
            });
        } else if lower_name.ends_with(".tzf") || lower_name.ends_with(".tzf.gz") {
            let (mut spec, snap) = build_snapshot(entry, fname.to_string());
            spec.hf_repo = repo_id.to_string();
            let mut files = vec![spec];
            let mut snaps = vec![snap];
            let mut total_bytes = entry.size;
            let entry_file = if let Some(vad_entry) = bundled_tinyasr_vad {
                let vad_fname = file_basename(&vad_entry.path).to_string();
                let (mut vad_spec, vad_snap) = build_snapshot(vad_entry, vad_fname);
                vad_spec.hf_repo = repo_id.to_string();
                total_bytes = total_bytes.saturating_add(vad_entry.size);
                files.push(vad_spec);
                snaps.push(vad_snap);
                String::new()
            } else {
                fname.to_string()
            };
            let is_direct = target_subpath.is_some_and(|s| s == entry.path);
            let stem = fname
                .strip_suffix(".tzf.gz")
                .or_else(|| fname.strip_suffix(".tzf"))
                .unwrap_or(fname);
            candidates.push(HfModelCandidate {
                suggested_id: slugify_id_part(&format!("hf-{repo_id}-tinyasr-{stem}")),
                suggested_name: format!("TinyASR {stem} ({repo_id})"),
                engine: AsrEngineKind::TinyAsr,
                precision: infer_precision(fname, &AsrEngineKind::TinyAsr),
                category: infer_category(total_bytes),
                total_bytes,
                size_label: format_size_label(total_bytes),
                entry_file,
                files,
                file_snapshots: snaps,
                hf_repo: repo_id.to_string(),
                hf_revision: revision.to_string(),
                commit_sha: commit_sha.to_string(),
                is_direct_match: is_direct,
            });
        }
    }

    // Deduplicate by suggested_id while keeping the first occurrence
    let mut seen = std::collections::HashSet::new();
    candidates.retain(|c| seen.insert(c.suggested_id.clone()));

    candidates.sort_by(|a, b| {
        b.is_direct_match
            .cmp(&a.is_direct_match)
            .then_with(|| a.suggested_name.to_ascii_lowercase().cmp(&b.suggested_name.to_ascii_lowercase()))
    });

    candidates
}

pub async fn inspect_huggingface_repo(
    input: &str,
    revision_override: Option<&str>,
) -> Result<HfRepoInspectResult> {
    let target = parse_hf_input(input, revision_override)?;
    let client = build_hf_client()?;
    let (commit_sha, tree) =
        fetch_repo_commit_and_tree(&client, &target.repo_id, &target.revision).await?;
    let candidates = detect_candidates_from_tree(
        &target.repo_id,
        &target.revision,
        &commit_sha,
        &tree,
        target.subpath.as_deref(),
    );

    let repo_url = format!("{HF_WEB_BASE}/{}", target.repo_id);
    Ok(HfRepoInspectResult {
        repo_id: target.repo_id,
        revision: target.revision,
        commit_sha,
        repo_url,
        candidates,
    })
}

/// Pure zero-false-positive update evaluator: compares ONLY tracked `hf_path` entries.
pub fn evaluate_remote_update(
    tracked_specs: &[ModelFileSpec],
    installed_snapshots: Option<&[ModelFileSnapshot]>,
    local_file_sizes: &HashMap<String, u64>,
    remote_tree: &[HfTreeEntry],
    pinned: bool,
) -> (bool, Vec<ModelFileSnapshot>) {
    let remote_by_path: HashMap<&str, &HfTreeEntry> =
        remote_tree.iter().map(|e| (e.path.as_str(), e)).collect();

    let mut matched_remote = Vec::new();
    for spec in tracked_specs {
        if spec.hf_path.starts_with("http://") || spec.hf_path.starts_with("https://") {
            continue;
        }
        if let Some(entry) = remote_by_path.get(spec.hf_path.as_str()) {
            matched_remote.push(ModelFileSnapshot {
                hf_path: entry.path.clone(),
                filename: spec.filename.clone(),
                oid: entry.oid.clone(),
                size: entry.size,
            });
        }
    }

    if pinned {
        return (false, matched_remote);
    }

    if let Some(local_snaps) = installed_snapshots.filter(|s| !s.is_empty()) {
        let local_by_path: HashMap<&str, &ModelFileSnapshot> =
            local_snaps.iter().map(|s| (s.hf_path.as_str(), s)).collect();
        let has_update = matched_remote.iter().any(|remote| {
            match local_by_path.get(remote.hf_path.as_str()) {
                Some(local) => remote.oid != local.oid || remote.size != local.size,
                None => true,
            }
        });
        return (has_update, matched_remote);
    }

    // Legacy downloaded model without snapshot: fall back to comparing byte size.
    let has_update = matched_remote.iter().any(|remote| {
        match local_file_sizes.get(&remote.filename) {
            Some(&local_size) => local_size != remote.size,
            None => true,
        }
    });
    (has_update, matched_remote)
}

pub async fn check_model_remote_version(
    client: &reqwest::Client,
    hf_repo: &str,
    tracked_revision: &str,
    tracked_specs: &[ModelFileSpec],
    installed_snapshots: Option<&[ModelFileSnapshot]>,
    local_file_sizes: &HashMap<String, u64>,
    pinned: bool,
) -> Result<RemoteVersionCheckOutcome> {
    let (commit_sha, remote_tree) =
        fetch_repo_commit_and_tree(client, hf_repo, tracked_revision).await?;
    let (has_update, remote_files) = evaluate_remote_update(
        tracked_specs,
        installed_snapshots,
        local_file_sizes,
        &remote_tree,
        pinned,
    );
    Ok(RemoteVersionCheckOutcome {
        commit_sha,
        remote_files,
        has_update,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sha256_nist_vectors() {
        let h_empty = Sha256::new().finalize_hex();
        assert_eq!(
            h_empty,
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );

        let mut h_abc = Sha256::new();
        h_abc.update(b"abc");
        assert_eq!(
            h_abc.finalize_hex(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );

        // Multi-chunk streaming check
        let mut h_stream = Sha256::new();
        h_stream.update(b"a");
        h_stream.update(b"b");
        h_stream.update(b"c");
        assert_eq!(
            h_stream.finalize_hex(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn test_parse_hf_input_variants_and_security() {
        let t1 = parse_hf_input("ggerganov/whisper.cpp", None).unwrap();
        assert_eq!(t1.repo_id, "ggerganov/whisper.cpp");
        assert_eq!(t1.revision, "main");
        assert_eq!(t1.subpath, None);

        let t2 = parse_hf_input("https://huggingface.co/ggerganov/whisper.cpp", None).unwrap();
        assert_eq!(t2.repo_id, "ggerganov/whisper.cpp");
        assert_eq!(t2.revision, "main");

        let t3 = parse_hf_input("https://huggingface.co/ggerganov/whisper.cpp/tree/v1.7.0", None).unwrap();
        assert_eq!(t3.revision, "v1.7.0");
        assert_eq!(t3.subpath, None);

        let t4 = parse_hf_input(
            "https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.bin",
            None,
        )
        .unwrap();
        assert_eq!(t4.revision, "main");
        assert_eq!(t4.subpath.as_deref(), Some("ggml-base.bin"));

        let t5 = parse_hf_input(
            "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/fr.tzf.gz?download=true",
            None,
        )
        .unwrap();
        assert_eq!(t5.repo_id, "TelegramMessenger/TinyASR");
        assert_eq!(t5.subpath.as_deref(), Some("models/fr.tzf.gz"));

        let t6 = parse_hf_input("owner/repo", Some("abc1234")).unwrap();
        assert_eq!(t6.revision, "abc1234");

        // Reject path traversal & invalid URLs
        assert!(parse_hf_input("https://huggingface.co/a/b/blob/main/../../etc/passwd", None).is_err());
        assert!(parse_hf_input("https://evil.example.com/a/b", None).is_err());
        assert!(parse_hf_input("owner/repo", Some("../bad")).is_err());
        assert!(validate_relative_path("C:\\Windows\\System32").is_err());
        assert!(validate_relative_path("/etc/passwd").is_err());
    }

    #[test]
    fn test_detect_all_five_engines_and_reject_safetensors() {
        let sha = "a".repeat(40);

        // 1. WhisperRs (.bin)
        let whisper_tree = vec![
            HfTreeEntry { path: "README.md".into(), oid: "r1".into(), size: 1000, is_lfs: false },
            HfTreeEntry { path: "ggml-base-q5_1.bin".into(), oid: "w1".into(), size: 60_000_000, is_lfs: true },
        ];
        let wc = detect_candidates_from_tree("ggerganov/whisper.cpp", "main", &sha, &whisper_tree, Some("ggml-base-q5_1.bin"));
        assert_eq!(wc.len(), 1);
        assert_eq!(wc[0].engine, AsrEngineKind::WhisperRs);
        assert_eq!(wc[0].precision, "Q5_1");
        assert!(wc[0].is_direct_match);
        assert_eq!(wc[0].entry_file, "ggml-base-q5_1.bin");

        // 2. TinyAsr (.tzf.gz with bundled silero_vad.onnx.gz)
        let tiny_tree = vec![
            HfTreeEntry { path: "models/fr.tzf.gz".into(), oid: "t1".into(), size: 30_000_000, is_lfs: true },
            HfTreeEntry { path: "models/silero_vad.onnx.gz".into(), oid: "v1".into(), size: 2_000_000, is_lfs: true },
        ];
        let tc = detect_candidates_from_tree("TelegramMessenger/TinyASR", "main", &sha, &tiny_tree, None);
        assert_eq!(tc.len(), 1);
        assert_eq!(tc[0].engine, AsrEngineKind::TinyAsr);
        assert_eq!(tc[0].files.len(), 2);
        assert_eq!(tc[0].entry_file, "");

        // 3. SenseVoice-Small
        let sv_tree = vec![
            HfTreeEntry { path: "model.int8.onnx".into(), oid: "s1".into(), size: 228_000_000, is_lfs: true },
            HfTreeEntry { path: "tokens.txt".into(), oid: "s2".into(), size: 250_000, is_lfs: false },
        ];
        let svc = detect_candidates_from_tree("csukuangfj/sv", "main", &sha, &sv_tree, None);
        assert_eq!(svc.len(), 1);
        assert_eq!(svc[0].engine, AsrEngineKind::SensevoiceSmall);
        assert_eq!(svc[0].files.len(), 2);

        // 4. Parakeet TDT
        let pk_tree = vec![
            HfTreeEntry { path: "encoder-model.int8.onnx".into(), oid: "p1".into(), size: 600_000_000, is_lfs: true },
            HfTreeEntry { path: "decoder_joint-model.int8.onnx".into(), oid: "p2".into(), size: 20_000_000, is_lfs: true },
            HfTreeEntry { path: "vocab.txt".into(), oid: "p3".into(), size: 100_000, is_lfs: false },
            HfTreeEntry { path: "config.json".into(), oid: "p4".into(), size: 500, is_lfs: false },
        ];
        let pkc = detect_candidates_from_tree("istupakov/parakeet", "main", &sha, &pk_tree, None);
        assert_eq!(pkc.len(), 1);
        assert_eq!(pkc[0].engine, AsrEngineKind::ParakeetTdt);
        assert_eq!(pkc[0].files.len(), 4);

        // 5. Qwen3-ASR
        let qwen_tree = vec![
            HfTreeEntry { path: "conv_frontend.onnx".into(), oid: "q1".into(), size: 10_000_000, is_lfs: true },
            HfTreeEntry { path: "encoder.int8.onnx".into(), oid: "q2".into(), size: 300_000_000, is_lfs: true },
            HfTreeEntry { path: "decoder.int8.onnx".into(), oid: "q3".into(), size: 600_000_000, is_lfs: true },
            HfTreeEntry { path: "tokenizer/vocab.json".into(), oid: "q4".into(), size: 500_000, is_lfs: false },
            HfTreeEntry { path: "tokenizer/merges.txt".into(), oid: "q5".into(), size: 200_000, is_lfs: false },
        ];
        let qc = detect_candidates_from_tree("csukuangfj2/qwen3", "main", &sha, &qwen_tree, None);
        assert_eq!(qc.len(), 1);
        assert_eq!(qc[0].engine, AsrEngineKind::Qwen3Asr);
        assert_eq!(qc[0].files.len(), 5);

        // Unsupported safetensors-only repo
        let st_tree = vec![
            HfTreeEntry { path: "model.safetensors".into(), oid: "x1".into(), size: 500_000_000, is_lfs: true },
            HfTreeEntry { path: "README.md".into(), oid: "x2".into(), size: 500, is_lfs: false },
        ];
        assert!(detect_candidates_from_tree("foo/bar", "main", &sha, &st_tree, None).is_empty());
    }

    #[test]
    fn test_evaluate_remote_update_zero_false_positives() {
        let specs = vec![ModelFileSpec {
            filename: "ggml-small-q8_0.bin".into(),
            hf_repo: "ggerganov/whisper.cpp".into(),
            hf_path: "ggml-small-q8_0.bin".into(),
        }];
        let installed = vec![ModelFileSnapshot {
            hf_path: "ggml-small-q8_0.bin".into(),
            filename: "ggml-small-q8_0.bin".into(),
            oid: "oid-v1".into(),
            size: 1000,
        }];
        let sizes = HashMap::from([("ggml-small-q8_0.bin".into(), 1000)]);

        // README & sibling quantization changed -> has_update MUST remain false
        let tree_noise = vec![
            HfTreeEntry { path: "README.md".into(), oid: "readme-v2".into(), size: 9999, is_lfs: false },
            HfTreeEntry { path: "ggml-tiny.bin".into(), oid: "tiny-v2".into(), size: 8888, is_lfs: true },
            HfTreeEntry { path: "ggml-small-q8_0.bin".into(), oid: "oid-v1".into(), size: 1000, is_lfs: true },
        ];
        let (has_update, _) = evaluate_remote_update(&specs, Some(&installed), &sizes, &tree_noise, false);
        assert!(!has_update);

        // Target weight oid changed (same size) -> has_update MUST be true
        let tree_oid_changed = vec![HfTreeEntry {
            path: "ggml-small-q8_0.bin".into(),
            oid: "oid-v2".into(),
            size: 1000,
            is_lfs: true,
        }];
        let (has_update, _) = evaluate_remote_update(&specs, Some(&installed), &sizes, &tree_oid_changed, false);
        assert!(has_update);

        // Pinned -> always false even when weight changed
        let (has_update, _) = evaluate_remote_update(&specs, Some(&installed), &sizes, &tree_oid_changed, true);
        assert!(!has_update);

        // Legacy model (no snapshot): same size -> false, different size -> true
        let (legacy_same, _) = evaluate_remote_update(&specs, None, &sizes, &tree_oid_changed, false);
        assert!(!legacy_same);
        let tree_size_changed = vec![HfTreeEntry {
            path: "ggml-small-q8_0.bin".into(),
            oid: "oid-v2".into(),
            size: 2048,
            is_lfs: true,
        }];
        let (legacy_diff, _) = evaluate_remote_update(&specs, None, &sizes, &tree_size_changed, false);
        assert!(legacy_diff);
    }
}
