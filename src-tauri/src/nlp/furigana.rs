use crate::models::registry::ModelRegistry;
use anyhow::{anyhow, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs::File,
    io::BufReader,
    path::{Path, PathBuf},
    sync::Mutex,
};

const DICT_ID_UNIDIC: &str = "vibrato-unidic";
const DICT_ID_IPADIC: &str = "vibrato-ipadic";

/// A single annotated token in a Japanese sentence, with optional Hiragana furigana reading.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RubyToken {
    pub text: String,
    pub reading: Option<String>,
    pub char_start: usize,
    pub char_end: usize,
}

/// Status of installed Vibrato Japanese morphological dictionaries.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FuriganaStatusDto {
    pub available: bool,
    pub active_dict_id: Option<String>,
    pub active_dict_name: Option<String>,
    pub installed_dicts: Vec<String>,
}

struct CachedTokenizer {
    dict_id: String,
    dict_path: PathBuf,
    is_unidic: bool,
    tokenizer: vibrato::Tokenizer,
}

/// Offline Japanese morphological analyzer & furigana annotator powered by Vibrato.
pub struct FuriganaEngine {
    cache: Mutex<Option<CachedTokenizer>>,
}

impl Default for FuriganaEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl FuriganaEngine {
    pub fn new() -> Self {
        Self {
            cache: Mutex::new(None),
        }
    }

    /// Inspects installed Vibrato dictionaries, preferring `vibrato-unidic` over `vibrato-ipadic`.
    pub fn status(&self, registry: &ModelRegistry) -> FuriganaStatusDto {
        let mut installed_dicts = Vec::new();
        let mut active_dict_id: Option<String> = None;
        let mut active_dict_name: Option<String> = None;

        for dict_id in [DICT_ID_UNIDIC, DICT_ID_IPADIC] {
            if let Ok(path) = registry.resolve_model_entry_path(dict_id) {
                if path.is_file() {
                    installed_dicts.push(dict_id.to_string());
                    if active_dict_id.is_none() {
                        active_dict_id = Some(dict_id.to_string());
                        active_dict_name = registry
                            .get_model(dict_id)
                            .map(|m| m.name.clone())
                            .or_else(|| Some(dict_id.to_string()));
                    }
                }
            }
        }

        FuriganaStatusDto {
            available: active_dict_id.is_some(),
            active_dict_id,
            active_dict_name,
            installed_dicts,
        }
    }

    /// Resolves the highest-priority installed dictionary `(dict_id, path, is_unidic)`.
    fn resolve_active_dict(registry: &ModelRegistry) -> Result<(String, PathBuf, bool)> {
        for dict_id in [DICT_ID_UNIDIC, DICT_ID_IPADIC] {
            if let Ok(path) = registry.resolve_model_entry_path(dict_id) {
                if path.is_file() {
                    return Ok((dict_id.to_string(), path, dict_id == DICT_ID_UNIDIC));
                }
            }
        }
        Err(anyhow!(
            "未安装日语假名注音词典 (vibrato-unidic / vibrato-ipadic)，请在模型管理中下载。"
        ))
    }

    /// Annotates a batch of Japanese sentences into ruby tokens with accurate character offsets.
    pub fn annotate_batch(
        &self,
        registry: &ModelRegistry,
        texts: &[String],
    ) -> Result<Vec<Vec<RubyToken>>> {
        if texts.is_empty() {
            return Ok(Vec::new());
        }

        let (dict_id, dict_path, is_unidic) = Self::resolve_active_dict(registry)?;

        let mut guard = self
            .cache
            .lock()
            .map_err(|_| anyhow!("Furigana tokenizer lock poisoned"))?;

        let needs_reload = match guard.as_ref() {
            Some(cached) => cached.dict_id != dict_id || cached.dict_path != dict_path,
            None => true,
        };

        if needs_reload {
            let tokenizer = load_tokenizer_from_path(&dict_path)?;
            *guard = Some(CachedTokenizer {
                dict_id,
                dict_path,
                is_unidic,
                tokenizer,
            });
        }

        let cached = guard
            .as_ref()
            .ok_or_else(|| anyhow!("Furigana tokenizer cache unexpectedly empty"))?;
        let mut worker = cached.tokenizer.new_worker();
        let use_unidic = cached.is_unidic;

        let mut results = Vec::with_capacity(texts.len());
        for text in texts {
            results.push(annotate_sentence(&mut worker, text, use_unidic));
        }

        Ok(results)
    }
}

fn load_tokenizer_from_path(path: &Path) -> Result<vibrato::Tokenizer> {
    let file = File::open(path)
        .with_context(|| format!("无法打开 Vibrato 词典文件: {}", path.display()))?;
    let reader = BufReader::new(file);

    let is_zst = path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zst"));

    let dict = if is_zst {
        let decoder = ruzstd::StreamingDecoder::new(reader).map_err(|e| {
            anyhow!(
                "初始化 zstd 解压器失败 ({}): {e}",
                path.display()
            )
        })?;
        vibrato::Dictionary::read(decoder).map_err(|e| {
            anyhow!(
                "加载 Vibrato 压缩词典失败 ({}): {e}",
                path.display()
            )
        })?
    } else {
        vibrato::Dictionary::read(reader).map_err(|e| {
            anyhow!("加载 Vibrato 词典失败 ({}): {e}", path.display())
        })?
    };

    Ok(vibrato::Tokenizer::new(dict))
}

fn annotate_sentence(
    worker: &mut vibrato::tokenizer::worker::Worker<'_>,
    text: &str,
    is_unidic: bool,
) -> Vec<RubyToken> {
    annotate_multiline_with(text, |line, base_char_offset| {
        annotate_span(worker, line, is_unidic, base_char_offset)
    })
}

/// Splits multi-line sentences on `'\n'` (preserving exact `'\n'` tokens and character offsets).
///
/// When a multi-line sentence contains at least one line with Hiragana/Katakana (e.g. a Japanese
/// line in a bilingual subtitle), any other line containing no Hiragana/Katakana (e.g. a Chinese
/// translation line) is emitted as a single plain `RubyToken` without invoking Vibrato.
fn annotate_multiline_with<F>(text: &str, mut annotate_line: F) -> Vec<RubyToken>
where
    F: FnMut(&str, usize) -> Vec<RubyToken>,
{
    if text.is_empty() {
        return Vec::new();
    }

    if !text.contains('\n') {
        return annotate_line(text, 0);
    }

    let lines: Vec<&str> = text.split('\n').collect();
    let any_line_has_kana = lines.iter().any(|line| line.chars().any(is_kana));
    let mut tokens: Vec<RubyToken> = Vec::new();
    let mut char_offset = 0usize;

    for (idx, line) in lines.iter().enumerate() {
        if idx > 0 {
            tokens.push(RubyToken {
                text: "\n".to_string(),
                reading: None,
                char_start: char_offset,
                char_end: char_offset + 1,
            });
            char_offset += 1;
        }

        let line_char_len = line.chars().count();
        if line_char_len == 0 {
            continue;
        }

        let line_has_kana = line.chars().any(is_kana);
        if any_line_has_kana && !line_has_kana {
            tokens.push(RubyToken {
                text: (*line).to_string(),
                reading: None,
                char_start: char_offset,
                char_end: char_offset + line_char_len,
            });
        } else {
            tokens.extend(annotate_line(line, char_offset));
        }

        char_offset += line_char_len;
    }

    tokens
}

fn annotate_span(
    worker: &mut vibrato::tokenizer::worker::Worker<'_>,
    text: &str,
    is_unidic: bool,
    base_char_offset: usize,
) -> Vec<RubyToken> {
    if text.is_empty() {
        return Vec::new();
    }

    // Fast path: spans without any kanji never need furigana readings, so bypass
    // Vibrato lattice construction completely.
    if !text.chars().any(is_kanji) {
        let char_len = text.chars().count();
        return vec![RubyToken {
            text: text.to_string(),
            reading: None,
            char_start: base_char_offset,
            char_end: base_char_offset + char_len,
        }];
    }

    worker.reset_sentence(text);
    worker.tokenize();

    let text_chars: Vec<char> = text.chars().collect();
    let mut tokens: Vec<RubyToken> = Vec::with_capacity(text_chars.len().min(32));
    let mut cursor = 0usize;

    for token in worker.token_iter() {
        let range = token.range_char();
        if range.start > cursor && range.start <= text_chars.len() {
            let gap: String = text_chars[cursor..range.start].iter().collect();
            tokens.push(RubyToken {
                text: gap,
                reading: None,
                char_start: base_char_offset + cursor,
                char_end: base_char_offset + range.start,
            });
        }

        let surface = token.surface();
        let char_start = base_char_offset + range.start;

        if !surface.chars().any(is_kanji) {
            let char_len = range.end.saturating_sub(range.start);
            tokens.push(RubyToken {
                text: surface.to_string(),
                reading: None,
                char_start,
                char_end: char_start + char_len,
            });
        } else if let Some(katakana_reading) = extract_reading(token.feature(), is_unidic) {
            let hiragana_reading = katakana_to_hiragana(&katakana_reading);
            let aligned = align_okurigana(surface, &hiragana_reading, char_start);
            tokens.extend(aligned);
        } else {
            let char_len = range.end.saturating_sub(range.start);
            tokens.push(RubyToken {
                text: surface.to_string(),
                reading: None,
                char_start,
                char_end: char_start + char_len,
            });
        }

        cursor = range.end;
    }

    if cursor < text_chars.len() {
        let tail: String = text_chars[cursor..].iter().collect();
        tokens.push(RubyToken {
            text: tail,
            reading: None,
            char_start: base_char_offset + cursor,
            char_end: base_char_offset + text_chars.len(),
        });
    }

    tokens
}

/// Returns true if `c` is a CJK Kanji ideograph or the iteration mark `々` (`U+3005`).
pub fn is_kanji(c: char) -> bool {
    matches!(c, '\u{4E00}'..='\u{9FFF}' | '\u{3400}'..='\u{4DBF}' | '\u{3005}')
}

fn is_hiragana(c: char) -> bool {
    matches!(c, '\u{3041}'..='\u{3096}' | '\u{309D}'..='\u{309E}')
}

fn is_katakana(c: char) -> bool {
    matches!(c, '\u{30A1}'..='\u{30F6}' | '\u{30FC}'..='\u{30FE}')
}

fn is_kana(c: char) -> bool {
    is_hiragana(c) || is_katakana(c)
}

#[inline]
fn to_hiragana_char(c: char) -> char {
    if ('\u{30A1}'..='\u{30F6}').contains(&c) {
        char::from_u32(c as u32 - 0x60).unwrap_or(c)
    } else {
        c
    }
}

/// Converts Katakana characters (`U+30A1..=U+30F6`) to Hiragana; leaves all other characters unchanged.
pub fn katakana_to_hiragana(input: &str) -> String {
    input.chars().map(to_hiragana_char).collect()
}

fn is_valid_reading(field: &str) -> bool {
    let trimmed = field.trim();
    if trimmed.is_empty() || trimmed == "*" {
        return false;
    }
    trimmed.chars().any(is_kana) && !trimmed.chars().any(is_kanji)
}

/// Splits a MeCab/Vibrato CSV feature string into fields, respecting double-quoted entries.
fn split_csv_fields(feature: &str) -> Vec<&str> {
    let mut fields = Vec::new();
    let bytes = feature.as_bytes();
    let mut i = 0;
    let len = bytes.len();

    while i <= len {
        if i == len {
            fields.push("");
            break;
        }
        if bytes[i] == b'"' {
            let start = i + 1;
            i += 1;
            while i < len {
                if bytes[i] == b'"' {
                    if i + 1 < len && bytes[i + 1] == b'"' {
                        i += 2;
                        continue;
                    }
                    break;
                }
                i += 1;
            }
            let end = i;
            fields.push(&feature[start..end]);
            if i < len && bytes[i] == b'"' {
                i += 1;
            }
            if i < len && bytes[i] == b',' {
                i += 1;
            } else {
                break;
            }
        } else {
            let start = i;
            while i < len && bytes[i] != b',' {
                i += 1;
            }
            fields.push(&feature[start..i]);
            if i < len && bytes[i] == b',' {
                i += 1;
            } else {
                break;
            }
        }
    }

    fields
}

/// Extracts the Katakana reading from a Vibrato IPADIC or UniDic CWJ 3.1.1 feature CSV line.
///
/// - **IPADIC**: column 7 (`読み`), with fallback to column 8 (`発音`) or column 6 if it looks like Kana.
/// - **UniDic CWJ 3.1.1**: column 20 (`kana` in 29-col full schema), then column 6 (`kana` / `lForm`),
///   then column 9 (`pron`), then column 7 as a fallback.
/// - Returns `None` for empty or `"*"` fields.
pub fn extract_reading(feature: &str, is_unidic: bool) -> Option<String> {
    if feature.is_empty() {
        return None;
    }

    let fields = split_csv_fields(feature);
    let candidate_indices: &[usize] = if is_unidic {
        &[20, 6, 9, 7]
    } else {
        &[7, 8, 6, 9]
    };

    for &idx in candidate_indices {
        if let Some(&field) = fields.get(idx) {
            let trimmed = field.trim();
            if is_valid_reading(trimmed) {
                return Some(trimmed.to_string());
            }
        }
    }

    None
}

/// Aligns a Hiragana reading against a surface form, stripping leading, trailing, and
/// intermediate okurigana so ruby annotations attach only to kanji spans.
///
/// Falls back safely to a single ruby span for irregular readings (e.g. `今日(きょう)`, `大人(おとな)`).
pub fn align_okurigana(
    surface: &str,
    reading_hiragana: &str,
    base_char_start: usize,
) -> Vec<RubyToken> {
    if surface.is_empty() {
        return Vec::new();
    }

    let s_chars: Vec<char> = surface.chars().collect();
    let total_len = s_chars.len();

    if !s_chars.iter().copied().any(is_kanji) || reading_hiragana.is_empty() {
        return vec![RubyToken {
            text: surface.to_string(),
            reading: None,
            char_start: base_char_start,
            char_end: base_char_start + total_len,
        }];
    }

    let r_chars: Vec<char> = reading_hiragana.chars().map(to_hiragana_char).collect();

    // Partition surface into alternating runs of (is_kana_run, start_idx, end_idx).
    let mut runs: Vec<(bool, usize, usize)> = Vec::new();
    let mut idx = 0;
    while idx < total_len {
        let kana = is_kana(s_chars[idx]);
        let start = idx;
        idx += 1;
        while idx < total_len && is_kana(s_chars[idx]) == kana {
            idx += 1;
        }
        runs.push((kana, start, idx));
    }

    let mut run_start = 0usize;
    let mut run_end = runs.len();
    let mut r_start = 0usize;
    let mut r_end = r_chars.len();

    let mut prefix_token: Option<RubyToken> = None;
    let mut suffix_token: Option<RubyToken> = None;

    // Strip matching leading kana run (e.g. `お` in `お世話になります`).
    if run_start < run_end && runs[run_start].0 {
        let (_, s0, s1) = runs[run_start];
        let k_len = s1 - s0;
        if r_end - r_start > k_len
            && (0..k_len).all(|k| to_hiragana_char(s_chars[s0 + k]) == r_chars[r_start + k])
        {
            prefix_token = Some(RubyToken {
                text: s_chars[s0..s1].iter().collect(),
                reading: None,
                char_start: base_char_start + s0,
                char_end: base_char_start + s1,
            });
            run_start += 1;
            r_start += k_len;
        }
    }

    // Strip matching trailing kana run (e.g. `べる` in `食べる`, `になります` in `お世話になります`).
    if run_start < run_end && runs[run_end - 1].0 {
        let (_, s0, s1) = runs[run_end - 1];
        let k_len = s1 - s0;
        if r_end - r_start > k_len
            && (0..k_len)
                .all(|k| to_hiragana_char(s_chars[s0 + k]) == r_chars[r_end - k_len + k])
        {
            suffix_token = Some(RubyToken {
                text: s_chars[s0..s1].iter().collect(),
                reading: None,
                char_start: base_char_start + s0,
                char_end: base_char_start + s1,
            });
            run_end -= 1;
            r_end -= k_len;
        }
    }

    let mut out = Vec::new();
    if let Some(tok) = prefix_token {
        out.push(tok);
    }

    let core_runs = &runs[run_start..run_end];
    let core_r = &r_chars[r_start..r_end];

    if core_runs.len() == 1 {
        let (_, s0, s1) = core_runs[0];
        let reading = if core_r.is_empty() {
            None
        } else {
            Some(core_r.iter().collect())
        };
        out.push(RubyToken {
            text: s_chars[s0..s1].iter().collect(),
            reading,
            char_start: base_char_start + s0,
            char_end: base_char_start + s1,
        });
    } else if !core_runs.is_empty() {
        // Attempt intermediate kana anchor matching (e.g. `取り消` + `とりけ` -> `取(と)` + `り` + `消(け)`).
        if let Some(anchored) =
            match_intermediate_anchors(&s_chars, core_runs, core_r, base_char_start)
        {
            out.extend(anchored);
        } else {
            // Safe fallback: annotate the entire remaining core span as a single ruby token.
            let s0 = core_runs[0].1;
            let s1 = core_runs[core_runs.len() - 1].2;
            let reading = if core_r.is_empty() {
                None
            } else {
                Some(core_r.iter().collect())
            };
            out.push(RubyToken {
                text: s_chars[s0..s1].iter().collect(),
                reading,
                char_start: base_char_start + s0,
                char_end: base_char_start + s1,
            });
        }
    }

    if let Some(tok) = suffix_token {
        out.push(tok);
    }

    out
}

fn match_intermediate_anchors(
    s_chars: &[char],
    core_runs: &[(bool, usize, usize)],
    core_r: &[char],
    base_char_start: usize,
) -> Option<Vec<RubyToken>> {
    // Only run anchor matching when core starts and ends with non-kana runs and alternates cleanly.
    if core_runs.first()?.0 || core_runs.last()?.0 {
        return None;
    }

    // Precompute minimum reading characters required for runs[i..].
    let n = core_runs.len();
    let mut min_remaining = vec![0usize; n + 1];
    for i in (0..n).rev() {
        let (is_kana_run, s0, s1) = core_runs[i];
        let needed = if is_kana_run { s1 - s0 } else { 1 };
        min_remaining[i] = min_remaining[i + 1] + needed;
    }

    if core_r.len() < min_remaining[0] {
        return None;
    }

    let mut result = Vec::with_capacity(n);
    let mut r_pos = 0usize;
    let mut i = 0usize;

    while i < n {
        let (is_kana_run, s0, s1) = core_runs[i];
        if is_kana_run {
            return None;
        }

        if i + 1 == n {
            // Final kanji run consumes the rest of the reading.
            if r_pos >= core_r.len() {
                return None;
            }
            result.push(RubyToken {
                text: s_chars[s0..s1].iter().collect(),
                reading: Some(core_r[r_pos..].iter().collect()),
                char_start: base_char_start + s0,
                char_end: base_char_start + s1,
            });
            break;
        }

        // Next run must be an intermediate kana anchor.
        let (next_is_kana, k0, k1) = core_runs[i + 1];
        if !next_is_kana {
            return None;
        }
        let k_len = k1 - k0;
        let search_start = r_pos + 1;
        let max_anchor_start = core_r.len().checked_sub(min_remaining[i + 1])?;

        if search_start > max_anchor_start {
            return None;
        }

        let found_pos = (search_start..=max_anchor_start).find(|&pos| {
            (0..k_len).all(|k| to_hiragana_char(s_chars[k0 + k]) == core_r[pos + k])
        })?;

        result.push(RubyToken {
            text: s_chars[s0..s1].iter().collect(),
            reading: Some(core_r[r_pos..found_pos].iter().collect()),
            char_start: base_char_start + s0,
            char_end: base_char_start + s1,
        });
        result.push(RubyToken {
            text: s_chars[k0..k1].iter().collect(),
            reading: None,
            char_start: base_char_start + k0,
            char_end: base_char_start + k1,
        });

        r_pos = found_pos + k_len;
        i += 2;
    }

    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn furigana_engine_is_send_and_sync() {
        fn assert_send_sync<T: Send + Sync>() {}
        assert_send_sync::<FuriganaEngine>();
    }

    #[test]
    fn katakana_to_hiragana_converts_standard_and_preserves_other_chars() {
        assert_eq!(katakana_to_hiragana("タベル"), "たべる");
        assert_eq!(katakana_to_hiragana("トリケス"), "とりけす");
        assert_eq!(katakana_to_hiragana("コーヒー"), "こーひー");
        assert_eq!(katakana_to_hiragana("ヴ"), "ゔ");
        assert_eq!(katakana_to_hiragana("Hello 123 あいう"), "Hello 123 あいう");
    }

    #[test]
    fn align_okurigana_taberu() {
        let tokens = align_okurigana("食べる", "たべる", 0);
        assert_eq!(
            tokens,
            vec![
                RubyToken {
                    text: "食".into(),
                    reading: Some("た".into()),
                    char_start: 0,
                    char_end: 1,
                },
                RubyToken {
                    text: "べる".into(),
                    reading: None,
                    char_start: 1,
                    char_end: 3,
                },
            ]
        );
    }

    #[test]
    fn align_okurigana_torikesu_with_intermediate_anchor() {
        let tokens = align_okurigana("取り消す", "とりけす", 10);
        assert_eq!(
            tokens,
            vec![
                RubyToken {
                    text: "取".into(),
                    reading: Some("と".into()),
                    char_start: 10,
                    char_end: 11,
                },
                RubyToken {
                    text: "り".into(),
                    reading: None,
                    char_start: 11,
                    char_end: 12,
                },
                RubyToken {
                    text: "消".into(),
                    reading: Some("け".into()),
                    char_start: 12,
                    char_end: 13,
                },
                RubyToken {
                    text: "す".into(),
                    reading: None,
                    char_start: 13,
                    char_end: 14,
                },
            ]
        );
    }

    #[test]
    fn align_okurigana_irregular_readings_kyou_and_otona() {
        assert_eq!(
            align_okurigana("今日", "きょう", 0),
            vec![RubyToken {
                text: "今日".into(),
                reading: Some("きょう".into()),
                char_start: 0,
                char_end: 2,
            }]
        );
        assert_eq!(
            align_okurigana("大人", "おとな", 5),
            vec![RubyToken {
                text: "大人".into(),
                reading: Some("おとな".into()),
                char_start: 5,
                char_end: 7,
            }]
        );
    }

    #[test]
    fn align_okurigana_hitobito_with_iteration_mark() {
        assert_eq!(
            align_okurigana("人々", "ひとびと", 0),
            vec![RubyToken {
                text: "人々".into(),
                reading: Some("ひとびと".into()),
                char_start: 0,
                char_end: 2,
            }]
        );
    }

    #[test]
    fn align_okurigana_kana_only_and_latin() {
        assert_eq!(
            align_okurigana("コーヒー", "こーひー", 0),
            vec![RubyToken {
                text: "コーヒー".into(),
                reading: None,
                char_start: 0,
                char_end: 4,
            }]
        );
        assert_eq!(
            align_okurigana("Hello", "はろー", 3),
            vec![RubyToken {
                text: "Hello".into(),
                reading: None,
                char_start: 3,
                char_end: 8,
            }]
        );
    }

    #[test]
    fn align_okurigana_osewa_ni_narimasu() {
        let tokens = align_okurigana("お世話になります", "おせわになります", 0);
        assert_eq!(
            tokens,
            vec![
                RubyToken {
                    text: "お".into(),
                    reading: None,
                    char_start: 0,
                    char_end: 1,
                },
                RubyToken {
                    text: "世話".into(),
                    reading: Some("せわ".into()),
                    char_start: 1,
                    char_end: 3,
                },
                RubyToken {
                    text: "になります".into(),
                    reading: None,
                    char_start: 3,
                    char_end: 8,
                },
            ]
        );
    }

    #[test]
    fn align_okurigana_fallback_when_intermediate_anchor_does_not_match() {
        // `ヶ` converts to `ゖ`, which does not appear in `いっかげつ`, so it must fall back safely.
        let tokens = align_okurigana("一ヶ月", "いっかげつ", 0);
        assert_eq!(
            tokens,
            vec![RubyToken {
                text: "一ヶ月".into(),
                reading: Some("いっかげつ".into()),
                char_start: 0,
                char_end: 3,
            }]
        );
    }

    #[test]
    fn extract_reading_ipadic_csv() {
        let line = "動詞,自立,*,*,一段,基本形,食べる,タベル,タベル";
        assert_eq!(extract_reading(line, false), Some("タベル".to_string()));

        let unknown = "名詞,一般,*,*,*,*,*";
        assert_eq!(extract_reading(unknown, false), None);

        let wildcard_reading = "記号,一般,*,*,*,*,、,*,*";
        assert_eq!(extract_reading(wildcard_reading, false), None);
    }

    #[test]
    fn extract_reading_unidic_csv() {
        // Compact UniDic (col 6 = kana/lForm, col 9 = pron)
        let compact = "動詞,一般,*,*,下一段-バ行,終止形-一般,タベル,食べる,食べる,タベル";
        assert_eq!(extract_reading(compact, true), Some("タベル".to_string()));

        // Fallback to col 9 (pron) when col 6 is "*"
        let pron_fallback = "動詞,一般,*,*,下一段-バ行,連用形-一般,*,食べる,食べ,タベ";
        assert_eq!(
            extract_reading(pron_fallback, true),
            Some("タベ".to_string())
        );

        // Full 29-column UniDic CWJ 3.1.1 (col 20 = surface kana `タベ` vs col 6 lemma `タベル`)
        let full_unidic = "動詞,一般,*,*,下一段-バ行,連用形-一般,タベル,食べる,食べ,タベ,食べる,タベル,和,*,*,*,*,*,*,*,タベ,タベル,*,*,*,*,*,*,*";
        assert_eq!(
            extract_reading(full_unidic, true),
            Some("タベ".to_string())
        );

        // Punctuation with no reading
        let punct = "補助記号,句点,*,*,*,*,*,。,。,*,。,*,記号,*,*,*,*,*,*,*,*";
        assert_eq!(extract_reading(punct, true), None);
    }

    #[test]
    fn char_offset_continuity_across_sentence() {
        let sentence = "今日はコーヒーを飲んで、お世話になります。";
        let pieces: &[(&str, Option<&str>)] = &[
            ("今日", Some("きょう")),
            ("は", None),
            ("コーヒー", Some("こーひー")),
            ("を", None),
            ("飲んで", Some("のんで")),
            ("、", None),
            ("お世話になります", Some("おせわになります")),
            ("。", None),
        ];

        let mut all_tokens = Vec::new();
        let mut cursor = 0usize;
        for &(surface, reading) in pieces {
            if let Some(r) = reading {
                all_tokens.extend(align_okurigana(surface, r, cursor));
            } else {
                let len = surface.chars().count();
                all_tokens.push(RubyToken {
                    text: surface.to_string(),
                    reading: None,
                    char_start: cursor,
                    char_end: cursor + len,
                });
            }
            cursor += surface.chars().count();
        }

        let sentence_chars: Vec<char> = sentence.chars().collect();
        assert_eq!(all_tokens.first().unwrap().char_start, 0);
        assert_eq!(all_tokens.last().unwrap().char_end, sentence_chars.len());

        let mut reconstructed = String::new();
        for pair in all_tokens.windows(2) {
            assert_eq!(pair[0].char_end, pair[1].char_start);
        }
        for tok in &all_tokens {
            let expected_slice: String = sentence_chars[tok.char_start..tok.char_end]
                .iter()
                .collect();
            assert_eq!(tok.text, expected_slice);
            reconstructed.push_str(&tok.text);
        }
        assert_eq!(reconstructed, sentence);
    }

    #[test]
    fn bilingual_multiline_skips_chinese_line_and_preserves_newline_offsets() {
        let mut invoked_lines: Vec<String> = Vec::new();
        let sentence = "食べる\n吃东西";
        let tokens = annotate_multiline_with(sentence, |line, offset| {
            invoked_lines.push(line.to_string());
            align_okurigana(line, "たべる", offset)
        });

        assert_eq!(invoked_lines, vec!["食べる".to_string()]);
        assert_eq!(
            tokens,
            vec![
                RubyToken {
                    text: "食".into(),
                    reading: Some("た".into()),
                    char_start: 0,
                    char_end: 1,
                },
                RubyToken {
                    text: "べる".into(),
                    reading: None,
                    char_start: 1,
                    char_end: 3,
                },
                RubyToken {
                    text: "\n".into(),
                    reading: None,
                    char_start: 3,
                    char_end: 4,
                },
                RubyToken {
                    text: "吃东西".into(),
                    reading: None,
                    char_start: 4,
                    char_end: 7,
                },
            ]
        );

        // Also verify reversed order (Chinese line first, Japanese kana line second).
        let mut invoked_reversed: Vec<String> = Vec::new();
        let reversed = "早上好\nおはようございます";
        let reversed_tokens = annotate_multiline_with(reversed, |line, offset| {
            invoked_reversed.push(line.to_string());
            vec![RubyToken {
                text: line.to_string(),
                reading: None,
                char_start: offset,
                char_end: offset + line.chars().count(),
            }]
        });

        assert_eq!(invoked_reversed, vec!["おはようございます".to_string()]);
        assert_eq!(
            reversed_tokens,
            vec![
                RubyToken {
                    text: "早上好".into(),
                    reading: None,
                    char_start: 0,
                    char_end: 3,
                },
                RubyToken {
                    text: "\n".into(),
                    reading: None,
                    char_start: 3,
                    char_end: 4,
                },
                RubyToken {
                    text: "おはようございます".into(),
                    reading: None,
                    char_start: 4,
                    char_end: 13,
                },
            ]
        );
    }
}
