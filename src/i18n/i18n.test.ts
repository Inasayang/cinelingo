import { describe, expect, test } from "bun:test";
import {
  UI_LOCALE_OPTIONS,
  getEmotionLabel,
  getEventLabel,
  getGpuLoadPresets,
  getLanguageOptions,
  getLocalizedModelMeta,
  getShortLanguageLabel,
  localizeBackendStatus,
  translate,
  type UiLocale,
} from "./index";
import { en } from "./locales/en";
import { ja } from "./locales/ja";
import { zh, type TranslationKey } from "./locales/zh";

const ALL_BUILTIN_MODEL_IDS = [
  "tinyasr-en-int4",
  "tinyasr-zh-int4",
  "tinyasr-ja-int4",
  "sensevoice-small-int8",
  "whisper-small-q8_0",
  "parakeet-tdt-0.6b-v3-int8",
  "whisper-large-v3-turbo-q5_0",
  "kotoba-whisper-v2.0-q5_0",
  "whisper-large-v3-turbo-q8_0",
  "qwen3-asr-0.6b-int8",
  "cohere-transcribe-2.0-nano-int8",
  "cohere-transcribe-2.0-nano-gguf",
  "whisper-large-v3-q5_0",
  "silero-vad",
  "vibrato-unidic",
  "vibrato-ipadic",
  "gtcrn-simple",
  "uvr-mdx-voc-ft",
  "campplus-zh-en",
] as const;

describe("i18n locale dictionaries", () => {
  test("zh, en, and ja have identical keys and no empty values", () => {
    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    const jaKeys = Object.keys(ja).sort();

    expect(enKeys).toEqual(zhKeys);
    expect(jaKeys).toEqual(zhKeys);

    for (const key of zhKeys as TranslationKey[]) {
      expect(zh[key].trim().length).toBeGreaterThan(0);
      expect(en[key].trim().length).toBeGreaterThan(0);
      expect(ja[key].trim().length).toBeGreaterThan(0);

      const extractPlaceholders = (s: string) =>
        [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
      const zhParams = extractPlaceholders(zh[key]);
      expect(extractPlaceholders(en[key])).toEqual(zhParams);
      expect(extractPlaceholders(ja[key])).toEqual(zhParams);
    }
  });

  test("UI_LOCALE_OPTIONS defines zh, en, ja cleanly", () => {
    expect(UI_LOCALE_OPTIONS.map((o) => o.value)).toEqual(["zh", "en", "ja"]);
    expect(UI_LOCALE_OPTIONS.find((o) => o.value === "zh")?.htmlLang).toBe("zh-CN");
    expect(UI_LOCALE_OPTIONS.find((o) => o.value === "en")?.htmlLang).toBe("en");
    expect(UI_LOCALE_OPTIONS.find((o) => o.value === "ja")?.htmlLang).toBe("ja");
  });

  test("parameter interpolation works consistently across all 3 locales", () => {
    const locales: UiLocale[] = ["zh", "en", "ja"];
    for (const loc of locales) {
      const progress = translate(loc, "app.progress", { time: "01:23" });
      expect(progress).toContain("01:23");
      expect(progress).not.toContain("{time}");

      const cached = translate(loc, "transcript.cachedAudio", {
        duration: "04:56",
        size: "9.2 MB",
      });
      expect(cached).toContain("04:56");
      expect(cached).toContain("9.2 MB");
      expect(cached).not.toContain("{duration}");
      expect(cached).not.toContain("{size}");

      const confirm = translate(loc, "transcript.confirmRegenerateWithBookmarks", {
        model: "Whisper",
        lang: "EN",
        count: 42,
        bookmarks: 3,
      });
      expect(confirm).toContain("Whisper");
      expect(confirm).toContain("EN");
      expect(confirm).toContain("42");
      expect(confirm).toContain("3");
    }
  });

  test("language, GPU preset, emotion, and event helpers return localized labels", () => {
    expect(getLanguageOptions("zh")).toHaveLength(9);
    expect(getLanguageOptions("en")[0]).toEqual({ value: "auto", label: "Auto Detect" });
    expect(getLanguageOptions("ja")[3]).toEqual({ value: "ja", label: "日本語" });

    expect(getShortLanguageLabel("en", "zh")).toBe("英语");
    expect(getShortLanguageLabel("en", "en")).toBe("EN");
    expect(getShortLanguageLabel("ja", "ja")).toBe("日本語");
    expect(getShortLanguageLabel("unknown", "en")).toBe("unknown");

    expect(getGpuLoadPresets("en")).toEqual([
      { value: 100, label: "100% Full" },
      { value: 75, label: "75% Balanced" },
      { value: 50, label: "50% Eco" },
      { value: 25, label: "25% Background" },
    ]);
    expect(getGpuLoadPresets("ja")[1].label).toBe("75% バランス");

    expect(getEmotionLabel("HAPPY", "en")).toBe("😊 Happy");
    expect(getEmotionLabel("SURPRISED", "ja")).toBe("😲 驚き");
    expect(getEmotionLabel(null, "en")).toBeNull();

    expect(getEventLabel("Applause", "en")).toBe("👏 Applause");
    expect(getEventLabel("Laughter", "ja")).toBe("😄 笑い声");
    expect(getEventLabel(undefined, "ja")).toBeNull();
  });
});

describe("localizeBackendStatus", () => {
  test("returns original message for zh or empty input", () => {
    const raw = "正在识别 [GPU · CUDA · 限流 75%] (201/614) · 52%";
    expect(localizeBackendStatus(raw, "transcribing", "zh")).toBe(raw);
    expect(localizeBackendStatus("", "idle", "en")).toBe("");
  });

  test("translates decoding, VAD, loading, progress, throttled, paused, and resumed messages", () => {
    expect(localizeBackendStatus("正在解码音频 (12s)...", "decoding", "en")).toBe(
      "Decoding audio (12s)..."
    );
    expect(localizeBackendStatus("正在解码音频 (12s)...", "decoding", "ja")).toBe(
      "音声をデコード中 (12秒)..."
    );

    expect(localizeBackendStatus("正在解码音频 15s / 120s", "decoding", "en")).toBe(
      "Decoding audio 15s / 120s"
    );
    expect(localizeBackendStatus("正在解码音频 15s / 120s", "decoding", "ja")).toBe(
      "音声をデコード中 15秒 / 120秒"
    );

    expect(
      localizeBackendStatus(
        "已命中已解码音频缓存，跳过解码直接进入识别...",
        "loading_audio",
        "en"
      )
    ).toBe("Using cached decoded audio, skipping decode...");

    expect(
      localizeBackendStatus("正在执行语音端点检测与断句 (VAD)...", "vad", "ja")
    ).toBe("音声区間検出と文区切りを実行中 (VAD)...");

    expect(
      localizeBackendStatus(
        "正在加载模型 SenseVoice-Small (INT8) (GPU 优先)...",
        "loading_model",
        "en"
      )
    ).toBe("Loading model SenseVoice-Small (INT8) (GPU preferred)...");

    expect(
      localizeBackendStatus(
        "正在加载模型 SenseVoice-Small (INT8) (GPU 优先)...",
        "loading_model",
        "ja"
      )
    ).toBe("モデル SenseVoice-Small (INT8) を読み込み中 (GPU優先)...");

    expect(
      localizeBackendStatus(
        "正在识别 [GPU · CUDA · 限流 75%] (201/614) · 52%",
        "transcribing",
        "en"
      )
    ).toBe("Transcribing [GPU · CUDA · Limit 75%] (201/614) · 52%");

    expect(
      localizeBackendStatus(
        "正在识别 [GPU · CUDA · 限流 75%] (201/614) · 52%",
        "transcribing",
        "ja"
      )
    ).toBe("音声認識中 [GPU · CUDA · 制限 75%] (201/614) · 52%");

    expect(
      localizeBackendStatus("已暂停 [GPU · CUDA] (12/48) · 47%", "paused", "en")
    ).toBe("Paused [GPU · CUDA] (12/48) · 47%");

    expect(
      localizeBackendStatus("已暂停 [GPU · CUDA] (12/48) · 47%", "paused", "ja")
    ).toBe("一時停止 [GPU · CUDA] (12/48) · 47%");

    expect(
      localizeBackendStatus("正在暂停（等待当前分片完成）...", "pausing", "en")
    ).toBe("Pausing (waiting for current chunk to finish)...");

    expect(
      localizeBackendStatus("已恢复识别 [GPU · CUDA] (12/48) · 47%", "transcribing", "en")
    ).toBe("Resumed transcription [GPU · CUDA] (12/48) · 47%");

    expect(localizeBackendStatus("识别完成", "done", "en")).toBe(
      "Transcription complete"
    );
    expect(localizeBackendStatus("已取消识别任务", "cancelled", "ja")).toBe(
      "音声認識タスクをキャンセルしました"
    );

    // Unknown strings fall back untouched
    expect(localizeBackendStatus("Custom backend message", "custom", "en")).toBe(
      "Custom backend message"
    );
  });
});

describe("getLocalizedModelMeta", () => {
  test("provides localized metadata for all 14 built-in models in en and ja", () => {
    for (const id of ALL_BUILTIN_MODEL_IDS) {
      const zhStub = {
        id,
        description: "中文描述",
        supported_languages: "中文支持",
        short_lang_hint: "中文提示",
        recommended_for: "中文推荐",
        gpu_support:
          id === "silero-vad" || id.startsWith("vibrato-")
            ? "CPU 极轻"
            : id.startsWith("tinyasr-")
              ? "CPU (SIMD 极速)"
              : id.startsWith("whisper-")
                ? "CPU (可选 CUDA/Vulkan)"
                : "DirectML GPU",
      };

      expect(getLocalizedModelMeta(zhStub, "zh")).toEqual({
        description: zhStub.description,
        supported_languages: zhStub.supported_languages,
        short_lang_hint: zhStub.short_lang_hint,
        recommended_for: zhStub.recommended_for,
        gpu_support: zhStub.gpu_support,
      });

      const enMeta = getLocalizedModelMeta(zhStub, "en");
      expect(enMeta.description).not.toBe(zhStub.description);
      expect(enMeta.supported_languages).not.toBe(zhStub.supported_languages);
      expect(enMeta.short_lang_hint).not.toBe(zhStub.short_lang_hint);
      expect(enMeta.recommended_for).not.toBe(zhStub.recommended_for);

      const jaMeta = getLocalizedModelMeta(zhStub, "ja");
      expect(jaMeta.description).not.toBe(zhStub.description);
      expect(jaMeta.supported_languages).not.toBe(zhStub.supported_languages);
      expect(jaMeta.short_lang_hint).not.toBe(zhStub.short_lang_hint);
      expect(jaMeta.recommended_for).not.toBe(zhStub.recommended_for);

      if (id === "silero-vad" || id.startsWith("vibrato-")) {
        expect(enMeta.gpu_support).toBe("Ultra-light CPU");
        expect(jaMeta.gpu_support).toBe("超軽量 CPU");
      } else if (id.startsWith("tinyasr-")) {
        expect(enMeta.gpu_support).toBe("CPU (SIMD Fast)");
        expect(jaMeta.gpu_support).toBe("CPU (SIMD 高速)");
      } else if (id.startsWith("whisper-")) {
        expect(enMeta.gpu_support).toBe("CPU (Optional CUDA/Vulkan)");
        expect(jaMeta.gpu_support).toBe("CPU (CUDA/Vulkan対応可)");
      }
    }
  });
});
