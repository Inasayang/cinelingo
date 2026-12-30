use crate::asr::{get_ort_env, AsrEngine, TranscribeSegmentResult, WordTimestamp};
use anyhow::{anyhow, Result};
use ort::session::builder::GraphOptimizationLevel;
use parakeet_rs::{ExecutionConfig, ExecutionProvider, ParakeetTDT, TimestampMode, Transcriber};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

pub struct ParakeetTdtEngine {
    model_dir: PathBuf,
    model: Option<ParakeetTDT>,
    device_label: &'static str,
    using_gpu: bool,
}

impl ParakeetTdtEngine {
    pub fn load(model_dir: &Path, use_gpu: bool) -> Result<Self> {
        if !model_dir.is_dir() {
            return Err(anyhow!(
                "Parakeet TDT 模型路径必须为目录: {}",
                model_dir.display()
            ));
        }

        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() * 3 / 4).clamp(2, 8))
            .unwrap_or(4);

        #[cfg(feature = "directml")]
        if use_gpu {
            let env = get_ort_env()?.clone();
            // DirectML strictly requires disabling memory pattern & parallel execution,
            // and ORT 1.31 MatMulIntegerToFloatFusion crashes on dynamic-shape INT8 nodes
            let enc_cfg = ExecutionConfig::new()
                .with_environment(env.clone())
                .with_execution_provider(ExecutionProvider::DirectML)
                .with_intra_threads(threads)
                .with_inter_threads(1)
                .with_custom_configure(|b| {
                    Ok(b.with_optimization_level(GraphOptimizationLevel::Level1)?
                        .with_disabled_optimizers("MatMulIntegerToFloatFusion")?
                        .with_memory_pattern(false)?
                        .with_parallel_execution(false)?)
                });

            // Keep tiny per-token decoder/joint on CPU to avoid per-step GPU PCIe round-trip overhead
            let joint_cfg = ExecutionConfig::new()
                .with_environment(env)
                .with_execution_provider(ExecutionProvider::Cpu)
                .with_intra_threads(threads.min(4))
                .with_inter_threads(1)
                .with_custom_configure(|b| {
                    Ok(b.with_optimization_level(GraphOptimizationLevel::Level1)?
                        .with_disabled_optimizers("MatMulIntegerToFloatFusion")?)
                });

            match ParakeetTDT::from_pretrained_with_joint_config(
                model_dir,
                Some(enc_cfg),
                Some(joint_cfg),
            ) {
                Ok(model) => {
                    tracing::info!(
                        "Loaded NVIDIA Parakeet TDT 0.6B v3 with DirectML GPU encoder from {}",
                        model_dir.display()
                    );
                    return Ok(Self {
                        model_dir: model_dir.to_path_buf(),
                        model: Some(model),
                        device_label: "GPU · DirectML",
                        using_gpu: true,
                    });
                }
                Err(err) => {
                    tracing::warn!(
                        "Parakeet TDT DirectML GPU init failed ({err}), falling back to CPU"
                    );
                }
            }
        }
        #[cfg(not(feature = "directml"))]
        let _ = use_gpu;

        let model = load_cpu_model(model_dir, threads)?;
        tracing::info!(
            "Loaded NVIDIA Parakeet TDT 0.6B v3 on CPU from {}",
            model_dir.display()
        );
        Ok(Self {
            model_dir: model_dir.to_path_buf(),
            model: Some(model),
            device_label: "CPU",
            using_gpu: false,
        })
    }

    fn fallback_to_cpu(&mut self) -> Result<()> {
        self.model = None;
        self.using_gpu = false;
        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() * 3 / 4).clamp(2, 8))
            .unwrap_or(4);
        let cpu_model = load_cpu_model(&self.model_dir, threads)?;
        self.model = Some(cpu_model);
        self.device_label = "CPU · 自动回退";
        Ok(())
    }
}

fn load_cpu_model(model_dir: &Path, threads: usize) -> Result<ParakeetTDT> {
    let env = get_ort_env()?.clone();
    let enc_cfg = ExecutionConfig::new()
        .with_environment(env.clone())
        .with_execution_provider(ExecutionProvider::Cpu)
        .with_intra_threads(threads)
        .with_inter_threads(1)
        .with_custom_configure(|b| {
            Ok(b.with_optimization_level(GraphOptimizationLevel::Level1)?
                .with_disabled_optimizers("MatMulIntegerToFloatFusion")?)
        });
    let joint_cfg = ExecutionConfig::new()
        .with_environment(env)
        .with_execution_provider(ExecutionProvider::Cpu)
        .with_intra_threads(threads.min(4))
        .with_inter_threads(1)
        .with_custom_configure(|b| {
            Ok(b.with_optimization_level(GraphOptimizationLevel::Level1)?
                .with_disabled_optimizers("MatMulIntegerToFloatFusion")?)
        });
    ParakeetTDT::from_pretrained_with_joint_config(model_dir, Some(enc_cfg), Some(joint_cfg))
        .map_err(|e| anyhow!("加载 Parakeet TDT (CPU) 失败: {e}"))
}

#[inline]
fn sanitize_samples_to_vec(samples_16k: &[f32]) -> Vec<f32> {
    if samples_16k.iter().all(|s| s.is_finite()) {
        samples_16k.to_vec()
    } else {
        samples_16k
            .iter()
            .map(|&s| if s.is_finite() { s } else { 0.0 })
            .collect()
    }
}

impl AsrEngine for ParakeetTdtEngine {
    fn device_label(&self) -> &str {
        self.device_label
    }

    fn is_using_gpu(&self) -> bool {
        self.using_gpu
    }

    fn transcribe_chunk(
        &mut self,
        samples_16k: &[f32],
        offset_sec: f64,
        _language: &str,
        cancel: &Arc<AtomicBool>,
    ) -> Result<Vec<TranscribeSegmentResult>> {
        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("识别已取消"));
        }
        if samples_16k.len() < 1600 {
            return Ok(Vec::new());
        }

        // Build only ONE Vec on the GPU happy path (eliminating the previous double-copy
        // per chunk); only re-materialize from `samples_16k` if rare DirectML fallback occurs.
        let clean_samples = sanitize_samples_to_vec(samples_16k);

        let result = if self.using_gpu {
            let first_try = {
                let model = self
                    .model
                    .as_mut()
                    .ok_or_else(|| anyhow!("Parakeet TDT 模型未初始化"))?;
                model.transcribe_samples(
                    clean_samples,
                    16_000,
                    1,
                    Some(TimestampMode::Words),
                )
            };
            match first_try {
                Ok(res) => res,
                Err(err) => {
                    // DirectML can fail at runtime on dynamic Reshape (`node_view`) in Conformer INT8 graphs;
                    // transparently switch to CPU (still ~15-25x realtime on desktop CPU) and retry seamlessly.
                    tracing::warn!(
                        "Parakeet TDT DirectML runtime failed ({err}), automatically falling back to CPU"
                    );
                    self.fallback_to_cpu()?;
                    let model = self
                        .model
                        .as_mut()
                        .ok_or_else(|| anyhow!("Parakeet TDT CPU 模型未初始化"))?;
                    let retry_samples = sanitize_samples_to_vec(samples_16k);
                    model
                        .transcribe_samples(retry_samples, 16_000, 1, Some(TimestampMode::Words))
                        .map_err(|e| anyhow!("Parakeet TDT 推理失败: {e}"))?
                }
            }
        } else {
            let model = self
                .model
                .as_mut()
                .ok_or_else(|| anyhow!("Parakeet TDT 模型未初始化"))?;
            model
                .transcribe_samples(clean_samples, 16_000, 1, Some(TimestampMode::Words))
                .map_err(|e| anyhow!("Parakeet TDT 推理失败: {e}"))?
        };

        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("识别已取消"));
        }

        let text = result.text.trim().to_string();
        if text.is_empty() {
            return Ok(Vec::new());
        }

        let chunk_duration = samples_16k.len() as f64 / 16_000.0;
        let chunk_end = offset_sec + chunk_duration;

        let words: Vec<WordTimestamp> = result
            .tokens
            .into_iter()
            .filter_map(|tok| {
                let w = tok.text.trim().to_string();
                if w.is_empty() {
                    return None;
                }
                let start = (offset_sec + tok.start.max(0.0) as f64).clamp(offset_sec, chunk_end);
                let end = (offset_sec + tok.end.max(tok.start) as f64)
                    .clamp(start + 0.03, chunk_end.max(start + 0.03));
                Some(WordTimestamp {
                    word: w,
                    start,
                    end,
                })
            })
            .collect();

        let (start, end) = if let (Some(first), Some(last)) = (words.first(), words.last()) {
            (
                (first.start - 0.05).max(offset_sec),
                (last.end + 0.08).min(chunk_end).max(first.start + 0.1),
            )
        } else {
            (offset_sec, chunk_end)
        };

        Ok(vec![TranscribeSegmentResult {
            start,
            end,
            text,
            language: None,
            emotion: None,
            event: None,
            words,
        }])
    }
}
