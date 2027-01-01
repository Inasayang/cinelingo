//! Acoustic energy-envelope boundary alignment and word-timestamp repair.
//!
//! Refines segment `[start, end]` boundaries against the actual 16 kHz audio energy inside each
//! VAD chunk (after optional vocal separation and denoising) so single-sentence looping feels tight
//! without clipping leading plosives or trailing consonants. Zero external models or new crates.

use super::TranscribeSegmentResult;

const SAMPLE_RATE: usize = 16_000;
const FRAME_SAMPLES: usize = 320; // 20 ms at 16 kHz
const ONSET_PAD_SEC: f64 = 0.06; // Keep 60 ms before first active frame
const RELEASE_PAD_SEC: f64 = 0.08; // Keep 80 ms after last active frame
const MAX_TRIM_SEC: f64 = 1.5; // Guard against over-trimming quiet unvoiced speech
const MIN_SEGMENT_SEC: f64 = 0.15;

/// Refine a segment's `[start, end]` boundaries against `chunk_samples` (whose time origin is
/// `chunk_offset_sec`), and clamp/order its word timestamps inside the refined interval.
pub fn refine_segment_alignment(
    mut seg: TranscribeSegmentResult,
    chunk_samples: &[f32],
    chunk_offset_sec: f64,
) -> TranscribeSegmentResult {
    if chunk_samples.len() < FRAME_SAMPLES * 4 || seg.end <= seg.start {
        repair_word_timestamps(&mut seg);
        return seg;
    }

    let chunk_dur = chunk_samples.len() as f64 / SAMPLE_RATE as f64;
    let rel_start = (seg.start - chunk_offset_sec).clamp(0.0, chunk_dur);
    let rel_end = (seg.end - chunk_offset_sec).clamp(rel_start, chunk_dur);

    let s_idx = (rel_start * SAMPLE_RATE as f64).floor() as usize;
    let e_idx = (rel_end * SAMPLE_RATE as f64).ceil() as usize;
    if e_idx.saturating_sub(s_idx) < FRAME_SAMPLES * 4 {
        repair_word_timestamps(&mut seg);
        return seg;
    }

    let slice = &chunk_samples[s_idx..e_idx.min(chunk_samples.len())];
    let frame_rms: Vec<f32> = slice
        .chunks_exact(FRAME_SAMPLES)
        .map(|frame| {
            let sum_sq: f32 = frame
                .iter()
                .map(|&x| if x.is_finite() { x * x } else { 0.0 })
                .sum();
            (sum_sq / FRAME_SAMPLES as f32).sqrt()
        })
        .collect();

    if frame_rms.len() < 4 {
        repair_word_timestamps(&mut seg);
        return seg;
    }

    let mut sorted = frame_rms.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let n = sorted.len();
    let noise_floor = sorted[n / 10].max(0.002);
    let peak_rms = sorted[(n * 9) / 10];

    // If the entire segment is uniformly quiet/flat, don't alter its boundaries
    if peak_rms < noise_floor * 1.8 {
        repair_word_timestamps(&mut seg);
        return seg;
    }

    let active_th = (noise_floor * 2.5).max(peak_rms * 0.14);

    let first_active = frame_rms.iter().position(|&r| r >= active_th);
    let last_active = frame_rms.iter().rposition(|&r| r >= active_th);

    if let (Some(first), Some(last)) = (first_active, last_active) {
        if last >= first {
            let frame_dur = FRAME_SAMPLES as f64 / SAMPLE_RATE as f64;
            let raw_new_start = seg.start + (first as f64 * frame_dur) - ONSET_PAD_SEC;
            let raw_new_end = seg.start + ((last + 1) as f64 * frame_dur) + RELEASE_PAD_SEC;

            let new_start = raw_new_start
                .clamp(seg.start, seg.start + MAX_TRIM_SEC)
                .min(seg.end - MIN_SEGMENT_SEC)
                .max(chunk_offset_sec);
            let new_end = raw_new_end
                .clamp(seg.end - MAX_TRIM_SEC, seg.end)
                .max(new_start + MIN_SEGMENT_SEC)
                .min(chunk_offset_sec + chunk_dur);

            if new_end > new_start {
                seg.start = new_start;
                seg.end = new_end;
            }
        }
    }

    repair_word_timestamps(&mut seg);
    seg
}

fn repair_word_timestamps(seg: &mut TranscribeSegmentResult) {
    if seg.words.is_empty() {
        return;
    }
    let seg_start = seg.start;
    let seg_end = seg.end.max(seg_start + 0.02);
    let mut prev_end = seg_start;

    for w in &mut seg.words {
        let mut s = if w.start.is_finite() { w.start } else { prev_end };
        let mut e = if w.end.is_finite() { w.end } else { s + 0.02 };

        s = s.clamp(seg_start, seg_end).max(prev_end.min(seg_end));
        e = e.clamp(s, seg_end);
        if e - s < 0.01 && s + 0.02 <= seg_end {
            e = s + 0.02;
        }
        w.start = s;
        w.end = e;
        prev_end = e;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::asr::WordTimestamp;

    #[test]
    fn test_trims_leading_and_trailing_silence() {
        // 3.0s chunk: 0.8s silence, 1.0s speech, 1.2s silence
        let mut audio = vec![0.0005_f32; SAMPLE_RATE * 3];
        for (i, s) in audio[SAMPLE_RATE * 8 / 10..SAMPLE_RATE * 18 / 10]
            .iter_mut()
            .enumerate()
        {
            *s = 0.22 * (2.0 * std::f32::consts::PI * 320.0 * i as f32 / SAMPLE_RATE as f32).sin();
        }

        let seg = TranscribeSegmentResult {
            start: 10.0,
            end: 13.0,
            text: "hello world test".to_string(),
            language: Some("en".to_string()),
            emotion: None,
            event: None,
            words: vec![
                WordTimestamp {
                    word: "hello".to_string(),
                    start: 9.8,
                    end: 11.2,
                },
                WordTimestamp {
                    word: "world".to_string(),
                    start: 11.1,
                    end: 11.5,
                },
                WordTimestamp {
                    word: "test".to_string(),
                    start: 11.5,
                    end: 13.5,
                },
            ],
        };

        let aligned = refine_segment_alignment(seg, &audio, 10.0);
        assert!(
            aligned.start > 10.65 && aligned.start < 10.82,
            "expected tightened start near 10.74, got {}",
            aligned.start
        );
        assert!(
            aligned.end > 11.80 && aligned.end < 12.00,
            "expected tightened end near 11.88, got {}",
            aligned.end
        );
        // Word timestamps clamped & monotonic inside refined segment bounds
        assert!(aligned.words[0].start >= aligned.start);
        assert!(aligned.words[1].start >= aligned.words[0].end);
        assert!(aligned.words[2].end <= aligned.end);
    }

    #[test]
    fn test_flat_quiet_audio_left_untouched() {
        let audio = vec![0.005_f32; SAMPLE_RATE * 2];
        let seg = TranscribeSegmentResult {
            start: 5.0,
            end: 7.0,
            text: "quiet".to_string(),
            language: None,
            emotion: None,
            event: None,
            words: Vec::new(),
        };
        let aligned = refine_segment_alignment(seg, &audio, 5.0);
        assert!((aligned.start - 5.0).abs() < 1e-6);
        assert!((aligned.end - 7.0).abs() < 1e-6);
    }
}
