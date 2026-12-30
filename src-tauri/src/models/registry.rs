use crate::{asr::AsrEngineKind, db::Database};
use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use std::{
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
    models: Vec<ModelInfo>,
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
            },
        ];

        Ok(Self {
            default_dir,
            sherpa_runtime_dir,
            base_dir: RwLock::new(active_dir),
            db,
            models,
        })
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
        self.models.iter().any(|m| {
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
        let stats = if migrate && !paths_equal(&old_dir, &target) {
            migrate_models_between(&self.models, &old_dir, &target)?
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
        let stats = if migrate && !paths_equal(&old_dir, &self.default_dir) {
            migrate_models_between(&self.models, &old_dir, &self.default_dir)?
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
        migrate_models_between(&self.models, &self.default_dir, &target)
    }

    pub fn model_dir(&self, model_id: &str) -> PathBuf {
        self.base_dir().join(model_id)
    }

    pub fn get_model(&self, model_id: &str) -> Option<&ModelInfo> {
        self.models.iter().find(|m| m.id == model_id)
    }

    pub fn build_download_url(&self, spec: &ModelFileSpec) -> String {
        if spec.hf_path.starts_with("https://") || spec.hf_path.starts_with("http://") {
            return spec.hf_path.clone();
        }
        format!(
            "https://huggingface.co/{}/resolve/main/{}",
            spec.hf_repo, spec.hf_path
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
                    return Err(anyhow!("Whisper 模型请选择 .bin / .gguf 模型文件"));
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
            dir_or_file_size(&dir)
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

    pub fn list_status(&self) -> Vec<ModelStatusDto> {
        self.models
            .iter()
            .map(|info| {
                let (downloaded, disk_bytes, local_path, is_custom_path) =
                    self.is_model_ready(info);
                ModelStatusDto {
                    id: info.id.clone(),
                    name: info.name.clone(),
                    engine: info.engine.clone(),
                    category: info.category.clone(),
                    precision: info.precision.clone(),
                    is_vad: info.is_vad,
                    gpu_support: info.gpu_support.clone(),
                    supported_languages: info.supported_languages.clone(),
                    short_lang_hint: info.short_lang_hint.clone(),
                    default_language_hint: info.default_language_hint.clone(),
                    description: info.description.clone(),
                    size_label: info.size_label.clone(),
                    ram_hint: info.ram_hint.clone(),
                    recommended_for: info.recommended_for.clone(),
                    downloaded,
                    disk_bytes,
                    local_path: local_path.to_string_lossy().to_string(),
                    is_custom_path,
                }
            })
            .collect()
    }

    pub fn delete_model(&self, model_id: &str) -> Result<()> {
        let key = format!("custom_model_path:{model_id}");
        let _ = self.db.delete_setting(&key);
        let dir = self.model_dir(model_id);
        if dir.exists() {
            fs::remove_dir_all(&dir)?;
        }
        Ok(())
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
}
