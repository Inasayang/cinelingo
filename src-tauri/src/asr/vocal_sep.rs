//! Optional MDX-Net / UVR vocal separation powered by ONNX Runtime + pure-Rust STFT/iSTFT.
//!
//! Zero new Cargo dependencies: reuses `ort`, `rustfft`, and `rubato`.
//! Follows all Windows ORT safety guardrails (`GraphOptimizationLevel::Level1`,
//! disabled `MatMulIntegerToFloatFusion`, DirectML `memory_pattern=false` &
//! `parallel_execution=false` with transparent CPU fallback).

use crate::{asr::get_ort_env, media::decoder::TARGET_SAMPLE_RATE};
use anyhow::{anyhow, Context, Result};
use ort::{
    session::{
        builder::{AutoDevicePolicy, GraphOptimizationLevel},
        Session,
    },
    value::{Outlet, TensorRef, ValueType},
};
use rubato::{FftFixedInOut, Resampler};
use rustfft::{num_complex::Complex, Fft, FftPlanner};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
};

const MDX_SAMPLE_RATE: u32 = 44_100;
const MDX_HOP_LENGTH: usize = 1_024;

struct MdxMetadata {
    dim_f: usize,
    dim_t: usize,
    n_fft: usize,
    input_name: String,
    output_name: String,
}

pub struct MdxNetSeparator {
    model_path: PathBuf,
    session: Session,
    meta: MdxMetadata,
    window: Vec<f32>,
    fft_fwd: Arc<dyn Fft<f32>>,
    fft_inv: Arc<dyn Fft<f32>>,
    using_gpu: bool,
}

struct CachedSeparator {
    model_path: PathBuf,
    use_gpu: bool,
    separator: MdxNetSeparator,
}

static SEPARATOR_CACHE: OnceLock<Mutex<Option<CachedSeparator>>> = OnceLock::new();

fn separator_cache() -> &'static Mutex<Option<CachedSeparator>> {
    SEPARATOR_CACHE.get_or_init(|| Mutex::new(None))
}

/// Separate vocals from a 16 kHz mono speech chunk using a cached MDX-Net ONNX session.
/// On error, callers should log and fall back to the original audio chunk.
pub fn separate_vocals_16k(
    model_path: &Path,
    samples_16k: &[f32],
    use_gpu: bool,
) -> Result<Vec<f32>> {
    if !model_path.exists() {
        return Err(anyhow!("人声分离模型文件不存在: {}", model_path.display()));
    }
    if samples_16k.len() < 1600 {
        return Ok(samples_16k.to_vec());
    }

    let mut guard = separator_cache()
        .lock()
        .map_err(|_| anyhow!("人声分离会话锁异常"))?;

    let needs_load = guard
        .as_ref()
        .is_none_or(|c| c.model_path != model_path || c.use_gpu != use_gpu);
    if needs_load {
        let separator = MdxNetSeparator::load(model_path, use_gpu)?;
        *guard = Some(CachedSeparator {
            model_path: model_path.to_path_buf(),
            use_gpu,
            separator,
        });
    }

    guard
        .as_mut()
        .ok_or_else(|| anyhow!("人声分离会话缓存为空"))?
        .separator
        .separate_mono_16k(samples_16k)
}

fn build_cpu_session(model_path: &Path, threads: usize) -> Result<Session> {
    let env = get_ort_env()?;
    Session::builder(env)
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
        .with_context(|| format!("加载 MDX-Net 人声分离模型失败: {}", model_path.display()))
}

impl MdxNetSeparator {
    pub fn load(model_path: &Path, use_gpu: bool) -> Result<Self> {
        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() / 2).clamp(2, 6))
            .unwrap_or(2);

        let mut using_gpu = false;
        let session = {
            #[cfg(feature = "directml")]
            {
                if use_gpu {
                    let env = get_ort_env()?;
                    let dml = ort::ep::DirectML::default()
                        .with_performance_preference(
                            ort::ep::directml::PerformancePreference::HighPerformance,
                        )
                        .build()
                        .error_on_failure();
                    let dml_res = Session::builder(env)
                        .map_err(|e| anyhow!("{e}"))
                        .and_then(|b| {
                            b.with_optimization_level(GraphOptimizationLevel::Level1)
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| {
                            b.with_disabled_optimizers("MatMulIntegerToFloatFusion")
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| {
                            b.with_memory_pattern(false).map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| {
                            b.with_parallel_execution(false).map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|b| b.with_intra_threads(threads).map_err(|e| anyhow!("{e}")))
                        .and_then(|b| b.with_inter_threads(1).map_err(|e| anyhow!("{e}")))
                        .and_then(|b| {
                            b.with_execution_providers([dml])
                                .map_err(|e| anyhow!("{e}"))
                        })
                        .and_then(|mut b| {
                            b.commit_from_file(model_path).map_err(|e| anyhow!("{e}"))
                        });

                    match dml_res {
                        Ok(s) => {
                            using_gpu = true;
                            s
                        }
                        Err(err) => {
                            tracing::warn!(
                                "MDX-Net DirectML GPU init failed ({err}), falling back to CPU"
                            );
                            build_cpu_session(model_path, threads)?
                        }
                    }
                } else {
                    build_cpu_session(model_path, threads)?
                }
            }
            #[cfg(not(feature = "directml"))]
            {
                let _ = use_gpu;
                build_cpu_session(model_path, threads)?
            }
        };

        let meta = inspect_mdx_metadata(&session)?;
        let window = build_periodic_hann(meta.n_fft);
        let mut planner = FftPlanner::<f32>::new();
        let fft_fwd = planner.plan_fft_forward(meta.n_fft);
        let fft_inv = planner.plan_fft_inverse(meta.n_fft);

        tracing::info!(
            "Loaded MDX-Net vocal separator (n_fft={}, dim_f={}, dim_t={}, gpu_directml={}) from {}",
            meta.n_fft,
            meta.dim_f,
            meta.dim_t,
            using_gpu,
            model_path.display()
        );

        Ok(Self {
            model_path: model_path.to_path_buf(),
            session,
            meta,
            window,
            fft_fwd,
            fft_inv,
            using_gpu,
        })
    }

    pub fn separate_mono_16k(&mut self, samples_16k: &[f32]) -> Result<Vec<f32>> {
        let orig_len = samples_16k.len();
        let mono_44k = resample_mono(samples_16k, TARGET_SAMPLE_RATE, MDX_SAMPLE_RATE)?;
        let vocals_44k = self.separate_mono_44k(&mono_44k)?;
        let mut vocals_16k = resample_mono(&vocals_44k, MDX_SAMPLE_RATE, TARGET_SAMPLE_RATE)?;
        vocals_16k.truncate(orig_len);
        if vocals_16k.len() < orig_len {
            vocals_16k.resize(orig_len, 0.0);
        }
        Ok(vocals_16k)
    }

    fn separate_mono_44k(&mut self, mono_44k: &[f32]) -> Result<Vec<f32>> {
        let orig_len = mono_44k.len();
        if orig_len == 0 {
            return Ok(Vec::new());
        }

        let dim_t = self.meta.dim_t;
        let hop = MDX_HOP_LENGTH;
        let chunk_samples = (dim_t.saturating_sub(1)) * hop;
        let step_samples = (chunk_samples * 3 / 4).max(hop);

        let mut acc = vec![0.0_f32; orig_len];
        let mut weight_acc = vec![0.0_f32; orig_len];
        let fade_window = build_triangular_fade(chunk_samples);

        let mut start = 0usize;
        while start < orig_len {
            let valid_len = (orig_len - start).min(chunk_samples);
            let mut chunk = vec![0.0_f32; chunk_samples];
            for i in 0..valid_len {
                let s = mono_44k[start + i];
                chunk[i] = if s.is_finite() { s } else { 0.0 };
            }

            let separated = self.run_mdx_chunk(&chunk)?;
            for i in 0..valid_len {
                let w = fade_window[i];
                acc[start + i] += separated[i] * w;
                weight_acc[start + i] += w;
            }

            if start + chunk_samples >= orig_len {
                break;
            }
            start += step_samples;
        }

        for i in 0..orig_len {
            if weight_acc[i] > 1e-6 {
                acc[i] = (acc[i] / weight_acc[i]).clamp(-0.99, 0.99);
            }
        }
        Ok(acc)
    }

    fn run_mdx_chunk(&mut self, mono_chunk: &[f32]) -> Result<Vec<f32>> {
        let dim_f = self.meta.dim_f;
        let dim_t = self.meta.dim_t;
        let n_fft = self.meta.n_fft;
        let hop = MDX_HOP_LENGTH;
        let pad = n_fft / 2;
        let chunk_len = mono_chunk.len();

        // Center-pad signal by n_fft/2 on both sides (matches PyTorch torch.stft center=True)
        let mut padded = vec![0.0_f32; chunk_len + 2 * pad];
        padded[pad..pad + chunk_len].copy_from_slice(mono_chunk);

        let mut spec = vec![0.0_f32; 4 * dim_f * dim_t];
        let mut fft_buf = vec![Complex::new(0.0_f32, 0.0_f32); n_fft];
        let plane = dim_f * dim_t;

        // Forward STFT (input is mono duplicated to L/R stereo channels)
        for t in 0..dim_t {
            let offset = t * hop;
            for i in 0..n_fft {
                let sample = padded.get(offset + i).copied().unwrap_or(0.0);
                fft_buf[i] = Complex::new(sample * self.window[i], 0.0);
            }
            self.fft_fwd.process(&mut fft_buf);

            for f in 0..dim_f {
                let re = fft_buf[f].re;
                let im = fft_buf[f].im;
                let idx = f * dim_t + t;
                spec[idx] = re; // L real
                spec[plane + idx] = im; // L imag
                spec[2 * plane + idx] = re; // R real
                spec[3 * plane + idx] = im; // R imag
            }
        }

        let in_shape = [1usize, 4, dim_f, dim_t];
        let input_t = TensorRef::from_array_view((in_shape, spec.as_slice()))
            .map_err(|e| anyhow!("{e}"))?;
        let in_name = self.meta.input_name.clone();
        let out_name = self.meta.output_name.clone();

        let outputs = self
            .session
            .run(ort::inputs![in_name.as_str() => input_t])
            .map_err(|e| {
                if self.using_gpu {
                    tracing::warn!("MDX-Net DirectML inference failed ({e})");
                }
                anyhow!("MDX-Net 推理失败: {e}")
            })?;

        let (_, out_spec) = outputs
            .get(out_name.as_str())
            .ok_or_else(|| anyhow!("MDX-Net 输出缺少 '{out_name}'"))?
            .try_extract_tensor::<f32>()
            .map_err(|e| anyhow!("{e}"))?;

        if out_spec.len() < 4 * plane {
            return Err(anyhow!(
                "MDX-Net 输出张量长度不足: got={}, expected={}",
                out_spec.len(),
                4 * plane
            ));
        }

        // Inverse STFT averaging L and R vocal channels back to mono
        let mut out_padded = vec![0.0_f32; padded.len()];
        let mut win_norm = vec![0.0_f32; padded.len()];
        let inv_scale = 1.0_f32 / n_fft as f32;
        let n_bins = n_fft / 2 + 1;

        for t in 0..dim_t {
            fft_buf.fill(Complex::new(0.0, 0.0));
            for f in 0..dim_f.min(n_bins) {
                let idx = f * dim_t + t;
                let re = 0.5 * (out_spec[idx] + out_spec[2 * plane + idx]);
                let im = 0.5 * (out_spec[plane + idx] + out_spec[3 * plane + idx]);
                fft_buf[f] = Complex::new(re, im);
            }
            for f in 1..(n_fft - n_bins + 1) {
                fft_buf[n_fft - f] = fft_buf[f].conj();
            }
            self.fft_inv.process(&mut fft_buf);

            let offset = t * hop;
            for i in 0..n_fft {
                if offset + i < out_padded.len() {
                    let w = self.window[i];
                    out_padded[offset + i] += fft_buf[i].re * inv_scale * w;
                    win_norm[offset + i] += w * w;
                }
            }
        }

        let mut vocals = vec![0.0_f32; chunk_len];
        for i in 0..chunk_len {
            let norm = win_norm[pad + i];
            if norm > 1e-6 {
                vocals[i] = out_padded[pad + i] / norm;
            }
        }
        Ok(vocals)
    }
}

fn inspect_mdx_metadata(session: &Session) -> Result<MdxMetadata> {
    let first_input: &Outlet = session
        .inputs()
        .first()
        .ok_or_else(|| anyhow!("MDX-Net 模型缺少输入"))?;
    let first_output: &Outlet = session
        .outputs()
        .first()
        .ok_or_else(|| anyhow!("MDX-Net 模型缺少输出"))?;

    let (dim_f, dim_t) = match first_input.dtype() {
        ValueType::Tensor { shape, .. } if shape.len() == 4 => {
            let df = if shape[2] > 0 { shape[2] as usize } else { 3072 };
            let dt = if shape[3] > 0 { shape[3] as usize } else { 256 };
            (df, dt)
        }
        _ => (3072, 256),
    };

    let n_fft = (dim_f * 2).max(1024);
    Ok(MdxMetadata {
        dim_f,
        dim_t,
        n_fft,
        input_name: first_input.name().to_string(),
        output_name: first_output.name().to_string(),
    })
}

fn build_periodic_hann(n: usize) -> Vec<f32> {
    if n == 0 {
        return Vec::new();
    }
    let denom = n as f32;
    (0..n)
        .map(|i| 0.5 * (1.0 - (2.0 * std::f32::consts::PI * i as f32 / denom).cos()))
        .collect()
}

fn build_triangular_fade(len: usize) -> Vec<f32> {
    if len <= 2 {
        return vec![1.0; len];
    }
    let half = (len as f32) * 0.5;
    (0..len)
        .map(|i| {
            let dist = ((i as f32) - half).abs();
            (1.0 - dist / half).clamp(0.05, 1.0)
        })
        .collect()
}

fn resample_mono(input: &[f32], src_rate: u32, dst_rate: u32) -> Result<Vec<f32>> {
    if src_rate == dst_rate || input.is_empty() {
        return Ok(input.to_vec());
    }

    let chunk_size = 4096usize;
    let mut resampler = FftFixedInOut::<f32>::new(src_rate as usize, dst_rate as usize, chunk_size, 1)
        .map_err(|e| anyhow!("初始化重采样器失败 ({src_rate}Hz -> {dst_rate}Hz): {e}"))?;

    let expected_len = ((input.len() as f64) * (dst_rate as f64) / (src_rate as f64)).ceil() as usize;
    let max_in = resampler.input_frames_max();
    let mut output = Vec::with_capacity(expected_len + 1024);
    let mut in_buf = vec![vec![0.0_f32; max_in]];
    let mut pos = 0usize;

    while pos < input.len() {
        let needed = resampler.input_frames_next();
        in_buf[0].resize(needed, 0.0);
        let take = (input.len() - pos).min(needed);
        in_buf[0][..take].copy_from_slice(&input[pos..pos + take]);
        if take < needed {
            in_buf[0][take..needed].fill(0.0);
        }
        let out_chunks = resampler
            .process(&in_buf, None)
            .map_err(|e| anyhow!("重采样失败: {e}"))?;
        output.extend_from_slice(&out_chunks[0]);
        pos += take;
    }

    if output.len() > expected_len {
        output.truncate(expected_len);
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resample_roundtrip_16k_44k_16k() {
        let n = 16_000;
        let sine: Vec<f32> = (0..n)
            .map(|i| 0.25 * (2.0 * std::f32::consts::PI * 440.0 * i as f32 / 16_000.0).sin())
            .collect();
        let up = resample_mono(&sine, 16_000, 44_100).unwrap();
        let back = resample_mono(&up, 44_100, 16_000).unwrap();
        assert!((back.len() as isize - n as isize).abs() <= 32);
    }

    #[test]
    fn test_periodic_hann_and_triangular_fade() {
        let win = build_periodic_hann(6144);
        assert_eq!(win.len(), 6144);
        assert!(win[0].abs() < 1e-6);
        assert!((win[3072] - 1.0).abs() < 1e-4);

        let fade = build_triangular_fade(1000);
        assert_eq!(fade.len(), 1000);
        assert!((fade[500] - 1.0).abs() < 1e-3);
        assert!(fade[0] >= 0.05 && fade[999] >= 0.05);
    }
}
