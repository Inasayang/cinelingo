//! Lightweight pure-Rust punctuation restoration, truecasing, and conservative ITN.
//!
//! Runs uniformly after hallucination filtering and overlap boundary deduplication so
//! every ASR engine (especially non-SenseVoice engines on casual speech) produces clean,
//! readable transcripts with zero extra model downloads or latency.

use super::TranscribeSegmentResult;

/// Normalize spacing, punctuation, casing, and simple spoken-format tokens in a segment.
pub fn postprocess_segment(mut seg: TranscribeSegmentResult) -> TranscribeSegmentResult {
    let trimmed = seg.text.trim();
    if trimmed.is_empty() {
        return seg;
    }

    let lang = seg.language.as_deref().unwrap_or("");
    let cleaned = postprocess_text(trimmed, lang);
    if !cleaned.is_empty() {
        seg.text = cleaned;
    }
    seg
}

/// Apply conservative punctuation, spacing, truecasing, and ITN rules to a single utterance.
pub fn postprocess_text(input: &str, language_hint: &str) -> String {
    let mut s = collapse_whitespace_and_punct_spacing(input);
    if s.is_empty() {
        return s;
    }

    let cjk = is_cjk_dominant(&s, language_hint);
    if !cjk {
        s = apply_simple_itn_latin(&s);
        s = apply_latin_truecasing(&s);
    }

    s = ensure_terminal_punctuation(&s, cjk);
    s
}

fn is_cjk_char(c: char) -> bool {
    ('\u{4E00}'..='\u{9FFF}').contains(&c)
        || ('\u{3040}'..='\u{30FF}').contains(&c)
        || ('\u{AC00}'..='\u{D7AF}').contains(&c)
}

fn is_cjk_dominant(text: &str, language_hint: &str) -> bool {
    let hint = language_hint.to_ascii_lowercase();
    if matches!(hint.as_str(), "zh" | "ja" | "ko" | "yue") {
        return true;
    }
    let mut cjk_count = 0usize;
    let mut latin_count = 0usize;
    for c in text.chars() {
        if is_cjk_char(c) {
            cjk_count += 1;
        } else if c.is_ascii_alphabetic() {
            latin_count += 1;
        }
    }
    cjk_count > 0 && cjk_count >= latin_count
}

fn is_space_trim_punct(c: char) -> bool {
    matches!(
        c,
        ',' | '.' | '!' | '?' | ';' | ':' | '，' | '。' | '！' | '？' | '、' | '；' | '：'
    )
}

fn collapse_whitespace_and_punct_spacing(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_space = false;
    let mut prev_char: Option<char> = None;

    for ch in input.chars() {
        if ch.is_whitespace() {
            prev_space = !out.is_empty();
            continue;
        }

        // Remove stray spaces before punctuation
        if is_space_trim_punct(ch) {
            prev_space = false;
            // Deduplicate identical consecutive commas/periods (preserve ASCII "..." ellipsis)
            if matches!(ch, ',' | '，' | '。' | '、' | ';' | '；' | ':' | '：')
                && prev_char == Some(ch)
            {
                continue;
            }
            out.push(ch);
            prev_char = Some(ch);
            continue;
        }

        if prev_space && !prev_char.is_some_and(is_cjk_char) && !is_cjk_char(ch) {
            out.push(' ');
        } else if prev_space && (prev_char.is_some_and(|c| matches!(c, ',' | '.' | '!' | '?' | ';' | ':'))) {
            out.push(' ');
        }
        prev_space = false;
        out.push(ch);
        prev_char = Some(ch);
    }

    out.trim().to_string()
}

/// Conservative inverse text normalization for unambiguous Latin/English spoken tokens.
fn apply_simple_itn_latin(text: &str) -> String {
    let tokens: Vec<&str> = text.split_whitespace().collect();
    if tokens.is_empty() {
        return text.to_string();
    }

    let mut out: Vec<String> = Vec::with_capacity(tokens.len());
    let mut i = 0usize;
    while i < tokens.len() {
        let tok = tokens[i];
        if i + 1 < tokens.len() {
            let next_raw = tokens[i + 1];
            let (next_core, next_tail) = split_trailing_punct(next_raw);
            let next_lower = next_core.to_ascii_lowercase();

            // "<digits> percent" -> "<digits>%"
            if next_lower == "percent" && is_numeric_token(tok) {
                out.push(format!("{tok}%{next_tail}"));
                i += 2;
                continue;
            }

            // "<digits> a.m." / "<digits> p.m." -> "<digits> AM" / "<digits> PM"
            if (next_lower == "a.m" || next_lower == "a.m.") && is_time_hour_token(tok) {
                out.push(format!("{tok} AM{next_tail}"));
                i += 2;
                continue;
            }
            if (next_lower == "p.m" || next_lower == "p.m.") && is_time_hour_token(tok) {
                out.push(format!("{tok} PM{next_tail}"));
                i += 2;
                continue;
            }
        }
        out.push(tok.to_string());
        i += 1;
    }

    out.join(" ")
}

fn split_trailing_punct(tok: &str) -> (&str, &str) {
    let idx = tok
        .char_indices()
        .rev()
        .take_while(|(_, c)| matches!(c, ',' | '.' | '!' | '?' | ';' | ':'))
        .last()
        .map(|(i, _)| i)
        .unwrap_or(tok.len());
    (&tok[..idx], &tok[idx..])
}

fn is_numeric_token(tok: &str) -> bool {
    !tok.is_empty()
        && tok
            .chars()
            .all(|c| c.is_ascii_digit() || c == '.' || c == ',')
        && tok.chars().any(|c| c.is_ascii_digit())
}

fn is_time_hour_token(tok: &str) -> bool {
    let hour_part = tok.split(':').next().unwrap_or(tok);
    if let Ok(h) = hour_part.parse::<u32>() {
        (1..=12).contains(&h)
    } else {
        false
    }
}

/// Capitalize sentence starts, standalone pronoun "I" (+ contractions), and obvious proper nouns.
fn apply_latin_truecasing(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut cap_next = true;

    for (idx, word) in text.split(' ').enumerate() {
        if idx > 0 {
            out.push(' ');
        }
        if word.is_empty() {
            continue;
        }

        let (lead, rest) = split_leading_non_alpha(word);
        let (core, trail) = split_trailing_punct(rest);

        let fixed_core = if let Some(canon) = canonical_english_token(core) {
            canon.to_string()
        } else if cap_next {
            capitalize_first_ascii(core)
        } else {
            core.to_string()
        };

        out.push_str(lead);
        out.push_str(&fixed_core);
        out.push_str(trail);

        cap_next = trail.chars().any(|c| matches!(c, '.' | '!' | '?'))
            && !is_common_abbreviation(core);
    }

    out
}

fn split_leading_non_alpha(s: &str) -> (&str, &str) {
    let idx = s
        .char_indices()
        .find(|(_, c)| c.is_ascii_alphanumeric())
        .map(|(i, _)| i)
        .unwrap_or(s.len());
    (&s[..idx], &s[idx..])
}

fn capitalize_first_ascii(s: &str) -> String {
    let mut chars = s.chars();
    let Some(first) = chars.next() else {
        return String::new();
    };
    if first.is_ascii_lowercase() {
        let mut res = String::with_capacity(s.len());
        res.push(first.to_ascii_uppercase());
        res.push_str(chars.as_str());
        res
    } else {
        s.to_string()
    }
}

fn canonical_english_token(core: &str) -> Option<&'static str> {
    match core {
        "i" => Some("I"),
        "i'm" => Some("I'm"),
        "i'll" => Some("I'll"),
        "i've" => Some("I've"),
        "i'd" => Some("I'd"),
        "english" => Some("English"),
        "japanese" => Some("Japanese"),
        "chinese" => Some("Chinese"),
        "monday" => Some("Monday"),
        "tuesday" => Some("Tuesday"),
        "wednesday" => Some("Wednesday"),
        "thursday" => Some("Thursday"),
        "friday" => Some("Friday"),
        "saturday" => Some("Saturday"),
        "sunday" => Some("Sunday"),
        "january" => Some("January"),
        "february" => Some("February"),
        "april" => Some("April"),
        "june" => Some("June"),
        "july" => Some("July"),
        "august" => Some("August"),
        "september" => Some("September"),
        "october" => Some("October"),
        "november" => Some("November"),
        "december" => Some("December"),
        _ => None,
    }
}

fn is_common_abbreviation(core: &str) -> bool {
    matches!(
        core.to_ascii_lowercase().as_str(),
        "mr" | "mrs" | "ms" | "dr" | "prof" | "sr" | "jr" | "vs" | "etc" | "e.g" | "i.e"
    )
}

fn ensure_terminal_punctuation(text: &str, cjk: bool) -> String {
    let Some(last) = text.chars().last() else {
        return String::new();
    };
    if matches!(
        last,
        '.' | '!' | '?' | '。' | '！' | '？' | '…' | '"' | '\'' | '”' | '’' | '」' | '』' | ')' | '）'
    ) {
        return text.to_string();
    }

    if cjk {
        if text.chars().count() >= 6 {
            format!("{text}。")
        } else {
            text.to_string()
        }
    } else {
        let word_count = text.split_whitespace().count();
        if word_count >= 4 {
            format!("{text}.")
        } else {
            text.to_string()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_latin_truecasing_and_terminal_punct() {
        assert_eq!(
            postprocess_text("i think i'm learning english on monday", "en"),
            "I think I'm learning English on Monday."
        );
        assert_eq!(
            postprocess_text("hello world .  how are you", "en"),
            "Hello world. How are you."
        );
    }

    #[test]
    fn test_simple_itn_percent_and_ampm() {
        assert_eq!(
            postprocess_text("about 50 percent of people wake up at 7 a.m.", "en"),
            "About 50% of people wake up at 7 AM."
        );
    }

    #[test]
    fn test_cjk_spacing_and_terminal_punct() {
        assert_eq!(
            postprocess_text("今天 天气 真的 很不错", "zh"),
            "今天天气真的很不错。"
        );
        // Short fragments stay untouched
        assert_eq!(postprocess_text("好的", "zh"), "好的");
        // Existing punctuation preserved without double-adding
        assert_eq!(
            postprocess_text("今天天气真好！！", "zh"),
            "今天天气真好！！"
        );
    }

    #[test]
    fn test_preserves_ellipsis_and_deduplicates_commas() {
        assert_eq!(
            postprocess_text("wait... what , , really", "en"),
            "Wait... What, really"
        );
    }
}
