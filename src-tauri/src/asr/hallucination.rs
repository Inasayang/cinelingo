//! Unified ASR hallucination filter and repetition-loop detector.
//!
//! Runs on every engine's emitted segments inside `asr/mod.rs` with low false-positive rules:
//! - Always drops pure blank/silence/music-note placeholder tokens and subtitle-community watermarks.
//! - Drops classic outro hallucinations ("Thanks for watching", "感谢观看", "ご視聴ありがとう")
//!   only when the corresponding audio chunk is near-silent, so real spoken outros are preserved.
//! - Drops any text emitted on virtually dead-silent audio chunks (`rms < 0.0025`).
//! - Detects and drops/collapses intra-segment character, word, and n-gram repetition loops.
//! - Suppresses cross-segment consecutive identical loops (3rd+ identical segment in a row).

use super::TranscribeSegmentResult;

/// Audio RMS below this threshold (~-52 dBFS) contains no usable speech.
const DEAD_SILENCE_RMS: f32 = 0.0025;
/// Audio RMS below this threshold (~-32 dBFS) is treated as quiet enough to filter outro hallucinations.
const QUIET_HALLUCINATION_RMS: f32 = 0.025;
/// Maximum consecutive identical normalized segments allowed before dropping.
const MAX_CONSECUTIVE_DUPLICATES: usize = 2;

const ALWAYS_DROP_EXACT: &[&str] = &[
    "[blank_audio]",
    "(blank audio)",
    "[silence]",
    "(silence)",
    "[music]",
    "(music)",
    "[applause]",
    "(applause)",
    "[laughter]",
    "(laughter)",
    "[noise]",
    "(noise)",
    "[sound]",
    "(sound)",
    "...",
    "…",
];

const ALWAYS_DROP_WATERMARK_SUBSTRINGS: &[&str] = &[
    "subtitles by the amara.org community",
    "amara.org",
    "captioned by",
];

const QUIET_ONLY_HALLUCINATION_PHRASES: &[&str] = &[
    // English
    "thanks for watching",
    "thank you for watching",
    "thank you for listening",
    "thanks for listening",
    "please subscribe",
    "like and subscribe",
    "don't forget to subscribe",
    "see you in the next video",
    "see you next time",
    "you",
    "bye",
    "bye-bye",
    // Chinese
    "感谢观看",
    "谢谢观看",
    "感谢收看",
    "谢谢收看",
    "感谢您的观看",
    "请不吝点赞订阅转发打赏支持明镜与点点栏目",
    "明镜与点点",
    "订阅点赞",
    "字幕由",
    "字幕制作",
    "中文字幕",
    // Japanese
    "ご視聴ありがとうございました",
    "ご視聴ありがとうございます",
    "チャンネル登録よろしくお願いします",
    "最後までご視聴いただきありがとうございました",
    "字幕",
];

/// Compute RMS energy of a slice of PCM `f32` samples.
pub fn compute_rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum_sq: f32 = samples
        .iter()
        .map(|&s| if s.is_finite() { s * s } else { 0.0 })
        .sum();
    (sum_sq / samples.len() as f32).sqrt()
}

/// Stateful filter tracking recent segments to suppress cross-segment repetition loops.
#[derive(Debug, Default)]
pub struct HallucinationFilter {
    last_normalized: String,
    consecutive_count: usize,
}

impl HallucinationFilter {
    pub fn new() -> Self {
        Self::default()
    }

    /// Filter a single ASR segment given the RMS of its source audio chunk.
    /// Returns `Some(cleaned_segment)` to keep, or `None` to drop.
    pub fn filter_segment(
        &mut self,
        mut seg: TranscribeSegmentResult,
        chunk_rms: f32,
    ) -> Option<TranscribeSegmentResult> {
        let trimmed = seg.text.trim();
        if trimmed.is_empty() {
            return None;
        }

        // 1. Dead-silence gate
        if chunk_rms < DEAD_SILENCE_RMS {
            return None;
        }

        // 2. Pure placeholder / punctuation / music symbols
        if is_blank_or_symbol_only(trimmed) {
            return None;
        }

        let lower = trimmed.to_ascii_lowercase();
        if ALWAYS_DROP_EXACT.iter().any(|&p| lower == p) {
            return None;
        }
        if ALWAYS_DROP_WATERMARK_SUBSTRINGS
            .iter()
            .any(|&sub| lower.contains(sub))
        {
            return None;
        }

        // 3. Classic outro hallucinations (only on quiet/low-energy chunks)
        let norm = normalize_for_match(trimmed);
        if chunk_rms < QUIET_HALLUCINATION_RMS && is_quiet_hallucination(&norm) {
            return None;
        }

        // 4. Intra-segment repetition loop detection & collapsing
        let collapsed = collapse_repetition_loops(trimmed);
        let collapsed_trimmed = collapsed.trim();
        if collapsed_trimmed.is_empty() || is_blank_or_symbol_only(collapsed_trimmed) {
            return None;
        }

        // If massive runaway repetition was detected and collapsed, update text
        if collapsed_trimmed != trimmed {
            seg.text = collapsed_trimmed.to_string();
        } else {
            seg.text = trimmed.to_string();
        }

        // 5. Cross-segment consecutive duplicate suppression
        let final_norm = normalize_for_match(&seg.text);
        if final_norm.chars().count() >= 4 {
            if final_norm == self.last_normalized {
                self.consecutive_count += 1;
                if self.consecutive_count > MAX_CONSECUTIVE_DUPLICATES {
                    return None;
                }
            } else {
                self.last_normalized = final_norm;
                self.consecutive_count = 1;
            }
        } else {
            self.last_normalized.clear();
            self.consecutive_count = 0;
        }

        Some(seg)
    }
}

fn is_blank_or_symbol_only(text: &str) -> bool {
    !text.chars().any(|c| c.is_alphanumeric())
}

fn normalize_for_match(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_whitespace() && !is_strip_punct(*c))
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn is_strip_punct(c: char) -> bool {
    c.is_ascii_punctuation()
        || matches!(
            c,
            '，' | '。'
                | '！'
                | '？'
                | '、'
                | '；'
                | '：'
                | '“'
                | '”'
                | '‘'
                | '’'
                | '「'
                | '」'
                | '『'
                | '』'
                | '（'
                | '）'
                | '…'
                | '♪'
                | '♫'
        )
}

fn is_quiet_hallucination(normalized: &str) -> bool {
    if normalized.is_empty() {
        return true;
    }
    QUIET_ONLY_HALLUCINATION_PHRASES.iter().any(|&phrase| {
        let p = normalize_for_match(phrase);
        normalized == p || (p.chars().count() >= 4 && normalized.contains(&p))
    })
}

/// Collapse severe consecutive repetitions inside a single segment:
/// - Single character repeated ≥ 6 times -> keep 2 (e.g., "啊啊啊啊啊啊啊啊" -> "啊啊")
/// - Space-delimited word n-gram (1..=6 words) repeated ≥ 4 times (or 3 times for n >= 2) -> keep 1
/// - Raw char n-gram (2..=24 chars) repeated ≥ 4 times consecutively -> keep 1
pub fn collapse_repetition_loops(text: &str) -> String {
    let s = collapse_char_runs(text, 6, 2);
    let s = collapse_word_ngram_loops(&s);
    collapse_char_ngram_loops(&s)
}

fn collapse_char_runs(text: &str, min_run: usize, keep: usize) -> String {
    let mut out = String::with_capacity(text.len());
    let mut prev: Option<char> = None;
    let mut run = 0usize;

    for c in text.chars() {
        if Some(c) == prev {
            run += 1;
            if run <= keep || c.is_ascii_digit() {
                out.push(c);
            }
        } else {
            prev = Some(c);
            run = 1;
            out.push(c);
        }
    }

    // Only apply truncation when the segment actually hit `min_run` somewhere;
    // otherwise return original untouched to avoid changing normal words like "ooooo".
    if has_char_run_at_least(text, min_run) {
        out
    } else {
        text.to_string()
    }
}

fn has_char_run_at_least(text: &str, min_run: usize) -> bool {
    let mut prev: Option<char> = None;
    let mut run = 0usize;
    for c in text.chars() {
        if !c.is_ascii_digit() && Some(c) == prev {
            run += 1;
            if run >= min_run {
                return true;
            }
        } else {
            prev = Some(c);
            run = 1;
        }
    }
    false
}

fn collapse_word_ngram_loops(text: &str) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.len() < 5 {
        return text.to_string();
    }

    let mut result: Vec<&str> = Vec::with_capacity(words.len());
    let mut i = 0usize;
    let mut changed = false;

    while i < words.len() {
        let mut matched_ngram = None;
        for n in 1..=6usize {
            let min_reps = if n == 1 { 5 } else { 3 };
            if i + n * min_reps > words.len() {
                continue;
            }
            let pat = &words[i..i + n];
            let mut reps = 1usize;
            while i + (reps + 1) * n <= words.len() {
                let candidate = &words[i + reps * n..i + (reps + 1) * n];
                let eq = pat
                    .iter()
                    .zip(candidate.iter())
                    .all(|(a, b)| normalize_for_match(a) == normalize_for_match(b));
                if eq {
                    reps += 1;
                } else {
                    break;
                }
            }
            if reps >= min_reps {
                matched_ngram = Some((n, reps));
                break;
            }
        }

        if let Some((n, reps)) = matched_ngram {
            result.extend_from_slice(&words[i..i + n]);
            i += n * reps;
            changed = true;
        } else {
            result.push(words[i]);
            i += 1;
        }
    }

    if changed {
        result.join(" ")
    } else {
        text.to_string()
    }
}

fn collapse_char_ngram_loops(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() < 8 {
        return text.to_string();
    }

    let mut out = String::with_capacity(text.len());
    let mut i = 0usize;
    let mut changed = false;

    while i < chars.len() {
        let mut matched = None;
        for n in 2..=24usize {
            let min_reps = 4usize;
            if i + n * min_reps > chars.len() {
                continue;
            }
            let pat = &chars[i..i + n];
            let mut reps = 1usize;
            while i + (reps + 1) * n <= chars.len() && &chars[i + reps * n..i + (reps + 1) * n] == pat
            {
                reps += 1;
            }
            if reps >= min_reps {
                matched = Some((n, reps));
                break;
            }
        }

        if let Some((n, reps)) = matched {
            out.extend(&chars[i..i + n]);
            i += n * reps;
            changed = true;
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }

    if changed {
        out
    } else {
        text.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_seg(text: &str) -> TranscribeSegmentResult {
        TranscribeSegmentResult {
            start: 0.0,
            end: 2.0,
            text: text.to_string(),
            language: Some("zh".to_string()),
            emotion: None,
            event: None,
            words: Vec::new(),
        }
    }

    #[test]
    fn test_drops_dead_silence_and_placeholders() {
        let mut filter = HallucinationFilter::new();
        assert!(filter.filter_segment(make_seg("你好世界"), 0.001).is_none());
        assert!(filter
            .filter_segment(make_seg("[BLANK_AUDIO]"), 0.15)
            .is_none());
        assert!(filter.filter_segment(make_seg("♪ ♫ ♪"), 0.15).is_none());
        assert!(filter
            .filter_segment(make_seg("Subtitles by the Amara.org community"), 0.15)
            .is_none());
    }

    #[test]
    fn test_quiet_outro_filtered_but_loud_kept() {
        let mut filter = HallucinationFilter::new();
        assert!(filter
            .filter_segment(make_seg("感谢观看！"), 0.01)
            .is_none());
        assert!(filter
            .filter_segment(make_seg("Thanks for watching!"), 0.01)
            .is_none());

        // Real spoken outro at normal loudness should be kept
        let kept = filter.filter_segment(make_seg("Thanks for watching!"), 0.12);
        assert!(kept.is_some());
    }

    #[test]
    fn test_collapses_intra_segment_loops() {
        assert_eq!(collapse_repetition_loops("啊啊啊啊啊啊啊啊"), "啊啊");
        assert_eq!(
            collapse_repetition_loops("thank you thank you thank you thank you"),
            "thank you"
        );
        assert_eq!(collapse_repetition_loops("哈哈哈哈哈哈哈哈"), "哈哈");
        assert_eq!(
            collapse_repetition_loops("今天天气今天天气今天天气今天天气"),
            "今天天气"
        );
        // Normal English sentence untouched
        assert_eq!(
            collapse_repetition_loops("Hello world, this is a normal test."),
            "Hello world, this is a normal test."
        );
    }

    #[test]
    fn test_suppresses_cross_segment_duplicates() {
        let mut filter = HallucinationFilter::new();
        assert!(filter
            .filter_segment(make_seg("我们开始吧"), 0.10)
            .is_some());
        assert!(filter
            .filter_segment(make_seg("我们开始吧。"), 0.10)
            .is_some());
        // 3rd consecutive identical normalized segment is dropped
        assert!(filter
            .filter_segment(make_seg("我们开始吧！"), 0.10)
            .is_none());
        // New content resets counter
        assert!(filter
            .filter_segment(make_seg("下一句内容"), 0.10)
            .is_some());
    }
}
