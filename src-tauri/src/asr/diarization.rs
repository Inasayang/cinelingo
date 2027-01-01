//! Optional speaker diarization powered by CAM++ ONNX speaker embeddings + online cosine clustering.
//!
//! Zero new Cargo dependencies: reuses `ort` and `sensevoice::fbank::KaldiFbankExtractor`.
//! Respects all Windows ORT safety guardrails (`AutoDevicePolicy::PreferCPU`,
//! `GraphOptimizationLevel::Level1`, disabled `MatMulIntegerToFloatFusion`).

use crate::asr::{get_ort_env, sensevoice::fbank::KaldiFbankExtractor};
use anyhow::{anyhow, Context, Result};
use ort::{
    session::{
        builder::{AutoDevicePolicy, GraphOptimizationLevel},
        Session,
    },
    value::TensorRef,
};
use std::{
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};

const FEAT_DIM: usize = 80;
const MIN_EMBED_SAMPLES: usize = 6_400; // 0.4s at 16 kHz

struct CampplusExtractor {
    session: Session,
    input_name: String,
    output_name: String,
    fbank: KaldiFbankExtractor,
}

struct CachedExtractor {
    model_path: PathBuf,
    extractor: CampplusExtractor,
}

static EXTRACTOR_CACHE: OnceLock<Mutex<Option<CachedExtractor>>> = OnceLock::new();

fn extractor_cache() -> &'static Mutex<Option<CachedExtractor>> {
    EXTRACTOR_CACHE.get_or_init(|| Mutex::new(None))
}

/// Extract an L2-normalized speaker embedding from a 16 kHz mono speech chunk.
pub fn extract_speaker_embedding(model_path: &Path, samples_16k: &[f32]) -> Result<Vec<f32>> {
    if !model_path.exists() {
        return Err(anyhow!("说话人分离模型文件不存在: {}", model_path.display()));
    }
    if samples_16k.len() < MIN_EMBED_SAMPLES {
        return Err(anyhow!("音频分片过短，跳过声纹提取"));
    }

    let mut guard = extractor_cache()
        .lock()
        .map_err(|_| anyhow!("说话人分离会话锁异常"))?;

    let needs_load = guard
        .as_ref()
        .is_none_or(|c| c.model_path != model_path);
    if needs_load {
        let extractor = CampplusExtractor::load(model_path)?;
        *guard = Some(CachedExtractor {
            model_path: model_path.to_path_buf(),
            extractor,
        });
    }

    guard
        .as_mut()
        .ok_or_else(|| anyhow!("说话人分离会话缓存为空"))?
        .extractor
        .extract(samples_16k)
}

impl CampplusExtractor {
    fn load(model_path: &Path) -> Result<Self> {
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
            .with_context(|| format!("加载 CAM++ 说话人模型失败: {}", model_path.display()))?;

        let input_name = session
            .inputs()
            .first()
            .ok_or_else(|| anyhow!("CAM++ 模型缺少输入"))?
            .name()
            .to_string();
        let output_name = session
            .outputs()
            .first()
            .ok_or_else(|| anyhow!("CAM++ 模型缺少输出"))?
            .name()
            .to_string();

        tracing::info!(
            "Loaded CAM++ speaker embedding extractor (in={}, out={}) from {}",
            input_name,
            output_name,
            model_path.display()
        );

        Ok(Self {
            session,
            input_name,
            output_name,
            fbank: KaldiFbankExtractor::new(),
        })
    }

    fn extract(&mut self, samples_16k: &[f32]) -> Result<Vec<f32>> {
        let clean: Vec<f32> = samples_16k
            .iter()
            .map(|&s| if s.is_finite() { s } else { 0.0 })
            .collect();

        let frames = self.fbank.compute(&clean, false);
        if frames.is_empty() {
            return Err(anyhow!("Fbank 特征提取结果为空"));
        }
        let num_frames = frames.len();
        let mut feats = Vec::with_capacity(num_frames * FEAT_DIM);
        for frame in &frames {
            feats.extend_from_slice(frame);
        }
        subtract_global_mean(&mut feats, num_frames, FEAT_DIM);

        let shape = [1usize, num_frames, FEAT_DIM];
        let input_t = TensorRef::from_array_view((shape, feats.as_slice()))
            .map_err(|e| anyhow!("{e}"))?;
        let in_name = self.input_name.clone();
        let out_name = self.output_name.clone();

        let outputs = self
            .session
            .run(ort::inputs![in_name.as_str() => input_t])
            .map_err(|e| anyhow!("CAM++ 推理失败: {e}"))?;

        let (_, emb_slice) = outputs
            .get(out_name.as_str())
            .ok_or_else(|| anyhow!("CAM++ 输出缺少 '{out_name}'"))?
            .try_extract_tensor::<f32>()
            .map_err(|e| anyhow!("{e}"))?;

        if emb_slice.is_empty() {
            return Err(anyhow!("CAM++ 返回空声纹向量"));
        }

        let mut emb = emb_slice.to_vec();
        l2_normalize_in_place(&mut emb);
        Ok(emb)
    }
}

/// Subtract per-bin mean across all frames in the chunk (`global-mean` normalization).
fn subtract_global_mean(feats: &mut [f32], num_frames: usize, feat_dim: usize) {
    if num_frames == 0 || feat_dim == 0 {
        return;
    }
    let inv = 1.0_f32 / num_frames as f32;
    for d in 0..feat_dim {
        let mut sum = 0.0_f32;
        for f in 0..num_frames {
            sum += feats[f * feat_dim + d];
        }
        let mean = sum * inv;
        for f in 0..num_frames {
            feats[f * feat_dim + d] -= mean;
        }
    }
}

fn l2_normalize_in_place(v: &mut [f32]) {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 1e-8 {
        let inv = 1.0_f32 / norm;
        for x in v.iter_mut() {
            *x *= inv;
        }
    }
}

fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b.iter()).map(|(x, y)| x * y).sum()
}

struct SpeakerCentroid {
    id: usize,
    vector: Vec<f32>,
    count: usize,
}

/// Lightweight online cosine-similarity clusterer assigning speaker IDs (`S1`, `S2`, ...).
pub struct OnlineSpeakerClusterer {
    centroids: Vec<SpeakerCentroid>,
    similarity_threshold: f32,
    max_speakers: usize,
    last_speaker_id: Option<usize>,
}

impl Default for OnlineSpeakerClusterer {
    fn default() -> Self {
        Self::new(0.62, 8)
    }
}

impl OnlineSpeakerClusterer {
    pub fn new(similarity_threshold: f32, max_speakers: usize) -> Self {
        Self {
            centroids: Vec::new(),
            similarity_threshold,
            max_speakers: max_speakers.max(1),
            last_speaker_id: None,
        }
    }

    /// Assign a speaker label (`"S1"`, `"S2"`, ...) for a normalized embedding vector.
    pub fn assign(&mut self, embedding: &[f32]) -> String {
        let mut best_idx: Option<usize> = None;
        let mut best_sim = f32::NEG_INFINITY;

        for (idx, centroid) in self.centroids.iter().enumerate() {
            if centroid.vector.len() != embedding.len() {
                continue;
            }
            let sim = cosine_similarity(&centroid.vector, embedding);
            if sim > best_sim {
                best_sim = sim;
                best_idx = Some(idx);
            }
        }

        let speaker_id = if let Some(idx) = best_idx {
            if best_sim >= self.similarity_threshold || self.centroids.len() >= self.max_speakers {
                let c = &mut self.centroids[idx];
                let w_old = c.count as f32;
                let w_new = 1.0_f32;
                let inv = 1.0_f32 / (w_old + w_new);
                for (cv, &ev) in c.vector.iter_mut().zip(embedding.iter()) {
                    *cv = (*cv * w_old + ev * w_new) * inv;
                }
                l2_normalize_in_place(&mut c.vector);
                c.count += 1;
                c.id
            } else {
                self.create_speaker(embedding)
            }
        } else {
            self.create_speaker(embedding)
        };

        self.last_speaker_id = Some(speaker_id);
        format!("S{speaker_id}")
    }

    pub fn last_label(&self) -> Option<String> {
        self.last_speaker_id.map(|id| format!("S{id}"))
    }

    fn create_speaker(&mut self, embedding: &[f32]) -> usize {
        let id = self.centroids.len() + 1;
        let mut v = embedding.to_vec();
        l2_normalize_in_place(&mut v);
        self.centroids.push(SpeakerCentroid {
            id,
            vector: v,
            count: 1,
        });
        id
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_subtract_global_mean() {
        let mut feats = vec![1.0, 10.0, 3.0, 20.0, 5.0, 30.0];
        subtract_global_mean(&mut feats, 3, 2);
        assert!((feats[0] + 2.0).abs() < 1e-6);
        assert!((feats[2] - 0.0).abs() < 1e-6);
        assert!((feats[4] - 2.0).abs() < 1e-6);
        assert!((feats[1] + 10.0).abs() < 1e-6);
        assert!((feats[5] - 10.0).abs() < 1e-6);
    }

    #[test]
    fn test_online_speaker_clusterer_separates_and_reuses() {
        let mut c = OnlineSpeakerClusterer::new(0.65, 4);
        assert_eq!(c.assign(&[1.0, 0.0, 0.0]), "S1");
        assert_eq!(c.assign(&[0.98, 0.15, 0.0]), "S1");
        assert_eq!(c.assign(&[0.0, 1.0, 0.0]), "S2");
        assert_eq!(c.assign(&[0.05, 0.99, 0.0]), "S2");
        assert_eq!(c.assign(&[0.95, 0.1, 0.0]), "S1");
    }
}
