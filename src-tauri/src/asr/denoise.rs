//! Optional neural speech enhancement / denoising powered by GTCRN ONNX + pure-Rust STFT/iSTFT.
//!
//! Uses only `ort` and `rustfft` (already dependencies of CineLingo), follows all ORT Windows
//! safety guardrails (`AutoDevicePolicy::PreferCPU`, `GraphOptimizationLevel::Level1`,
//! disabled `MatMulIntegerToFloatFusion`), and processes audio per VAD speech chunk so toggling
//! denoise on/off never requires re-decoding the source video.

use crate::asr::get_ort_env;
use anyhow::{anyhow, Context, Result};
use ort::{
    session::{
        builder::{AutoDevicePolicy, GraphOptimizationLevel},
        Session,
    },
    value::TensorRef,
};
use rustfft::{num_complex::Complex, Fft, FftPlanner};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
};

struct GtcrnMetadata {
    n_fft: usize,
    hop_length: usize,
    window_length: usize,
    window_type: String,
    conv_cache_shape: Vec<usize>,
    tra_cache_shape: Vec<usize>,
    inter_cache_shape: Vec<usize>,
    input_names: Vec<String>,
    output_names: Vec<String>,
}

pub struct GtcrnDenoiser {
    model_path: PathBuf,
    session: Session,
    meta: GtcrnMetadata,
    window: Vec<f32>,
    fft_fwd: Arc<dyn Fft<f32>>,
    fft_inv: Arc<dyn Fft<f32>>,
}

struct CachedDenoiser {
    model_path: PathBuf,
    denoiser: GtcrnDenoiser,
}

static DENOISER_CACHE: OnceLock<Mutex<Option<CachedDenoiser>>> = OnceLock::new();

fn denoiser_cache() -> &'static Mutex<Option<CachedDenoiser>> {
    DENOISER_CACHE.get_or_init(|| Mutex::new(None))
}

/// Enhance a 16 kHz mono speech chunk using a cached GTCRN ONNX session.
/// On failure, returns the error so callers can log and fall back to raw audio cleanly.
pub fn enhance_speech_16k(model_path: &Path, samples_16k: &[f32]) -> Result<Vec<f32>> {
    if !model_path.exists() {
        return Err(anyhow!("降噪模型文件不存在: {}", model_path.display()));
    }
    if samples_16k.len() < 512 {
        return Ok(samples_16k.to_vec());
    }

    let mut guard = denoiser_cache()
        .lock()
        .map_err(|_| anyhow!("降噪会话锁异常"))?;

    let needs_load = guard
        .as_ref()
        .is_none_or(|c| c.model_path != model_path);
    if needs_load {
        let denoiser = GtcrnDenoiser::load(model_path)?;
        *guard = Some(CachedDenoiser {
            model_path: model_path.to_path_buf(),
            denoiser,
        });
    }

    guard
        .as_mut()
        .ok_or_else(|| anyhow!("降噪会话缓存为空"))?
        .denoiser
        .enhance(samples_16k)
}

impl GtcrnDenoiser {
    pub fn load(model_path: &Path) -> Result<Self> {
        let env = get_ort_env()?;
        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() / 2).clamp(1, 4))
            .unwrap_or(2);

        let session = Session::builder(env)
            .map_err(|e| anyhow!("{e}"))?
            .with_auto_device(AutoDevicePolicy::PreferCPU)
            .map_err(|e| anyhow!("{e}"))?
            .with_optimization_level(GraphOptimizationLevel::Level1)
            .map_err(|e| anyhow!("{e}"))?
            .with_disabled_optimizers("MatMulIntegerToFloatFusion")
            .map_err(|e| anyhow!("{e}"))?
            .with_intra_threads(threads)
            .map_err(|e| anyhow!("{e}"))?
            .with_inter_threads(1)
            .map_err(|e| anyhow!("{e}"))?
            .commit_from_file(model_path)
            .with_context(|| format!("加载 GTCRN 降噪模型失败: {}", model_path.display()))?;

        let meta = read_gtcrn_metadata(&session)?;
        let window = build_analysis_window(meta.window_length, &meta.window_type);
        let mut planner = FftPlanner::<f32>::new();
        let fft_fwd = planner.plan_fft_forward(meta.n_fft);
        let fft_inv = planner.plan_fft_inverse(meta.n_fft);

        tracing::info!(
            "Loaded GTCRN denoiser (n_fft={}, hop={}, win={}, type={}) from {}",
            meta.n_fft,
            meta.hop_length,
            meta.window_length,
            meta.window_type,
            model_path.display()
        );

        Ok(Self {
            model_path: model_path.to_path_buf(),
            session,
            meta,
            window,
            fft_fwd,
            fft_inv,
        })
    }

    pub fn enhance(&mut self, samples: &[f32]) -> Result<Vec<f32>> {
        let n_fft = self.meta.n_fft;
        let hop = self.meta.hop_length;
        let win_len = self.meta.window_length;
        let n_bins = n_fft / 2 + 1;
        let orig_len = samples.len();

        if self.meta.input_names.len() < 4 || self.meta.output_names.len() < 4 {
            return Err(anyhow!(
                "GTCRN ONNX 输入/输出数量异常: inputs={}, outputs={}",
                self.meta.input_names.len(),
                self.meta.output_names.len()
            ));
        }

        // Reflect-like / zero edge padding matching standard STFT framing
        let num_frames = if orig_len <= win_len {
            1
        } else {
            (orig_len - win_len).div_ceil(hop) + 1
        };
        let padded_len = (num_frames - 1) * hop + win_len;
        let mut out_audio = vec![0.0_f32; padded_len];
        let mut win_norm = vec![0.0_f32; padded_len];

        let mut conv_cache = vec![0.0_f32; shape_product(&self.meta.conv_cache_shape)];
        let mut tra_cache = vec![0.0_f32; shape_product(&self.meta.tra_cache_shape)];
        let mut inter_cache = vec![0.0_f32; shape_product(&self.meta.inter_cache_shape)];

        let mut fft_buf = vec![Complex::new(0.0_f32, 0.0_f32); n_fft];
        let mut frame_ri = vec![0.0_f32; n_bins * 2];
        let inv_scale = 1.0_f32 / n_fft as f32;

        let in_x = self.meta.input_names[0].clone();
        let in_conv = self.meta.input_names[1].clone();
        let in_tra = self.meta.input_names[2].clone();
        let in_inter = self.meta.input_names[3].clone();

        let out_y = self.meta.output_names[0].clone();
        let out_conv = self.meta.output_names[1].clone();
        let out_tra = self.meta.output_names[2].clone();
        let out_inter = self.meta.output_names[3].clone();

        let x_shape = [1usize, n_bins, 1, 2];

        for frame_idx in 0..num_frames {
            let start = frame_idx * hop;

            // 1. Windowed forward FFT
            fft_buf.fill(Complex::new(0.0, 0.0));
            for i in 0..win_len {
                let s_idx = start + i;
                let sample = if s_idx < orig_len {
                    let v = samples[s_idx];
                    if v.is_finite() { v } else { 0.0 }
                } else {
                    0.0
                };
                fft_buf[i].re = sample * self.window[i];
            }
            self.fft_fwd.process(&mut fft_buf);

            for i in 0..n_bins {
                frame_ri[2 * i] = fft_buf[i].re;
                frame_ri[2 * i + 1] = fft_buf[i].im;
            }

            // 2. Streaming GTCRN ONNX inference for this STFT frame
            let x_t = TensorRef::from_array_view((x_shape, frame_ri.as_slice()))
                .map_err(|e| anyhow!("{e}"))?;
            let conv_t = TensorRef::from_array_view((
                self.meta.conv_cache_shape.as_slice(),
                conv_cache.as_slice(),
            ))
            .map_err(|e| anyhow!("{e}"))?;
            let tra_t = TensorRef::from_array_view((
                self.meta.tra_cache_shape.as_slice(),
                tra_cache.as_slice(),
            ))
            .map_err(|e| anyhow!("{e}"))?;
            let inter_t = TensorRef::from_array_view((
                self.meta.inter_cache_shape.as_slice(),
                inter_cache.as_slice(),
            ))
            .map_err(|e| anyhow!("{e}"))?;

            let outputs = self
                .session
                .run(ort::inputs![
                    in_x.as_str() => x_t,
                    in_conv.as_str() => conv_t,
                    in_tra.as_str() => tra_t,
                    in_inter.as_str() => inter_t,
                ])
                .map_err(|e| anyhow!("GTCRN 推理失败: {e}"))?;

            let (_, enhanced_ri) = outputs
                .get(out_y.as_str())
                .ok_or_else(|| anyhow!("GTCRN 输出缺少 '{out_y}'"))?
                .try_extract_tensor::<f32>()
                .map_err(|e| anyhow!("{e}"))?;

            if enhanced_ri.len() >= n_bins * 2 {
                for i in 0..n_bins {
                    fft_buf[i] = Complex::new(enhanced_ri[2 * i], enhanced_ri[2 * i + 1]);
                }
                // Hermitian symmetry for real-valued inverse FFT
                for i in 1..(n_fft - n_bins + 1) {
                    fft_buf[n_fft - i] = fft_buf[i].conj();
                }
            }

            if let Some(t) = outputs.get(out_conv.as_str()) {
                let (_, data) = t.try_extract_tensor::<f32>().map_err(|e| anyhow!("{e}"))?;
                if data.len() == conv_cache.len() {
                    conv_cache.copy_from_slice(data);
                }
            }
            if let Some(t) = outputs.get(out_tra.as_str()) {
                let (_, data) = t.try_extract_tensor::<f32>().map_err(|e| anyhow!("{e}"))?;
                if data.len() == tra_cache.len() {
                    tra_cache.copy_from_slice(data);
                }
            }
            if let Some(t) = outputs.get(out_inter.as_str()) {
                let (_, data) = t.try_extract_tensor::<f32>().map_err(|e| anyhow!("{e}"))?;
                if data.len() == inter_cache.len() {
                    inter_cache.copy_from_slice(data);
                }
            }

            // 3. Inverse FFT + overlap-add synthesis with window normalization
            self.fft_inv.process(&mut fft_buf);
            for i in 0..win_len {
                let w = self.window[i];
                out_audio[start + i] += fft_buf[i].re * inv_scale * w;
                win_norm[start + i] += w * w;
            }
        }

        for i in 0..orig_len {
            let norm = win_norm[i];
            if norm > 1e-6 {
                out_audio[i] = (out_audio[i] / norm).clamp(-0.99, 0.99);
            }
        }
        out_audio.truncate(orig_len);
        Ok(out_audio)
    }
}

fn shape_product(shape: &[usize]) -> usize {
    shape.iter().copied().fold(1usize, |acc, d| acc.saturating_mul(d))
}

fn build_analysis_window(win_len: usize, window_type: &str) -> Vec<f32> {
    if win_len == 0 {
        return Vec::new();
    }
    let use_sqrt = window_type.eq_ignore_ascii_case("hann_sqrt");
    let denom = win_len as f32;
    (0..win_len)
        .map(|i| {
            // Periodic Hann window matching kaldi-native-fbank / PyTorch STFT
            let h = 0.5 * (1.0 - (2.0 * std::f32::consts::PI * i as f32 / denom).cos());
            if use_sqrt { h.max(0.0).sqrt() } else { h }
        })
        .collect()
}

fn read_gtcrn_metadata(session: &Session) -> Result<GtcrnMetadata> {
    let md = session
        .metadata()
        .map_err(|e| anyhow!("读取 GTCRN 模型元数据失败: {e}"))?;

    let parse_usize = |key: &str, default: usize| -> usize {
        md.custom(key)
            .and_then(|v| v.trim().parse::<usize>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(default)
    };
    let parse_shape = |key: &str| -> Result<Vec<usize>> {
        let raw = md
            .custom(key)
            .ok_or_else(|| anyhow!("GTCRN 模型缺少元数据键: {key}"))?;
        let dims: Vec<usize> = raw
            .split(|c: char| matches!(c, ',' | ' ' | '[' | ']'))
            .filter(|s| !s.is_empty())
            .map(|s| s.parse::<usize>())
            .collect::<std::result::Result<_, _>>()
            .map_err(|_| anyhow!("解析 GTCRN 形状元数据失败 ({key}={raw})"))?;
        if dims.is_empty() {
            return Err(anyhow!("GTCRN 形状元数据为空: {key}"));
        }
        Ok(dims)
    };

    let n_fft = parse_usize("n_fft", 512);
    let hop_length = parse_usize("hop_length", 256);
    let window_length = parse_usize("window_length", n_fft);
    let window_type = md
        .custom("window_type")
        .unwrap_or_else(|| "hann_sqrt".to_string());

    let conv_cache_shape = parse_shape("conv_cache_shape")?;
    let tra_cache_shape = parse_shape("tra_cache_shape")?;
    let inter_cache_shape = parse_shape("inter_cache_shape")?;

    let input_names = session.inputs().iter().map(|i| i.name().to_string()).collect();
    let output_names = session.outputs().iter().map(|o| o.name().to_string()).collect();

    Ok(GtcrnMetadata {
        n_fft,
        hop_length,
        window_length,
        window_type,
        conv_cache_shape,
        tra_cache_shape,
        inter_cache_shape,
        input_names,
        output_names,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hann_sqrt_window_ola_unity() {
        let n_fft = 512;
        let hop = 256;
        let win = build_analysis_window(n_fft, "hann_sqrt");
        assert_eq!(win.len(), n_fft);
        // Periodic sqrt-Hann squared sums to 1.0 at 50% overlap
        for i in 0..hop {
            let sum = win[i] * win[i] + win[i + hop] * win[i + hop];
            assert!((sum - 1.0).abs() < 1e-4, "OLA unity violated at {i}: {sum}");
        }
    }

    #[test]
    fn test_shape_product() {
        assert_eq!(shape_product(&[2, 1, 16, 33, 2]), 2112);
        assert_eq!(shape_product(&[2, 3, 1, 16]), 96);
    }
}
