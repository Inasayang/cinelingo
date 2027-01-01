<div align="center">

# CineLingo

**ローカル動画の精聴＆オフライン音声認識による語学学習デスクトップアプリ**

クリックでシーク、1文ループ、シャドーイング休止、学習メモに対応したインタラクティブ字幕。

![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-DEA584?logo=rust&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Bun](https://img.shields.io/badge/Bun-Package%20Manager-FBF0DF?logo=bun&logoColor=black)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

<br />

<img src="./cinelingo_0.png" alt="CineLingo UI プレビュー" width="100%" />
<img src="./cinelingo_1.png" alt="CineLingo UI プレビュー" width="100%" />

</div>

---

## 主な機能

- **純 Rust ローカル再生＆2段階分離パイプライン（Python / 外部 FFmpeg 不要）**：内蔵 Axum HTTP `206 Partial Content` サーバーにより大容量動画も瞬時にシーク可能。**Step 1（音声デコード → 80 Hz ハイパス + ノイズゲート付 RMS AGC + ソフトリミッター → 16 kHz WAV キャッシュ）** と **Step 2（Silero VAD + オフライン ASR）** を分離し、モデル切り替えや再試行時の再デコードを不要にします。
- **5 つのオフライン ASR エンジン（内蔵 ASR モデル 11 種 + VAD）と認識精度強化**：
  - **TinyASR（`tinyasr`、CPU SIMD）**：超軽量 INT4 パック（**英語+ 約33 MB** / **中国語 約37 MB** / **日本語 約39 MB**）
  - **SenseVoice-Small（INT8、DirectML GPU）** · **Parakeet TDT 0.6B v3（DirectML GPU）**
  - **Whisper（`whisper-rs`、CUDA / Vulkan / CPU）**：Small、Large-v3-Turbo、Kotoba-Whisper v2.0（日本語特化）、Large-v3（オプションで **Beam Search（`beam=5`）**＋温度フォールバック対応）
  - **Qwen3-ASR-0.6B（INT8）** ＆ **Cohere Transcribe 2.0 Nano（INT8、約 911 MB）**：分離ディレクトリから `sherpa-onnx` を動的ロード
  - **GGUF 音声モデル（`llama-server`）**：**Cohere Transcribe 2.0 Nano（Q4_K_M + mmproj、約 418 MB）** を内蔵し、`llama-runtime/` 自動取得と HuggingFace ペア GGUF 検出に対応（詳細は [ISOLATED_RUNTIMES.md](ISOLATED_RUNTIMES.md)）
  - **ホットワード / 固有名詞バイアシング**（Whisper `initial_prompt` / Qwen3-ASR `hotwords`）、**オーバーラップ分割＆境界重複除去**（`0.75s`）、全エンジン共通の**ハルシネーション除去＆無限ループ検出**、**句読点補完 / Truecasing / 軽量 ITN**、**音響境界アライメント**
- **オプション音声強化・分離＆文脈校正（モデル管理からオンデマンド取得）**：
  - **ボーカル / BGM 分離（`UVR-MDX-NET-Voc_FT`、約 64 MB）**：DirectML GPU 優先・CPU 自動フォールバックで強い BGM を除去
  - **ニューラルノイズ除去（`GTCRN Simple`、約 0.5 MB）**：再デコード不要の超軽量 16 kHz ストリーミング除去
  - **話者分離（`CAM++`、約 27 MB）**：オンライン声紋クラスタリングで `[S1]` / `[S2]` ラベルを自動付与
  - **LLM 文脈校正**：ローカル無料（Ollama / LM Studio）、無料枠（Gemini / Groq / SiliconFlow / OpenRouter）、有料（DeepSeek / DashScope Qwen / OpenAI）のプロバイダー設定を内蔵
  - **WER / CER 評価 CLI**：`bun run scripts/eval-asr.ts <ref> <hyp>` および `--manifest <cases.json>` で認識精度を定量比較
- **日本語ふりがな（ルビ）表示**：純 Rust **Vibrato** 形態素解析エンジンを搭載し、「モデル管理 → VAD・辞書」から **UniDic（約24 MB・推奨）** / **IPADIC（約7.7 MB）** 辞書をオンデマンドでダウンロード可能。送り仮名の自動分離、中国語字幕の誤付与防止、字幕リスト・動画オーバーレイ両対応（単語ハイライトとクリックシークを維持）。
- **インタラクティブ精聴ワークベンチ**：仮想スクロールと高精度オートスクロール、折りたたみ可能な 2 段階 ASR バー、一時停止/再開＆GPU 負荷制限（`100%/75%/50%/25%`）、`(モデル, 言語)` ごとの独立キャッシュ切り替え・削除、インライン編集/メモ/ブックマーク、`.srt` / `.vtt` / `.txt` / `.md` エクスポート対応。
- **統合設定センター＆コンパクトなカスタム UI**：Windows 標準タイトルバーを廃した `36px` カスタム Liquid Glass タイトルバー、**システムトレイ最小化**、完了/失敗時の **Toast 通知**、**動画オーバーレイ字幕と右側リストの独立フォントサイズ調整**、ダーク/ライトテーマ、中/英/日 UI 切替、検索・プレビュー対応システムフォント選択（仮想化済み）、モデルと `audio-cache` の保存先変更＆ドライブ間安全移行を採用。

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

本プロジェクトは **MIT License** のもとで公開されています。
