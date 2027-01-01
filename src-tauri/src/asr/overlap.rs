//! Boundary deduplication and merging for overlapping ASR chunks.
//!
//! When `vad::split_long_segment` splits a continuous utterance with an overlap window,
//! adjacent chunks can produce duplicate words or short phrases at the seam.
//! This module removes those boundary duplicates using both timestamp overlap and
//! normalized suffix-prefix text matching (supporting space-delimited languages like
//! English as well as CJK character sequences).

use super::{TranscribeSegmentResult, WordTimestamp};

/// Tolerance in seconds when determining whether two consecutive segments overlap in time.
const TIME_OVERLAP_TOLERANCE_SEC: f64 = 0.25;

/// Trim duplicate leading text/words from `next` when it overlaps `prev` in time.
/// Returns `Some(cleaned_next)` to keep, or `None` if `next` is wholly redundant.
pub fn trim_overlap_against_prev(
    prev: &TranscribeSegmentResult,
    mut next: TranscribeSegmentResult,
) -> Option<TranscribeSegmentResult> {
    if next.start >= prev.end + TIME_OVERLAP_TOLERANCE_SEC {
        return Some(next);
    }

    let prev_text = prev.text.trim();
    let next_text = next.text.trim();
    if prev_text.is_empty() || next_text.is_empty() {
        return Some(next);
    }

    // 1. Exact/normalized containment inside previous segment within overlap window
    let prev_norm = normalize_text(prev_text);
    let next_norm = normalize_text(next_text);
    if !next_norm.is_empty()
        && next.end <= prev.end + 0.35
        && (prev_norm == next_norm || prev_norm.ends_with(&next_norm))
    {
        return None;
    }

    // 2. Try space-delimited word suffix-prefix overlap first (EN, FR, ES, etc.)
    if let Some((trimmed_text, dropped_words)) = trim_word_overlap(prev_text, next_text) {
        if trimmed_text.is_empty() {
            return None;
        }
        next.text = trimmed_text;
        trim_leading_word_timestamps(&mut next.words, dropped_words, prev.end);
        advance_start_timestamp(&mut next, prev.end);
        return Some(next);
    }

    // 3. Fallback to CJK / character-level suffix-prefix overlap
    if let Some((trimmed_text, dropped_chars)) = trim_char_overlap(prev_text, next_text) {
        if trimmed_text.is_empty() {
            return None;
        }
        next.text = trimmed_text;
        trim_leading_word_timestamps_by_chars(&mut next.words, dropped_chars, prev.end);
        advance_start_timestamp(&mut next, prev.end);
        return Some(next);
    }

    // 4. Even without exact text match, gently prevent backward timestamp overlap on seam
    if next.start < prev.end && next.end > prev.end {
        next.start = prev.end;
    }

    Some(next)
}

fn normalize_text(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn is_cjk_char(c: char) -> bool {
    ('\u{4E00}'..='\u{9FFF}').contains(&c)
        || ('\u{3040}'..='\u{30FF}').contains(&c)
        || ('\u{AC00}'..='\u{D7AF}').contains(&c)
}

fn trim_leading_punct_and_ws(s: &str) -> &str {
    s.trim_start_matches(|c: char| {
        c.is_whitespace()
            || matches!(
                c,
                ',' | '.'
                    | ';'
                    | ':'
                    | '!'
                    | '?'
                    | '，'
                    | '。'
                    | '、'
                    | '；'
                    | '：'
                    | '！'
                    | '？'
                    | '-'
                    | '—'
            )
    })
}

/// Finds the longest suffix of `prev`'s words matching a prefix of `next`'s words.
fn trim_word_overlap(prev: &str, next: &str) -> Option<(String, usize)> {
    let prev_words: Vec<&str> = prev.split_whitespace().collect();
    let next_words: Vec<&str> = next.split_whitespace().collect();
    if prev_words.len() < 2 || next_words.len() < 2 {
        return None;
    }

    // If text is mostly CJK with no real spaces, let char-level matcher handle it
    if next_words.iter().any(|w| w.chars().any(is_cjk_char)) {
        return None;
    }

    let prev_norm: Vec<String> = prev_words.iter().map(|w| normalize_text(w)).collect();
    let next_norm: Vec<String> = next_words.iter().map(|w| normalize_text(w)).collect();
    let max_k = prev_norm.len().min(next_norm.len()).min(16);

    for k in (1..=max_k).rev() {
        let p_slice = &prev_norm[prev_norm.len() - k..];
        let n_slice = &next_norm[..k];
        if p_slice.iter().any(|s| s.is_empty()) || n_slice.iter().any(|s| s.is_empty()) {
            continue;
        }
        if p_slice == n_slice {
            // Single-word overlaps can be coincidental ("the", "and"); require ≥ 4 chars for k=1
            if k == 1 && n_slice[0].chars().count() < 4 {
                return None;
            }
            let remaining = next_words[k..].join(" ");
            return Some((trim_leading_punct_and_ws(&remaining).to_string(), k));
        }
    }

    None
}

/// Finds the longest normalized char suffix of `prev` matching a prefix of `next` (for CJK).
fn trim_char_overlap(prev: &str, next: &str) -> Option<(String, usize)> {
    let prev_norm: Vec<char> = prev
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect();

    // Map each normalized char in `next` back to its byte-end offset in `next`
    let mut next_norm: Vec<char> = Vec::new();
    let mut next_end_bytes: Vec<usize> = Vec::new();
    for (byte_idx, ch) in next.char_indices() {
        if ch.is_alphanumeric() {
            let end = byte_idx + ch.len_utf8();
            for lc in ch.to_lowercase() {
                next_norm.push(lc);
                next_end_bytes.push(end);
            }
        }
    }

    let max_k = prev_norm.len().min(next_norm.len()).min(32);
    let min_k = if next_norm.iter().any(|&c| is_cjk_char(c)) {
        2
    } else {
        5
    };

    for k in (min_k..=max_k).rev() {
        if prev_norm[prev_norm.len() - k..] == next_norm[..k] {
            let cut_byte = next_end_bytes[k - 1];
            let remaining = trim_leading_punct_and_ws(&next[cut_byte..]);
            return Some((remaining.to_string(), k));
        }
    }

    None
}

fn trim_leading_word_timestamps(
    words: &mut Vec<WordTimestamp>,
    dropped_words: usize,
    prev_end: f64,
) {
    if words.is_empty() {
        return;
    }
    if dropped_words > 0 && dropped_words <= words.len() {
        words.drain(..dropped_words);
    }
    while let Some(first) = words.first() {
        let mid = (first.start + first.end) * 0.5;
        if mid < prev_end - 0.15 {
            words.remove(0);
        } else {
            break;
        }
    }
}

fn trim_leading_word_timestamps_by_chars(
    words: &mut Vec<WordTimestamp>,
    dropped_norm_chars: usize,
    prev_end: f64,
) {
    if words.is_empty() {
        return;
    }
    let mut seen = 0usize;
    let mut drop_count = 0usize;
    for w in words.iter() {
        let n = normalize_text(&w.word).chars().count();
        if seen + n <= dropped_norm_chars {
            seen += n;
            drop_count += 1;
        } else {
            break;
        }
    }
    if drop_count > 0 && drop_count <= words.len() {
        words.drain(..drop_count);
    }
    while let Some(first) = words.first() {
        let mid = (first.start + first.end) * 0.5;
        if mid < prev_end - 0.15 {
            words.remove(0);
        } else {
            break;
        }
    }
}

fn advance_start_timestamp(seg: &mut TranscribeSegmentResult, prev_end: f64) {
    if let Some(first_word) = seg.words.first() {
        seg.start = first_word.start.max(seg.start);
    } else if seg.start < prev_end && seg.end > prev_end {
        seg.start = prev_end;
    }
    if seg.end < seg.start {
        seg.end = seg.start + 0.1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(start: f64, end: f64, text: &str) -> TranscribeSegmentResult {
        TranscribeSegmentResult {
            start,
            end,
            text: text.to_string(),
            language: None,
            emotion: None,
            event: None,
            words: Vec::new(),
        }
    }

    #[test]
    fn test_english_word_overlap_trimmed() {
        let prev = seg(10.0, 21.0, "we need to understand the fundamental architecture");
        let next = seg(20.3, 25.0, "fundamental architecture of this distributed system");
        let out = trim_overlap_against_prev(&prev, next).unwrap();
        assert_eq!(out.text, "of this distributed system");
        assert!(out.start >= 21.0);
    }

    #[test]
    fn test_cjk_char_overlap_trimmed() {
        let prev = seg(10.0, 21.0, "我们需要理解底层的分布式");
        let next = seg(20.3, 25.0, "底层的分布式系统架构设计");
        let out = trim_overlap_against_prev(&prev, next).unwrap();
        assert_eq!(out.text, "系统架构设计");
        assert!(out.start >= 21.0);
    }

    #[test]
    fn test_fully_redundant_overlap_segment_dropped() {
        let prev = seg(10.0, 21.0, "we need to understand the fundamental architecture");
        let next = seg(20.4, 21.1, "fundamental architecture");
        assert!(trim_overlap_against_prev(&prev, next).is_none());
    }

    #[test]
    fn test_non_overlapping_segments_untouched() {
        let prev = seg(1.0, 3.0, "thank you very much");
        let next = seg(5.0, 7.0, "thank you very much");
        let out = trim_overlap_against_prev(&prev, next).unwrap();
        assert_eq!(out.text, "thank you very much");
        assert!((out.start - 5.0).abs() < 1e-6);
    }
}
