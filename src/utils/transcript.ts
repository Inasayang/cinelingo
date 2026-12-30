import type { CachedTranscriptMeta, UiLocale } from "../types";

const LANGUAGE_SHORT_LABELS: Record<UiLocale, Record<string, string>> = {
  zh: {
    auto: "自动",
    en: "英语",
    zh: "中文",
    ja: "日语",
    ko: "韩语",
    yue: "粤语",
    fr: "法语",
    de: "德语",
    es: "西语",
  },
  en: {
    auto: "Auto",
    en: "English",
    zh: "Chinese",
    ja: "Japanese",
    ko: "Korean",
    yue: "Cantonese",
    fr: "French",
    de: "German",
    es: "Spanish",
  },
  ja: {
    auto: "自動",
    en: "英語",
    zh: "中国語",
    ja: "日本語",
    ko: "韓国語",
    yue: "広東語",
    fr: "フランス語",
    de: "ドイツ語",
    es: "スペイン語",
  },
};

export function findCachedTranscript(
  list: CachedTranscriptMeta[],
  modelId: string,
  language: string
): CachedTranscriptMeta | null {
  return (
    list.find((item) => item.model_id === modelId && item.language === language) ??
    null
  );
}

export function getModelCachedLanguages(
  list: CachedTranscriptMeta[],
  modelId: string
): CachedTranscriptMeta[] {
  return list.filter((item) => item.model_id === modelId);
}

export function resolveLanguageOnModelChange(
  list: CachedTranscriptMeta[],
  nextModelId: string,
  currentLanguage: string
): string {
  if (findCachedTranscript(list, nextModelId, currentLanguage)) {
    return currentLanguage;
  }
  const modelEntries = getModelCachedLanguages(list, nextModelId);
  if (modelEntries.length > 0) {
    return modelEntries[0].language;
  }
  return currentLanguage;
}

export function formatLanguageShortLabel(
  code: string,
  locale: UiLocale = "zh"
): string {
  const map = LANGUAGE_SHORT_LABELS[locale] ?? LANGUAGE_SHORT_LABELS.zh;
  return map[code] ?? code;
}

export function formatTranscriptTime(iso: string): string {
  const trimmed = iso.trim();
  if (!trimmed) return "";
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${month}-${day} ${hours}:${minutes}`;
}

type LineScript = "ja" | "ko" | "zh" | "western";

function classifyLineScript(line: string): LineScript {
  if (/[\u3040-\u30FF\uFF65-\uFF9F]/.test(line)) return "ja";
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(line)) return "ko";
  if (/[\u4E00-\u9FFF\u3400-\u4DBF\u3005]/.test(line)) return "zh";
  return "western";
}

function startsWithDialogueDash(line: string): boolean {
  return /^(?:[-–—]\s|－)/.test(line.trimStart());
}

/**
 * Reflows hard-wrapped same-language lines (e.g. wrapped English movie subtitles)
 * while preserving bilingual splits and multi-speaker dialogue dashes.
 */
export function reflowSubtitleLines(text: string): string[] {
  const rawLines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length <= 1) return rawLines;

  const merged: { script: LineScript; text: string }[] = [];
  for (const line of rawLines) {
    const script = classifyLineScript(line);
    const prev = merged[merged.length - 1];
    if (prev && prev.script === script && !startsWithDialogueDash(line)) {
      if (script === "western" || script === "ko") {
        prev.text = prev.text.endsWith("-")
          ? `${prev.text}${line}`
          : `${prev.text} ${line}`;
      } else {
        prev.text = `${prev.text}${line}`;
      }
      continue;
    }
    merged.push({ script, text: line });
  }
  return merged.map((m) => m.text);
}
