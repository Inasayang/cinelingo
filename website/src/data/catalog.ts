export type Locale = "zh" | "en" | "ja";

export type ModelCategory = "small" | "medium" | "large" | "addon";

export type HardwareProfile = "nvidia" | "amd-intel" | "cpu-only";

export type BuildVariantId = "cuda-directml" | "directml-cpu" | "vulkan-directml";

export type ModelSourceType = "huggingface" | "github";

export interface ModelFileEntry {
  filename: string;
  hfRepo: string;
  hfPath: string;
}

export interface AsrModelEntry {
  id: string;
  name: string;
  engine: string;
  category: ModelCategory;
  precision: string;
  sizeLabel: string;
  sizeMb: number;
  ramHint: string;
  backend: string;
  sourceType: ModelSourceType;
  repo: string;
  files: ModelFileEntry[];
  languages: Record<Locale, string>;
  recommendedFor: Record<Locale, string>;
  description: Record<Locale, string>;
  hardwareTags: HardwareProfile[];
}

export interface InstallerPackage {
  id: string;
  format: "NSIS (.exe)" | "MSI (.msi)" | "Android (.apk)";
  filename: string;
  version: string;
  sizeLabel: string;
  sha256: string;
  downloadUrl?: string;
  isLive?: boolean;
  variantId: BuildVariantId;
  recommended?: boolean;
  title: Record<Locale, string>;
  subtitle: Record<Locale, string>;
  notes: Record<Locale, string>;
}

export interface SourceBuildPreset {
  id: BuildVariantId;
  label: Record<Locale, string>;
  summary: Record<Locale, string>;
  devCommand: string;
  buildCommand: string;
  requirement: Record<Locale, string>;
}

export interface SampleSubtitleLine {
  id: string;
  timeLabel: string;
  startSec: number;
  endSec: number;
  lang: "ja" | "en";
  translation: Record<Locale, string>;
  tokens: Array<{
    surface: string;
    reading?: string;
    startSec: number;
  }>;
  defaultNote?: string;
}

export const GITHUB_REPO_OWNER = "Inasayang";
export const GITHUB_REPO_NAME = "cinelingo";
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/`;
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;
export const GITHUB_API_RELEASES_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases?per_page=5`;

export const ASR_MODELS: AsrModelEntry[] = [
  {
    id: "tinyasr-en-int4",
    name: "TinyASR English+ (INT4)",
    engine: "TinyASR",
    category: "small",
    precision: "INT4",
    sizeLabel: "~33 MB",
    sizeMb: 33,
    ramHint: "50 - 80 MB",
    backend: "CPU SIMD",
    sourceType: "huggingface",
    repo: "TelegramMessenger/TinyASR",
    files: [
      {
        filename: "en-es-it-pt.tzf.gz",
        hfRepo: "TelegramMessenger/TinyASR",
        hfPath: "models/en-es-it-pt.tzf.gz",
      },
      {
        filename: "silero_vad.onnx.gz",
        hfRepo: "TelegramMessenger/TinyASR",
        hfPath: "models/silero_vad.onnx.gz",
      },
    ],
    languages: {
      zh: "英语 / 西班牙语 / 意大利语 / 葡萄牙语",
      en: "English / Spanish / Italian / Portuguese",
      ja: "英語 / スペイン語 / イタリア語 / ポルトガル語",
    },
    recommendedFor: {
      zh: "无独显笔记本 · 极速英语精听",
      en: "CPU-only laptops · instant English shadowing",
      ja: "GPUなし環境 · 超高速な英語精聴",
    },
    description: {
      zh: "纯 Rust INT4 Zipformer 超轻量语音模型，仅 33 MB，纯 CPU SIMD 极速推理，自带标点、大小写与词级时间戳。",
      en: "Pure-Rust INT4 Zipformer model at ~33 MB. Runs at high speed on CPU SIMD with punctuation, casing, and word-level timestamps.",
      ja: "約33 MB の純 Rust INT4 Zipformer モデル。CPU SIMD で高速推論し、句読点・単語タイムスタンプに対応。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "tinyasr-zh-int4",
    name: "TinyASR 中文 (INT4)",
    engine: "TinyASR",
    category: "small",
    precision: "INT4",
    sizeLabel: "~37 MB",
    sizeMb: 37,
    ramHint: "50 - 80 MB",
    backend: "CPU SIMD",
    sourceType: "huggingface",
    repo: "TelegramMessenger/TinyASR",
    files: [
      {
        filename: "zh.tzf.gz",
        hfRepo: "TelegramMessenger/TinyASR",
        hfPath: "models/zh.tzf.gz",
      },
      {
        filename: "silero_vad.onnx.gz",
        hfRepo: "TelegramMessenger/TinyASR",
        hfPath: "models/silero_vad.onnx.gz",
      },
    ],
    languages: {
      zh: "中文（普通话）",
      en: "Mandarin Chinese",
      ja: "中国語（普通話）",
    },
    recommendedFor: {
      zh: "轻薄本 · 中文快速离线转写",
      en: "Thin laptops · fast offline Mandarin",
      ja: "軽量ノートPC · 中国語の高速オフライン認識",
    },
    description: {
      zh: "仅 37 MB 的超轻量纯 Rust 中文模型，低内存占用，支持标点恢复与字级时间定位。",
      en: "Ultra-light 37 MB pure-Rust Mandarin model with minimal RAM usage, punctuation, and character timestamps.",
      ja: "わずか 37 MB の超軽量中国語モデル。低メモリ消費で句読点と文字タイムスタンプを出力。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "tinyasr-ja-int4",
    name: "TinyASR 日语 (INT4)",
    engine: "TinyASR",
    category: "small",
    precision: "INT4",
    sizeLabel: "~39 MB",
    sizeMb: 39,
    ramHint: "50 - 80 MB",
    backend: "CPU SIMD",
    sourceType: "huggingface",
    repo: "TelegramMessenger/TinyASR",
    files: [
      {
        filename: "ja.tzf.gz",
        hfRepo: "TelegramMessenger/TinyASR",
        hfPath: "models/ja.tzf.gz",
      },
      {
        filename: "silero_vad.onnx.gz",
        hfRepo: "TelegramMessenger/TinyASR",
        hfPath: "models/silero_vad.onnx.gz",
      },
    ],
    languages: {
      zh: "日语（日本語）",
      en: "Japanese",
      ja: "日本語",
    },
    recommendedFor: {
      zh: "无独显 · 日语轻量化快速听写",
      en: "CPU-only · lightweight Japanese dictation",
      ja: "GPUなし · 軽量な日本語ディクテーション",
    },
    description: {
      zh: "仅 39 MB 的纯 Rust INT4 日语模型，配合 Vibrato 振假名词典即可在老旧设备上流畅精听。",
      en: "Compact 39 MB pure-Rust Japanese model. Pairs with Vibrato Furigana on modest hardware.",
      ja: "約39 MB の日本語モデル。Vibrato ふりがな辞書と組み合わせて軽快に学習可能。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "sensevoice-small-int8",
    name: "SenseVoice-Small (INT8)",
    engine: "SenseVoice",
    category: "small",
    precision: "INT8",
    sizeLabel: "~228 MB",
    sizeMb: 228,
    ramHint: "0.5 - 0.8 GB",
    backend: "DirectML GPU / CPU",
    sourceType: "huggingface",
    repo: "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17",
    files: [
      {
        filename: "model.int8.onnx",
        hfRepo: "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17",
        hfPath: "model.int8.onnx",
      },
      {
        filename: "tokens.txt",
        hfRepo: "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17",
        hfPath: "tokens.txt",
      },
    ],
    languages: {
      zh: "中文 / 英语 / 日语 / 韩语 / 粤语",
      en: "Chinese / English / Japanese / Korean / Cantonese",
      ja: "中国語 / 英語 / 日本語 / 韓国語 / 広東語",
    },
    recommendedFor: {
      zh: "东亚语种与中英混合 · 极速出字",
      en: "East Asian & code-switched speech · ultra fast",
      ja: "東アジア言語・混在音声 · 超高速文字起こし",
    },
    description: {
      zh: "轻量 ONNX INT8 模型，支持 Windows DirectML GPU 原生加速（免装 CUDA SDK），内置 CTC 帧级时间戳校准。",
      en: "Lightweight ONNX INT8 engine accelerated via Windows DirectML (no SDK required) with CTC frame-level timestamps.",
      ja: "Windows 標準の DirectML GPU 加速に対応した軽量 ONNX INT8 モデル。CTC タイムスタンプ補正内蔵。",
    },
    hardwareTags: ["amd-intel", "nvidia", "cpu-only"],
  },
  {
    id: "whisper-small-q8_0",
    name: "Whisper Small (Q8_0)",
    engine: "Whisper (whisper-rs)",
    category: "small",
    precision: "Q8_0",
    sizeLabel: "~264 MB",
    sizeMb: 264,
    ramHint: "0.6 - 0.9 GB",
    backend: "CUDA / Vulkan / CPU",
    sourceType: "huggingface",
    repo: "ggerganov/whisper.cpp",
    files: [
      {
        filename: "ggml-small-q8_0.bin",
        hfRepo: "ggerganov/whisper.cpp",
        hfPath: "ggml-small-q8_0.bin",
      },
    ],
    languages: {
      zh: "英语为主 · 兼容常见欧洲语言",
      en: "English-first · common European languages",
      ja: "英語中心 · 主要欧州言語対応",
    },
    recommendedFor: {
      zh: "清晰英语演讲 · 快速试听",
      en: "Clear English talks & lectures",
      ja: "明瞭な英語スピーチ・講義の試聴",
    },
    description: {
      zh: "8-bit 量化轻量 Whisper 模型，响应迅速，支持逐词时间戳点击跳词。",
      en: "8-bit quantized Whisper Small offering snappy turnaround and clickable word-level timing.",
      ja: "8-bit 量子化の軽量 Whisper。軽快な応答で単語クリックシークに対応。",
    },
    hardwareTags: ["nvidia", "amd-intel", "cpu-only"],
  },
  {
    id: "parakeet-tdt-0.6b-v3-int8",
    name: "NVIDIA Parakeet TDT 0.6B v3 (INT8)",
    engine: "Parakeet TDT",
    category: "medium",
    precision: "INT8",
    sizeLabel: "~630 MB",
    sizeMb: 630,
    ramHint: "1.1 - 1.5 GB",
    backend: "DirectML GPU",
    sourceType: "huggingface",
    repo: "istupakov/parakeet-tdt-0.6b-v3-onnx",
    files: [
      {
        filename: "encoder-model.int8.onnx",
        hfRepo: "istupakov/parakeet-tdt-0.6b-v3-onnx",
        hfPath: "encoder-model.int8.onnx",
      },
      {
        filename: "decoder_joint-model.int8.onnx",
        hfRepo: "istupakov/parakeet-tdt-0.6b-v3-onnx",
        hfPath: "decoder_joint-model.int8.onnx",
      },
      {
        filename: "vocab.txt",
        hfRepo: "istupakov/parakeet-tdt-0.6b-v3-onnx",
        hfPath: "vocab.txt",
      },
      {
        filename: "config.json",
        hfRepo: "istupakov/parakeet-tdt-0.6b-v3-onnx",
        hfPath: "config.json",
      },
    ],
    languages: {
      zh: "英语 + 24 种欧洲语言（法/德/西/意/俄等）",
      en: "English + 24 European languages",
      ja: "英語 + 欧州24言語（仏・独・西・伊・露など）",
    },
    recommendedFor: {
      zh: "英语美剧 / 播客精听首选",
      en: "Flagship choice for English drama & podcasts",
      ja: "英語・海外ドラマ・ポッドキャスト精聴の定番",
    },
    description: {
      zh: "FastConformer-TDT 架构，Encoder 直连 DirectML GPU，自带精准标点、大小写与词级时间戳，几乎无静音复读幻觉。",
      en: "FastConformer-TDT accelerated via DirectML GPU with crisp punctuation, word timestamps, and virtually zero silence hallucination.",
      ja: "FastConformer-TDT を DirectML GPU で高速実行。高精度な句読点・単語時刻付きで無音時の幻聴を抑制。",
    },
    hardwareTags: ["amd-intel", "nvidia"],
  },
  {
    id: "kotoba-whisper-v2.0-q5_0",
    name: "Kotoba-Whisper v2.0 (Q5_0)",
    engine: "Whisper (whisper-rs)",
    category: "medium",
    precision: "Q5_0",
    sizeLabel: "~538 MB",
    sizeMb: 538,
    ramHint: "1.0 - 1.4 GB",
    backend: "CUDA / Vulkan / CPU",
    sourceType: "huggingface",
    repo: "kotoba-tech/kotoba-whisper-v2.0-ggml",
    files: [
      {
        filename: "ggml-kotoba-whisper-v2.0-q5_0.bin",
        hfRepo: "kotoba-tech/kotoba-whisper-v2.0-ggml",
        hfPath: "ggml-kotoba-whisper-v2.0-q5_0.bin",
      },
    ],
    languages: {
      zh: "日语专精（日本語）",
      en: "Japanese specialist",
      ja: "日本語特化",
    },
    recommendedFor: {
      zh: "日剧 / 动漫 / NHK / 日语播客主力",
      en: "Anime, J-drama, NHK & Japanese podcasts",
      ja: "アニメ / ドラマ / NHK / 日本語ポッドキャスト最有力",
    },
    description: {
      zh: "基于 Whisper Large-v3 针对日语蒸馏微调，固有名词、口语缩略与汉字还原度显著优于通用模型。",
      en: "Distilled from Whisper Large-v3 specifically for Japanese—superior accuracy on colloquial contractions and proper nouns.",
      ja: "Whisper Large-v3 を日本語特化で蒸留微調整。固有名詞や口語表現の再現性が大幅に向上。",
    },
    hardwareTags: ["nvidia", "amd-intel"],
  },
  {
    id: "whisper-large-v3-turbo-q5_0",
    name: "Whisper Large-v3-Turbo (Q5_0)",
    engine: "Whisper (whisper-rs)",
    category: "medium",
    precision: "Q5_0",
    sizeLabel: "~574 MB",
    sizeMb: 574,
    ramHint: "1.0 - 1.4 GB",
    backend: "CUDA / Vulkan / CPU",
    sourceType: "huggingface",
    repo: "ggerganov/whisper.cpp",
    files: [
      {
        filename: "ggml-large-v3-turbo-q5_0.bin",
        hfRepo: "ggerganov/whisper.cpp",
        hfPath: "ggml-large-v3-turbo-q5_0.bin",
      },
    ],
    languages: {
      zh: "99 种多语种通用（英/法/德/西/日/中等）",
      en: "99 languages multilingual",
      ja: "99言語マルチリンガル対応",
    },
    recommendedFor: {
      zh: "多语种日常精听 · 速度与精度均衡",
      en: "Balanced daily multilingual study",
      ja: "多言語の日常精聴 · 速度と精度の好バランス",
    },
    description: {
      zh: "5-bit 量化 large-v3-turbo，中等体积即可获得接近旗舰大模型的识别准确率。",
      en: "5-bit quantized large-v3-turbo delivering near-flagship accuracy in a compact 574 MB footprint.",
      ja: "5-bit 量子化 large-v3-turbo。中容量ながら大規模モデルに迫る認識精度を実現。",
    },
    hardwareTags: ["nvidia", "amd-intel"],
  },
  {
    id: "whisper-large-v3-turbo-q8_0",
    name: "Whisper Large-v3-Turbo (Q8_0)",
    engine: "Whisper (whisper-rs)",
    category: "large",
    precision: "Q8_0",
    sizeLabel: "~874 MB",
    sizeMb: 874,
    ramHint: "1.2 - 1.8 GB",
    backend: "CUDA / Vulkan / CPU",
    sourceType: "huggingface",
    repo: "ggerganov/whisper.cpp",
    files: [
      {
        filename: "ggml-large-v3-turbo-q8_0.bin",
        hfRepo: "ggerganov/whisper.cpp",
        hfPath: "ggml-large-v3-turbo-q8_0.bin",
      },
    ],
    languages: {
      zh: "99 种多语种高精识别",
      en: "99 languages high-precision",
      ja: "99言語・高精度認識",
    },
    recommendedFor: {
      zh: "长难句与连读弱读精听 · 综合旗舰",
      en: "Connected speech & complex sentences",
      ja: "長文・リエゾン精聴の主力フラッグシップ",
    },
    description: {
      zh: "8-bit 高精度量化版本，近无损保留连读弱读细节与词级时间戳定位。",
      en: "8-bit near-lossless quantization preserving subtle connected speech and exact word timing.",
      ja: "8-bit 高精度量子化。リンキングや弱形の細部と単語タイムスタンプを高精度に保持。",
    },
    hardwareTags: ["nvidia", "amd-intel"],
  },
  {
    id: "qwen3-asr-0.6b-int8",
    name: "Qwen3-ASR-0.6B (INT8)",
    engine: "Qwen3-ASR (sherpa-onnx)",
    category: "large",
    precision: "INT8",
    sizeLabel: "~940 MB",
    sizeMb: 940,
    ramHint: "1.4 - 2.0 GB",
    backend: "CPU (隔离 sherpa-onnx)",
    sourceType: "huggingface",
    repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
    files: [
      {
        filename: "conv_frontend.onnx",
        hfRepo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        hfPath: "conv_frontend.onnx",
      },
      {
        filename: "encoder.int8.onnx",
        hfRepo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        hfPath: "encoder.int8.onnx",
      },
      {
        filename: "decoder.int8.onnx",
        hfRepo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        hfPath: "decoder.int8.onnx",
      },
      {
        filename: "tokenizer/vocab.json",
        hfRepo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        hfPath: "tokenizer/vocab.json",
      },
      {
        filename: "tokenizer/merges.txt",
        hfRepo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        hfPath: "tokenizer/merges.txt",
      },
      {
        filename: "tokenizer/tokenizer_config.json",
        hfRepo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        hfPath: "tokenizer/tokenizer_config.json",
      },
    ],
    languages: {
      zh: "中文（含方言）/ 中英混 / 英语 / 日语 / 韩语等 30+ 语种",
      en: "Chinese (dialects) / Code-switched CN-EN / 30+ languages",
      ja: "中国語（方言含む）/ 中英混在 / 日本語・韓国語など30+言語",
    },
    recommendedFor: {
      zh: "中英夹杂技术视频 · 复杂中文语境",
      en: "Bilingual tech videos & complex Chinese context",
      ja: "中英混在の技術動画・複雑な中国語文脈",
    },
    description: {
      zh: "端到端语音编码器 + Qwen3 0.6B 解码器，擅长上下文纠错与技术术语，下载时自动隔离部署 sherpa-onnx 运行库。",
      en: "End-to-end speech encoder + Qwen3 0.6B decoder excelling at technical terms and context repair via isolated sherpa-onnx runtime.",
      ja: "Qwen3 0.6B デコーダで文脈補正や専門用語に強い。専用の分離ディレクトリへ sherpa-onnx を自動配置。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "whisper-large-v3-q5_0",
    name: "Whisper Large-v3 (Q5_0)",
    engine: "Whisper (whisper-rs)",
    category: "large",
    precision: "Q5_0",
    sizeLabel: "~1.08 GB",
    sizeMb: 1080,
    ramHint: "1.6 - 2.2 GB",
    backend: "CUDA / Vulkan / CPU",
    sourceType: "huggingface",
    repo: "ggerganov/whisper.cpp",
    files: [
      {
        filename: "ggml-large-v3-q5_0.bin",
        hfRepo: "ggerganov/whisper.cpp",
        hfPath: "ggml-large-v3-q5_0.bin",
      },
    ],
    languages: {
      zh: "99 种全语种 · 重口音与嘈杂影视对白",
      en: "All 99 languages · heavy accents & noisy dialogue",
      ja: "99言語 · 強い訛りやノイズのある映画音声",
    },
    recommendedFor: {
      zh: "重口音影视 / 小语种 / 学术演讲",
      en: "Heavy accents, rare languages & academic lectures",
      ja: "訛りの強い海外ドラマ・学術講演",
    },
    description: {
      zh: "完整 32 层解码器深度，在复杂背景配乐、多人重叠对白与重口音场景下表现最稳健。",
      en: "Full 32-layer decoder depth built for noisy soundtracks, overlapping film dialogue, and heavy regional accents.",
      ja: "フル32層デコーダ構成。BGMや雑音の多い映画セリフや強い訛りでも安定した精度を発揮。",
    },
    hardwareTags: ["nvidia"],
  },
  {
    id: "silero-vad",
    name: "Silero VAD",
    engine: "ONNX VAD",
    category: "addon",
    precision: "ONNX",
    sizeLabel: "~2 MB",
    sizeMb: 2,
    ramHint: "< 50 MB",
    backend: "CPU 极轻",
    sourceType: "huggingface",
    repo: "onnx-community/silero-vad",
    files: [
      {
        filename: "silero_vad.onnx",
        hfRepo: "onnx-community/silero-vad",
        hfPath: "onnx/model.onnx",
      },
    ],
    languages: {
      zh: "全语种通用语音端点检测",
      en: "Language-agnostic voice activity detection",
      ja: "全言語共通の音声区間検出",
    },
    recommendedFor: {
      zh: "全引擎共用 · 自然断句与消除静音幻觉",
      en: "Recommended for all engines · natural sentence breaks",
      ja: "全エンジン推奨 · 自然な文区切りと幻聴防止",
    },
    description: {
      zh: "2 MB 高精度语音端点检测组件，全引擎共用，按自然停顿智能切分语音段，避免长静音引发重复字幕。",
      en: "2 MB voice activity detector shared across all engines for natural sentence boundaries and silence suppression.",
      ja: "わずか 2 MB の音声区間検出モデル。自然な間合いで音声を区切り、無音区間の誤認識を防ぎます。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "vibrato-unidic",
    name: "Vibrato UniDic (CWJ 3.1.1)",
    engine: "Vibrato (Rust NLP)",
    category: "addon",
    precision: "UniDic",
    sizeLabel: "~24 MB",
    sizeMb: 24,
    ramHint: "~180 MB",
    backend: "CPU 纯 Rust",
    sourceType: "github",
    repo: "daac-tools/vibrato",
    files: [
      {
        filename: "unidic-cwj-3_1_1+compact.tar.xz",
        hfRepo: "daac-tools/vibrato",
        hfPath:
          "https://github.com/daac-tools/vibrato/releases/download/v0.5.0/unidic-cwj-3_1_1%2Bcompact.tar.xz",
      },
    ],
    languages: {
      zh: "日语汉字振假名（97–98.5% 准确率）",
      en: "Japanese Furigana dictionary (97–98.5% accuracy)",
      ja: "日本語ふりがな辞書（精度 97–98.5%）",
    },
    recommendedFor: {
      zh: "日语精听振假名主力推荐",
      en: "Primary recommendation for Japanese Furigana",
      ja: "日本語ふりがなの標準推奨辞書",
    },
    description: {
      zh: "日本国立国语研究所现代日语形态素词典，自动剥离送假名并智能防误伤中文，在列表与悬浮字幕同步显示 <ruby>。",
      en: "NINJAL modern Japanese morphological dictionary with okurigana stripping and CJK safeguard for <ruby> overlays.",
      ja: "国立国語研究所 UniDic 現代日本語辞書。送り仮名を自動分離し、中国語誤付与を防ぎつつ <ruby> を表示。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "cohere-transcribe-2.0-nano-int8",
    name: "Cohere Transcribe 2.0 Nano (INT8)",
    engine: "sherpa-onnx",
    category: "large",
    precision: "INT8",
    sizeLabel: "~911 MB",
    sizeMb: 911,
    ramHint: "~1.4 GB",
    backend: "CPU (sherpa-onnx)",
    sourceType: "huggingface",
    repo: "csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8",
    files: [
      { filename: "cohere-encoder.int8.onnx", hfRepo: "csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8", hfPath: "cohere-encoder.int8.onnx" },
      { filename: "cohere-decoder.int8.onnx", hfRepo: "csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8", hfPath: "cohere-decoder.int8.onnx" },
      { filename: "tokens.txt", hfRepo: "csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8", hfPath: "tokens.txt" },
    ],
    languages: {
      zh: "14 语种（中/英/日/韩/法/德/西/意/葡/荷/波/阿/希/越）",
      en: "14 languages (ZH/EN/JA/KO/FR/DE/ES/IT/PT/NL/PL/AR/EL/VI)",
      ja: "14 言語（中/英/日/韓/仏/独/西/伊/葡/蘭/波/亜/希/越）",
    },
    recommendedFor: {
      zh: "多语种高精度精听 · 内置标点与 ITN",
      en: "High-accuracy multilingual · built-in punct & ITN",
      ja: "多言語高精度 · 句読点・ITN 内蔵",
    },
    description: {
      zh: "Cohere Labs Transcribe 2.0 Nano 官方 sherpa-onnx INT8 量化版，共用隔离运行库。",
      en: "Cohere Labs Transcribe 2.0 Nano exported for sherpa-onnx (INT8), sharing the isolated runtime.",
      ja: "Cohere Labs Transcribe 2.0 Nano の sherpa-onnx INT8 量子化版。分離ランタイムを共用。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "cohere-transcribe-2.0-nano-gguf",
    name: "Cohere Transcribe 2.0 Nano (GGUF Q4_K_M)",
    engine: "llama-server (GGUF)",
    category: "medium",
    precision: "Q4_K_M",
    sizeLabel: "~418 MB",
    sizeMb: 418,
    ramHint: "~900 MB",
    backend: "GPU/CPU (llama-server)",
    sourceType: "huggingface",
    repo: "ggml-org/cohere-transcribe-2.0-nano-GGUF",
    files: [
      { filename: "cohere-transcribe-2.0-nano-Q4_K_M.gguf", hfRepo: "ggml-org/cohere-transcribe-2.0-nano-GGUF", hfPath: "cohere-transcribe-2.0-nano-Q4_K_M.gguf" },
      { filename: "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf", hfRepo: "ggml-org/cohere-transcribe-2.0-nano-GGUF", hfPath: "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf" },
    ],
    languages: {
      zh: "14 语种（中/英/日/韩/法/德/西/意/葡/荷/波/阿/希/越）",
      en: "14 languages (ZH/EN/JA/KO/FR/DE/ES/IT/PT/NL/PL/AR/EL/VI)",
      ja: "14 言語（中/英/日/韓/仏/独/西/伊/葡/蘭/波/亜/希/越）",
    },
    recommendedFor: {
      zh: "GGUF 生态 · 低体积多语种识别",
      en: "GGUF ecosystem · compact multilingual ASR",
      ja: "GGUF 対応 · 省容量多言語認識",
    },
    description: {
      zh: "ggml-org 官方 GGUF 量化版（主模型 Q4_K_M + mmproj Q8_0），自动拉取隔离 llama-runtime 运行。",
      en: "Official ggml-org GGUF pair (Q4_K_M + mmproj Q8_0), run via auto-downloaded isolated llama-server.",
      ja: "ggml-org 公式 GGUF ペア（Q4_K_M + mmproj Q8_0）。自動取得される分離 llama-server で推論。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "gtcrn-simple",
    name: "GTCRN Simple (语音降噪增强)",
    engine: "ONNX Runtime",
    category: "addon",
    precision: "ONNX",
    sizeLabel: "~0.5 MB",
    sizeMb: 0.5,
    ramHint: "< 40 MB",
    backend: "CPU 纯 Rust",
    sourceType: "github",
    repo: "k2-fsa/sherpa-onnx",
    files: [
      { filename: "gtcrn_simple.onnx", hfRepo: "k2-fsa/sherpa-onnx", hfPath: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/gtcrn_simple.onnx" },
    ],
    languages: {
      zh: "全语种通用（与语言无关）",
      en: "Language-agnostic speech enhancement",
      ja: "全言語共通の音声ノイズ除去",
    },
    recommendedFor: {
      zh: "底噪重 / 风噪 / 外录播客推荐",
      en: "Noisy recordings, wind, and podcasts",
      ja: "ノイズの多い録音・屋外収録向け",
    },
    description: {
      zh: "0.5 MB 超轻量 16 kHz 流式神经降噪模型，按需开关无需重解码视频。",
      en: "0.5 MB ultra-light 16 kHz streaming neural denoiser; toggle on without re-decoding.",
      ja: "0.5 MB の超軽量 16 kHz ストリーミングノイズ除去モデル。再デコード不要。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "uvr-mdx-voc-ft",
    name: "UVR-MDX-Net Vocals FT (人声分离)",
    engine: "ONNX Runtime",
    category: "addon",
    precision: "ONNX",
    sizeLabel: "~64 MB",
    sizeMb: 64,
    ramHint: "~650 MB",
    backend: "DirectML GPU",
    sourceType: "github",
    repo: "TRvlvr/model_repo",
    files: [
      { filename: "UVR-MDX-NET-Voc_FT.onnx", hfRepo: "TRvlvr/model_repo", hfPath: "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx" },
    ],
    languages: {
      zh: "全语种通用（剥离强 BGM 与音乐）",
      en: "Language-agnostic vocal/BGM separation",
      ja: "全言語共通のボーカル/BGM分離",
    },
    recommendedFor: {
      zh: "强 BGM / 电影 / 动漫 / 综艺精听",
      en: "Heavy BGM, movies, anime, and variety shows",
      ja: "強い BGM・映画・アニメ・バラエティ向け",
    },
    description: {
      zh: "经典 UVR MDX-Net 人声分离模型，在识别前剥离伴奏与音效，DirectML 优先并自动回退 CPU。",
      en: "Classic MDX-Net separator stripping BGM before ASR (DirectML GPU with CPU fallback).",
      ja: "定番 UVR MDX-Net 分離モデル。ASR 前に BGM を除去（DirectML GPU 優先・CPU 自動フォールバック）。",
    },
    hardwareTags: ["amd-intel", "nvidia"],
  },
  {
    id: "campplus-zh-en",
    name: "CAM++ (说话人分离)",
    engine: "ONNX Runtime",
    category: "addon",
    precision: "ONNX",
    sizeLabel: "~27 MB",
    sizeMb: 27,
    ramHint: "< 120 MB",
    backend: "CPU 纯 Rust",
    sourceType: "github",
    repo: "k2-fsa/sherpa-onnx",
    files: [
      { filename: "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx", hfRepo: "k2-fsa/sherpa-onnx", hfPath: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx" },
    ],
    languages: {
      zh: "全语种通用（中/英声纹优化）",
      en: "Language-agnostic (ZH/EN speaker tuned)",
      ja: "全言語共通（中/英話者最適化）",
    },
    recommendedFor: {
      zh: "播客 / 访谈 / 多人对话 [S1]/[S2]",
      en: "Podcasts, interviews, multi-speaker [S1]/[S2]",
      ja: "ポッドキャスト・対談の [S1]/[S2] 分離",
    },
    description: {
      zh: "阿里 3D-Speaker CAM++ 声纹模型，结合在线余弦聚类自动标注说话人。",
      en: "3D-Speaker CAM++ embeddings with online cosine clustering for [S1]/[S2] tags.",
      ja: "3D-Speaker CAM++ 話者埋め込みとオンラインクラスタリングで話者を自動ラベル付け。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
  {
    id: "vibrato-ipadic",
    name: "Vibrato IPADIC (轻量)",
    engine: "Vibrato (Rust NLP)",
    category: "addon",
    precision: "IPADIC",
    sizeLabel: "~7.7 MB",
    sizeMb: 7.7,
    ramHint: "~60 MB",
    backend: "CPU 纯 Rust",
    sourceType: "github",
    repo: "daac-tools/vibrato",
    files: [
      {
        filename: "ipadic-mecab-2_7_0.tar.xz",
        hfRepo: "daac-tools/vibrato",
        hfPath:
          "https://github.com/daac-tools/vibrato/releases/download/v0.5.0/ipadic-mecab-2_7_0.tar.xz",
      },
    ],
    languages: {
      zh: "日语汉字振假名（95–97% 准确率）",
      en: "Lightweight Japanese Furigana (95–97% accuracy)",
      ja: "軽量日本語ふりがな辞書（精度 95–97%）",
    },
    recommendedFor: {
      zh: "低内存设备 · 快速下载振假名",
      en: "Low-memory devices · fast dictionary download",
      ja: "低メモリ環境・高速ダウンロード向け",
    },
    description: {
      zh: "经典 MeCab IPADIC 紧凑词典，仅 7.7 MB，启动秒加载，适合低内存设备离线注音。",
      en: "Compact 7.7 MB MeCab IPADIC dictionary with near-instant startup and low memory footprint.",
      ja: "7.7 MB の軽量 MeCab IPADIC 辞書。低メモリ環境でも瞬時にロード可能。",
    },
    hardwareTags: ["cpu-only", "amd-intel", "nvidia"],
  },
];

export const INSTALLER_PACKAGES: InstallerPackage[] = [
  {
    id: "win-nsis",
    format: "NSIS (.exe)",
    filename: "CineLingo-x64-setup.exe",
    version: "",
    sizeLabel: "25.8 MB",
    sha256: "",
    variantId: "cuda-directml",
    recommended: true,
    title: {
      zh: "Windows 统一安装程序 (.exe)",
      en: "Windows Unified Installer (.exe)",
      ja: "Windows 統合インストーラー (.exe)",
    },
    subtitle: {
      zh: "Windows 10 / 11 (64-bit) · 推荐标准安装",
      en: "Windows 10 / 11 (64-bit) · Recommended",
      ja: "Windows 10 / 11 (64-bit) · 推奨標準版",
    },
    notes: {
      zh: "单一统一版本，内置全部 5 套离线语音引擎与 Vibrato 日语振假名，免装 Python 与 FFmpeg，安装后即可在软件内按需下载语音模型。",
      en: "Single unified build with all 5 offline ASR engines and Vibrato Furigana built in. No Python or FFmpeg required—download models on demand inside the app.",
      ja: "5 つのオフライン ASR エンジンと Vibrato ふりがなをすべて内蔵した統合版。Python・FFmpeg 不要で、起動後に必要なモデルだけ取得できます。",
    },
  },
  {
    id: "win-msi",
    format: "MSI (.msi)",
    filename: "CineLingo-x64.msi",
    version: "",
    sizeLabel: "56.6 MB",
    sha256: "",
    variantId: "cuda-directml",
    title: {
      zh: "Windows MSI 安装包 (.msi)",
      en: "Windows MSI Package (.msi)",
      ja: "Windows MSI パッケージ (.msi)",
    },
    subtitle: {
      zh: "Windows 10 / 11 (64-bit) · 适合静默安装部署",
      en: "Windows 10 / 11 (64-bit) · Silent MSI deploy",
      ja: "Windows 10 / 11 (64-bit) · サイレント展開対応",
    },
    notes: {
      zh: "与 .exe 统一版功能完全一致，采用标准 Windows Installer 格式，便于批量部署或企业环境管理。",
      en: "Identical unified build packaged as a standard Windows Installer (.msi) for automated or enterprise deployment.",
      ja: "機能は .exe 統合版と同一の標準 Windows Installer 形式パッケージです。",
    },
  },
];

export const SOURCE_BUILD_PRESETS: SourceBuildPreset[] = [
  {
    id: "directml-cpu",
    label: {
      zh: "DirectML + 隔离运行时（默认）",
      en: "DirectML + Isolated Runtimes (Default)",
      ja: "DirectML + 分離ランタイム（標準）",
    },
    summary: {
      zh: "免装 CMake / LLVM / CUDA SDK！Whisper、GGUF 与 Sherpa-ONNX 运行时全部按需自动下载。",
      en: "No CMake / LLVM / CUDA SDK needed! Whisper, GGUF, and Sherpa-ONNX runtimes auto-download on demand.",
      ja: "CMake / LLVM / CUDA SDK 不要。Whisper・GGUF・Sherpa-ONNX ランタイムはオンデマンド自動取得。",
    },
    devCommand: "bun install && bun run tauri dev",
    buildCommand: "bun run tauri build",
    requirement: {
      zh: "Rust (MSVC) · Bun >= 1.2（免装 CMake / LLVM / 显卡 SDK）",
      en: "Rust (MSVC) · Bun >= 1.2 (No CMake / LLVM / GPU SDK required)",
      ja: "Rust (MSVC) · Bun >= 1.2（CMake / LLVM / GPU SDK 不要）",
    },
  },
  {
    id: "cuda-directml",
    label: {
      zh: "可选：内置 whisper-rs CUDA",
      en: "Optional: Built-in whisper-rs CUDA",
      ja: "任意：内蔵 whisper-rs CUDA",
    },
    summary: {
      zh: "仅在需要把 whisper.cpp CUDA 静态编译进 exe 时启用。",
      en: "Only needed if you want to statically link whisper.cpp CUDA into the exe.",
      ja: "whisper.cpp CUDA を exe に静的リンクしたい場合のみ指定します。",
    },
    devCommand: 'bun run tauri dev -- --features "whisper,cuda,directml"',
    buildCommand: 'bun run tauri build -- --features "whisper,cuda,directml"',
    requirement: {
      zh: "Rust (MSVC) · Bun >= 1.2 · CMake & LLVM · NVIDIA CUDA Toolkit",
      en: "Rust (MSVC) · Bun >= 1.2 · CMake & LLVM · NVIDIA CUDA Toolkit",
      ja: "Rust (MSVC) · Bun >= 1.2 · CMake & LLVM · NVIDIA CUDA Toolkit",
    },
  },
  {
    id: "vulkan-directml",
    label: {
      zh: "可选：内置 whisper-rs Vulkan",
      en: "Optional: Built-in whisper-rs Vulkan",
      ja: "任意：内蔵 whisper-rs Vulkan",
    },
    summary: {
      zh: "仅在需要把 whisper.cpp Vulkan 静态编译进 exe 时启用。",
      en: "Only needed if you want to statically link whisper.cpp Vulkan into the exe.",
      ja: "whisper.cpp Vulkan を exe に静的リンクしたい場合のみ指定します。",
    },
    devCommand: 'bun run tauri dev -- --features "whisper,vulkan,directml"',
    buildCommand: 'bun run tauri build -- --features "whisper,vulkan,directml"',
    requirement: {
      zh: "Rust (MSVC) · Bun >= 1.2 · CMake & LLVM · LunarG Vulkan SDK",
      en: "Rust (MSVC) · Bun >= 1.2 · CMake & LLVM · LunarG Vulkan SDK",
      ja: "Rust (MSVC) · Bun >= 1.2 · CMake & LLVM · LunarG Vulkan SDK",
    },
  },
];

export const SAMPLE_SUBTITLE_LINES: SampleSubtitleLine[] = [
  {
    id: "ja-1",
    timeLabel: "15:53",
    startSec: 953.0,
    endSec: 956.4,
    lang: "ja",
    translation: {
      zh: "终于轮到五郎君了。",
      en: "Finally, it is your turn, Goro.",
      ja: "いよいよ五郎君の出番だ。",
    },
    tokens: [
      { surface: "いよいよ", startSec: 953.0 },
      { surface: "五郎", reading: "ごろう", startSec: 954.1 },
      { surface: "君", reading: "くん", startSec: 955.2 },
    ],
  },
  {
    id: "ja-2",
    timeLabel: "15:54",
    startSec: 954.8,
    endSec: 958.0,
    lang: "ja",
    translation: {
      zh: "教授选举已经进入关键阶段了。",
      en: "The professor election has entered its decisive stage.",
      ja: "教授選がいよいよ本番を迎える。",
    },
    tokens: [
      { surface: "教授", reading: "きょうじゅ", startSec: 954.8 },
      { surface: "選", reading: "せん", startSec: 955.6 },
      { surface: "が", startSec: 956.0 },
      { surface: "本番", reading: "ほんばん", startSec: 956.4 },
      { surface: "を", startSec: 957.1 },
      { surface: "迎", reading: "むか", startSec: 957.3 },
      { surface: "える", startSec: 957.7 },
    ],
    defaultNote: "本番（ほんばん）= 正式场合 / 关键实战",
  },
  {
    id: "ja-3",
    timeLabel: "15:58",
    startSec: 958.0,
    endSec: 962.5,
    lang: "ja",
    translation: {
      zh: "毕竟拯救了现任大阪府知事的性命。",
      en: "After all, you saved the sitting Governor of Osaka.",
      ja: "現役の大阪府知事の命を救ったのだから。",
    },
    tokens: [
      { surface: "現役", reading: "げんえき", startSec: 958.0 },
      { surface: "の", startSec: 958.8 },
      { surface: "大阪府", reading: "おおさかふ", startSec: 959.1 },
      { surface: "知事", reading: "ちじ", startSec: 960.1 },
      { surface: "の", startSec: 960.7 },
      { surface: "命", reading: "いのち", startSec: 961.0 },
      { surface: "を", startSec: 961.5 },
      { surface: "救", reading: "すく", startSec: 961.7 },
      { surface: "った", startSec: 962.1 },
    ],
  },
  {
    id: "en-1",
    timeLabel: "39:08",
    startSec: 2348.0,
    endSec: 2351.8,
    lang: "en",
    translation: {
      zh: "我们会确保他们放你们离开这个地方。",
      en: "We'll see to it. They free you from this place.",
      ja: "私たちが必ずこの場所から解放させよう。",
    },
    tokens: [
      { surface: "We'll", startSec: 2348.0 },
      { surface: "see", startSec: 2348.4 },
      { surface: "to", startSec: 2348.7 },
      { surface: "it.", startSec: 2349.0 },
      { surface: "They", startSec: 2349.6 },
      { surface: "free", startSec: 2350.0 },
      { surface: "you", startSec: 2350.5 },
      { surface: "from", startSec: 2350.8 },
      { surface: "this", startSec: 2351.2 },
      { surface: "place.", startSec: 2351.5 },
    ],
    defaultNote: "see to it = 负责办妥 / 确保做到",
  },
];
