//! Optional OpenAI-compatible LLM context post-correction (homophone typos, proper nouns, punctuation).
//!
//! Works with local Ollama (`http://localhost:11434/v1`), LM Studio, vLLM, or any cloud
//! OpenAI-compatible endpoint. Reuses `reqwest` (no new Cargo dependencies).

use anyhow::{anyhow, Context, Result};
use serde::{Deserialize, Serialize};
use std::time::Duration;

const BATCH_SIZE: usize = 25;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProofreadSegmentInput {
    pub segment_index: usize,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProofreadRequest {
    pub segments: Vec<ProofreadSegmentInput>,
    #[serde(default)]
    pub language: String,
    #[serde(default)]
    pub hotwords: String,
    pub base_url: String,
    #[serde(default)]
    pub api_key: String,
    pub model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProofreadPatch {
    pub segment_index: usize,
    pub corrected_text: String,
}

#[derive(Debug, Serialize)]
struct ChatRequest<'a> {
    model: &'a str,
    temperature: f32,
    messages: Vec<ChatMessage>,
}

#[derive(Debug, Serialize)]
struct ChatMessage {
    role: &'static str,
    content: String,
}

#[derive(Debug, Deserialize)]
struct ChatResponse {
    choices: Vec<ChatChoice>,
}

#[derive(Debug, Deserialize)]
struct ChatChoice {
    message: ChatChoiceMessage,
}

#[derive(Debug, Deserialize)]
struct ChatChoiceMessage {
    content: String,
}

#[derive(Debug, Deserialize)]
struct BatchItem {
    i: usize,
    text: String,
}

/// Proofread transcript segments in batches via an OpenAI-compatible `/chat/completions` endpoint.
/// Returns only the segments whose text actually changed.
pub async fn proofread_segments_llm(req: ProofreadRequest) -> Result<Vec<ProofreadPatch>> {
    if req.segments.is_empty() {
        return Ok(Vec::new());
    }
    let endpoint = build_chat_completions_url(&req.base_url)?;
    let model = req.model.trim();
    if model.is_empty() {
        return Err(anyhow!("请填写校对模型名称（例如 qwen2.5:7b）"));
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(90))
        .build()
        .context("初始化 HTTP 客户端失败")?;

    let hotwords = req.hotwords.trim();
    let lang_hint = if req.language.trim().is_empty() || req.language.eq_ignore_ascii_case("auto") {
        "auto-detect"
    } else {
        req.language.trim()
    };

    let system_prompt = format!(
        "You are a precise ASR transcript proofreader for language learning (language: {lang_hint}). \
Fix obvious homophone typos, punctuation, casing, and proper nouns WITHOUT translating, summarizing, merging, or deleting lines. \
Preserve any leading speaker tags like [S1] exactly as written.{} \
Return ONLY a JSON array of objects with exact fields {{\"i\": <index>, \"text\": \"<corrected>\"}} for every input item.",
        if hotwords.is_empty() {
            String::new()
        } else {
            format!(" Preferred terms/proper nouns: {hotwords}.")
        }
    );

    let mut patches = Vec::new();
    for chunk in req.segments.chunks(BATCH_SIZE) {
        let payload_lines: Vec<serde_json::Value> = chunk
            .iter()
            .map(|s| serde_json::json!({ "i": s.segment_index, "text": s.text }))
            .collect();
        let user_content = serde_json::to_string(&payload_lines)?;

        let mut http = client.post(&endpoint).json(&ChatRequest {
            model,
            temperature: 0.1,
            messages: vec![
                ChatMessage {
                    role: "system",
                    content: system_prompt.clone(),
                },
                ChatMessage {
                    role: "user",
                    content: user_content,
                },
            ],
        });

        let key = req.api_key.trim();
        if !key.is_empty() {
            http = http.bearer_auth(key);
        }

        let resp = http
            .send()
            .await
            .with_context(|| format!("连接校对接口失败 ({endpoint})"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            let snippet: String = body.chars().take(240).collect();
            return Err(anyhow!("校对接口返回错误 ({status}): {snippet}"));
        }

        let parsed: ChatResponse = resp
            .json()
            .await
            .context("解析校对接口响应失败")?;
        let raw_content = parsed
            .choices
            .into_iter()
            .next()
            .map(|c| c.message.content)
            .unwrap_or_default();

        let batch_items = parse_proofread_json_array(&raw_content)?;
        for item in batch_items {
            if let Some(orig) = chunk.iter().find(|s| s.segment_index == item.i) {
                let next_text = item.text.trim();
                if !next_text.is_empty() && next_text != orig.text.trim() {
                    patches.push(ProofreadPatch {
                        segment_index: item.i,
                        corrected_text: next_text.to_string(),
                    });
                }
            }
        }
    }

    Ok(patches)
}

fn build_chat_completions_url(raw_base: &str) -> Result<String> {
    let base = raw_base.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err(anyhow!("请填写 OpenAI 兼容接口地址（如 http://localhost:11434/v1）"));
    }
    if !(base.starts_with("http://") || base.starts_with("https://")) {
        return Err(anyhow!("接口地址必须以 http:// 或 https:// 开头"));
    }
    if base.ends_with("/chat/completions") {
        Ok(base.to_string())
    } else {
        Ok(format!("{base}/chat/completions"))
    }
}

/// Extract and parse a JSON array of `{ i, text }`, tolerating markdown code fences.
fn parse_proofread_json_array(raw: &str) -> Result<Vec<BatchItem>> {
    let trimmed = raw.trim();
    let stripped = if let Some(rest) = trimmed.strip_prefix("```") {
        let after_lang = rest
            .split_once('\n')
            .map(|(_, body)| body)
            .unwrap_or(rest);
        after_lang
            .trim()
            .strip_suffix("```")
            .unwrap_or(after_lang)
            .trim()
    } else {
        trimmed
    };

    if let Ok(items) = serde_json::from_str::<Vec<BatchItem>>(stripped) {
        return Ok(items);
    }

    // Fallback: slice between first '[' and last ']' if the model added prose around JSON
    let start = stripped
        .find('[')
        .ok_or_else(|| anyhow!("校对模型未返回有效的 JSON 数组"))?;
    let end = stripped
        .rfind(']')
        .ok_or_else(|| anyhow!("校对模型未返回有效的 JSON 数组"))?;
    if end < start {
        return Err(anyhow!("校对模型返回的 JSON 数组格式无效"));
    }
    serde_json::from_str::<Vec<BatchItem>>(&stripped[start..=end])
        .context("解析校对模型 JSON 失败")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_chat_completions_url() {
        assert_eq!(
            build_chat_completions_url("http://localhost:11434/v1").unwrap(),
            "http://localhost:11434/v1/chat/completions"
        );
        assert_eq!(
            build_chat_completions_url("https://api.example.com/v1/").unwrap(),
            "https://api.example.com/v1/chat/completions"
        );
        assert_eq!(
            build_chat_completions_url("https://api.example.com/v1/chat/completions").unwrap(),
            "https://api.example.com/v1/chat/completions"
        );
        assert!(build_chat_completions_url("ftp://bad").is_err());
    }

    #[test]
    fn test_parse_proofread_json_array_with_fences_and_prose() {
        let raw = "Sure! Here are the fixes:\n```json\n[{\"i\": 0, \"text\": \"Hello, world.\"}, {\"i\": 1, \"text\": \"CineLingo\"}]\n```";
        let items = parse_proofread_json_array(raw).unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].i, 0);
        assert_eq!(items[0].text, "Hello, world.");
        assert_eq!(items[1].i, 1);
        assert_eq!(items[1].text, "CineLingo");
    }
}
