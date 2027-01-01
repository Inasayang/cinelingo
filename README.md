<div align="center">

# CineLingo

**Windows Desktop App for Local Video Intensive Listening & Offline Speech Learning**

Interactive study transcripts with click-to-seek, single-sentence looping, shadowing pauses, and study notes.

![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-DEA584?logo=rust&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Bun](https://img.shields.io/badge/Bun-Package%20Manager-FBF0DF?logo=bun&logoColor=black)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)
[![License](https://img.shields.io/badge/License-MIT-green)](./LICENSE)

<br />

<img src="./cinelingo_0.png" alt="CineLingo UI Preview" width="100%" />
<img src="./cinelingo_1.png" alt="CineLingo UI Preview" width="100%" />

</div>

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

This project is open-sourced under the [**MIT License**](./LICENSE).
