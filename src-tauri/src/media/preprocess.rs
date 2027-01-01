//! Streaming speech audio preprocessor (high-pass filter + RMS AGC/loudness norm + soft limiter).
//!
//! Designed to run directly on 16 kHz mono `f32` PCM blocks during decode so both Silero VAD
//! and the saved PCM16 WAV cache receive cleaner, more evenly leveled speech with zero extra
//! allocations and minimal CPU overhead.

use crate::media::decoder::TARGET_SAMPLE_RATE;

/// Configuration for the speech audio preprocessor.
#[derive(Debug, Clone)]
pub struct PreprocessConfig {
    /// Sample rate in Hz (16_000 for CineLingo's ASR pipeline).
    pub sample_rate: f32,
    /// Second-order Butterworth high-pass cutoff frequency in Hz.
    /// 80 Hz removes DC offset, AC hum, wind rumble, and plosive thumps without cutting speech.
    pub highpass_cutoff_hz: f32,
    /// Target RMS level for active speech (~0.10 ≈ -20 dBFS).
    pub target_rms: f32,
    /// Minimum RMS considered active speech; below this threshold AGC does not boost noise.
    pub noise_gate_rms: f32,
    /// Minimum linear gain applied by AGC (0.25 ≈ -12 dB).
    pub min_gain: f32,
    /// Maximum linear gain applied by AGC (10.0 ≈ +20 dB).
    pub max_gain: f32,
    /// Envelope detector averaging window in milliseconds.
    pub env_window_ms: f32,
    /// Attack time constant in milliseconds (used when reducing gain on loud peaks).
    pub attack_ms: f32,
    /// Release time constant in milliseconds (used when lifting quiet speech).
    pub release_ms: f32,
    /// Linear threshold above which soft limiting engages.
    pub limiter_knee: f32,
    /// Hard asymptotic ceiling for the soft limiter (must stay < 1.0 for PCM16 safety).
    pub limiter_ceiling: f32,
}

impl Default for PreprocessConfig {
    fn default() -> Self {
        Self {
            sample_rate: TARGET_SAMPLE_RATE as f32,
            highpass_cutoff_hz: 80.0,
            target_rms: 0.10,
            noise_gate_rms: 0.002,
            min_gain: 0.25,
            max_gain: 10.0,
            env_window_ms: 50.0,
            attack_ms: 25.0,
            release_ms: 350.0,
            limiter_knee: 0.85,
            limiter_ceiling: 0.98,
        }
    }
}

/// Stateful 2nd-order Butterworth high-pass biquad filter (Direct Form II Transposed).
#[derive(Debug, Clone)]
struct BiquadHighPass {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl BiquadHighPass {
    fn new(sample_rate: f32, cutoff_hz: f32) -> Self {
        let nyquist = sample_rate * 0.5;
        let fc = cutoff_hz.clamp(1.0, (nyquist - 1.0).max(1.0));
        let w0 = 2.0 * std::f32::consts::PI * fc / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let q = std::f32::consts::FRAC_1_SQRT_2; // Butterworth Q ≈ 0.7071
        let alpha = sin_w0 / (2.0 * q);
        let a0 = 1.0 + alpha;

        Self {
            b0: ((1.0 + cos_w0) * 0.5) / a0,
            b1: -(1.0 + cos_w0) / a0,
            b2: ((1.0 + cos_w0) * 0.5) / a0,
            a1: (-2.0 * cos_w0) / a0,
            a2: (1.0 - alpha) / a0,
            z1: 0.0,
            z2: 0.0,
        }
    }

    #[inline]
    fn process(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

/// Stateful streaming audio preprocessor combining:
/// 1. Non-finite sample sanitization
/// 2. 2nd-order Butterworth high-pass filter (default 80 Hz)
/// 3. Noise-gated RMS AGC / loudness normalization with smooth attack & release
/// 4. Soft-knee peak limiter preventing PCM16 clipping
#[derive(Debug, Clone)]
pub struct AudioPreprocessor {
    config: PreprocessConfig,
    hpf: BiquadHighPass,
    env_sq: f32,
    env_alpha: f32,
    attack_alpha: f32,
    release_alpha: f32,
    current_gain: f32,
    gate_sq: f32,
}

impl AudioPreprocessor {
    pub fn new(config: PreprocessConfig) -> Self {
        let sr = config.sample_rate.max(1.0);
        let time_coeff = |ms: f32| -> f32 {
            let samples = (ms.max(0.1) * 0.001 * sr).max(1.0);
            (-1.0 / samples).exp()
        };

        let hpf = BiquadHighPass::new(sr, config.highpass_cutoff_hz);
        let env_alpha = time_coeff(config.env_window_ms);
        let attack_alpha = time_coeff(config.attack_ms);
        let release_alpha = time_coeff(config.release_ms);
        let gate_sq = config.noise_gate_rms * config.noise_gate_rms;

        Self {
            config,
            hpf,
            env_sq: 0.0,
            env_alpha,
            attack_alpha,
            release_alpha,
            current_gain: 1.0,
            gate_sq,
        }
    }

    pub fn new_16k_default() -> Self {
        Self::new(PreprocessConfig::default())
    }

    /// Process a chunk of mono `f32` samples in place.
    /// Calling this sequentially on consecutive chunks yields identical output to calling it once
    /// on the full concatenated buffer.
    pub fn process_in_place(&mut self, samples: &mut [f32]) {
        let target_rms = self.config.target_rms;
        let min_gain = self.config.min_gain;
        let max_gain = self.config.max_gain;
        let env_alpha = self.env_alpha;
        let one_minus_env = 1.0 - env_alpha;
        let attack_alpha = self.attack_alpha;
        let release_alpha = self.release_alpha;
        let gate_sq = self.gate_sq;
        let knee = self.config.limiter_knee;
        let ceiling = self.config.limiter_ceiling;

        for sample in samples.iter_mut() {
            let clean = if sample.is_finite() { *sample } else { 0.0 };
            let hp = self.hpf.process(clean);

            // Track short-term signal power
            self.env_sq = env_alpha * self.env_sq + one_minus_env * (hp * hp);

            let desired_gain = if self.env_sq > gate_sq {
                let rms = self.env_sq.sqrt();
                (target_rms / rms).clamp(min_gain, max_gain)
            } else {
                // During silence / room noise, drift smoothly back toward unity gain
                // instead of pumping background hiss up.
                1.0
            };

            let coeff = if desired_gain < self.current_gain {
                attack_alpha
            } else {
                release_alpha
            };
            self.current_gain = coeff * self.current_gain + (1.0 - coeff) * desired_gain;

            *sample = soft_limit(hp * self.current_gain, knee, ceiling);
        }
    }
}

/// Linear below `knee`, smoothly compressed with `tanh` into `[knee, ceiling)` above `knee`.
#[inline]
fn soft_limit(x: f32, knee: f32, ceiling: f32) -> f32 {
    let abs_x = x.abs();
    if abs_x <= knee {
        return x;
    }
    let headroom = (ceiling - knee).max(1e-5);
    let compressed = knee + headroom * ((abs_x - knee) / headroom).tanh();
    compressed.copysign(x)
}

/// Convenience helper for one-shot preprocessing of a 16 kHz mono buffer in place.
#[allow(dead_code)]
pub fn preprocess_16k_mono_in_place(samples: &mut [f32]) {
    let mut processor = AudioPreprocessor::new_16k_default();
    processor.process_in_place(samples);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rms(xs: &[f32]) -> f32 {
        if xs.is_empty() {
            return 0.0;
        }
        (xs.iter().map(|x| x * x).sum::<f32>() / xs.len() as f32).sqrt()
    }

    #[test]
    fn test_highpass_removes_dc_and_low_rumble() {
        let sr = 16_000.0_f32;
        let n = 16_000; // 1.0s
        let mut dc_plus_rumble: Vec<f32> = (0..n)
            .map(|i| {
                let t = i as f32 / sr;
                0.25 + 0.05 * (2.0 * std::f32::consts::PI * 20.0 * t).sin()
            })
            .collect();

        let mut speech_band: Vec<f32> = (0..n)
            .map(|i| {
                let t = i as f32 / sr;
                0.10 * (2.0 * std::f32::consts::PI * 500.0 * t).sin()
            })
            .collect();

        let mut p1 = AudioPreprocessor::new_16k_default();
        p1.process_in_place(&mut dc_plus_rumble);
        let mut p2 = AudioPreprocessor::new_16k_default();
        p2.process_in_place(&mut speech_band);

        // After settling (last 0.5s), DC + 20Hz rumble should be heavily attenuated.
        let low_mean: f32 =
            dc_plus_rumble[n / 2..].iter().sum::<f32>() / (n / 2) as f32;
        let low_rms = rms(&dc_plus_rumble[n / 2..]);
        let speech_rms = rms(&speech_band[n / 2..]);

        assert!(low_mean.abs() < 0.002, "DC not removed: mean={low_mean}");
        assert!(low_rms < 0.02, "20Hz rumble not attenuated: rms={low_rms}");
        assert!(
            (speech_rms - 0.10).abs() < 0.02,
            "500Hz speech band should stay near target RMS 0.10, got {speech_rms}"
        );
    }

    #[test]
    fn test_agc_boosts_quiet_speech_and_tames_loud_speech() {
        let sr = 16_000.0_f32;
        let n = 32_000; // 2.0s so AGC settles cleanly

        let mut quiet: Vec<f32> = (0..n)
            .map(|i| 0.015 * (2.0 * std::f32::consts::PI * 440.0 * i as f32 / sr).sin())
            .collect();
        let mut loud: Vec<f32> = (0..n)
            .map(|i| 0.85 * (2.0 * std::f32::consts::PI * 440.0 * i as f32 / sr).sin())
            .collect();

        preprocess_16k_mono_in_place(&mut quiet);
        preprocess_16k_mono_in_place(&mut loud);

        let quiet_rms = rms(&quiet[n / 2..]);
        let loud_rms = rms(&loud[n / 2..]);

        assert!(
            quiet_rms > 0.075 && quiet_rms < 0.125,
            "quiet speech should be lifted near 0.10 RMS, got {quiet_rms}"
        );
        assert!(
            loud_rms > 0.075 && loud_rms < 0.20,
            "loud speech should be attenuated toward 0.10 RMS, got {loud_rms}"
        );
    }

    #[test]
    fn test_noise_gate_does_not_amplify_silence() {
        let n = 16_000;
        let mut silence: Vec<f32> = (0..n)
            .map(|i| 0.0005 * (i as f32 * 0.73).sin()) // ~-66 dBFS hiss
            .collect();
        let orig_rms = rms(&silence);
        preprocess_16k_mono_in_place(&mut silence);
        let out_rms = rms(&silence[n / 2..]);
        assert!(
            out_rms <= orig_rms * 1.15,
            "silence/noise should not be pumped: orig={orig_rms}, out={out_rms}"
        );
    }

    #[test]
    fn test_soft_limiter_and_non_finite_sanitization() {
        let mut buf = vec![f32::NAN, f32::INFINITY, f32::NEG_INFINITY, 5.0, -5.0, 0.2];
        preprocess_16k_mono_in_place(&mut buf);
        for (i, &v) in buf.iter().enumerate() {
            assert!(v.is_finite(), "sample {i} is not finite: {v}");
            assert!(v.abs() <= 0.9801, "sample {i} exceeded ceiling: {v}");
        }
    }

    #[test]
    fn test_streaming_matches_batch_processing() {
        let sr = 16_000.0_f32;
        let n = 20_000;
        let input: Vec<f32> = (0..n)
            .map(|i| {
                let t = i as f32 / sr;
                let amp = if i < 8_000 { 0.02 } else { 0.5 };
                amp * (2.0 * std::f32::consts::PI * 320.0 * t).sin() + 0.05
            })
            .collect();

        let mut batch = input.clone();
        preprocess_16k_mono_in_place(&mut batch);

        let mut streamed = input;
        let mut p = AudioPreprocessor::new_16k_default();
        for chunk in streamed.chunks_mut(1_777) {
            p.process_in_place(chunk);
        }

        for (i, (&b, &s)) in batch.iter().zip(streamed.iter()).enumerate() {
            assert!(
                (b - s).abs() < 1e-6,
                "mismatch at sample {i}: batch={b}, streamed={s}"
            );
        }
    }
}
