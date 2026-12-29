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
