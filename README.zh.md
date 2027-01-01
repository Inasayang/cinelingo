<div align="center">

# CineLingo

**本地视频精听与离线语音学习桌面软件**

可定位、可单句循环、可跟读、可记笔记的交互式学习字幕。

![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-DEA584?logo=rust&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Bun](https://img.shields.io/badge/Bun-Package%20Manager-FBF0DF?logo=bun&logoColor=black)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)
[![License](https://img.shields.io/badge/License-MIT-green)](./LICENSE)

<br />

<img src="./cinelingo_0.png" alt="CineLingo 界面预览" width="100%" />
<img src="./cinelingo_1.png" alt="CineLingo 界面预览" width="100%" />

</div>

---

## 快速开始（源码构建）

### 环境要求（Windows 10 / 11）

- **Rust**（最新 stable + MSVC 工具链，需安装 Visual Studio C++ 生成工具）
- **Bun**（`>= 1.2`，本项目前端严格使用 Bun，不使用 npm）
- **CMake** 与 **LLVM / Clang**（用于编译 `whisper-rs` / `whisper.cpp`）
- **GPU 加速依赖（按需）**：
  - DirectML（SenseVoice / Parakeet）：Windows 10/11 原生内置，**免装 SDK**；
  - CUDA（默认已启用，用于 Whisper）：需安装 [NVIDIA CUDA Toolkit](https://developer.nvidia.com/cuda-downloads)；
  - 若无 NVIDIA 显卡，可关闭默认 `cuda` feature 改用纯 CPU 或 Vulkan（需安装 LunarG Vulkan SDK）。

### 安装与运行

```powershell
# 1. 安装前端依赖
bun install

# 2. 启动桌面端开发模式（默认启用 whisper + cuda + directml）
bun run tauri dev

# 若无 CUDA 环境，可使用 DirectML + Whisper CPU 模式：
bun run tauri dev -- --no-default-features --features "whisper,directml"

# 若安装了 Vulkan SDK，可启用 Vulkan 加速 Whisper：
bun run tauri dev -- --no-default-features --features "whisper,vulkan,directml"
```

### 生产打包与测试

```powershell
# 前端单测与类型检查 + 构建
bun test
bun run build

# Rust 后端单元测试（确保 CMake 在 PATH 中）
$env:PATH = "C:\Program Files\CMake\bin;$env:PATH"
cargo test --offline --manifest-path src-tauri/Cargo.toml

# 构建 Windows 安装包
bun run tauri build
```

---

## 本地数据目录

所有用户数据、缓存与默认模型均保存在本地 `%APPDATA%\com.cinelingo.app\`：

```text
%APPDATA%\com.cinelingo.app\
├── cinelingo.db        # SQLite 数据库（设置、播放记录、字幕缓存、书签与笔记、音频缓存索引）
├── audio-cache\        # 解码后的 16 kHz 单声道 PCM16 WAV 缓存（可在「设置」中自定义与跨盘迁移）
├── models\             # 默认模型与词典目录（可在「设置 / 模型管理」中自定义至任意磁盘路径并迁移）
├── sherpa-runtime\     # Qwen3-ASR 与 Cohere ONNX 专用隔离运行库目录
├── llama-runtime\      # GGUF 语音模型自动下载的 llama-server 运行库目录
└── whisper-runtime\    # 可选隔离 whisper-server 运行库目录（关闭 whisper feature 编译时自动拉取）
```

---

## 开源协议

本项目基于 [**MIT License**](./LICENSE) 开源。
