<div align="center">

# CineLingo

**Windows Desktop App for Local Video Intensive Listening & Offline Speech Learning**

Interactive study transcripts with click-to-seek, single-sentence looping, shadowing pauses, and study notes.

![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-DEA584?logo=rust&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Bun](https://img.shields.io/badge/Bun-Package%20Manager-FBF0DF?logo=bun&logoColor=black)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

<br />

<img src="./cinelingo_0.png" alt="CineLingo UI Preview" width="100%" />
<img src="./cinelingo_1.png" alt="CineLingo UI Preview" width="100%" />

</div>

---

## Key Features

- **Pure-Rust Local Media & Two-Step Pipeline (Zero Python / Zero External FFmpeg)**: Local Axum HTTP `206 Partial Content` streaming for instant seeking on large videos; decouples **Step 1 (Audio Decode → 80 Hz High-Pass + Noise-Gated RMS AGC + Soft Limiter → 16 kHz WAV Cache)** from **Step 2 (Silero VAD + Offline ASR)** so switching models or retrying never re-decodes.
- **5 Offline ASR Engines (11 Built-In ASR Models + VAD) & Accuracy Enhancements**:
  - **TinyASR (`tinyasr`, CPU SIMD)**: Ultra-light INT4 packs for **English+ (~33 MB)**, **Chinese (~37 MB)**, and **Japanese (~39 MB)**
  - **SenseVoice-Small (INT8, DirectML GPU)** · **Parakeet TDT 0.6B v3 (DirectML GPU)**
  - **Whisper (`whisper-rs`, CUDA / Vulkan / CPU)** incl. Small, Large-v3-Turbo, Kotoba-Whisper v2.0 (Japanese), Large-v3 — with optional **Beam Search (`beam=5`)** and automatic temperature fallback
  - **Qwen3-ASR-0.6B (INT8)** & **Cohere Transcribe 2.0 Nano (INT8, ~911 MB)** via isolated `sherpa-onnx` dynamic runtime
  - **GGUF Audio Models (`llama-server`)**: incl. **Cohere Transcribe 2.0 Nano (Q4_K_M + mmproj, ~418 MB)** with auto-downloaded `llama-runtime/` and paired HuggingFace GGUF repo detection; see [ISOLATED_RUNTIMES.md](ISOLATED_RUNTIMES.md)
  - **Hotwords / Contextual Biasing** (`initial_prompt` for Whisper, native `hotwords` for Qwen3-ASR), **Overlap Chunking** (`0.75s` seam deduplication), **Hallucination Filter + Repetition-Loop Detector**, **Punctuation / Truecasing / Simple ITN**, and **Acoustic Boundary Alignment** across all engines
- **Optional Speech Enhancement, Separation & Post-Correction (On-Demand Downloads)**:
  - **Vocal Separation (`UVR-MDX-NET-Voc_FT`, ~64 MB)**: DirectML GPU / CPU fallback to strip heavy BGM on movies, anime, and variety shows
  - **Neural Speech Denoising (`GTCRN Simple`, ~0.5 MB)**: Ultra-light 16 kHz streaming denoising without re-decoding
  - **Speaker Diarization (`CAM++`, ~27 MB)**: Online cosine clustering tagging `[S1]` / `[S2]` speakers for podcasts and interviews
  - **LLM Context Proofreading**: OpenAI-compatible presets for local free (Ollama, LM Studio), cloud free tier (Gemini, Groq, SiliconFlow, OpenRouter), and paid providers (DeepSeek, DashScope Qwen, OpenAI)
  - **WER / CER Evaluation CLI**: Run `bun run scripts/eval-asr.ts <ref> <hyp>` or `--manifest <cases.json>` to benchmark ASR accuracy
- **Japanese Furigana (振り仮名)**: Powered by pure-Rust **Vibrato** with on-demand **UniDic (~24 MB)** & **IPADIC (~7.7 MB)** dictionaries in Model Manager; automatic okurigana stripping, smart Chinese exclusion, synced `<ruby>` display in both the transcript list and video subtitle overlay, while preserving word-level highlighting & click-to-seek.
- **Interactive Intensive-Listening Workbench**: Virtualized auto-scrolling transcript list, collapsible 2-step ASR bar, chunk-level Pause/Resume & live GPU duty-cycle throttling (`100%/75%/50%/25%`), per-`(model, language)` cached transcript switching & deletion, inline editing/notes, bookmarks, and `.srt` / `.vtt` / `.txt` / `.md` export.
- **Unified Settings & Compact Custom UI**: Frameless `36px` custom Liquid Glass titlebar (replacing the native Windows titlebar), **Minimize to System Tray**, **pill Toast notifications** for completed/failed tasks, **independent font size sliders** for video overlay and transcript list, Dark/Light themes, `zh` / `en` / `ja` interface languages, searchable Win32 system font picker with live preview, customizable Models & `audio-cache` paths with safe cross-drive migration, and spring animations.

---

## Quick Start (Build from Source)

### Prerequisites (Windows 10 / 11)

- **Rust** (latest stable + MSVC toolchain, with Visual Studio C++ Build Tools)
- **Bun** (`>= 1.2`; this project strictly uses Bun for the frontend, not npm)
- **CMake** and **LLVM / Clang** (required to compile `whisper-rs` / `whisper.cpp`)
- **GPU Acceleration Dependencies (Optional / As Needed)**:
  - DirectML (SenseVoice / Parakeet): Built into Windows 10/11 natively — **no SDK required**;
  - CUDA (enabled by default for Whisper): Requires [NVIDIA CUDA Toolkit](https://developer.nvidia.com/cuda-downloads);
  - Without an NVIDIA GPU, disable the default `cuda` feature to use pure CPU or Vulkan (requires LunarG Vulkan SDK).

### Installation & Running

```powershell
# 1. Install frontend dependencies
bun install

# 2. Start desktop dev mode (whisper + cuda + directml enabled by default)
bun run tauri dev

# Without CUDA, use DirectML + Whisper CPU mode:
bun run tauri dev -- --no-default-features --features "whisper,directml"

# With Vulkan SDK installed, enable Vulkan acceleration for Whisper:
bun run tauri dev -- --no-default-features --features "whisper,vulkan,directml"
```

### Production Build & Testing

```powershell
# Frontend unit tests, type-checking, and build
bun test
bun run build

# Rust backend unit tests (ensure CMake is in PATH)
$env:PATH = "C:\Program Files\CMake\bin;$env:PATH"
cargo test --offline --manifest-path src-tauri/Cargo.toml

# Build Windows installer
bun run tauri build
```

---

## Local Data Directory

All user data, caches, and default models are stored locally under `%APPDATA%\com.cinelingo.app\`:

```text
%APPDATA%\com.cinelingo.app\
├── cinelingo.db        # SQLite database (settings, playback history, cached transcripts, bookmarks/notes, audio cache index)
├── audio-cache\        # Decoded 16 kHz mono PCM16 WAV caches (customizable & migratable in Settings)
├── models\             # Default models & dictionaries directory (customizable & migratable in Settings / Model Manager)
├── sherpa-runtime\     # Isolated runtime library directory for Qwen3-ASR & Cohere ONNX
├── llama-runtime\      # Auto-downloaded llama-server runtime for GGUF audio models
└── whisper-runtime\    # Optional isolated whisper-server runtime (when built without whisper feature)
```

---

## License

This project is open-sourced under the **MIT License**.
