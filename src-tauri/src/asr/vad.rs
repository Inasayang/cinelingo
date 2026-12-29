use crate::asr::get_ort_env;
use anyhow::{anyhow, Result};
use ort::{
    session::{
        builder::{AutoDevicePolicy, GraphOptimizationLevel},
        Session,
    },
    value::Tensor,
};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

const SAMPLE_RATE: usize = 16_000;
const WINDOW_SIZE: usize = 512; // 32ms at 16kHz
const CONTEXT_SIZE_V5: usize = 64;

#[derive(Debug, Clone)]
pub struct SpeechSegment {
    pub start_sample: usize,
    pub end_sample: usize,
}

impl SpeechSegment {
    pub fn start_sec(&self) -> f64 {
        self.start_sample as f64 / SAMPLE_RATE as f64
    }

    pub fn end_sec(&self) -> f64 {
        self.end_sample as f64 / SAMPLE_RATE as f64
    }
}

#[derive(Debug, Clone)]
pub struct VadConfig {
    pub threshold: f32,
    pub min_speech_ms: usize,
    pub min_silence_ms: usize,
    pub speech_pad_ms: usize,
    pub max_segment_sec: f64,
}

impl Default for VadConfig {
    fn default() -> Self {
        Self {
            threshold: 0.45,
            min_speech_ms: 250,
            min_silence_ms: 420,
            speech_pad_ms: 180,
            max_segment_sec: 22.0,
        }
    }
}

/// Detect speech segments using Silero VAD ONNX (auto-detects v5 `state` or v4 `h`/`c`),
/// falling back to energy-based VAD if the ONNX file is unavailable.
pub fn detect_speech_segments(
    samples_16k: &[f32],
    silero_model_path: Option<&Path>,
    config: &VadConfig,
    cancel: &Arc<AtomicBool>,
) -> Result<Vec<SpeechSegment>> {
    if cancel.load(Ordering::Relaxed) {
        return Err(anyhow!("识别已取消"));
    }
    if samples_16k.is_empty() {
        return Ok(Vec::new());
    }

    let raw_probs = match silero_model_path.filter(|p| p.exists()) {
        Some(model_path) => match run_silero_probs(samples_16k, model_path, cancel) {
            Ok(probs) => probs,
            Err(err) => {
                if cancel.load(Ordering::Relaxed) {
                    return Err(anyhow!("识别已取消"));
                }
                tracing::warn!("Silero VAD failed ({err}), falling back to energy VAD");
                run_energy_probs(samples_16k)
            }
        },
        None => run_energy_probs(samples_16k),
    };

    if cancel.load(Ordering::Relaxed) {
        return Err(anyhow!("识别已取消"));
    }

    let segments = probs_to_segments(&raw_probs, samples_16k, config);
    if segments.is_empty() {
        return Ok(split_fixed_chunks(samples_16k.len(), config.max_segment_sec));
    }

    Ok(segments)
}

fn run_silero_probs(
    samples_16k: &[f32],
    model_path: &Path,
    cancel: &Arc<AtomicBool>,
) -> Result<Vec<f32>> {
    if cancel.load(Ordering::Relaxed) {
        return Err(anyhow!("识别已取消"));
    }

    let env = get_ort_env()?;
    let mut session = Session::builder(env)
        .map_err(|e| anyhow!("{e}"))?
        .with_auto_device(AutoDevicePolicy::PreferCPU)
        .map_err(|e| anyhow!("{e}"))?
        .with_optimization_level(GraphOptimizationLevel::Level1)
        .map_err(|e| anyhow!("{e}"))?
        .with_disabled_optimizers("MatMulIntegerToFloatFusion")
        .map_err(|e| anyhow!("{e}"))?
        .with_intra_threads(2)
        .map_err(|e| anyhow!("{e}"))?
        .with_inter_threads(1)
        .map_err(|e| anyhow!("{e}"))?
        .commit_from_file(model_path)
        .map_err(|e| anyhow!("加载 Silero VAD 模型失败: {e}"))?;

    let is_v5 = session.inputs().iter().any(|inp| inp.name() == "state");
    let num_windows = samples_16k.len() / WINDOW_SIZE;
    let mut probs = Vec::with_capacity(num_windows + 1);

    if is_v5 {
        let mut state_data = vec![0.0_f32; 2 * 1 * 128];
        let mut context = vec![0.0_f32; CONTEXT_SIZE_V5];

        for chunk in samples_16k.chunks(WINDOW_SIZE) {
            if cancel.load(Ordering::Relaxed) {
                return Err(anyhow!("识别已取消"));
            }

            let mut input_vec = Vec::with_capacity(CONTEXT_SIZE_V5 + WINDOW_SIZE);
            input_vec.extend_from_slice(&context);
            input_vec.extend_from_slice(chunk);
            if chunk.len() < WINDOW_SIZE {
                input_vec.resize(CONTEXT_SIZE_V5 + WINDOW_SIZE, 0.0);
            }
            context.copy_from_slice(&input_vec[WINDOW_SIZE..WINDOW_SIZE + CONTEXT_SIZE_V5]);

            let input_t = Tensor::from_array(([1usize, CONTEXT_SIZE_V5 + WINDOW_SIZE], input_vec))
                .map_err(|e| anyhow!("{e}"))?;
            let state_t = Tensor::from_array(([2usize, 1, 128], state_data.clone()))
                .map_err(|e| anyhow!("{e}"))?;
            let sr_t = Tensor::from_array(([1usize], vec![SAMPLE_RATE as i64]))
                .map_err(|e| anyhow!("{e}"))?;

            let outputs = session
                .run(ort::inputs![
                    "input" => input_t,
                    "state" => state_t,
                    "sr" => sr_t,
                ])
                .map_err(|e| anyhow!("{e}"))?;

            let (_, prob_slice) = outputs
                .get("output")
                .ok_or_else(|| anyhow!("Silero VAD v5 输出缺少 'output' 张量"))?
                .try_extract_tensor::<f32>()
                .map_err(|e| anyhow!("{e}"))?;
            probs.push(prob_slice.first().copied().unwrap_or(0.0));

            let (_, next_state) = outputs
                .get("stateN")
                .ok_or_else(|| anyhow!("Silero VAD v5 输出缺少 'stateN' 张量"))?
                .try_extract_tensor::<f32>()
                .map_err(|e| anyhow!("{e}"))?;
            state_data.clear();
            state_data.extend_from_slice(next_state);
        }
    } else {
        // Silero VAD v4 (input, sr, h, c -> output, hn, cn)
        let mut h_data = vec![0.0_f32; 2 * 1 * 64];
        let mut c_data = vec![0.0_f32; 2 * 1 * 64];

        for chunk in samples_16k.chunks(WINDOW_SIZE) {
            if cancel.load(Ordering::Relaxed) {
                return Err(anyhow!("识别已取消"));
            }

            let mut input_vec = chunk.to_vec();
            if input_vec.len() < WINDOW_SIZE {
                input_vec.resize(WINDOW_SIZE, 0.0);
            }
            let input_t = Tensor::from_array(([1usize, WINDOW_SIZE], input_vec))
                .map_err(|e| anyhow!("{e}"))?;
            let sr_t = Tensor::from_array(([1usize], vec![SAMPLE_RATE as i64]))
                .map_err(|e| anyhow!("{e}"))?;
            let h_t = Tensor::from_array(([2usize, 1, 64], h_data.clone()))
                .map_err(|e| anyhow!("{e}"))?;
            let c_t = Tensor::from_array(([2usize, 1, 64], c_data.clone()))
                .map_err(|e| anyhow!("{e}"))?;

            let outputs = session
                .run(ort::inputs![
                    "input" => input_t,
                    "sr" => sr_t,
                    "h" => h_t,
                    "c" => c_t,
                ])
                .map_err(|e| anyhow!("{e}"))?;

            let (_, prob_slice) = outputs
                .get("output")
                .ok_or_else(|| anyhow!("Silero VAD v4 输出缺少 'output' 张量"))?
                .try_extract_tensor::<f32>()
                .map_err(|e| anyhow!("{e}"))?;
            probs.push(prob_slice.first().copied().unwrap_or(0.0));

            let (_, hn_slice) = outputs
                .get("hn")
                .ok_or_else(|| anyhow!("Silero VAD v4 输出缺少 'hn' 张量"))?
                .try_extract_tensor::<f32>()
                .map_err(|e| anyhow!("{e}"))?;
            h_data.clear();
            h_data.extend_from_slice(hn_slice);

            let (_, cn_slice) = outputs
                .get("cn")
                .ok_or_else(|| anyhow!("Silero VAD v4 输出缺少 'cn' 张量"))?
                .try_extract_tensor::<f32>()
                .map_err(|e| anyhow!("{e}"))?;
            c_data.clear();
            c_data.extend_from_slice(cn_slice);
        }
    }

    Ok(probs)
}

fn run_energy_probs(samples_16k: &[f32]) -> Vec<f32> {
    let mut rms_list: Vec<f32> = samples_16k
        .chunks(WINDOW_SIZE)
        .map(|chunk| {
            let sum_sq: f32 = chunk.iter().map(|s| s * s).sum();
            (sum_sq / chunk.len().max(1) as f32).sqrt()
        })
        .collect();

    if rms_list.is_empty() {
        return rms_list;
    }

    let mut sorted = rms_list.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let noise_floor = sorted[sorted.len() / 5].max(0.003);
    let speech_ref = (noise_floor * 3.5).max(0.015);

    for rms in &mut rms_list {
        let ratio = (*rms - noise_floor) / (speech_ref - noise_floor).max(1e-5);
        *rms = ratio.clamp(0.0, 1.0);
    }
    rms_list
}

pub fn probs_to_segments(
    probs: &[f32],
    samples_16k: &[f32],
    config: &VadConfig,
) -> Vec<SpeechSegment> {
    let total_samples = samples_16k.len();
    let min_speech_samples = config.min_speech_ms * SAMPLE_RATE / 1000;
    let min_silence_samples = config.min_silence_ms * SAMPLE_RATE / 1000;
    let pad_samples = config.speech_pad_ms * SAMPLE_RATE / 1000;
    let neg_threshold = (config.threshold - 0.15).max(0.1);

    let mut triggered = false;
    let mut current_start = 0usize;
    let mut temp_end: Option<usize> = None;
    let mut raw_segments: Vec<SpeechSegment> = Vec::new();

    for (i, &prob) in probs.iter().enumerate() {
        let sample_idx = i * WINDOW_SIZE;

        if prob >= config.threshold && temp_end.is_some() {
            temp_end = None;
        }

        if prob >= config.threshold && !triggered {
            triggered = true;
            current_start = sample_idx;
            continue;
        }

        if prob < neg_threshold && triggered {
            let silence_start = *temp_end.get_or_insert(sample_idx);
            if sample_idx.saturating_sub(silence_start) >= min_silence_samples {
                if silence_start.saturating_sub(current_start) >= min_speech_samples {
                    raw_segments.push(SpeechSegment {
                        start_sample: current_start,
                        end_sample: silence_start,
                    });
                }
                triggered = false;
                temp_end = None;
            }
        }
    }

    if triggered {
        let end_idx = temp_end.unwrap_or(total_samples).min(total_samples);
        if end_idx.saturating_sub(current_start) >= min_speech_samples {
            raw_segments.push(SpeechSegment {
                start_sample: current_start,
                end_sample: end_idx,
            });
        }
    }

    let mut padded: Vec<SpeechSegment> = Vec::with_capacity(raw_segments.len());
    for seg in raw_segments {
        let start = seg.start_sample.saturating_sub(pad_samples);
        let end = (seg.end_sample + pad_samples).min(total_samples);
        if let Some(prev) = padded.last_mut() {
            if start <= prev.end_sample {
                let midpoint = (prev.end_sample + start) / 2;
                prev.end_sample = midpoint;
                padded.push(SpeechSegment {
                    start_sample: midpoint,
                    end_sample: end,
                });
                continue;
            }
        }
        padded.push(SpeechSegment {
            start_sample: start,
            end_sample: end,
        });
    }

    let max_samples = (config.max_segment_sec * SAMPLE_RATE as f64) as usize;
    let mut final_segments = Vec::with_capacity(padded.len());
    for seg in padded {
        split_long_segment(seg, samples_16k, max_samples, &mut final_segments);
    }

    final_segments
}

fn split_long_segment(
    seg: SpeechSegment,
    samples_16k: &[f32],
    max_samples: usize,
    out: &mut Vec<SpeechSegment>,
) {
    let mut cur_start = seg.start_sample;
    let end = seg.end_sample;

    while end.saturating_sub(cur_start) > max_samples {
        let search_start = cur_start + (max_samples * 6) / 10;
        let search_end = (cur_start + max_samples).min(end);
        let frame_len = 800usize;

        let mut best_pos = search_end;
        let mut best_energy = f32::MAX;

        let mut pos = search_start;
        while pos + frame_len <= search_end {
            let energy: f32 = samples_16k[pos..pos + frame_len]
                .iter()
                .map(|s| s * s)
                .sum();
            if energy < best_energy {
                best_energy = energy;
                best_pos = pos + frame_len / 2;
            }
            pos += frame_len / 2;
        }

        if best_pos <= cur_start + SAMPLE_RATE {
            best_pos = search_end;
        }

        out.push(SpeechSegment {
            start_sample: cur_start,
            end_sample: best_pos,
        });
        cur_start = best_pos;
    }

    if end > cur_start {
        out.push(SpeechSegment {
            start_sample: cur_start,
            end_sample: end,
        });
    }
}

fn split_fixed_chunks(total_samples: usize, max_segment_sec: f64) -> Vec<SpeechSegment> {
    let chunk_samples = (max_segment_sec * SAMPLE_RATE as f64) as usize;
    let mut out = Vec::new();
    let mut start = 0;
    while start < total_samples {
        let end = (start + chunk_samples).min(total_samples);
        out.push(SpeechSegment {
            start_sample: start,
            end_sample: end,
        });
        start = end;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_probs_to_segments_splits_and_pads() {
        let total = 16_000 * 10;
        let samples = vec![0.1_f32; total];
        let num_windows = total / WINDOW_SIZE;
        let mut probs = vec![0.0_f32; num_windows];

        for p in &mut probs[31..94] {
            *p = 0.9;
        }
        for p in &mut probs[187..250] {
            *p = 0.9;
        }

        let segments = probs_to_segments(&probs, &samples, &VadConfig::default());
        assert_eq!(segments.len(), 2);
        assert!(segments[0].start_sec() < 1.1 && segments[0].end_sec() > 2.9);
        assert!(segments[1].start_sec() < 6.1 && segments[1].end_sec() > 7.9);
    }

    #[test]
    fn test_long_segment_splitting() {
        let total = 16_000 * 50;
        let mut samples = vec![0.2_f32; total];
        for s in &mut samples[16_000 * 18..16_000 * 18 + 1600] {
            *s = 0.001;
        }
        let seg = SpeechSegment {
            start_sample: 0,
            end_sample: total,
        };
        let mut out = Vec::new();
        split_long_segment(seg, &samples, 16_000 * 22, &mut out);
        assert!(out.len() >= 3);
        assert!((out[0].end_sec() - 18.0).abs() < 0.2);
    }

    #[test]
    fn test_detect_speech_segments_respects_cancel() {
        let cancel = Arc::new(AtomicBool::new(true));
        let samples = vec![0.1_f32; 16_000];
        let res = detect_speech_segments(&samples, None, &VadConfig::default(), &cancel);
        assert!(res.is_err());
    }
}
