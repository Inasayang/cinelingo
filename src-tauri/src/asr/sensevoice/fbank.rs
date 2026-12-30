use rustfft::{num_complex::Complex, Fft, FftPlanner};
use std::{f32::consts::PI, sync::Arc};

pub const SAMPLE_RATE: f32 = 16_000.0;
pub const NUM_MEL_BINS: usize = 80;
const FRAME_LEN: usize = 400; // 25ms at 16kHz
const FRAME_SHIFT: usize = 160; // 10ms at 16kHz
const FFT_SIZE: usize = 512;
const PREEMPH: f32 = 0.97;
const LOW_FREQ: f32 = 20.0;
const HIGH_FREQ: f32 = 8_000.0;

pub struct KaldiFbankExtractor {
    window: [f32; FRAME_LEN],
    mel_filters: Vec<Vec<(usize, f32)>>,
    fft: Arc<dyn Fft<f32>>,
    fft_scratch_len: usize,
}

impl KaldiFbankExtractor {
    pub fn new() -> Self {
        let window_vec = hamming_window(FRAME_LEN);
        let mut window = [0.0_f32; FRAME_LEN];
        window.copy_from_slice(&window_vec);
        let mel_filters = build_mel_filterbank(
            SAMPLE_RATE,
            FFT_SIZE,
            NUM_MEL_BINS,
            LOW_FREQ,
            HIGH_FREQ,
        );
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);
        let fft_scratch_len = fft.get_inplace_scratch_len();
        Self {
            window,
            mel_filters,
            fft,
            fft_scratch_len,
        }
    }

    /// Compute 80-dim Kaldi log-mel filterbank features.
    /// When `scale_to_int16` is true (matching sherpa-onnx `normalize_samples == 0`),
    /// normalized [-1.0, 1.0] samples are scaled by 32768.0 before Fbank extraction.
    pub fn compute(&self, samples: &[f32], scale_to_int16: bool) -> Vec<[f32; NUM_MEL_BINS]> {
        if samples.len() < FRAME_LEN {
            return Vec::new();
        }

        let num_frames = (samples.len() - FRAME_LEN) / FRAME_SHIFT + 1;

        let scale = if scale_to_int16 { 32768.0_f32 } else { 1.0_f32 };
        let inv_frame_len = 1.0_f32 / FRAME_LEN as f32;
        let mut frame_buf = [0.0_f32; FRAME_LEN];
        let mut fft_buf = [Complex::new(0.0_f32, 0.0_f32); FFT_SIZE];
        let mut fft_scratch = vec![Complex::new(0.0_f32, 0.0_f32); self.fft_scratch_len];
        let mut power_spec = [0.0_f32; FFT_SIZE / 2 + 1];
        let mut features = Vec::with_capacity(num_frames);

        for frame_idx in 0..num_frames {
            let offset = frame_idx * FRAME_SHIFT;
            let slice = &samples[offset..offset + FRAME_LEN];

            // Scale + DC offset removal (Kaldi remove_dc_offset = true)
            let mut mean = 0.0_f32;
            for (dst, &src) in frame_buf.iter_mut().zip(slice.iter()) {
                let v = src * scale;
                *dst = v;
                mean += v;
            }
            mean *= inv_frame_len;
            for v in &mut frame_buf {
                *v -= mean;
            }

            // Pre-emphasis (Kaldi style, backwards in-place)
            for i in (1..FRAME_LEN).rev() {
                frame_buf[i] -= PREEMPH * frame_buf[i - 1];
            }
            frame_buf[0] -= PREEMPH * frame_buf[0];

            // Apply Hamming window & zero-pad to FFT_SIZE
            for i in 0..FRAME_LEN {
                fft_buf[i] = Complex::new(frame_buf[i] * self.window[i], 0.0);
            }
            fft_buf[FRAME_LEN..].fill(Complex::new(0.0, 0.0));

            self.fft.process_with_scratch(&mut fft_buf, &mut fft_scratch);

            for (dst, c) in power_spec.iter_mut().zip(fft_buf.iter()) {
                *dst = c.re * c.re + c.im * c.im;
            }

            let mut mel_frame = [0.0_f32; NUM_MEL_BINS];
            for (bin_idx, weights) in self.mel_filters.iter().enumerate() {
                let mut energy = 0.0_f32;
                for &(fft_bin, w) in weights {
                    energy += power_spec[fft_bin] * w;
                }
                mel_frame[bin_idx] = energy.max(1.192_092_9e-7_f32).ln();
            }
            features.push(mel_frame);
        }

        features
    }
}

/// Apply FunASR / SenseVoice LFR (Low Frame Rate) stacking and optional CMVN normalization.
/// Returns `(flattened_data, num_lfr_frames, feature_dim)`.
pub fn apply_lfr_and_cmvn(
    fbank: &[[f32; NUM_MEL_BINS]],
    lfr_m: usize,
    lfr_n: usize,
    neg_mean: Option<&[f32]>,
    inv_stddev: Option<&[f32]>,
) -> (Vec<f32>, usize, usize) {
    let t = fbank.len();
    if t == 0 {
        return (Vec::new(), 0, NUM_MEL_BINS * lfr_m);
    }

    let left_pad = (lfr_m.saturating_sub(1)) / 2;
    let out_frames = t.div_ceil(lfr_n);
    let feat_dim = NUM_MEL_BINS * lfr_m;
    let mut out = Vec::with_capacity(out_frames * feat_dim);

    for i in 0..out_frames {
        let base = i * lfr_n;
        for m in 0..lfr_m {
            let padded_idx = base + m;
            let src_idx = if padded_idx < left_pad {
                0
            } else {
                (padded_idx - left_pad).min(t - 1)
            };
            out.extend_from_slice(&fbank[src_idx]);
        }
    }

    if let (Some(nm), Some(isd)) = (neg_mean, inv_stddev) {
        if nm.len() == feat_dim && isd.len() == feat_dim {
            for frame in out.chunks_exact_mut(feat_dim) {
                for j in 0..feat_dim {
                    frame[j] = (frame[j] + nm[j]) * isd[j];
                }
            }
        }
    }

    (out, out_frames, feat_dim)
}

fn hamming_window(len: usize) -> Vec<f32> {
    let denom = (len - 1) as f32;
    (0..len)
        .map(|n| 0.54 - 0.46 * (2.0 * PI * n as f32 / denom).cos())
        .collect()
}

fn hz_to_mel(hz: f32) -> f32 {
    1127.0 * (1.0 + hz / 700.0).ln()
}

fn build_mel_filterbank(
    sample_rate: f32,
    fft_size: usize,
    num_bins: usize,
    low_freq: f32,
    high_freq: f32,
) -> Vec<Vec<(usize, f32)>> {
    let num_fft_bins = fft_size / 2;
    let fft_bin_width = sample_rate / fft_size as f32;
    let mel_low = hz_to_mel(low_freq);
    let mel_high = hz_to_mel(high_freq);
    let mel_delta = (mel_high - mel_low) / (num_bins + 1) as f32;

    let mut filters = Vec::with_capacity(num_bins);
    for bin in 0..num_bins {
        let left_mel = mel_low + bin as f32 * mel_delta;
        let center_mel = mel_low + (bin + 1) as f32 * mel_delta;
        let right_mel = mel_low + (bin + 2) as f32 * mel_delta;

        let mut weights = Vec::new();
        for fft_bin in 0..=num_fft_bins {
            let freq = fft_bin as f32 * fft_bin_width;
            let mel = hz_to_mel(freq);
            if mel > left_mel && mel < right_mel {
                let w = if mel <= center_mel {
                    (mel - left_mel) / (center_mel - left_mel)
                } else {
                    (right_mel - mel) / (right_mel - center_mel)
                };
                if w > 0.0 {
                    weights.push((fft_bin, w));
                }
            }
        }
        filters.push(weights);
    }
    filters
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fbank_and_lfr_dimensions() {
        let extractor = KaldiFbankExtractor::new();
        // 1.0s of 440Hz sine wave at 16kHz
        let samples: Vec<f32> = (0..16_000)
            .map(|i| (2.0 * PI * 440.0 * i as f32 / 16_000.0).sin() * 0.4)
            .collect();
        let fbank = extractor.compute(&samples, true);
        // (16000 - 400) / 160 + 1 = 98 frames
        assert_eq!(fbank.len(), 98);
        assert!(fbank.iter().flatten().all(|v| v.is_finite()));

        let neg_mean = vec![-1.0_f32; 560];
        let inv_stddev = vec![0.5_f32; 560];
        let (lfr, frames, dim) =
            apply_lfr_and_cmvn(&fbank, 7, 6, Some(&neg_mean), Some(&inv_stddev));
        assert_eq!(dim, 560);
        assert_eq!(frames, 98usize.div_ceil(6));
        assert_eq!(lfr.len(), frames * dim);
    }
}
