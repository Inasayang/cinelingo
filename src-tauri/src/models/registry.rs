use crate::{
    asr::AsrEngineKind,
    db::{CustomModelRecord, Database, ModelVersionRecord},
    models::hf_hub::{short_sha, ModelFileSnapshot},
};
use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, RwLock},
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ModelCategory {
    Small,
    Medium,
    Large,
    Vad,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelFileSpec {
    pub filename: String,
    pub hf_repo: String,
    pub hf_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub engine: AsrEngineKind,
    pub category: ModelCategory,
    pub precision: String,
    pub is_vad: bool,
    pub gpu_support: String,
    pub supported_languages: String,
    pub short_lang_hint: String,
    pub default_language_hint: Option<String>,
    pub description: String,
    pub size_label: String,
    pub ram_hint: String,
    pub recommended_for: String,
    pub files: Vec<ModelFileSpec>,
    /// Main entry filename inside model folder (or directory itself when empty)
    pub entry_file: String,
    pub is_custom_model: bool,
    pub hf_repo: Option<String>,
    pub hf_revision: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelStatusDto {
    pub id: String,
    pub name: String,
    pub engine: AsrEngineKind,
    pub category: ModelCategory,
    pub precision: String,
    pub is_vad: bool,
    pub gpu_support: String,
    pub supported_languages: String,
    pub short_lang_hint: String,
    pub default_language_hint: Option<String>,
    pub description: String,
    pub size_label: String,
    pub ram_hint: String,
    pub recommended_for: String,
    pub downloaded: bool,
    pub disk_bytes: u64,
    pub local_path: String,
    pub is_custom_path: bool,
    pub is_custom_model: bool,
    pub hf_repo: Option<String>,
    pub tracked_revision: Option<String>,
    pub pinned: bool,
    pub installed_commit_sha: Option<String>,
    pub remote_commit_sha: Option<String>,
    pub has_update: bool,
    pub has_backup: bool,
    pub backup_bytes: u64,
    pub backup_commit_sha: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct ModelMigrationStats {
    pub moved_models: usize,
    pub skipped_models: usize,
    pub moved_bytes: u64,
}

pub struct ModelRegistry {
    default_dir: PathBuf,
    sherpa_runtime_dir: PathBuf,
    base_dir: RwLock<PathBuf>,
    db: Arc<Database>,
    builtin_models: Vec<ModelInfo>,
    custom_models: RwLock<Vec<ModelInfo>>,
}

impl ModelRegistry {
    pub fn new(default_dir: PathBuf, sherpa_runtime_dir: PathBuf, db: Arc<Database>) -> Result<Self> {
        let configured_dir = db
            .get_setting("models_dir")
            .ok()
            .flatten()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);

        let active_dir = match configured_dir {
            Some(dir) if fs::create_dir_all(&dir).is_ok() => dir,
            _ => {
                fs::create_dir_all(&default_dir)?;
                default_dir.clone()
            }
        };

        let models = vec![
            // --- 小模型 (Small) ---
            ModelInfo {
                id: "tinyasr-en-int4".into(),
                name: "TinyASR English+ (INT4)".into(),
                engine: AsrEngineKind::TinyAsr,
                category: ModelCategory::Small,
                precision: "INT4".into(),
                is_vad: false,
                gpu_support: "CPU (SIMD 极速)".into(),
                supported_languages: "英语 / 西班牙语 / 意大利语 / 葡萄牙语".into(),
                short_lang_hint: "英/西/意/葡 · 超轻".into(),
                default_language_hint: Some("en".into()),
                description: "Telegram 开源超轻量纯 Rust INT4 Zipformer 语音模型，仅 ~33 MB，纯 CPU SIMD 极速推理，自带标点、大小写与词级时间戳。".into(),
                size_label: "~33 MB".into(),
                ram_hint: "50 - 80 MB".into(),
                recommended_for: "低配无独显 / 极速英语精听首选".into(),
                files: vec![
                    ModelFileSpec {
                        filename: "en-es-it-pt.tzf.gz".into(),
                        hf_repo: "TelegramMessenger/TinyASR".into(),
                        hf_path: "models/en-es-it-pt.tzf.gz".into(),
                    },
                    ModelFileSpec {
                        filename: "silero_vad.onnx.gz".into(),
                        hf_repo: "TelegramMessenger/TinyASR".into(),
                        hf_path: "models/silero_vad.onnx.gz".into(),
                    },
                ],
                entry_file: "".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "tinyasr-zh-int4".into(),
                name: "TinyASR 中文 (INT4)".into(),
                engine: AsrEngineKind::TinyAsr,
                category: ModelCategory::Small,
                precision: "INT4".into(),
                is_vad: false,
                gpu_support: "CPU (SIMD 极速)".into(),
                supported_languages: "中文 (普通话)".into(),
                short_lang_hint: "中文 · 超轻".into(),
                default_language_hint: Some("zh".into()),
                description: "Telegram 开源超轻量纯 Rust INT4 中文语音模型，仅 ~37 MB，纯 CPU 极低内存占用，自带标点与字级时间戳。".into(),
                size_label: "~37 MB".into(),
                ram_hint: "50 - 80 MB".into(),
                recommended_for: "无独显笔记本 / 中文极速离线转写".into(),
                files: vec![
                    ModelFileSpec {
                        filename: "zh.tzf.gz".into(),
                        hf_repo: "TelegramMessenger/TinyASR".into(),
                        hf_path: "models/zh.tzf.gz".into(),
                    },
                    ModelFileSpec {
                        filename: "silero_vad.onnx.gz".into(),
                        hf_repo: "TelegramMessenger/TinyASR".into(),
                        hf_path: "models/silero_vad.onnx.gz".into(),
                    },
                ],
                entry_file: "".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "tinyasr-ja-int4".into(),
                name: "TinyASR 日语 (INT4)".into(),
                engine: AsrEngineKind::TinyAsr,
                category: ModelCategory::Small,
                precision: "INT4".into(),
                is_vad: false,
                gpu_support: "CPU (SIMD 极速)".into(),
                supported_languages: "日语 (日本語)".into(),
                short_lang_hint: "日语 · 超轻".into(),
                default_language_hint: Some("ja".into()),
                description: "Telegram 开源超轻量纯 Rust INT4 日语语音模型，仅 ~39 MB，纯 CPU SIMD 极速推理，自带标点与词级时间戳。".into(),
                size_label: "~39 MB".into(),
                ram_hint: "50 - 80 MB".into(),
                recommended_for: "无独显 / 日语轻量化快速听写".into(),
                files: vec![
                    ModelFileSpec {
                        filename: "ja.tzf.gz".into(),
                        hf_repo: "TelegramMessenger/TinyASR".into(),
                        hf_path: "models/ja.tzf.gz".into(),
                    },
                    ModelFileSpec {
                        filename: "silero_vad.onnx.gz".into(),
                        hf_repo: "TelegramMessenger/TinyASR".into(),
                        hf_path: "models/silero_vad.onnx.gz".into(),
                    },
                ],
                entry_file: "".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "sensevoice-small-int8".into(),
                name: "SenseVoice-Small (INT8)".into(),
                engine: AsrEngineKind::SensevoiceSmall,
                category: ModelCategory::Small,
                precision: "INT8".into(),
                is_vad: false,
                gpu_support: "DirectML GPU".into(),
                supported_languages: "中文 / 英语 / 日语 / 韩语 / 粤语".into(),
                short_lang_hint: "中/英/日/韩/粤".into(),
                default_language_hint: None,
                description: "轻量 ONNX INT8 模型，支持 Windows DirectML GPU 加速与纯 CPU 极速推理，内置 CTC 帧级时间戳校准与情感/音频事件标签。".into(),
                size_label: "~228 MB".into(),
                ram_hint: "0.5 - 0.8 GB".into(),
                recommended_for: "东亚语种 & 中英混合 · 极速出字首选".into(),
                files: vec![
                    ModelFileSpec {
                        filename: "model.int8.onnx".into(),
                        hf_repo: "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17".into(),
                        hf_path: "model.int8.onnx".into(),
                    },
                    ModelFileSpec {
                        filename: "tokens.txt".into(),
                        hf_repo: "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17".into(),
                        hf_path: "tokens.txt".into(),
                    },
                ],
                entry_file: "".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "whisper-small-q8_0".into(),
                name: "Whisper Small (Q8_0)".into(),
                engine: AsrEngineKind::WhisperRs,
                category: ModelCategory::Small,
                precision: "Q8_0".into(),
                is_vad: false,
                gpu_support: if cfg!(feature = "cuda") {
                    "CUDA GPU"
                } else if cfg!(feature = "vulkan") {
                    "Vulkan GPU"
                } else {
                    "CPU (可选 CUDA/Vulkan)"
                }
                .into(),
                supported_languages: "英语为主 · 兼容常见欧洲语言".into(),
                short_lang_hint: "英语/轻量化".into(),
                default_language_hint: None,
                description: "轻量级 Whisper 8-bit 量化模型，响应快、内存占用低，支持词级时间戳点击跳词。".into(),
                size_label: "~264 MB".into(),
                ram_hint: "0.6 - 0.9 GB".into(),
                recommended_for: "轻薄本 / 清晰英语演讲快速试听".into(),
                files: vec![ModelFileSpec {
                    filename: "ggml-small-q8_0.bin".into(),
                    hf_repo: "ggerganov/whisper.cpp".into(),
                    hf_path: "ggml-small-q8_0.bin".into(),
                }],
                entry_file: "ggml-small-q8_0.bin".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            // --- 中模型 (Medium) ---
            ModelInfo {
                id: "parakeet-tdt-0.6b-v3-int8".into(),
                name: "NVIDIA Parakeet TDT 0.6B v3 (INT8)".into(),
                engine: AsrEngineKind::ParakeetTdt,
                category: ModelCategory::Medium,
                precision: "INT8".into(),
                is_vad: false,
                gpu_support: "DirectML GPU".into(),
                supported_languages: "仅英语 + 24 种欧洲语言 (法/德/西/意/俄等，不支持中日韩)".into(),
                short_lang_hint: "英语/25种欧语 · GPU".into(),
                default_language_hint: None,
                description: "NVIDIA 新一代 0.6B FastConformer-TDT 模型，Encoder 直连 DirectML GPU 加速，自带标点、大小写与高精度词级时间戳，几乎无静音复读幻觉。".into(),
                size_label: "~630 MB".into(),
                ram_hint: "1.1 - 1.5 GB".into(),
                recommended_for: "英语 / 欧美剧 / 播客精听天花板".into(),
                files: vec![
                    ModelFileSpec {
                        filename: "encoder-model.int8.onnx".into(),
                        hf_repo: "istupakov/parakeet-tdt-0.6b-v3-onnx".into(),
                        hf_path: "encoder-model.int8.onnx".into(),
                    },
                    ModelFileSpec {
                        filename: "decoder_joint-model.int8.onnx".into(),
                        hf_repo: "istupakov/parakeet-tdt-0.6b-v3-onnx".into(),
                        hf_path: "decoder_joint-model.int8.onnx".into(),
                    },
                    ModelFileSpec {
                        filename: "vocab.txt".into(),
                        hf_repo: "istupakov/parakeet-tdt-0.6b-v3-onnx".into(),
                        hf_path: "vocab.txt".into(),
                    },
                    ModelFileSpec {
                        filename: "config.json".into(),
                        hf_repo: "istupakov/parakeet-tdt-0.6b-v3-onnx".into(),
                        hf_path: "config.json".into(),
                    },
                ],
                entry_file: "".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "whisper-large-v3-turbo-q5_0".into(),
                name: "Whisper Large-v3-Turbo (Q5_0)".into(),
                engine: AsrEngineKind::WhisperRs,
                category: ModelCategory::Medium,
                precision: "Q5_0".into(),
                is_vad: false,
                gpu_support: if cfg!(feature = "cuda") {
                    "CUDA GPU"
                } else if cfg!(feature = "vulkan") {
                    "Vulkan GPU"
                } else {
                    "CPU (可选 CUDA/Vulkan)"
                }
                .into(),
                supported_languages: "英语 / 法 / 德 / 西等欧洲语言 / 99 种多语种".into(),
                short_lang_hint: "英语/多语种通用".into(),
                default_language_hint: None,
                description: "新一代 large-v3-turbo 5-bit 量化版（平替旧版 Medium），中等体积即可获得接近大模型的准确率与更快速度。".into(),
                size_label: "~574 MB".into(),
                ram_hint: "1.0 - 1.4 GB".into(),
                recommended_for: "英语与多语种日常精听 · 性价比首选".into(),
                files: vec![ModelFileSpec {
                    filename: "ggml-large-v3-turbo-q5_0.bin".into(),
                    hf_repo: "ggerganov/whisper.cpp".into(),
                    hf_path: "ggml-large-v3-turbo-q5_0.bin".into(),
                }],
                entry_file: "ggml-large-v3-turbo-q5_0.bin".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "kotoba-whisper-v2.0-q5_0".into(),
                name: "Kotoba-Whisper v2.0 (Q5_0)".into(),
                engine: AsrEngineKind::WhisperRs,
                category: ModelCategory::Medium,
                precision: "Q5_0".into(),
                is_vad: false,
                gpu_support: if cfg!(feature = "cuda") {
                    "CUDA GPU"
                } else if cfg!(feature = "vulkan") {
                    "Vulkan GPU"
                } else {
                    "CPU (可选 CUDA/Vulkan)"
                }
                .into(),
                supported_languages: "日语专精 (日本語)".into(),
                short_lang_hint: "日语专精".into(),
                default_language_hint: Some("ja".into()),
                description: "基于 Whisper Large-v3 专门针对日语蒸馏微调的模型，日语固有名词、口语缩略与假名汉字准确性明显优于通用版。".into(),
                size_label: "~538 MB".into(),
                ram_hint: "1.0 - 1.4 GB".into(),
                recommended_for: "动漫 / 日剧 / NHK / 日语播客精听首选".into(),
                files: vec![ModelFileSpec {
                    filename: "ggml-kotoba-whisper-v2.0-q5_0.bin".into(),
                    hf_repo: "kotoba-tech/kotoba-whisper-v2.0-ggml".into(),
                    hf_path: "ggml-kotoba-whisper-v2.0-q5_0.bin".into(),
                }],
                entry_file: "ggml-kotoba-whisper-v2.0-q5_0.bin".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            // --- 大模型 (Large) ---
            ModelInfo {
                id: "whisper-large-v3-turbo-q8_0".into(),
                name: "Whisper Large-v3-Turbo (Q8_0)".into(),
                engine: AsrEngineKind::WhisperRs,
                category: ModelCategory::Large,
                precision: "Q8_0".into(),
                is_vad: false,
                gpu_support: if cfg!(feature = "cuda") {
                    "CUDA GPU"
                } else if cfg!(feature = "vulkan") {
                    "Vulkan GPU"
                } else {
                    "CPU (可选 CUDA/Vulkan)"
                }
                .into(),
                supported_languages: "英语 / 法 / 德 / 西等欧洲语言 / 99 种多语种".into(),
                short_lang_hint: "英语/多语种高准".into(),
                default_language_hint: None,
                description: "large-v3-turbo 8-bit 高精度量化版，近无损还原推理质量、连读弱读细节与词级时间定位。".into(),
                size_label: "~874 MB".into(),
                ram_hint: "1.2 - 1.8 GB".into(),
                recommended_for: "高精度长难句精听 · 综合主力旗舰".into(),
                files: vec![ModelFileSpec {
                    filename: "ggml-large-v3-turbo-q8_0.bin".into(),
                    hf_repo: "ggerganov/whisper.cpp".into(),
                    hf_path: "ggml-large-v3-turbo-q8_0.bin".into(),
                }],
                entry_file: "ggml-large-v3-turbo-q8_0.bin".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "qwen3-asr-0.6b-int8".into(),
                name: "Qwen3-ASR-0.6B (INT8)".into(),
                engine: AsrEngineKind::Qwen3Asr,
                category: ModelCategory::Large,
                precision: "INT8".into(),
                is_vad: false,
                gpu_support: "CPU (sherpa-onnx)".into(),
                supported_languages: "中文(含方言) / 中英混 / 英语 / 日语 / 韩语等 30+ 语种".into(),
                short_lang_hint: "中文/中英混/30+语种".into(),
                default_language_hint: None,
                description: "阿里通义千问新一代端到端语音模型（语音编码器 + Qwen3 0.6B 解码器），擅长上下文语境纠错、中英夹杂技术术语与方言识别（下载时自动附带 7.8 MB sherpa-onnx 运行库）。".into(),
                size_label: "~940 MB".into(),
                ram_hint: "1.4 - 2.0 GB".into(),
                recommended_for: "中英混杂技术视频 / 中文复杂语境精听".into(),
                files: vec![
                    ModelFileSpec {
                        filename: "conv_frontend.onnx".into(),
                        hf_repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25".into(),
                        hf_path: "conv_frontend.onnx".into(),
                    },
                    ModelFileSpec {
                        filename: "encoder.int8.onnx".into(),
                        hf_repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25".into(),
                        hf_path: "encoder.int8.onnx".into(),
                    },
                    ModelFileSpec {
                        filename: "decoder.int8.onnx".into(),
                        hf_repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25".into(),
                        hf_path: "decoder.int8.onnx".into(),
                    },
                    ModelFileSpec {
                        filename: "tokenizer/vocab.json".into(),
                        hf_repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25".into(),
                        hf_path: "tokenizer/vocab.json".into(),
                    },
                    ModelFileSpec {
                        filename: "tokenizer/merges.txt".into(),
                        hf_repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25".into(),
                        hf_path: "tokenizer/merges.txt".into(),
                    },
                    ModelFileSpec {
                        filename: "tokenizer/tokenizer_config.json".into(),
                        hf_repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25".into(),
                        hf_path: "tokenizer/tokenizer_config.json".into(),
                    },
                ],
                entry_file: "".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "whisper-large-v3-q5_0".into(),
                name: "Whisper Large-v3 (Q5_0)".into(),
                engine: AsrEngineKind::WhisperRs,
                category: ModelCategory::Large,
                precision: "Q5_0".into(),
                is_vad: false,
                gpu_support: if cfg!(feature = "cuda") {
                    "CUDA GPU"
                } else if cfg!(feature = "vulkan") {
                    "Vulkan GPU"
                } else {
                    "CPU (可选 CUDA/Vulkan)"
                }
                .into(),
                supported_languages: "英语 / 小语种 / 重口音 / 99 种多语种".into(),
                short_lang_hint: "全语种/复杂口音".into(),
                default_language_hint: None,
                description: "完整版 Whisper Large-v3 架构（全 32 层解码器深度），对复杂口音、学术术语与嘈杂影视对白表现最稳，推理较慢。".into(),
                size_label: "~1.08 GB".into(),
                ram_hint: "1.6 - 2.2 GB".into(),
                recommended_for: "英美剧重口音 / 小语种 / 学术演讲".into(),
                files: vec![ModelFileSpec {
                    filename: "ggml-large-v3-q5_0.bin".into(),
                    hf_repo: "ggerganov/whisper.cpp".into(),
                    hf_path: "ggml-large-v3-q5_0.bin".into(),
                }],
                entry_file: "ggml-large-v3-q5_0.bin".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "cohere-transcribe-2.0-nano-int8".into(),
                name: "Cohere Transcribe 2.0 Nano (INT8)".into(),
                engine: AsrEngineKind::CohereTranscribe,
                category: ModelCategory::Large,
                precision: "INT8".into(),
                is_vad: false,
                gpu_support: "CPU (sherpa-onnx)".into(),
                supported_languages: "14 语种（中/英/日/韩/法/德/西/意/葡/荷/波/阿/希/越）".into(),
                short_lang_hint: "14语种 · 高精度".into(),
                default_language_hint: None,
                description: "Cohere Labs 推出的多语种 Transcribe 2.0 Nano INT8 模型（sherpa-onnx 官方量化导出，~911 MB），内置标点恢复与 ITN，共用隔离 sherpa-onnx 运行库。".into(),
                size_label: "~911 MB".into(),
                ram_hint: "~1.4 GB".into(),
                recommended_for: "多语种高精度精听 · 自带标点与 ITN".into(),
                files: vec![
                    ModelFileSpec {
                        filename: "cohere-encoder.int8.onnx".into(),
                        hf_repo: "csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8".into(),
                        hf_path: "cohere-encoder.int8.onnx".into(),
                    },
                    ModelFileSpec {
                        filename: "cohere-decoder.int8.onnx".into(),
                        hf_repo: "csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8".into(),
                        hf_path: "cohere-decoder.int8.onnx".into(),
                    },
                    ModelFileSpec {
                        filename: "tokens.txt".into(),
                        hf_repo: "csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8".into(),
                        hf_path: "tokens.txt".into(),
                    },
                ],
                entry_file: "".into(),
                is_custom_model: false,
                hf_repo: Some("csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8".into()),
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "cohere-transcribe-2.0-nano-gguf".into(),
                name: "Cohere Transcribe 2.0 Nano (GGUF Q4_K_M)".into(),
                engine: AsrEngineKind::LlamaGguf,
                category: ModelCategory::Medium,
                precision: "Q4_K_M".into(),
                is_vad: false,
                gpu_support: "GPU/CPU (llama-server)".into(),
                supported_languages: "14 语种（中/英/日/韩/法/德/西/意/葡/荷/波/阿/希/越）".into(),
                short_lang_hint: "14语种 · GGUF 轻量".into(),
                default_language_hint: None,
                description: "ggml-org 官方 GGUF 量化版（主模型 Q4_K_M ~52 MB + mmproj Q8_0 ~366 MB，合计仅 ~418 MB），通过本机 llama-server /v1/audio/transcriptions 接口推理（需在 llama-runtime/ 或 PATH 提供 llama-server.exe）。".into(),
                size_label: "~418 MB".into(),
                ram_hint: "~900 MB".into(),
                recommended_for: "GGUF 生态 / 低体积多语种识别".into(),
                files: vec![
                    ModelFileSpec { filename: "cohere-transcribe-2.0-nano-Q4_K_M.gguf".into(), hf_repo: "ggml-org/cohere-transcribe-2.0-nano-GGUF".into(), hf_path: "cohere-transcribe-2.0-nano-Q4_K_M.gguf".into() },
                    ModelFileSpec { filename: "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf".into(), hf_repo: "ggml-org/cohere-transcribe-2.0-nano-GGUF".into(), hf_path: "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf".into() },
                ],
                entry_file: "".into(),
                is_custom_model: false,
                hf_repo: Some("ggml-org/cohere-transcribe-2.0-nano-GGUF".into()),
                hf_revision: "main".into(),
            },
            // --- VAD 与词典组件 (VAD & Dictionaries) ---
            ModelInfo {
                id: "silero-vad".into(),
                name: "Silero VAD (语音断句模型)".into(),
                engine: AsrEngineKind::SensevoiceSmall,
                category: ModelCategory::Vad,
                precision: "ONNX".into(),
                is_vad: true,
                gpu_support: "CPU 极轻".into(),
                supported_languages: "全语种通用（与语言无关）".into(),
                short_lang_hint: "全语种通用".into(),
                default_language_hint: None,
                description: "全引擎共用的高精度语音端点检测模型，显著提升自然断句准确度并消除静音幻觉（未下载时自动回退能量检测）。".into(),
                size_label: "~2 MB".into(),
                ram_hint: "< 50 MB".into(),
                recommended_for: "强烈推荐 · 通用断句增强".into(),
                files: vec![ModelFileSpec {
                    filename: "silero_vad.onnx".into(),
                    hf_repo: "onnx-community/silero-vad".into(),
                    hf_path: "onnx/model.onnx".into(),
                }],
                entry_file: "silero_vad.onnx".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "vibrato-unidic".into(),
                name: "Vibrato UniDic 日语振假名词典 (高精度)".into(),
                engine: AsrEngineKind::SensevoiceSmall,
                category: ModelCategory::Vad,
                precision: "UniDic".into(),
                is_vad: true,
                gpu_support: "CPU 极轻".into(),
                supported_languages: "日语汉字振假名（97–98.5% 准确率）".into(),
                short_lang_hint: "日语振假名 · 高精".into(),
                default_language_hint: Some("ja".into()),
                description: "日本国立国语研究所 UniDic (CWJ 3.1.1 Compact) 现代日语形态素词典，支持离线高准确度汉字振假名与送假名剥离（下载后自动解压 system.dic.zst）。".into(),
                size_label: "~24 MB".into(),
                ram_hint: "~180 MB".into(),
                recommended_for: "日语精听振假名主力推荐 · 现代口语/复合词最准".into(),
                files: vec![ModelFileSpec {
                    filename: "system.dic.zst".into(),
                    hf_repo: "daac-tools/vibrato".into(),
                    hf_path: "https://github.com/daac-tools/vibrato/releases/download/v0.5.0/unidic-cwj-3_1_1%2Bcompact.tar.xz".into(),
                }],
                entry_file: "system.dic.zst".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "vibrato-ipadic".into(),
                name: "Vibrato IPADIC 日语振假名词典 (轻量)".into(),
                engine: AsrEngineKind::SensevoiceSmall,
                category: ModelCategory::Vad,
                precision: "IPADIC".into(),
                is_vad: true,
                gpu_support: "CPU 极轻".into(),
                supported_languages: "日语汉字振假名（95–97% 准确率）".into(),
                short_lang_hint: "日语振假名 · 轻量".into(),
                default_language_hint: Some("ja".into()),
                description: "经典 MeCab IPADIC 轻量日语形态素词典，仅 7.7 MB，低内存占用且加载极快（下载后自动解压 system.dic.zst）。".into(),
                size_label: "~7.7 MB".into(),
                ram_hint: "~60 MB".into(),
                recommended_for: "轻量化日语振假名 · 低内存/快速下载".into(),
                files: vec![ModelFileSpec {
                    filename: "system.dic.zst".into(),
                    hf_repo: "daac-tools/vibrato".into(),
                    hf_path: "https://github.com/daac-tools/vibrato/releases/download/v0.5.0/ipadic-mecab-2_7_0.tar.xz".into(),
                }],
                entry_file: "system.dic.zst".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "gtcrn-simple".into(),
                name: "GTCRN Simple (语音降噪增强)".into(),
                engine: AsrEngineKind::SensevoiceSmall,
                category: ModelCategory::Vad,
                precision: "ONNX".into(),
                is_vad: true,
                gpu_support: "CPU 极轻".into(),
                supported_languages: "全语种通用（与语言无关）".into(),
                short_lang_hint: "语音降噪 · 超轻".into(),
                default_language_hint: None,
                description: "仅 0.5 MB 的超轻量 16 kHz 流式神经降噪模型（来自 sherpa-onnx 官方发布），可按需开启以抑制底噪、风噪与环境杂音，无需重新解码视频。".into(),
                size_label: "~0.5 MB".into(),
                ram_hint: "< 40 MB".into(),
                recommended_for: "嘈杂素材/底噪重/播客外录推荐".into(),
                files: vec![ModelFileSpec {
                    filename: "gtcrn_simple.onnx".into(),
                    hf_repo: "k2-fsa/sherpa-onnx".into(),
                    hf_path: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/gtcrn_simple.onnx".into(),
                }],
                entry_file: "gtcrn_simple.onnx".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "uvr-mdx-voc-ft".into(),
                name: "UVR-MDX-Net Vocals FT (人声/伴奏分离)".into(),
                engine: AsrEngineKind::SensevoiceSmall,
                category: ModelCategory::Vad,
                precision: "ONNX".into(),
                is_vad: true,
                gpu_support: "DirectML GPU".into(),
                supported_languages: "全语种通用（与语言无关）".into(),
                short_lang_hint: "人声分离 · 去BGM".into(),
                default_language_hint: None,
                description: "经典 UVR MDX-Net 人声分离模型（~64 MB），可在识别前剥离强 BGM、音乐与音效，显著降低动漫/电影/综艺素材的误识别与乱码率（优先 DirectML GPU，失败自动回退 CPU）。".into(),
                size_label: "~64 MB".into(),
                ram_hint: "~650 MB".into(),
                recommended_for: "强BGM / 电影 / 动漫 / 综艺精听推荐".into(),
                files: vec![ModelFileSpec {
                    filename: "UVR-MDX-NET-Voc_FT.onnx".into(),
                    hf_repo: "TRvlvr/model_repo".into(),
                    hf_path: "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx".into(),
                }],
                entry_file: "UVR-MDX-NET-Voc_FT.onnx".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
            ModelInfo {
                id: "campplus-zh-en".into(),
                name: "CAM++ (说话人分离 / 声纹聚类)".into(),
                engine: AsrEngineKind::SensevoiceSmall,
                category: ModelCategory::Vad,
                precision: "ONNX".into(),
                is_vad: true,
                gpu_support: "CPU 极轻".into(),
                supported_languages: "全语种通用（中/英优化）".into(),
                short_lang_hint: "说话人分离 · S1/S2".into(),
                default_language_hint: None,
                description: "阿里 3D-Speaker CAM++ 声纹嵌入模型（~27 MB），按需开启后对语音分片做在线聚类并自动标注 [S1] / [S2] 说话人标签，适合播客、访谈与多人对话精听。".into(),
                size_label: "~27 MB".into(),
                ram_hint: "< 120 MB".into(),
                recommended_for: "播客 / 访谈 / 多人对话精听推荐".into(),
                files: vec![ModelFileSpec {
                    filename: "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx".into(),
                    hf_repo: "k2-fsa/sherpa-onnx".into(),
                    hf_path: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx".into(),
                }],
                entry_file: "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx".into(),
                is_custom_model: false,
                hf_repo: None,
                hf_revision: "main".into(),
            },
        ];

        let builtin_models: Vec<ModelInfo> = models
            .into_iter()
            .map(|mut m| {
                if let Some(first) = m.files.first() {
                    if !first.hf_path.starts_with("http://")
                        && !first.hf_path.starts_with("https://")
                        && !first.hf_repo.trim().is_empty()
                    {
                        m.hf_repo = Some(first.hf_repo.clone());
                    }
                }
                m
            })
            .collect();

        let custom_models = db
            .list_custom_models()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|rec| custom_record_to_model_info(&rec).ok())
            .collect();

        Ok(Self {
            default_dir,
            sherpa_runtime_dir,
            base_dir: RwLock::new(active_dir),
            db,
            builtin_models,
            custom_models: RwLock::new(custom_models),
        })
    }

    pub fn db(&self) -> &Arc<Database> {
        &self.db
    }

    pub fn all_models(&self) -> Vec<ModelInfo> {
        let mut all = self.builtin_models.clone();
        all.extend(
            self.custom_models
                .read()
                .expect("custom_models lock poisoned")
                .iter()
                .cloned(),
        );
        all
    }

    fn reload_custom_models(&self) -> Result<()> {
        let loaded = self
            .db
            .list_custom_models()?
            .into_iter()
            .filter_map(|rec| custom_record_to_model_info(&rec).ok())
            .collect();
        *self
            .custom_models
            .write()
            .expect("custom_models lock poisoned") = loaded;
        Ok(())
    }

    pub fn add_custom_model(&self, record: CustomModelRecord) -> Result<ModelInfo> {
        if self.builtin_models.iter().any(|m| m.id == record.id) {
            return Err(anyhow!("自定义模型 ID 与内置模型冲突: {}", record.id));
        }
        let info = custom_record_to_model_info(&record)?;
        self.db.upsert_custom_model(&record)?;
        self.reload_custom_models()?;
        Ok(info)
    }

    pub fn remove_custom_model(&self, model_id: &str, delete_files: bool) -> Result<()> {
        let info = self
            .get_model(model_id)
            .ok_or_else(|| anyhow!("未知的模型 ID: {model_id}"))?;
        if !info.is_custom_model {
            return Err(anyhow!("不能移除内置模型: {model_id}"));
        }
        if delete_files {
            let dir = self.model_dir(model_id);
            if dir.exists() {
                fs::remove_dir_all(&dir)?;
            }
        }
        let key = format!("custom_model_path:{model_id}");
        let _ = self.db.delete_setting(&key);
        let _ = self.db.delete_model_version(model_id);
        let _ = self.db.delete_custom_model(model_id)?;
        self.reload_custom_models()?;
        Ok(())
    }

    pub fn sherpa_runtime_dir(&self) -> &Path {
        &self.sherpa_runtime_dir
    }

    pub fn base_dir(&self) -> PathBuf {
        self.base_dir.read().expect("base_dir lock poisoned").clone()
    }

    pub fn default_dir(&self) -> &Path {
        &self.default_dir
    }

    pub fn is_custom_base_dir(&self) -> bool {
        self.base_dir() != self.default_dir
    }

    pub fn has_default_dir_legacy_models(&self) -> bool {
        if !self.is_custom_base_dir() || paths_equal(&self.base_dir(), &self.default_dir) {
            return false;
        }
        self.all_models().iter().any(|m| {
            let p = self.default_dir.join(&m.id);
            p.is_dir() && dir_or_file_size(&p) > 0
        })
    }

    pub fn set_base_dir(&self, new_dir: &Path) -> Result<PathBuf> {
        self.set_base_dir_with_migration(new_dir, false)
            .map(|(path, _)| path)
    }

    pub fn set_base_dir_with_migration(
        &self,
        new_dir: &Path,
        migrate: bool,
    ) -> Result<(PathBuf, ModelMigrationStats)> {
        let trimmed = new_dir.to_string_lossy().trim().to_string();
        if trimmed.is_empty() {
            return Err(anyhow!("模型安装目录不能为空"));
        }
        let target = PathBuf::from(trimmed);
        fs::create_dir_all(&target).map_err(|e| {
            anyhow!(
                "无法创建或访问所选目录 ({}): {e}",
                target.display()
            )
        })?;

        // Verify directory is writable before migrating
        let probe = target.join(format!(".lbv_write_test_{}", uuid::Uuid::new_v4()));
        fs::write(&probe, b"ok").map_err(|e| {
            anyhow!(
                "所选目录没有写入权限 ({}): {e}",
                target.display()
            )
        })?;
        let _ = fs::remove_file(&probe);

        let old_dir = self.base_dir();
        let all = self.all_models();
        let stats = if migrate && !paths_equal(&old_dir, &target) {
            migrate_models_between(&all, &old_dir, &target)?
        } else {
            ModelMigrationStats::default()
        };

        self.db
            .set_setting("models_dir", &target.to_string_lossy())?;
        *self.base_dir.write().expect("base_dir lock poisoned") = target.clone();
        Ok((target, stats))
    }

    pub fn reset_base_dir(&self) -> Result<PathBuf> {
        self.reset_base_dir_with_migration(false)
            .map(|(path, _)| path)
    }

    pub fn reset_base_dir_with_migration(
        &self,
        migrate: bool,
    ) -> Result<(PathBuf, ModelMigrationStats)> {
        fs::create_dir_all(&self.default_dir)?;
        let old_dir = self.base_dir();
        let all = self.all_models();
        let stats = if migrate && !paths_equal(&old_dir, &self.default_dir) {
            migrate_models_between(&all, &old_dir, &self.default_dir)?
        } else {
            ModelMigrationStats::default()
        };
        self.db.delete_setting("models_dir")?;
        *self.base_dir.write().expect("base_dir lock poisoned") = self.default_dir.clone();
        Ok((self.default_dir.clone(), stats))
    }

    pub fn migrate_from_default_dir(&self) -> Result<ModelMigrationStats> {
        if !self.is_custom_base_dir() {
            return Ok(ModelMigrationStats::default());
        }
        let target = self.base_dir();
        let all = self.all_models();
        migrate_models_between(&all, &self.default_dir, &target)
    }

    pub fn model_dir(&self, model_id: &str) -> PathBuf {
        self.base_dir().join(model_id)
    }

    pub fn get_model(&self, model_id: &str) -> Option<ModelInfo> {
        if let Some(m) = self.builtin_models.iter().find(|m| m.id == model_id) {
            return Some(m.clone());
        }
        self.custom_models
            .read()
            .expect("custom_models lock poisoned")
            .iter()
            .find(|m| m.id == model_id)
            .cloned()
    }

    pub fn build_download_url(&self, spec: &ModelFileSpec) -> String {
        self.build_download_url_for_revision(spec, "main")
    }

    pub fn build_download_url_for_revision(
        &self,
        spec: &ModelFileSpec,
        revision_or_sha: &str,
    ) -> String {
        if spec.hf_path.starts_with("https://") || spec.hf_path.starts_with("http://") {
            return spec.hf_path.clone();
        }
        let rev = if revision_or_sha.trim().is_empty() {
            "main"
        } else {
            revision_or_sha.trim()
        };
        format!(
            "https://huggingface.co/{}/resolve/{}/{}",
            spec.hf_repo, rev, spec.hf_path
        )
    }

    pub fn get_custom_path(&self, model_id: &str) -> Option<PathBuf> {
        let key = format!("custom_model_path:{model_id}");
        self.db
            .get_setting(&key)
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
    }

    pub fn set_custom_path(&self, model_id: &str, path: &Path) -> Result<()> {
        let info = self
            .get_model(model_id)
            .ok_or_else(|| anyhow!("未知的模型 ID: {model_id}"))?;
        if !path.exists() {
            return Err(anyhow!("所选路径不存在: {}", path.display()));
        }
        // Basic validation
        match info.engine {
            AsrEngineKind::WhisperRs => {
                if !path.is_file() {
                    return Err(anyhow!("Whisper (whisper-rs) 仅支持 GGML .bin 文件；GGUF 语音模型请使用 LlamaGguf (llama-server) 引擎并配套 mmproj-*.gguf"));
                }
            }
            AsrEngineKind::SensevoiceSmall if !info.is_vad => {
                let dir = if path.is_file() {
                    path.parent().unwrap_or(path)
                } else {
                    path
                };
                if !dir.join("tokens.txt").exists() {
                    return Err(anyhow!(
                        "SenseVoice 模型目录中缺少 tokens.txt ({})",
                        dir.display()
                    ));
                }
                if !dir.join("model.int8.onnx").exists() && !dir.join("model.onnx").exists() {
                    return Err(anyhow!(
                        "SenseVoice 模型目录中缺少 model.int8.onnx 或 model.onnx ({})",
                        dir.display()
                    ));
                }
                let key = format!("custom_model_path:{model_id}");
                return self.db.set_setting(&key, &dir.to_string_lossy());
            }
            AsrEngineKind::ParakeetTdt => {
                let dir = if path.is_file() {
                    path.parent().unwrap_or(path)
                } else {
                    path
                };
                if !dir.join("vocab.txt").exists() {
                    return Err(anyhow!(
                        "Parakeet TDT 模型目录中缺少 vocab.txt ({})",
                        dir.display()
                    ));
                }
                let key = format!("custom_model_path:{model_id}");
                return self.db.set_setting(&key, &dir.to_string_lossy());
            }
            AsrEngineKind::LlamaGguf => {
                crate::asr::gguf_engine::resolve_gguf_pair(path)?;
                let dir = if path.is_file() { path.parent().unwrap_or(path) } else { path };
                return self.db.set_setting(&format!("custom_model_path:{model_id}"), &dir.to_string_lossy());
            }
            AsrEngineKind::CohereTranscribe => {
                let dir = if path.is_file() { path.parent().unwrap_or(path) } else { path };
                let has_enc = dir.join("cohere-encoder.int8.onnx").exists() || dir.join("encoder.int8.onnx").exists() || dir.join("encoder.onnx").exists();
                let has_dec = dir.join("cohere-decoder.int8.onnx").exists() || dir.join("decoder.int8.onnx").exists() || dir.join("decoder.onnx").exists();
                if !has_enc || !has_dec || !dir.join("tokens.txt").exists() {
                    return Err(anyhow!("CohereTranscribe 模型目录中缺少 encoder/decoder ONNX 或 tokens.txt ({})", dir.display()));
                }
                let key = format!("custom_model_path:{model_id}");
                return self.db.set_setting(&key, &dir.to_string_lossy());
            }
            AsrEngineKind::Qwen3Asr => {
                let dir = if path.is_file() {
                    path.parent().unwrap_or(path)
                } else {
                    path
                };
                if !dir.join("conv_frontend.onnx").exists() || !dir.join("tokenizer").exists() {
                    return Err(anyhow!(
                        "Qwen3-ASR 模型目录中缺少 conv_frontend.onnx 或 tokenizer/ ({})",
                        dir.display()
                    ));
                }
                let key = format!("custom_model_path:{model_id}");
                return self.db.set_setting(&key, &dir.to_string_lossy());
            }
            _ => {}
        }

        let key = format!("custom_model_path:{model_id}");
        self.db.set_setting(&key, &path.to_string_lossy())
    }

    pub fn resolve_model_entry_path(&self, model_id: &str) -> Result<PathBuf> {
        let info = self
            .get_model(model_id)
            .ok_or_else(|| anyhow!("未知的模型 ID: {model_id}"))?;

        if let Some(custom) = self.get_custom_path(model_id) {
            return Ok(custom);
        }

        let dir = self.model_dir(model_id);
        if info.entry_file.is_empty() {
            Ok(dir)
        } else {
            Ok(dir.join(&info.entry_file))
        }
    }

    pub fn resolve_silero_vad_path(&self) -> Option<PathBuf> {
        self.resolve_model_entry_path("silero-vad")
            .ok()
            .filter(|p| p.exists())
    }

    pub fn is_model_ready(&self, info: &ModelInfo) -> (bool, u64, PathBuf, bool) {
        if let Some(custom) = self.get_custom_path(&info.id) {
            if custom.exists() {
                let bytes = dir_or_file_size(&custom);
                return (true, bytes, custom, true);
            }
        }

        let dir = self.model_dir(&info.id);
        let all_exist = info.files.iter().all(|f| {
            let p = dir.join(&f.filename);
            p.exists() && p.metadata().map(|m| m.len() > 0).unwrap_or(false)
        });
        let bytes = if dir.exists() {
            dir_or_file_size_excluding_internal(&dir)
        } else {
            0
        };
        let entry = if info.entry_file.is_empty() {
            dir
        } else {
            dir.join(&info.entry_file)
        };
        (all_exist, bytes, entry, false)
    }

    pub fn list_model_file_sizes(&self, model_id: &str) -> HashMap<String, u64> {
        let mut sizes = HashMap::new();
        let Some(info) = self.get_model(model_id) else {
            return sizes;
        };
        let dir = self.model_dir(model_id);
        for spec in &info.files {
            let p = dir.join(&spec.filename);
            if let Ok(meta) = fs::metadata(&p) {
                if meta.is_file() {
                    sizes.insert(spec.filename.clone(), meta.len());
                }
            }
        }
        sizes
    }

    pub fn list_status(&self) -> Vec<ModelStatusDto> {
        let versions: HashMap<String, ModelVersionRecord> = self
            .db
            .list_model_versions()
            .unwrap_or_default()
            .into_iter()
            .map(|v| (v.model_id.clone(), v))
            .collect();

        self.all_models()
            .into_iter()
            .map(|info| {
                let (downloaded, disk_bytes, local_path, is_custom_path) =
                    self.is_model_ready(&info);
                let ver = versions.get(&info.id);
                let backup_dir_name = ver.and_then(|v| v.backup_dir_name.as_deref());
                let (has_backup, backup_bytes, backup_commit_sha) =
                    match backup_dir_name {
                        Some(name) => {
                            let bp = self.model_dir(&info.id).join(name);
                            if bp.is_dir() {
                                let bytes = dir_or_file_size(&bp);
                                (
                                    bytes > 0,
                                    bytes,
                                    ver.and_then(|v| v.backup_commit_sha.clone()),
                                )
                            } else {
                                (false, 0, None)
                            }
                        }
                        None => (false, 0, None),
                    };

                let tracked_revision = ver
                    .map(|v| v.tracked_revision.clone())
                    .or_else(|| info.hf_repo.as_ref().map(|_| info.hf_revision.clone()));
                let pinned = ver.map(|v| v.pinned).unwrap_or(false);
                let installed_commit_sha = ver.and_then(|v| v.installed_commit_sha.clone());
                let remote_commit_sha = ver.and_then(|v| v.remote_commit_sha.clone());
                let has_update = downloaded
                    && !pinned
                    && ver.map(|v| v.has_update).unwrap_or(false);

                ModelStatusDto {
                    id: info.id,
                    name: info.name,
                    engine: info.engine,
                    category: info.category,
                    precision: info.precision,
                    is_vad: info.is_vad,
                    gpu_support: info.gpu_support,
                    supported_languages: info.supported_languages,
                    short_lang_hint: info.short_lang_hint,
                    default_language_hint: info.default_language_hint,
                    description: info.description,
                    size_label: info.size_label,
                    ram_hint: info.ram_hint,
                    recommended_for: info.recommended_for,
                    downloaded,
                    disk_bytes,
                    local_path: local_path.to_string_lossy().to_string(),
                    is_custom_path,
                    is_custom_model: info.is_custom_model,
                    hf_repo: info.hf_repo,
                    tracked_revision,
                    pinned,
                    installed_commit_sha,
                    remote_commit_sha,
                    has_update,
                    has_backup,
                    backup_bytes,
                    backup_commit_sha,
                }
            })
            .collect()
    }

    pub fn set_model_version_pin(&self, model_id: &str, pinned: bool) -> Result<()> {
        let info = self
            .get_model(model_id)
            .ok_or_else(|| anyhow!("未知的模型 ID: {model_id}"))?;
        let existing = self.db.get_model_version(model_id)?;
        let record = match existing {
            Some(mut ver) => {
                ver.pinned = pinned;
                if pinned {
                    ver.has_update = false;
                }
                ver
            }
            None => ModelVersionRecord {
                model_id: model_id.to_string(),
                hf_repo: info.hf_repo.unwrap_or_default(),
                tracked_revision: info.hf_revision,
                pinned,
                installed_commit_sha: None,
                installed_files_json: "[]".into(),
                installed_at: chrono::Utc::now().to_rfc3339(),
                backup_commit_sha: None,
                backup_dir_name: None,
                backup_bytes: 0,
                remote_commit_sha: None,
                remote_checked_at: None,
                has_update: false,
            },
        };
        self.db.upsert_model_version(&record)
    }

    /// Atomically swaps verified staged files into `model_dir`, optionally retaining
    /// a single `.backup-<old_short_sha>/` directory for one-click rollback.
    pub fn apply_staged_upgrade(
        &self,
        model_id: &str,
        staging_dir: &Path,
        new_commit_sha: &str,
        new_snapshots: &[ModelFileSnapshot],
        keep_backup: bool,
    ) -> Result<()> {
        let info = self
            .get_model(model_id)
            .ok_or_else(|| anyhow!("未知的模型 ID: {model_id}"))?;
        let model_dir = self.model_dir(model_id);
        fs::create_dir_all(&model_dir)?;

        // 1. Validate every required file exists and is non-empty in staging_dir
        for spec in &info.files {
            let staged_file = staging_dir.join(&spec.filename);
            let ok = staged_file.is_file()
                && fs::metadata(&staged_file).map(|m| m.len() > 0).unwrap_or(false);
            if !ok {
                return Err(anyhow!(
                    "暂存升级目录缺少或损坏文件: {}",
                    staged_file.display()
                ));
            }
        }

        let existing_ver = self.db.get_model_version(model_id)?;
        let old_short = existing_ver
            .as_ref()
            .and_then(|v| v.installed_commit_sha.as_deref())
            .map(short_sha)
            .filter(|s| !s.is_empty())
            .unwrap_or("prev");
        let backup_dir_name = format!(".backup-{old_short}");
        let backup_dir = model_dir.join(&backup_dir_name);

        // Determine whether there are active files to back up
        let existing_active_files: Vec<&ModelFileSpec> = info
            .files
            .iter()
            .filter(|spec| model_dir.join(&spec.filename).is_file())
            .collect();

        // Remove any older backup dirs first so at most 1 backup exists
        remove_prefixed_subdirs(&model_dir, ".backup-");

        let mut moved_to_backup: Vec<String> = Vec::new();
        let mut moved_to_active: Vec<String> = Vec::new();
        let mut created_backup = false;

        if keep_backup && !existing_active_files.is_empty() {
            fs::create_dir_all(&backup_dir)?;
            created_backup = true;
            for spec in &existing_active_files {
                let src = model_dir.join(&spec.filename);
                let dst = backup_dir.join(&spec.filename);
                if let Some(parent) = dst.parent() {
                    fs::create_dir_all(parent)?;
                }
                if let Err(e) = move_file_replacing(&src, &dst) {
                    // Restore already-backed-up files
                    for rel in &moved_to_backup {
                        let _ = move_file_replacing(&backup_dir.join(rel), &model_dir.join(rel));
                    }
                    let _ = fs::remove_dir_all(&backup_dir);
                    return Err(anyhow!(
                        "备份旧版本文件 `{}` 失败（可能正被占用）: {e}",
                        spec.filename
                    ));
                }
                moved_to_backup.push(spec.filename.clone());
            }
        }

        // 2. Move staged files into active model_dir; rollback immediately on error
        for spec in &info.files {
            let src = staging_dir.join(&spec.filename);
            let dst = model_dir.join(&spec.filename);
            if let Some(parent) = dst.parent() {
                if let Err(e) = fs::create_dir_all(parent) {
                    rollback_partial_swap(&model_dir, &backup_dir, created_backup, &moved_to_active, &moved_to_backup);
                    return Err(anyhow!("创建模型子目录失败: {e}"));
                }
            }
            if let Err(e) = move_file_replacing(&src, &dst) {
                rollback_partial_swap(&model_dir, &backup_dir, created_backup, &moved_to_active, &moved_to_backup);
                return Err(anyhow!(
                    "替换新版本模型文件 `{}` 失败（已自动回退）: {e}",
                    spec.filename
                ));
            }
            moved_to_active.push(spec.filename.clone());
        }

        let _ = fs::remove_dir_all(staging_dir);

        let (backup_commit_sha, saved_backup_name, backup_bytes) = if created_backup {
            let bytes = dir_or_file_size(&backup_dir);
            (
                existing_ver
                    .as_ref()
                    .and_then(|v| v.installed_commit_sha.clone())
                    .or_else(|| Some("legacy".into())),
                Some(backup_dir_name),
                bytes,
            )
        } else {
            (None, None, 0)
        };

        let installed_files_json =
            serde_json::to_string(new_snapshots).unwrap_or_else(|_| "[]".into());
        let now = chrono::Utc::now().to_rfc3339();
        let new_ver = ModelVersionRecord {
            model_id: model_id.to_string(),
            hf_repo: existing_ver
                .as_ref()
                .map(|v| v.hf_repo.clone())
                .filter(|s| !s.is_empty())
                .or(info.hf_repo)
                .unwrap_or_default(),
            tracked_revision: existing_ver
                .as_ref()
                .map(|v| v.tracked_revision.clone())
                .unwrap_or(info.hf_revision),
            pinned: existing_ver.as_ref().map(|v| v.pinned).unwrap_or(false),
            installed_commit_sha: Some(new_commit_sha.to_string()),
            installed_files_json,
            installed_at: now.clone(),
            backup_commit_sha,
            backup_dir_name: saved_backup_name,
            backup_bytes,
            remote_commit_sha: Some(new_commit_sha.to_string()),
            remote_checked_at: Some(now),
            has_update: false,
        };
        self.db.upsert_model_version(&new_ver)?;
        Ok(())
    }

    pub fn rollback_model_version(&self, model_id: &str) -> Result<()> {
        let info = self
            .get_model(model_id)
            .ok_or_else(|| anyhow!("未知的模型 ID: {model_id}"))?;
        let mut ver = self
            .db
            .get_model_version(model_id)?
            .ok_or_else(|| anyhow!("未找到该模型的版本备份记录"))?;
        let backup_name = ver
            .backup_dir_name
            .clone()
            .ok_or_else(|| anyhow!("该模型当前没有可回滚的旧版备份"))?;
        let model_dir = self.model_dir(model_id);
        let backup_dir = model_dir.join(&backup_name);
        if !backup_dir.is_dir() {
            return Err(anyhow!("旧版备份目录不存在: {}", backup_dir.display()));
        }

        // Verify backup has at least one tracked file
        let backup_files: Vec<&ModelFileSpec> = info
            .files
            .iter()
            .filter(|spec| backup_dir.join(&spec.filename).is_file())
            .collect();
        if backup_files.is_empty() {
            return Err(anyhow!("旧版备份目录为空，无法回滚"));
        }

        let temp_dir = model_dir.join(format!(".rollback-tmp-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&temp_dir)?;

        let mut moved_current = Vec::new();
        for spec in &info.files {
            let cur = model_dir.join(&spec.filename);
            if cur.is_file() {
                let tmp_dst = temp_dir.join(&spec.filename);
                if let Some(p) = tmp_dst.parent() {
                    fs::create_dir_all(p)?;
                }
                if let Err(e) = move_file_replacing(&cur, &tmp_dst) {
                    for rel in &moved_current {
                        let _ = move_file_replacing(&temp_dir.join(rel), &model_dir.join(rel));
                    }
                    let _ = fs::remove_dir_all(&temp_dir);
                    return Err(anyhow!("暂存当前模型文件失败（可能正被占用）: {e}"));
                }
                moved_current.push(spec.filename.clone());
            }
        }

        let mut restored = Vec::new();
        for spec in &backup_files {
            let src = backup_dir.join(&spec.filename);
            let dst = model_dir.join(&spec.filename);
            if let Some(p) = dst.parent() {
                let _ = fs::create_dir_all(p);
            }
            if let Err(e) = move_file_replacing(&src, &dst) {
                for rel in &restored {
                    let _ = move_file_replacing(&model_dir.join(rel), &backup_dir.join(rel));
                }
                for rel in &moved_current {
                    let _ = move_file_replacing(&temp_dir.join(rel), &model_dir.join(rel));
                }
                let _ = fs::remove_dir_all(&temp_dir);
                return Err(anyhow!("恢复旧版备份文件失败（已回退当前版本）: {e}"));
            }
            restored.push(spec.filename.clone());
        }

        let _ = fs::remove_dir_all(&temp_dir);
        let _ = fs::remove_dir_all(&backup_dir);

        let restored_sha = ver.backup_commit_sha.take().filter(|s| s != "legacy");
        ver.installed_commit_sha = restored_sha;
        ver.installed_files_json = "[]".into();
        ver.installed_at = chrono::Utc::now().to_rfc3339();
        ver.backup_dir_name = None;
        ver.backup_bytes = 0;
        ver.has_update = false;
        self.db.upsert_model_version(&ver)?;
        Ok(())
    }

    pub fn cleanup_model_backup(&self, model_id: &str) -> Result<u64> {
        let model_dir = self.model_dir(model_id);
        let mut freed = 0u64;
        if model_dir.is_dir() {
            for entry in fs::read_dir(&model_dir)? {
                let entry = entry?;
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with(".backup-") && entry.file_type()?.is_dir() {
                    let p = entry.path();
                    freed = freed.saturating_add(dir_or_file_size(&p));
                    fs::remove_dir_all(&p)?;
                }
            }
        }
        if let Some(mut ver) = self.db.get_model_version(model_id)? {
            ver.backup_commit_sha = None;
            ver.backup_dir_name = None;
            ver.backup_bytes = 0;
            self.db.upsert_model_version(&ver)?;
        }
        Ok(freed)
    }

    pub fn delete_model(&self, model_id: &str) -> Result<()> {
        let key = format!("custom_model_path:{model_id}");
        let _ = self.db.delete_setting(&key);
        let _ = self.db.delete_model_version(model_id);
        let dir = self.model_dir(model_id);
        if dir.exists() {
            fs::remove_dir_all(&dir)?;
        }
        Ok(())
    }
}

fn custom_record_to_model_info(rec: &CustomModelRecord) -> Result<ModelInfo> {
    let engine: AsrEngineKind =
        serde_json::from_str(&format!("\"{}\"", rec.engine)).unwrap_or(AsrEngineKind::WhisperRs);
    let category: ModelCategory =
        serde_json::from_str(&format!("\"{}\"", rec.category)).unwrap_or(ModelCategory::Medium);
    let files: Vec<ModelFileSpec> = serde_json::from_str(&rec.files_json)
        .map_err(|e| anyhow!("解析自定义模型文件列表失败 ({}): {e}", rec.id))?;
    let gpu_support = match engine {
        AsrEngineKind::WhisperRs => {
            if cfg!(feature = "cuda") {
                "CUDA GPU"
            } else if cfg!(feature = "vulkan") {
                "Vulkan GPU"
            } else {
                "CPU (可选 CUDA/Vulkan)"
            }
        }
        AsrEngineKind::SensevoiceSmall | AsrEngineKind::ParakeetTdt => "DirectML GPU",
        AsrEngineKind::Qwen3Asr | AsrEngineKind::CohereTranscribe => "CPU (sherpa-onnx)",
        AsrEngineKind::LlamaGguf => "GPU/CPU (llama-server)",
        AsrEngineKind::TinyAsr => "CPU (SIMD 极速)",
    }
    .to_string();

    Ok(ModelInfo {
        id: rec.id.clone(),
        name: rec.name.clone(),
        engine,
        category,
        precision: rec.precision.clone(),
        is_vad: false,
        gpu_support,
        supported_languages: rec.supported_languages.clone(),
        short_lang_hint: rec.short_lang_hint.clone(),
        default_language_hint: rec.default_language_hint.clone(),
        description: rec.description.clone(),
        size_label: rec.size_label.clone(),
        ram_hint: rec.ram_hint.clone(),
        recommended_for: rec.recommended_for.clone(),
        files,
        entry_file: rec.entry_file.clone(),
        is_custom_model: true,
        hf_repo: Some(rec.hf_repo.clone()),
        hf_revision: if rec.hf_revision.trim().is_empty() {
            "main".into()
        } else {
            rec.hf_revision.clone()
        },
    })
}

fn remove_prefixed_subdirs(dir: &Path, prefix: &str) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with(prefix) && entry.path().is_dir() {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

fn move_file_replacing(src: &Path, dst: &Path) -> Result<()> {
    if dst.exists() {
        fs::remove_file(dst)?;
    }
    match fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(_) => {
            fs::copy(src, dst)?;
            fs::remove_file(src)?;
            Ok(())
        }
    }
}

fn rollback_partial_swap(
    model_dir: &Path,
    backup_dir: &Path,
    created_backup: bool,
    moved_to_active: &[String],
    moved_to_backup: &[String],
) {
    for rel in moved_to_active {
        let _ = fs::remove_file(model_dir.join(rel));
    }
    if created_backup {
        for rel in moved_to_backup {
            let _ = move_file_replacing(&backup_dir.join(rel), &model_dir.join(rel));
        }
        let _ = fs::remove_dir_all(backup_dir);
    }
}

fn paths_equal(a: &Path, b: &Path) -> bool {
    if a == b {
        return true;
    }
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(ca), Ok(cb)) => ca == cb,
        _ => false,
    }
}

fn part_path_for(path: &Path) -> PathBuf {
    let mut part_os = path.as_os_str().to_os_string();
    part_os.push(".part");
    PathBuf::from(part_os)
}

fn copy_verify_and_move_file(src: &Path, dst: &Path) -> Result<u64> {
    let src_len = fs::metadata(src)
        .map_err(|e| anyhow!("读取源文件元数据失败 ({}): {e}", src.display()))?
        .len();
    let part_path = part_path_for(dst);

    let copied = match fs::copy(src, &part_path) {
        Ok(n) => n,
        Err(e) => {
            let _ = fs::remove_file(&part_path);
            return Err(anyhow!(
                "复制模型文件失败 ({} -> {}): {e}",
                src.display(),
                dst.display()
            ));
        }
    };

    if copied != src_len {
        let _ = fs::remove_file(&part_path);
        return Err(anyhow!(
            "模型文件复制完整性校验失败 ({}): 期望 {} 字节，实际 {} 字节",
            dst.display(),
            src_len,
            copied
        ));
    }

    if dst.exists() {
        let _ = fs::remove_file(dst);
    }

    if let Err(e) = fs::rename(&part_path, dst) {
        let _ = fs::remove_file(&part_path);
        return Err(anyhow!(
            "原子替换模型文件失败 ({} -> {}): {e}",
            part_path.display(),
            dst.display()
        ));
    }

    fs::remove_file(src)
        .map_err(|e| anyhow!("删除源模型文件失败 ({}): {e}", src.display()))?;
    Ok(copied)
}

fn migrate_dir_recursive(
    src_dir: &Path,
    dst_dir: &Path,
    moved_files: &mut usize,
    skipped_files: &mut usize,
    moved_bytes: &mut u64,
) -> Result<()> {
    for entry in fs::read_dir(src_dir)
        .map_err(|e| anyhow!("读取源模型目录失败 ({}): {e}", src_dir.display()))?
    {
        let entry = entry?;
        let src_path = entry.path();
        let dst_path = dst_dir.join(entry.file_name());
        let file_type = entry.file_type()?;

        if file_type.is_dir() {
            migrate_dir_recursive(
                &src_path,
                &dst_path,
                moved_files,
                skipped_files,
                moved_bytes,
            )?;
            let _ = fs::remove_dir(&src_path);
        } else if file_type.is_file() {
            let dst_exists_non_empty = dst_path.is_file()
                && fs::metadata(&dst_path).map(|m| m.len() > 0).unwrap_or(false);
            if dst_exists_non_empty {
                *skipped_files += 1;
            } else {
                fs::create_dir_all(dst_dir).map_err(|e| {
                    anyhow!("创建目标模型目录失败 ({}): {e}", dst_dir.display())
                })?;
                let bytes = copy_verify_and_move_file(&src_path, &dst_path)?;
                *moved_files += 1;
                *moved_bytes += bytes;
            }
        }
    }
    Ok(())
}

fn migrate_models_between(
    models: &[ModelInfo],
    from_dir: &Path,
    to_dir: &Path,
) -> Result<ModelMigrationStats> {
    if !from_dir.is_dir() || paths_equal(from_dir, to_dir) {
        return Ok(ModelMigrationStats::default());
    }
    fs::create_dir_all(to_dir)
        .map_err(|e| anyhow!("创建目标模型根目录失败 ({}): {e}", to_dir.display()))?;

    let mut stats = ModelMigrationStats::default();
    for model in models {
        let src_model_dir = from_dir.join(&model.id);
        if !src_model_dir.is_dir() {
            continue;
        }
        let dst_model_dir = to_dir.join(&model.id);
        let mut model_moved_files = 0usize;
        let mut model_skipped_files = 0usize;
        let mut model_moved_bytes = 0u64;

        migrate_dir_recursive(
            &src_model_dir,
            &dst_model_dir,
            &mut model_moved_files,
            &mut model_skipped_files,
            &mut model_moved_bytes,
        )?;
        let _ = fs::remove_dir(&src_model_dir);

        if model_moved_files > 0 {
            stats.moved_models += 1;
            stats.moved_bytes += model_moved_bytes;
        } else if model_skipped_files > 0 {
            stats.skipped_models += 1;
        }
    }

    Ok(stats)
}

fn dir_or_file_size_excluding_internal(path: &Path) -> u64 {
    if path.is_file() {
        return path.metadata().map(|m| m.len()).unwrap_or(0);
    }
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with(".backup-")
                || name.starts_with(".staging-")
                || name.starts_with(".rollback-tmp-")
            {
                continue;
            }
            let p = entry.path();
            if p.is_file() {
                total += p.metadata().map(|m| m.len()).unwrap_or(0);
            } else if p.is_dir() {
                total += dir_or_file_size(&p);
            }
        }
    }
    total
}

fn dir_or_file_size(path: &Path) -> u64 {
    if path.is_file() {
        return path.metadata().map(|m| m.len()).unwrap_or(0);
    }
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                total += p.metadata().map(|m| m.len()).unwrap_or(0);
            } else if p.is_dir() {
                total += dir_or_file_size(&p);
            }
        }
    }
    total
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_custom_models_dir_persistence_and_reset() {
        let base_tmp = std::env::temp_dir().join(format!(
            "cinelingo_models_test_{}",
            uuid::Uuid::new_v4()
        ));
        let db_path = base_tmp.join("test.db");
        let default_dir = base_tmp.join("default_models");
        let runtime_dir = base_tmp.join("sherpa_runtime");
        let custom_dir = base_tmp.join("custom_models");

        let db = Arc::new(Database::open(&db_path).unwrap());
        let registry =
            ModelRegistry::new(default_dir.clone(), runtime_dir.clone(), Arc::clone(&db)).unwrap();
        assert_eq!(registry.base_dir(), default_dir);
        assert!(!registry.is_custom_base_dir());

        registry.set_base_dir(&custom_dir).unwrap();
        assert_eq!(registry.base_dir(), custom_dir);
        assert!(registry.is_custom_base_dir());
        assert_eq!(
            registry.model_dir("sensevoice-small-int8"),
            custom_dir.join("sensevoice-small-int8")
        );

        // Re-open registry with same DB to verify persistence across restarts
        let reloaded =
            ModelRegistry::new(default_dir.clone(), runtime_dir, Arc::clone(&db)).unwrap();
        assert_eq!(reloaded.base_dir(), custom_dir);
        assert!(reloaded.is_custom_base_dir());

        // Reset back to default
        reloaded.reset_base_dir().unwrap();
        assert_eq!(reloaded.base_dir(), default_dir);
        assert!(!reloaded.is_custom_base_dir());

        drop(reloaded);
        drop(registry);
        drop(db);
        let _ = fs::remove_dir_all(&base_tmp);
    }

    #[test]
    fn test_models_dir_migration_moves_files_and_skips_existing() {
        let base_tmp = std::env::temp_dir().join(format!(
            "cinelingo_models_migrate_test_{}",
            uuid::Uuid::new_v4()
        ));
        let db_path = base_tmp.join("test.db");
        let default_dir = base_tmp.join("default_models");
        let runtime_dir = base_tmp.join("sherpa_runtime");
        let custom_dir = base_tmp.join("custom_models");

        let db = Arc::new(Database::open(&db_path).unwrap());
        let registry =
            ModelRegistry::new(default_dir.clone(), runtime_dir, Arc::clone(&db)).unwrap();

        // Built-in model with nested tokenizer/vocab.json in default_dir
        let qwen_src = default_dir.join("qwen3-asr-0.6b-int8");
        fs::create_dir_all(qwen_src.join("tokenizer")).unwrap();
        let conv_bytes = b"fake-conv-frontend-onnx";
        let vocab_bytes = b"{\"hello\": 1}";
        fs::write(qwen_src.join("conv_frontend.onnx"), conv_bytes).unwrap();
        fs::write(qwen_src.join("tokenizer").join("vocab.json"), vocab_bytes).unwrap();

        // Built-in model present in BOTH default_dir and custom_dir (should be skipped)
        let vad_src = default_dir.join("silero-vad");
        let vad_dst = custom_dir.join("silero-vad");
        fs::create_dir_all(&vad_src).unwrap();
        fs::create_dir_all(&vad_dst).unwrap();
        fs::write(vad_src.join("silero_vad.onnx"), b"old-vad-bytes").unwrap();
        fs::write(vad_dst.join("silero_vad.onnx"), b"existing-vad-bytes").unwrap();

        // Unrelated directory in default_dir (must be left untouched)
        let unrelated_src = default_dir.join("unrelated-folder");
        fs::create_dir_all(&unrelated_src).unwrap();
        fs::write(unrelated_src.join("keep.txt"), b"do-not-touch").unwrap();

        let (new_path, stats) = registry
            .set_base_dir_with_migration(&custom_dir, true)
            .unwrap();
        assert_eq!(new_path, custom_dir);
        assert_eq!(registry.base_dir(), custom_dir);
        assert_eq!(stats.moved_models, 1);
        assert_eq!(stats.skipped_models, 1);
        assert_eq!(
            stats.moved_bytes,
            (conv_bytes.len() + vocab_bytes.len()) as u64
        );

        // Verify qwen model moved cleanly including nested file, and source dir removed
        assert_eq!(
            fs::read(custom_dir.join("qwen3-asr-0.6b-int8").join("conv_frontend.onnx")).unwrap(),
            conv_bytes
        );
        assert_eq!(
            fs::read(
                custom_dir
                    .join("qwen3-asr-0.6b-int8")
                    .join("tokenizer")
                    .join("vocab.json")
            )
            .unwrap(),
            vocab_bytes
        );
        assert!(!qwen_src.exists());

        // Verify existing silero-vad in destination was NOT overwritten and source left untouched
        assert_eq!(
            fs::read(vad_dst.join("silero_vad.onnx")).unwrap(),
            b"existing-vad-bytes"
        );
        assert_eq!(
            fs::read(vad_src.join("silero_vad.onnx")).unwrap(),
            b"old-vad-bytes"
        );

        // Verify unrelated folder was NOT moved
        assert_eq!(
            fs::read(unrelated_src.join("keep.txt")).unwrap(),
            b"do-not-touch"
        );
        assert!(!custom_dir.join("unrelated-folder").exists());

        // Legacy detection sees remaining silero-vad in default_dir, and clears once removed
        assert!(registry.has_default_dir_legacy_models());
        fs::remove_dir_all(&vad_src).unwrap();
        assert!(!registry.has_default_dir_legacy_models());

        drop(registry);
        drop(db);
        let _ = fs::remove_dir_all(&base_tmp);
    }

    #[test]
    fn test_vibrato_dictionaries_registered_with_direct_urls() {
        let base_tmp = std::env::temp_dir().join(format!(
            "cinelingo_vibrato_registry_test_{}",
            uuid::Uuid::new_v4()
        ));
        let db_path = base_tmp.join("test.db");
        let default_dir = base_tmp.join("default_models");
        let runtime_dir = base_tmp.join("sherpa_runtime");

        let db = Arc::new(Database::open(&db_path).unwrap());
        let registry =
            ModelRegistry::new(default_dir, runtime_dir, Arc::clone(&db)).unwrap();

        let unidic = registry.get_model("vibrato-unidic").expect("vibrato-unidic missing");
        assert_eq!(unidic.category, ModelCategory::Vad);
        assert!(unidic.is_vad);
        assert_eq!(unidic.entry_file, "system.dic.zst");
        assert_eq!(
            registry.build_download_url(&unidic.files[0]),
            "https://github.com/daac-tools/vibrato/releases/download/v0.5.0/unidic-cwj-3_1_1%2Bcompact.tar.xz"
        );

        let ipadic = registry.get_model("vibrato-ipadic").expect("vibrato-ipadic missing");
        assert_eq!(ipadic.category, ModelCategory::Vad);
        assert!(ipadic.is_vad);
        assert_eq!(ipadic.entry_file, "system.dic.zst");
        assert_eq!(
            registry.build_download_url(&ipadic.files[0]),
            "https://github.com/daac-tools/vibrato/releases/download/v0.5.0/ipadic-mecab-2_7_0.tar.xz"
        );

        drop(registry);
        drop(db);
        let _ = fs::remove_dir_all(&base_tmp);
    }

    #[test]
    fn test_custom_model_add_persist_and_remove() {
        let base_tmp = std::env::temp_dir().join(format!(
            "cinelingo_custom_reg_test_{}",
            uuid::Uuid::new_v4()
        ));
        let db_path = base_tmp.join("test.db");
        let default_dir = base_tmp.join("default_models");
        let runtime_dir = base_tmp.join("sherpa_runtime");
        let db = Arc::new(Database::open(&db_path).unwrap());
        let registry =
            ModelRegistry::new(default_dir.clone(), runtime_dir.clone(), Arc::clone(&db)).unwrap();

        let files = vec![ModelFileSpec {
            filename: "ggml-custom.bin".into(),
            hf_repo: "example/custom-whisper".into(),
            hf_path: "ggml-custom.bin".into(),
        }];
        let rec = CustomModelRecord {
            id: "hf-example-custom-whisper".into(),
            name: "Custom Whisper".into(),
            engine: "whisper-rs".into(),
            category: "small".into(),
            precision: "Q5_0".into(),
            supported_languages: "English".into(),
            short_lang_hint: "EN".into(),
            default_language_hint: Some("en".into()),
            description: "Custom HF model".into(),
            size_label: "~100 MB".into(),
            ram_hint: "0.5 GB".into(),
            recommended_for: "Testing".into(),
            entry_file: "ggml-custom.bin".into(),
            files_json: serde_json::to_string(&files).unwrap(),
            hf_repo: "example/custom-whisper".into(),
            hf_revision: "main".into(),
            created_at: "2026-12-31T00:00:00Z".into(),
        };

        let added = registry.add_custom_model(rec.clone()).unwrap();
        assert!(added.is_custom_model);
        assert_eq!(added.hf_repo.as_deref(), Some("example/custom-whisper"));
        assert!(registry.get_model(&rec.id).is_some());

        // Built-in vibrato dicts must not have hf_repo
        assert!(registry.get_model("vibrato-unidic").unwrap().hf_repo.is_none());
        assert!(registry.get_model("vibrato-ipadic").unwrap().hf_repo.is_none());
        // Built-in HF models must have hf_repo
        assert_eq!(
            registry.get_model("whisper-small-q8_0").unwrap().hf_repo.as_deref(),
            Some("ggerganov/whisper.cpp")
        );

        // Reload registry and verify custom model persisted
        let reloaded =
            ModelRegistry::new(default_dir.clone(), runtime_dir, Arc::clone(&db)).unwrap();
        assert!(reloaded.get_model(&rec.id).is_some());

        // Cannot remove built-in model
        assert!(reloaded.remove_custom_model("whisper-small-q8_0", false).is_err());

        // Remove custom model including files
        let dir = reloaded.model_dir(&rec.id);
        fs::create_dir_all(dir.join(".backup-old")).unwrap();
        fs::write(dir.join("ggml-custom.bin"), b"weights").unwrap();
        reloaded.remove_custom_model(&rec.id, true).unwrap();
        assert!(reloaded.get_model(&rec.id).is_none());
        assert!(!dir.exists());

        drop(reloaded);
        drop(registry);
        drop(db);
        let _ = fs::remove_dir_all(&base_tmp);
    }

    #[test]
    fn test_staged_upgrade_rollback_and_cleanup() {
        let base_tmp = std::env::temp_dir().join(format!(
            "cinelingo_upgrade_test_{}",
            uuid::Uuid::new_v4()
        ));
        let db_path = base_tmp.join("test.db");
        let default_dir = base_tmp.join("default_models");
        let runtime_dir = base_tmp.join("sherpa_runtime");
        let db = Arc::new(Database::open(&db_path).unwrap());
        let registry = ModelRegistry::new(default_dir, runtime_dir, Arc::clone(&db)).unwrap();

        let model_id = "whisper-small-q8_0";
        let model_dir = registry.model_dir(model_id);
        fs::create_dir_all(&model_dir).unwrap();
        fs::write(model_dir.join("ggml-small-q8_0.bin"), b"v1-weights").unwrap();
        db.upsert_model_version(&ModelVersionRecord {
            model_id: model_id.into(),
            hf_repo: "ggerganov/whisper.cpp".into(),
            tracked_revision: "main".into(),
            pinned: false,
            installed_commit_sha: Some("1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".into()),
            installed_files_json: "[]".into(),
            installed_at: "2026-12-30T00:00:00Z".into(),
            backup_commit_sha: None,
            backup_dir_name: None,
            backup_bytes: 0,
            remote_commit_sha: Some("2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb".into()),
            remote_checked_at: Some("2026-12-31T00:00:00Z".into()),
            has_update: true,
        })
        .unwrap();

        let staging = model_dir.join(".staging-2222222");
        fs::create_dir_all(&staging).unwrap();
        fs::write(staging.join("ggml-small-q8_0.bin"), b"v2-new-weights").unwrap();
        let new_snaps = vec![ModelFileSnapshot {
            hf_path: "ggml-small-q8_0.bin".into(),
            filename: "ggml-small-q8_0.bin".into(),
            oid: "oid-v2".into(),
            size: 14,
        }];

        registry
            .apply_staged_upgrade(
                model_id,
                &staging,
                "2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                &new_snaps,
                true,
            )
            .unwrap();

        assert_eq!(
            fs::read(model_dir.join("ggml-small-q8_0.bin")).unwrap(),
            b"v2-new-weights"
        );
        assert!(!staging.exists());
        let st_after = registry
            .list_status()
            .into_iter()
            .find(|m| m.id == model_id)
            .unwrap();
        assert!(!st_after.has_update);
        assert!(st_after.has_backup);
        assert_eq!(st_after.backup_bytes, 10);
        assert_eq!(st_after.disk_bytes, 14);

        // Rollback restores v1 weights and clears backup
        registry.rollback_model_version(model_id).unwrap();
        assert_eq!(
            fs::read(model_dir.join("ggml-small-q8_0.bin")).unwrap(),
            b"v1-weights"
        );
        let st_rolled = registry
            .list_status()
            .into_iter()
            .find(|m| m.id == model_id)
            .unwrap();
        assert!(!st_rolled.has_backup);
        assert_eq!(st_rolled.backup_bytes, 0);
        assert_eq!(
            st_rolled.installed_commit_sha.as_deref(),
            Some("1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        );

        // Upgrade again and test cleanup_model_backup
        let staging2 = model_dir.join(".staging-3333333");
        fs::create_dir_all(&staging2).unwrap();
        fs::write(staging2.join("ggml-small-q8_0.bin"), b"v3-weights-123").unwrap();
        registry
            .apply_staged_upgrade(
                model_id,
                &staging2,
                "3333333ccccccccccccccccccccccccccccccccc",
                &new_snaps,
                true,
            )
            .unwrap();
        let freed = registry.cleanup_model_backup(model_id).unwrap();
        assert_eq!(freed, 10);
        let st_clean = registry
            .list_status()
            .into_iter()
            .find(|m| m.id == model_id)
            .unwrap();
        assert!(!st_clean.has_backup);
        assert_eq!(st_clean.backup_bytes, 0);

        drop(registry);
        drop(db);
        let _ = fs::remove_dir_all(&base_tmp);
    }
}
