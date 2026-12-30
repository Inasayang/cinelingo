import { describe, expect, test } from "bun:test";
import type { CachedTranscriptMeta } from "../types";
import {
  findCachedTranscript,
  formatLanguageShortLabel,
  formatTranscriptTime,
  getModelCachedLanguages,
  reflowSubtitleLines,
  resolveLanguageOnModelChange,
} from "./transcript";

const SAMPLE_LIST: CachedTranscriptMeta[] = [
  {
    model_id: "whisper-large-v3",
    language: "ja",
    segment_count: 120,
    bookmarked_count: 5,
    created_at: "2026-12-29T12:30:00Z",
  },
  {
    model_id: "whisper-large-v3",
    language: "en",
    segment_count: 118,
    bookmarked_count: 2,
    created_at: "2026-12-28T10:15:00Z",
  },
  {
    model_id: "sensevoice-small-int8",
    language: "auto",
    segment_count: 115,
    bookmarked_count: 0,
    created_at: "2026-12-27T08:00:00Z",
  },
];

describe("findCachedTranscript", () => {
  test("returns exact matching entry for model_id and language", () => {
    const hit = findCachedTranscript(SAMPLE_LIST, "whisper-large-v3", "en");
    expect(hit).toEqual(SAMPLE_LIST[1]);
  });

  test("returns null when model_id matches but language does not", () => {
    expect(findCachedTranscript(SAMPLE_LIST, "whisper-large-v3", "zh")).toBeNull();
  });

  test("returns null when model_id does not exist or list is empty", () => {
    expect(findCachedTranscript(SAMPLE_LIST, "parakeet-tdt", "auto")).toBeNull();
    expect(findCachedTranscript([], "whisper-large-v3", "ja")).toBeNull();
  });
});

describe("getModelCachedLanguages", () => {
  test("returns all entries for a model preserving order", () => {
    const entries = getModelCachedLanguages(SAMPLE_LIST, "whisper-large-v3");
    expect(entries).toHaveLength(2);
    expect(entries[0].language).toBe("ja");
    expect(entries[1].language).toBe("en");
  });

  test("returns empty array for a model with no cached transcripts", () => {
    expect(getModelCachedLanguages(SAMPLE_LIST, "parakeet-tdt")).toEqual([]);
  });
});

describe("resolveLanguageOnModelChange", () => {
  test("keeps current language when exact (nextModelId, currentLanguage) cache exists", () => {
    expect(
      resolveLanguageOnModelChange(SAMPLE_LIST, "whisper-large-v3", "en")
    ).toBe("en");
  });

  test("falls back to first (most recent) cached language for nextModelId when current language is uncached", () => {
    expect(
      resolveLanguageOnModelChange(SAMPLE_LIST, "whisper-large-v3", "auto")
    ).toBe("ja");
  });

  test("keeps current language when nextModelId has no cached transcripts at all", () => {
    expect(
      resolveLanguageOnModelChange(SAMPLE_LIST, "qwen3-asr-0.6b", "fr")
    ).toBe("fr");
  });

  test("keeps current language when cached list is empty", () => {
    expect(resolveLanguageOnModelChange([], "whisper-large-v3", "zh")).toBe("zh");
  });
});

describe("formatLanguageShortLabel", () => {
  test("maps all known language codes to short Chinese labels", () => {
    expect(formatLanguageShortLabel("auto")).toBe("自动");
    expect(formatLanguageShortLabel("en")).toBe("英语");
    expect(formatLanguageShortLabel("zh")).toBe("中文");
    expect(formatLanguageShortLabel("ja")).toBe("日语");
    expect(formatLanguageShortLabel("ko")).toBe("韩语");
    expect(formatLanguageShortLabel("yue")).toBe("粤语");
    expect(formatLanguageShortLabel("fr")).toBe("法语");
    expect(formatLanguageShortLabel("de")).toBe("德语");
    expect(formatLanguageShortLabel("es")).toBe("西语");
  });

  test("falls back to raw code for unknown languages", () => {
    expect(formatLanguageShortLabel("pt")).toBe("pt");
    expect(formatLanguageShortLabel("")).toBe("");
  });
});

describe("formatTranscriptTime", () => {
  test("formats valid ISO timestamp as local MM-DD HH:mm", () => {
    const iso = "2026-03-05T09:07:00";
    const expected = "03-05 09:07";
    expect(formatTranscriptTime(iso)).toBe(expected);
  });

  test("formats UTC ISO timestamp according to local timezone", () => {
    const iso = "2026-12-29T12:04:00Z";
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    const expected = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    expect(formatTranscriptTime(iso)).toBe(expected);
  });

  test("returns empty string for empty, whitespace, or invalid timestamps", () => {
    expect(formatTranscriptTime("")).toBe("");
    expect(formatTranscriptTime("   ")).toBe("");
    expect(formatTranscriptTime("not-a-timestamp")).toBe("");
  });
});

describe("reflowSubtitleLines", () => {
  test("merges hard-wrapped English lines while keeping Chinese translation on a separate line", () => {
    const raw =
      "to chase a higher glory and serve\nin the United States Marine Corps.\n为了追求更高的荣耀加入美国海军陆战队";
    expect(reflowSubtitleLines(raw)).toEqual([
      "to chase a higher glory and serve in the United States Marine Corps.",
      "为了追求更高的荣耀加入美国海军陆战队",
    ]);
  });

  test("preserves multi-speaker dialogue dashes and Japanese/Chinese bilingual splits", () => {
    expect(reflowSubtitleLines("- Hello.\n- Hi there.")).toEqual([
      "- Hello.",
      "- Hi there.",
    ]);
    expect(reflowSubtitleLines("おはようございます\n早上好")).toEqual([
      "おはようございます",
      "早上好",
    ]);
  });
});
