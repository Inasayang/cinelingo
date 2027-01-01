<div align="center">

# CineLingo

**本地视频精听与离线语音学习桌面软件**

可定位、可单句循环、可跟读、可记笔记的交互式学习字幕。

![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-DEA584?logo=rust&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Bun](https://img.shields.io/badge/Bun-Package%20Manager-FBF0DF?logo=bun&logoColor=black)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

<br />

<img src="./cinelingo_0.png" alt="CineLingo 界面预览" width="100%" />
<img src="./cinelingo_1.png" alt="CineLingo 界面预览" width="100%" />

</div>

---

## 核心特性

- **纯 Rust 本地播放与两步解耦管线（零 Python / 零 FFmpeg）**：内置 Axum HTTP `206 Partial Content` 流式服务实现大视频秒级拖动；将 **Step 1（音频解码 → 80 Hz 高通 + 噪声门控 RMS AGC + 软限幅 → 16 kHz WAV 缓存）** 与 **Step 2（Silero VAD + 离线 ASR）** 彻底解耦，切换模型或重试零重复解码。
- **5 套离线 ASR 引擎（11 个内置语音模型 + VAD）与识别率增强**：
  - **TinyASR（`tinyasr`，CPU SIMD）**：超轻量 INT4 包，内置 **英语+（~33 MB）**、**中文（~37 MB）**、**日语（~39 MB）**
  - **SenseVoice-Small（INT8，DirectML GPU）** · **Parakeet TDT 0.6B v3（DirectML GPU）**
  - **Whisper（`whisper-rs`，CUDA / Vulkan / CPU）**：涵盖 Small、Large-v3-Turbo、Kotoba-Whisper v2.0（日语专精）、Large-v3，支持可选 **Beam Search（`beam=5`）** 与自动温度回退
  - **Qwen3-ASR-0.6B（INT8）** 与 **Cohere Transcribe 2.0 Nano（INT8，~911 MB）**：隔离目录动态加载 `sherpa-onnx` 运行库
  - **GGUF 语音模型（`llama-server`）**：内置 **Cohere Transcribe 2.0 Nano（Q4_K_M + mmproj，~418 MB）**，支持自动下载 `llama-runtime/` 与 HuggingFace 成对 GGUF 仓库识别；详情见 [ISOLATED_RUNTIMES.md](ISOLATED_RUNTIMES.md)
  - **热词 / 专有名词注入**（Whisper `initial_prompt` 与 Qwen3-ASR `hotwords`）、**跨分片重叠切分与边界去重**（`0.75s`）、全引擎统一的**幻觉过滤与死循环检测**、**标点恢复 / Truecasing / 轻量 ITN** 及**声学边界对齐**
- **可选音频增强、分离与上下文校对（模型管理器按需下载）**：
  - **人声 / 伴奏分离（`UVR-MDX-NET-Voc_FT`，~64 MB）**：DirectML GPU 优先 / CPU 自动回退，剥离强 BGM 提升电影/动漫/综艺识别率
  - **神经语音降噪（`GTCRN Simple`，~0.5 MB）**：超轻量 16 kHz 流式降噪，开关与切换无需重解码
  - **说话人分离（`CAM++`，~27 MB）**：在线余弦声纹聚类并自动标注 `[S1]` / `[S2]`，适合播客与多人访谈
  - **LLM 上下文校对**：内置本地免费（Ollama / LM Studio）、云端免费额度（Gemini / Groq / SiliconFlow / OpenRouter）及主流付费（DeepSeek / 通义千问 / OpenAI）服务商预设
  - **WER / CER 评测脚本**：支持 `bun run scripts/eval-asr.ts <ref> <hyp>` 与 `--manifest <cases.json>` 批量量化对比识别准确率
- **日语汉字振假名（振り仮名）**：基于纯 Rust **Vibrato** 形态素分析引擎，在「模型管理 → VAD 与词典」按需下载 **UniDic（~24 MB，推荐）** 或 **IPADIC（~7.7 MB）** 词典；自动剥离送假名、智能防误伤中文，在字幕列表与视频悬浮字幕同步显示 `<ruby>`，同时保留逐词高亮与点击跳转。
- **交互式精听工作台**：虚拟滚动与精准自动跟随、可收缩两步 ASR 控制栏、分片级暂停/继续与 GPU 负载动态限流（`100%/75%/50%/25%`）、按「模型 + 语言」独立缓存与快捷切换/删除、行内编辑/笔记/书签，支持导出 `.srt` / `.vtt` / `.txt` / `.md`。
- **统一设置中心与紧凑无边框 UI**：内置 `36px` 紧凑型自定义 Liquid Glass 标题栏（替代 Windows 原生标题栏）、**最小化到系统托盘**、任务完成/失败 **胶囊 Toast 通知**、**视频悬浮字幕与右侧列表独立字号调节**，支持深浅双主题、中/英/日三语界面、搜索与实时预览的系统字体选择器（虚拟滚动）、模型与 `audio-cache` 自定义路径及安全跨盘迁移。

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

本项目基于 **MIT License** 开源。
