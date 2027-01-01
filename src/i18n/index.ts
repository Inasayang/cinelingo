import { useCallback } from "react";
import { useAppStore } from "../stores/appStore";
import { en } from "./locales/en";
import { ja } from "./locales/ja";
import { zh, type TranslationKey } from "./locales/zh";

export type { TranslationKey };

export type UiLocale = "zh" | "en" | "ja";

export const UI_LOCALE_OPTIONS: {
  value: UiLocale;
  label: string;
  shortLabel: string;
  htmlLang: string;
}[] = [
  { value: "zh", label: "简体中文", shortLabel: "中文", htmlLang: "zh-CN" },
  { value: "en", label: "English", shortLabel: "EN", htmlLang: "en" },
  { value: "ja", label: "日本語", shortLabel: "日本語", htmlLang: "ja" },
];

const DICTIONARIES: Record<UiLocale, Record<TranslationKey, string>> = {
  zh,
  en,
  ja,
};

export function translate(
  locale: UiLocale,
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const dict = DICTIONARIES[locale] ?? zh;
  let template = dict[key] ?? zh[key] ?? key;
  if (!params) return template;
  for (const [paramKey, paramValue] of Object.entries(params)) {
    template = template.replaceAll(`{${paramKey}}`, String(paramValue));
  }
  return template;
}

export function useI18n(): {
  locale: UiLocale;
  setLocale: (l: UiLocale) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
} {
  const locale = useAppStore((s) => s.locale);
  const setLocale = useAppStore((s) => s.setLocale);
  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  );
  return { locale, setLocale, t };
}

export interface LocalizableModelMeta {
  description: string;
  supported_languages: string;
  short_lang_hint: string;
  recommended_for: string;
  gpu_support: string;
}

type LocalizedModelOverride = Omit<LocalizableModelMeta, "gpu_support">;

const MODEL_META_OVERRIDES: Record<Exclude<UiLocale, "zh">, Record<string, LocalizedModelOverride>> = {
  en: {
    "tinyasr-en-int4": {
      supported_languages: "English / Spanish / Italian / Portuguese",
      short_lang_hint: "EN/ES/IT/PT · Ultra-light",
      description:
        "Telegram's ultra-lightweight pure-Rust INT4 Zipformer model (~33 MB), running blazingly fast on CPU SIMD with punctuation, casing, and word-level timestamps.",
      recommended_for: "CPU-only laptops / Ultra-fast English listening",
    },
    "tinyasr-zh-int4": {
      supported_languages: "Chinese (Mandarin)",
      short_lang_hint: "ZH · Ultra-light",
      description:
        "Telegram's ultra-lightweight pure-Rust INT4 Mandarin model (~37 MB) with tiny RAM footprint, punctuation, and character-level timestamps on CPU.",
      recommended_for: "CPU-only laptops / Ultra-fast offline Chinese ASR",
    },
    "tinyasr-ja-int4": {
      supported_languages: "Japanese (日本語)",
      short_lang_hint: "JA · Ultra-light",
      description:
        "Telegram's ultra-lightweight pure-Rust INT4 Japanese model (~39 MB), running fast on CPU SIMD with punctuation and word-level timestamps.",
      recommended_for: "CPU-only laptops / Lightweight Japanese dictation",
    },
    "sensevoice-small-int8": {
      supported_languages: "Chinese / English / Japanese / Korean / Cantonese",
      short_lang_hint: "ZH/EN/JA/KO/YUE",
      description:
        "Lightweight ONNX INT8 model supporting Windows DirectML GPU acceleration and fast CPU inference, with CTC frame-level timestamps plus emotion and audio-event tags.",
      recommended_for: "East Asian & mixed ZH/EN · Fastest turnaround",
    },
    "whisper-small-q8_0": {
      supported_languages: "Primarily English · Common European languages",
      short_lang_hint: "EN / Lightweight",
      description:
        "Lightweight 8-bit quantized Whisper model with quick startup, low memory usage, and click-to-seek word timestamps.",
      recommended_for: "Laptops / Clear English talks & quick previews",
    },
    "parakeet-tdt-0.6b-v3-int8": {
      supported_languages:
        "English + 24 European languages only (FR/DE/ES/IT/RU, etc.; no CJK)",
      short_lang_hint: "EN / 25 European · GPU",
      description:
        "NVIDIA's 0.6B FastConformer-TDT model with DirectML GPU-accelerated encoder, automatic punctuation, casing, high-precision word timestamps, and virtually no silence hallucinations.",
      recommended_for: "Top pick for English, Western shows & podcasts",
    },
    "whisper-large-v3-turbo-q5_0": {
      supported_languages: "English / FR / DE / ES & European / 99 languages",
      short_lang_hint: "EN / Multilingual",
      description:
        "Next-gen large-v3-turbo 5-bit quantized build (replaces legacy Medium), delivering near-large accuracy and faster speed in a medium footprint.",
      recommended_for: "Daily English & multilingual study · Best value",
    },
    "kotoba-whisper-v2.0-q5_0": {
      supported_languages: "Japanese specialist (日本語)",
      short_lang_hint: "Japanese Specialist",
      description:
        "Distilled from Whisper Large-v3 and fine-tuned specifically for Japanese, with notably better proper nouns, colloquial contractions, and kana/kanji accuracy.",
      recommended_for: "Top pick for anime, J-dramas, NHK & Japanese podcasts",
    },
    "whisper-large-v3-turbo-q8_0": {
      supported_languages: "English / FR / DE / ES & European / 99 languages",
      short_lang_hint: "EN / Multilingual High-Acc",
      description:
        "High-precision 8-bit quantized large-v3-turbo build preserving near-lossless accuracy, connected speech nuance, and word-level timing.",
      recommended_for: "Complex sentences & flagship all-around listening",
    },
    "cohere-transcribe-2.0-nano-gguf": {
      supported_languages: "14 languages (ZH/EN/JA/KO/FR/DE/ES/IT/PT/NL/PL/AR/EL/VI)",
      short_lang_hint: "14 langs · GGUF Compact",
      description: "Official ggml-org GGUF quantized pair (Q4_K_M ~52 MB + mmproj Q8_0 ~366 MB, ~418 MB total). Runs via local llama-server /v1/audio/transcriptions (place llama-server.exe in llama-runtime/ or PATH).",
      recommended_for: "GGUF ecosystem · Compact multilingual transcription",
    },
    "cohere-transcribe-2.0-nano-int8": {
      supported_languages: "14 languages (ZH/EN/JA/KO/FR/DE/ES/IT/PT/NL/PL/AR/EL/VI)",
      short_lang_hint: "14 langs · High accuracy",
      description:
        "Cohere Labs Transcribe 2.0 Nano INT8 exported for sherpa-onnx (~911 MB), with built-in punctuation and ITN via the isolated sherpa-onnx runtime.",
      recommended_for: "High-accuracy multilingual listening with built-in punct & ITN",
    },
    "qwen3-asr-0.6b-int8": {
      supported_languages:
        "Chinese (incl. dialects) / ZH-EN mixed / EN / JA / KO & 30+ languages",
      short_lang_hint: "ZH / ZH-EN / 30+ Langs",
      description:
        "Alibaba Qwen end-to-end speech model (audio encoder + Qwen3 0.6B decoder) excelling at contextual correction, code-switched tech jargon, and Chinese dialects (auto-bundles 7.8 MB sherpa-onnx runtime).",
      recommended_for: "ZH-EN tech talks & nuanced Chinese content",
    },
    "whisper-large-v3-q5_0": {
      supported_languages: "English / Minor languages / Strong accents / 99 languages",
      short_lang_hint: "All Langs / Accents",
      description:
        "Full Whisper Large-v3 architecture (all 32 decoder layers), most resilient on heavy accents, academic terms, and noisy movie dialogue, with slower inference.",
      recommended_for: "Strong accents / Less-common languages / Academic lectures",
    },
    "silero-vad": {
      supported_languages: "Universal (language-independent)",
      short_lang_hint: "All Languages",
      description:
        "Shared high-precision voice activity detector that improves natural sentence segmentation and suppresses silence hallucinations (falls back to energy VAD if not downloaded).",
      recommended_for: "Strongly recommended · Universal segmentation boost",
    },
    "vibrato-unidic": {
      supported_languages: "Japanese (日本語)",
      short_lang_hint: "Japanese Furigana · High-Acc",
      description:
        "High-precision NINJAL UniDic dictionary for the pure-Rust Vibrato morphological analyzer, providing accurate context-aware kanji readings (furigana) for modern Japanese, idioms, and proper nouns.",
      recommended_for: "Recommended · Highest Japanese furigana accuracy",
    },
    "vibrato-ipadic": {
      supported_languages: "Japanese (日本語)",
      short_lang_hint: "Japanese Furigana · Compact",
      description:
        "Compact MeCab IPADIC dictionary for the pure-Rust Vibrato morphological analyzer, offering fast startup and low disk/RAM usage for Japanese kanji furigana.",
      recommended_for: "Lightweight option · Low disk & memory usage",
    },
    "gtcrn-simple": {
      supported_languages: "All languages (language-agnostic)",
      short_lang_hint: "Speech Denoise · Ultra-light",
      description:
        "Ultra-light ~0.5 MB 16 kHz streaming neural speech denoiser (from sherpa-onnx official releases). Toggle on per transcription to suppress background hiss, wind, and ambient noise without re-decoding.",
      recommended_for: "Noisy recordings / podcasts / heavy background hum",
    },
    "uvr-mdx-voc-ft": {
      supported_languages: "All languages (language-agnostic)",
      short_lang_hint: "Vocal Sep · Strip BGM",
      description:
        "Classic UVR MDX-Net vocal separator (~64 MB). Strips heavy background music and sound effects before ASR to reduce hallucinations on movies, anime, and variety shows (DirectML GPU with CPU fallback).",
      recommended_for: "Heavy BGM / movies / anime / variety shows",
    },
    "campplus-zh-en": {
      supported_languages: "All languages (ZH/EN tuned)",
      short_lang_hint: "Diarization · S1/S2",
      description:
        "Alibaba 3D-Speaker CAM++ speaker embedding model (~27 MB). Clusters speech chunks online by cosine similarity and tags segments with [S1] / [S2] speaker labels for podcasts and multi-speaker interviews.",
      recommended_for: "Podcasts / interviews / multi-speaker dialogues",
    },
  },
  ja: {
    "tinyasr-en-int4": {
      supported_languages: "英語 / スペイン語 / イタリア語 / ポルトガル語",
      short_lang_hint: "英/西/伊/葡 · 超軽量",
      description:
        "Telegram 公開の超軽量・純 Rust INT4 Zipformer 音声モデル（約 33 MB）。CPU SIMD で高速動作し、句読点・大文字小文字・単語タイムスタンプに対応。",
      recommended_for: "GPU なしノートPC / 超高速な英語精聴",
    },
    "tinyasr-zh-int4": {
      supported_languages: "中国語（普通話）",
      short_lang_hint: "中国語 · 超軽量",
      description:
        "Telegram 公開の超軽量・純 Rust INT4 中国語モデル（約 37 MB）。省メモリな CPU 推論で句読点・文字級タイムスタンプ付き。",
      recommended_for: "GPU なし環境 / 中国語の高速オフライン文字起こし",
    },
    "tinyasr-ja-int4": {
      supported_languages: "日本語",
      short_lang_hint: "日本語 · 超軽量",
      description:
        "Telegram 公開の超軽量・純 Rust INT4 日本語モデル（約 39 MB）。CPU SIMD で高速に動作し、句読点・単語タイムスタンプに対応。",
      recommended_for: "GPU なし環境 / 軽量な日本語ディクテーション",
    },
    "sensevoice-small-int8": {
      supported_languages: "中国語 / 英語 / 日本語 / 韓国語 / 広東語",
      short_lang_hint: "中/英/日/韓/広東",
      description:
        "Windows DirectML GPU アクセラレーションと高速 CPU 推論に対応する軽量 ONNX INT8 モデル。CTC フレーム級タイムスタンプと感情・音声イベントタグを内蔵。",
      recommended_for: "東アジア言語・中英混在 · 最速文字起こしに最適",
    },
    "whisper-small-q8_0": {
      supported_languages: "英語中心 · 主要な欧州言語に対応",
      short_lang_hint: "英語 / 軽量",
      description:
        "高速起動・省メモリな 8-bit 量子化 Whisper モデル。クリック移動できる単語タイムスタンプに対応。",
      recommended_for: "ノートPC / 明瞭な英語スピーチの高速試聴",
    },
    "parakeet-tdt-0.6b-v3-int8": {
      supported_languages:
        "英語＋欧州24言語のみ（仏・独・西・伊・露など、日中韓非対応）",
      short_lang_hint: "英語/欧州25言語 · GPU",
      description:
        "NVIDIA の 0.6B FastConformer-TDT モデル。エンコーダーが DirectML GPU で直接動作し、句読点・大文字小文字・高精度単語タイムスタンプ付きで無音幻覚が極めて少ない。",
      recommended_for: "英語・海外ドラマ・ポッドキャスト精聴の定番",
    },
    "whisper-large-v3-turbo-q5_0": {
      supported_languages: "英語 / 仏 / 独 / 西など欧州言語 / 99言語対応",
      short_lang_hint: "英語/多言語汎用",
      description:
        "新世代 large-v3-turbo の 5-bit 量子化版（旧 Medium の上位互換）。中型サイズで大型モデルに近い高精度と高速処理を両立。",
      recommended_for: "英語・多言語の日常精聴 · コスパ最優先",
    },
    "kotoba-whisper-v2.0-q5_0": {
      supported_languages: "日本語特化 (日本語)",
      short_lang_hint: "日本語特化",
      description:
        "Whisper Large-v3 をベースに日本語向けに蒸留・ファインチューニングされた特化モデル。固有名詞・口語表現・かな漢字変換の精度が汎用版より大幅に向上。",
      recommended_for: "アニメ / 日本ドラマ / NHK / 日本語ポッドキャスト精聴",
    },
    "whisper-large-v3-turbo-q8_0": {
      supported_languages: "英語 / 仏 / 独 / 西など欧州言語 / 99言語対応",
      short_lang_hint: "英語/多言語高精度",
      description:
        "large-v3-turbo の 8-bit 高精度量子化版。ほぼ無劣化の認識品質でリンキングや弱形、単語タイムスタンプを忠実に再現。",
      recommended_for: "長文・難文の精聴 · 総合主力フラッグシップ",
    },
    "cohere-transcribe-2.0-nano-gguf": {
      supported_languages: "14 言語（中/英/日/韓/仏/独/西/伊/葡/蘭/波/亜/希/越）",
      short_lang_hint: "14言語 · GGUF 軽量",
      description: "ggml-org 公式 GGUF 量子化ペア（Q4_K_M 約 52 MB + mmproj Q8_0 約 366 MB、合計約 418 MB）。ローカルの llama-server /v1/audio/transcriptions で推論します（llama-runtime/ または PATH に llama-server.exe が必要）。",
      recommended_for: "GGUF エコシステム・省容量多言語認識",
    },
    "cohere-transcribe-2.0-nano-int8": {
      supported_languages: "14 言語（中/英/日/韓/仏/独/西/伊/葡/蘭/波/亜/希/越）",
      short_lang_hint: "14言語 · 高精度",
      description:
        "Cohere Labs Transcribe 2.0 Nano INT8（sherpa-onnx 公式量子化エクスポート、約 911 MB）。句読点・ITN を内蔵し、分離 sherpa-onnx ランタイムで動作します。",
      recommended_for: "多言語高精度精聴 · 句読点・ITN 内蔵",
    },
    "qwen3-asr-0.6b-int8": {
      supported_languages:
        "中国語(方言含む) / 中英混在 / 英語 / 日本語 / 韓国語など30言語以上",
      short_lang_hint: "中国語/中英混/30+言語",
      description:
        "Alibaba Qwen のエンドツーエンド音声モデル（音声エンコーダー＋Qwen3 0.6B デコーダー）。文脈補正や中英混在の技術用語・方言認識に強い（ダウンロード時に 7.8 MB の sherpa-onnx ランタイムを自動同梱）。",
      recommended_for: "中英混在の技術動画 / 複雑な中国語コンテンツの精聴",
    },
    "whisper-large-v3-q5_0": {
      supported_languages: "英語 / 少数言語 / 強いアクセント / 99言語対応",
      short_lang_hint: "全言語/複雑アクセント",
      description:
        "フル版 Whisper Large-v3（全32層デコーダー）。強いアクセント・学術用語・雑音の多い映画台詞に最も安定（推論速度はやや低速）。",
      recommended_for: "強いアクセントの洋画 / 少数言語 / 学術講義",
    },
    "silero-vad": {
      supported_languages: "全言語共通（言語非依存）",
      short_lang_hint: "全言語共通",
      description:
        "全エンジン共通の高精度音声区間検出（VAD）モデル。自然な文区切りを向上し無音時の幻覚を抑制します（未ダウンロード時はエネルギー検出へ自動フォールバック）。",
      recommended_for: "強く推奨 · 汎用文区切り強化",
    },
    "vibrato-unidic": {
      supported_languages: "日本語",
      short_lang_hint: "日本語ふりがな · 高精度",
      description:
        "純 Rust 形態素解析器 Vibrato 向けの高精度 UniDic 辞書。現代日本語・慣用表現・固有名詞の文脈に応じた正確な漢字読み（ふりがな）を生成します。",
      recommended_for: "推奨 · 最高精度の日本語ふりがな表示",
    },
    "vibrato-ipadic": {
      supported_languages: "日本語",
      short_lang_hint: "日本語ふりがな · 軽量",
      description:
        "純 Rust 形態素解析器 Vibrato 向けの軽量 MeCab IPADIC 辞書。高速起動・省容量で日本語漢字のふりがな表示に対応します。",
      recommended_for: "軽量版 · 省容量・低メモリ環境向け",
    },
    "gtcrn-simple": {
      supported_languages: "全言語対応（言語非依存）",
      short_lang_hint: "音声ノイズ除去 · 超軽量",
      description:
        "約 0.5 MB の超軽量 16 kHz ストリーミングニューラルノイズ除去モデル（sherpa-onnx 公式リリース）。再デコード不要で、必要に応じて環境音・風切り音・背景ノイズを抑制できます。",
      recommended_for: "ノイズの多い録音・ポッドキャスト・屋外収録向け",
    },
    "uvr-mdx-voc-ft": {
      supported_languages: "全言語対応（言語非依存）",
      short_lang_hint: "ボーカル分離 · BGM除去",
      description:
        "定番の UVR MDX-Net ボーカル分離モデル（約 64 MB）。ASR 前に BGM や効果音を分離し、映画・アニメ・バラエティ番組の誤認識やハルシネーションを大幅に軽減します（DirectML GPU 優先・CPU 自動フォールバック）。",
      recommended_for: "強い BGM・映画・アニメ・バラエティの精聴向け",
    },
    "campplus-zh-en": {
      supported_languages: "全言語対応（中/英最適化）",
      short_lang_hint: "話者分離 · S1/S2",
      description:
        "Alibaba 3D-Speaker CAM++ 話者埋め込みモデル（約 27 MB）。音声チャンクをコサイン類似度でオンラインクラスタリングし、[S1] / [S2] ラベルを自動付与します。",
      recommended_for: "ポッドキャスト・インタビュー・複数人会話向け",
    },
  },
};

function localizeGpuSupport(gpuSupport: string, locale: UiLocale): string {
  if (locale === "zh") return gpuSupport;
  if (gpuSupport === "CPU (可选 CUDA/Vulkan)") {
    return locale === "en" ? "CPU (Optional CUDA/Vulkan)" : "CPU (CUDA/Vulkan対応可)";
  }
  if (gpuSupport === "CPU 极轻") {
    return locale === "en" ? "Ultra-light CPU" : "超軽量 CPU";
  }
  if (gpuSupport === "CPU (SIMD 极速)") {
    return locale === "en" ? "CPU (SIMD Fast)" : "CPU (SIMD 高速)";
  }
  return gpuSupport;
}

export function getLocalizedModelMeta(
  model: {
    id: string;
    description: string;
    supported_languages: string;
    short_lang_hint: string;
    recommended_for: string;
    gpu_support: string;
  },
  locale: UiLocale
): LocalizableModelMeta {
  if (locale === "zh") {
    return {
      description: model.description,
      supported_languages: model.supported_languages,
      short_lang_hint: model.short_lang_hint,
      recommended_for: model.recommended_for,
      gpu_support: model.gpu_support,
    };
  }
  const override = MODEL_META_OVERRIDES[locale]?.[model.id];
  return {
    description: override?.description ?? model.description,
    supported_languages: override?.supported_languages ?? model.supported_languages,
    short_lang_hint: override?.short_lang_hint ?? model.short_lang_hint,
    recommended_for: override?.recommended_for ?? model.recommended_for,
    gpu_support: localizeGpuSupport(model.gpu_support, locale),
  };
}

const FIXED_STATUS_MAP: Record<string, { en: string; ja: string }> = {
  "正在初始化音频解码...": {
    en: "Initializing audio decoder...",
    ja: "音声デコードを初期化中...",
  },
  "正在初始化识别任务...": {
    en: "Initializing transcription task...",
    ja: "音声認識タスクを初期化中...",
  },
  "已从本地缓存加载": {
    en: "Loaded from local cache",
    ja: "ローカルキャッシュから読み込みました",
  },
  "识别完成": {
    en: "Transcription complete",
    ja: "音声認識が完了しました",
  },
  "已取消识别任务": {
    en: "Transcription cancelled",
    ja: "音声認識タスクをキャンセルしました",
  },
  "已取消音频解码": {
    en: "Audio decoding cancelled",
    ja: "音声デコードをキャンセルしました",
  },
  "正在解码并提取 16kHz 音频...": {
    en: "Decoding and extracting 16kHz audio...",
    ja: "16kHz 音声をデコード・抽出中...",
  },
  "正在写入 16kHz 音频缓存...": {
    en: "Writing 16kHz audio cache...",
    ja: "16kHz 音声キャッシュを書き込み中...",
  },
  "已命中已解码音频缓存，跳过解码直接进入识别...": {
    en: "Using cached decoded audio, skipping decode...",
    ja: "デコード済み音声キャッシュを使用、デコードをスキップします...",
  },
  "未找到音频缓存，正在解码并保存到本地缓存...": {
    en: "No audio cache found, decoding and saving locally...",
    ja: "音声キャッシュがありません。デコードしてローカルに保存中...",
  },
  "正在执行语音端点检测与断句 (VAD)...": {
    en: "Running voice activity detection & segmentation (VAD)...",
    ja: "音声区間検出と文区切りを実行中 (VAD)...",
  },
  "已恢复，正在执行语音端点检测与断句 (VAD)...": {
    en: "Resumed, running voice activity detection (VAD)...",
    ja: "再開しました。音声区間検出を実行中 (VAD)...",
  },
  "正在暂停（等待当前分片完成）...": {
    en: "Pausing (waiting for current chunk to finish)...",
    ja: "一時停止中（現在のチャンク完了を待機中）...",
  },
  "已取消暂停，继续识别...": {
    en: "Pause cancelled, continuing transcription...",
    ja: "一時停止を解除し、認識を続行中...",
  },
  "已暂停（等待继续语音端点检测）": {
    en: "Paused (waiting to resume VAD)",
    ja: "一時停止中（VAD の再開待ち）",
  },
  "已暂停（等待继续加载模型）": {
    en: "Paused (waiting to resume model loading)",
    ja: "一時停止中（モデル読み込みの再開待ち）",
  },
};

export function localizeBackendStatus(
  message: string,
  _stage: string,
  locale: UiLocale
): string {
  if (!message || locale === "zh") return message;

  const trimmed = message.trim();
  const fixed = FIXED_STATUS_MAP[trimmed];
  if (fixed) return fixed[locale];

  // Decoding audio with parentheses: "正在解码音频 (12s)..."
  let match = trimmed.match(/^正在解码音频\s*\((\d+(?:\.\d+)?)s\)\.{0,3}$/);
  if (match) {
    const [, sec] = match;
    return locale === "en"
      ? `Decoding audio (${sec}s)...`
      : `音声をデコード中 (${sec}秒)...`;
  }

  // Decoding audio with total: "正在解码音频 12s / 120s"
  match = trimmed.match(/^正在解码音频\s*(\d+(?:\.\d+)?)s\s*\/\s*(\d+(?:\.\d+)?)s$/);
  if (match) {
    const [, cur, total] = match;
    return locale === "en"
      ? `Decoding audio ${cur}s / ${total}s`
      : `音声をデコード中 ${cur}秒 / ${total}秒`;
  }

  // Decoding audio without total: "正在解码音频 12s"
  match = trimmed.match(/^正在解码音频\s*(\d+(?:\.\d+)?)s$/);
  if (match) {
    const [, cur] = match;
    return locale === "en"
      ? `Decoding audio ${cur}s`
      : `音声をデコード中 ${cur}秒`;
  }

  // Loading model: "[已恢复，]正在加载模型 <Name> (GPU 优先|CPU)..."
  match = trimmed.match(/^(已恢复，)?正在加载模型\s+(.+?)\s*\((GPU 优先|CPU)\)\.{0,3}$/);
  if (match) {
    const [, resumed, modelName, mode] = match;
    const localizedMode =
      mode === "GPU 优先" ? (locale === "en" ? "GPU preferred" : "GPU優先") : "CPU";
    if (locale === "en") {
      return `${resumed ? "Resumed, loading" : "Loading"} model ${modelName} (${localizedMode})...`;
    }
    return `${resumed ? "再開しました。" : ""}モデル ${modelName} を読み込み中 (${localizedMode})...`;
  }

  // Transcribing with GPU throttle: "正在识别 [GPU · CUDA · 限流 75%] (201/614) · 52%"
  match = trimmed.match(
    /^正在识别\s*\[(.+?)\s*·\s*限流\s*(\d+)%\]\s*\((\d+)\/(\d+)\)\s*·\s*(\d+)%$/
  );
  if (match) {
    const [, device, limit, cur, total, pct] = match;
    return locale === "en"
      ? `Transcribing [${device} · Limit ${limit}%] (${cur}/${total}) · ${pct}%`
      : `音声認識中 [${device} · 制限 ${limit}%] (${cur}/${total}) · ${pct}%`;
  }

  // Transcribing normal: "正在识别 [GPU · CUDA] (201/614) · 52%"
  match = trimmed.match(/^正在识别\s*\[(.+?)\]\s*\((\d+)\/(\d+)\)\s*·\s*(\d+)%$/);
  if (match) {
    const [, device, cur, total, pct] = match;
    return locale === "en"
      ? `Transcribing [${device}] (${cur}/${total}) · ${pct}%`
      : `音声認識中 [${device}] (${cur}/${total}) · ${pct}%`;
  }

  // Paused: "已暂停 [GPU · CUDA] (12/48) · 47%"
  match = trimmed.match(/^已暂停\s*\[(.+?)\]\s*\((\d+)\/(\d+)\)\s*·\s*(\d+)%$/);
  if (match) {
    const [, device, cur, total, pct] = match;
    return locale === "en"
      ? `Paused [${device}] (${cur}/${total}) · ${pct}%`
      : `一時停止 [${device}] (${cur}/${total}) · ${pct}%`;
  }

  // Resumed: "已恢复识别 [GPU · CUDA] (12/48) · 47%"
  match = trimmed.match(/^已恢复识别\s*\[(.+?)\]\s*\((\d+)\/(\d+)\)\s*·\s*(\d+)%$/);
  if (match) {
    const [, device, cur, total, pct] = match;
    return locale === "en"
      ? `Resumed transcription [${device}] (${cur}/${total}) · ${pct}%`
      : `音声認識を再開 [${device}] (${cur}/${total}) · ${pct}%`;
  }

  return message;
}

const LANGUAGE_CODES = ["auto", "en", "zh", "ja", "ko", "yue", "fr", "de", "es"] as const;

export function getLanguageOptions(locale: UiLocale): { value: string; label: string }[] {
  return LANGUAGE_CODES.map((code) => ({
    value: code,
    label: translate(locale, `lang.${code}` as TranslationKey),
  }));
}

export function getShortLanguageLabel(code: string, locale: UiLocale): string {
  const key = `langShort.${code}` as TranslationKey;
  if (key in zh) {
    return translate(locale, key);
  }
  return code;
}

const GPU_PRESET_VALUES = [
  { value: 100, key: "gpuPreset.p100" },
  { value: 75, key: "gpuPreset.p75" },
  { value: 50, key: "gpuPreset.p50" },
  { value: 25, key: "gpuPreset.p25" },
] as const;

export function getGpuLoadPresets(locale: UiLocale): { value: number; label: string }[] {
  return GPU_PRESET_VALUES.map((item) => ({
    value: item.value,
    label: translate(locale, item.key),
  }));
}

export function getEmotionLabel(
  emotion: string | null | undefined,
  locale: UiLocale
): string | null {
  if (!emotion) return null;
  const key = `emotion.${emotion}` as TranslationKey;
  if (key in zh) {
    return translate(locale, key);
  }
  return emotion;
}

export function getEventLabel(
  event: string | null | undefined,
  locale: UiLocale
): string | null {
  if (!event) return null;
  const key = `event.${event}` as TranslationKey;
  if (key in zh) {
    return translate(locale, key);
  }
  return event;
}
