<div align="center">

# CineLingo

**ローカル動画の精聴＆オフライン音声認識による語学学習デスクトップアプリ**

クリックでシーク、1文ループ、シャドーイング休止、学習メモに対応したインタラクティブ字幕。

![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-DEA584?logo=rust&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Bun](https://img.shields.io/badge/Bun-Package%20Manager-FBF0DF?logo=bun&logoColor=black)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)
[![License](https://img.shields.io/badge/License-MIT-green)](./LICENSE)

<br />

<img src="./cinelingo_0.png" alt="CineLingo UI プレビュー" width="100%" />
<img src="./cinelingo_1.png" alt="CineLingo UI プレビュー" width="100%" />

</div>

---

## クイックスタート（ソースからビルド）

### 動作・ビルド環境（Windows 10 / 11）

- **Rust**（最新の stable + MSVC ツールチェーン、Visual Studio C++ ビルドツール必須）
- **Bun**（`>= 1.2`、本プロジェクトのフロントエンドは Bun 専用であり npm は使用しません）
- **CMake** および **LLVM / Clang**（`whisper-rs` / `whisper.cpp` のコンパイルに必要）
- **GPU アクセラレーション依存関係（必要に応じて）**：
  - DirectML（SenseVoice / Parakeet）：Windows 10/11 標準搭載のため **SDK 不要**；
  - CUDA（Whisper 用にデフォルトで有効）：[NVIDIA CUDA Toolkit](https://developer.nvidia.com/cuda-downloads) のインストールが必要；
  - NVIDIA GPU がない場合は、デフォルトの `cuda` feature を無効化して CPU のみ、または Vulkan（LunarG Vulkan SDK が必要）を利用できます。

### インストールと起動

```powershell
# 1. フロントエンド依存関係のインストール
bun install

# 2. デスクトップ開発モードを起動（デフォルトで whisper + cuda + directml が有効）
bun run tauri dev

# CUDA 環境がない場合（DirectML + Whisper CPU モード）：
bun run tauri dev -- --no-default-features --features "whisper,directml"

# Vulkan SDK をインストール済みの場合（Vulkan で Whisper を高速化）：
bun run tauri dev -- --no-default-features --features "whisper,vulkan,directml"
```

### 本番ビルドとテスト

```powershell
# フロントエンドの単体テスト・型チェック・ビルド
bun test
bun run build

# Rust バックエンドの単体テスト（CMake が PATH に含まれていることを確認）
$env:PATH = "C:\Program Files\CMake\bin;$env:PATH"
cargo test --offline --manifest-path src-tauri/Cargo.toml

# Windows インストーラーのビルド
bun run tauri build
```

---

## ローカルデータディレクトリ

すべてのユーザーデータ、キャッシュ、およびデフォルトのモデルはローカルの `%APPDATA%\com.cinelingo.app\` に保存されます：

```text
%APPDATA%\com.cinelingo.app\
├── cinelingo.db        # SQLite データベース（設定、再生履歴、字幕キャッシュ、ブックマーク・メモ、音声キャッシュ索引）
├── audio-cache\        # デコード済み 16 kHz モノラル PCM16 WAV キャッシュ（「設定」から変更・移行可能）
├── models\             # デフォルトのモデル・辞書保存先（「設定 / モデル管理」から任意のパスへ変更・移行可能）
├── sherpa-runtime\     # Qwen3-ASR・Cohere ONNX 専用の分離ランタイムディレクトリ
├── llama-runtime\      # GGUF 音声モデル用に自動取得される llama-server ディレクトリ
└── whisper-runtime\    # オプションの分離 whisper-server ディレクトリ（whisper feature 無効ビルド時）
```

---

## ライセンス

本プロジェクトは [**MIT License**](./LICENSE) のもとで公開されています。
