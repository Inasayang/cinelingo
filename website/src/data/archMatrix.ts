import type { Locale } from "./catalog";

export interface ArchMatrixCopy {
  currentTitle: string;
  formatsLabel: string;
  enginesLabel: string;
  addonsLabel: string;
  roadmapTitle: string;
  plannedLabel: string;
  unsupportedLabel: string;
  formats: string[];
  engines: string[];
  addons: string[];
  planned: string[];
  unsupported: string[];
}

export const ARCH_MATRIX_COPY: Record<Locale, ArchMatrixCopy> = {
  zh: {
    currentTitle: "当前支持的架构与格式",
    formatsLabel: "支持格式",
    enginesLabel: "离线 ASR 引擎",
    addonsLabel: "增强与辅助模型",
    roadmapTitle: "后续计划与不支持格式",
    plannedLabel: "后续计划支持",
    unsupportedLabel: "暂不支持（零 Python 原则）",
    formats: ["GGML (.bin)", "GGUF (.gguf + mmproj)", "ONNX (.onnx)", "TinyASR (.tzf / .tzf.gz)"],
    engines: [
      "whisper-rs / whisper-server",
      "llama-server GGUF（自动下载）",
      "sherpa-onnx (Qwen3 / Cohere)",
      "SenseVoice-Small (DirectML)",
      "Parakeet TDT v3 (DirectML)",
      "TinyASR (纯 Rust SIMD)",
    ],
    addons: ["Silero VAD", "GTCRN Simple 降噪", "UVR-MDX-Net 人声分离", "CAM++ 说话人分离", "Vibrato 日语振假名"],
    planned: [
      "更多 llama.cpp GGUF 音频模型（Qwen / Gemma 等）",
      "隔离 whisper-server CUDA / Vulkan 一键切换",
      "更强增强与分离模型（DPDFNet / Demucs ONNX）",
      "CTC / MMS-FA 词级强制对齐",
    ],
    unsupported: ["safetensors (PyTorch / Python)", "faster-whisper (CTranslate2)"],
  },
  en: {
    currentTitle: "Supported Architectures & Formats",
    formatsLabel: "Formats",
    enginesLabel: "Offline ASR Engines",
    addonsLabel: "Enhancement & Auxiliary",
    roadmapTitle: "Roadmap & Unsupported Formats",
    plannedLabel: "Planned Next",
    unsupportedLabel: "Not Supported (Zero-Python Policy)",
    formats: ["GGML (.bin)", "GGUF (.gguf + mmproj)", "ONNX (.onnx)", "TinyASR (.tzf / .tzf.gz)"],
    engines: [
      "whisper-rs / whisper-server",
      "llama-server GGUF (auto-downloaded)",
      "sherpa-onnx (Qwen3 / Cohere)",
      "SenseVoice-Small (DirectML)",
      "Parakeet TDT v3 (DirectML)",
      "TinyASR (pure-Rust SIMD)",
    ],
    addons: ["Silero VAD", "GTCRN Simple Denoise", "UVR-MDX-Net Vocals", "CAM++ Diarization", "Vibrato Furigana"],
    planned: [
      "More llama.cpp GGUF audio models (Qwen / Gemma audio)",
      "One-click CUDA / Vulkan switch for whisper-server",
      "Stronger SE / separation models (DPDFNet / Demucs ONNX)",
      "CTC / MMS-FA word-level forced alignment",
    ],
    unsupported: ["safetensors (PyTorch / Python)", "faster-whisper (CTranslate2)"],
  },
  ja: {
    currentTitle: "対応アーキテクチャと形式",
    formatsLabel: "対応形式",
    enginesLabel: "オフライン ASR エンジン",
    addonsLabel: "音声強化・補助モデル",
    roadmapTitle: "今後の対応予定と非対応形式",
    plannedLabel: "今後対応予定",
    unsupportedLabel: "非対応（Python 不要方針）",
    formats: ["GGML (.bin)", "GGUF (.gguf + mmproj)", "ONNX (.onnx)", "TinyASR (.tzf / .tzf.gz)"],
    engines: [
      "whisper-rs / whisper-server",
      "llama-server GGUF（自動取得）",
      "sherpa-onnx (Qwen3 / Cohere)",
      "SenseVoice-Small (DirectML)",
      "Parakeet TDT v3 (DirectML)",
      "TinyASR（純 Rust SIMD）",
    ],
    addons: ["Silero VAD", "GTCRN Simple 除去", "UVR-MDX-Net 分離", "CAM++ 話者分離", "Vibrato ふりがな"],
    planned: [
      "より多くの llama.cpp GGUF 音声モデル（Qwen / Gemma 等）",
      "分離 whisper-server の CUDA / Vulkan 切替",
      "より高精度な強調・分離モデル（DPDFNet / Demucs ONNX）",
      "CTC / MMS-FA 単語レベル強制アライメント",
    ],
    unsupported: ["safetensors (PyTorch / Python)", "faster-whisper (CTranslate2)"],
  },
};
