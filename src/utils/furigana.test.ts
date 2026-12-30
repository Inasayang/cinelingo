import { describe, expect, test } from "bun:test";
import type { RubyToken, WordTimestamp } from "../types";
import { alignRubyWithWords, shouldAnnotateFurigana } from "./furigana";

describe("shouldAnnotateFurigana", () => {
  test("returns true for Japanese text with kanji and kana regardless of language hint", () => {
    expect(shouldAnnotateFurigana("日本語を勉強する")).toBe(true);
    expect(shouldAnnotateFurigana("東京タワーへ行く", "auto", "auto")).toBe(true);
    expect(shouldAnnotateFurigana("人々が行き交う", null, "auto")).toBe(true);
  });

  test("returns true for kanji-only text when segmentLang or selectedLang is ja", () => {
    expect(shouldAnnotateFurigana("日本語", "ja", "auto")).toBe(true);
    expect(shouldAnnotateFurigana("日本語", "JA", "auto")).toBe(true);
    expect(shouldAnnotateFurigana("東京大学", null, "ja")).toBe(true);
    expect(shouldAnnotateFurigana("日々", undefined, "ja")).toBe(true);
  });

  test("returns false for pure Chinese text without kana when language is not ja", () => {
    expect(shouldAnnotateFurigana("今天天气真好", "zh", "auto")).toBe(false);
    expect(shouldAnnotateFurigana("今天天气真好", null, "auto")).toBe(false);
    expect(shouldAnnotateFurigana("机器学习", "zh", "zh")).toBe(false);
    expect(shouldAnnotateFurigana("日本語", "zh", "auto")).toBe(false);
  });

  test("returns false when text has no kanji (kana-only, English, empty)", () => {
    expect(shouldAnnotateFurigana("ひらがなとカタカナ", "ja", "ja")).toBe(false);
    expect(shouldAnnotateFurigana("Hello world", "ja", "ja")).toBe(false);
    expect(shouldAnnotateFurigana("", "ja", "ja")).toBe(false);
    expect(shouldAnnotateFurigana("12345 !?", "ja", "ja")).toBe(false);
  });

  test("recognizes CJK Extension A and iteration mark 々 as kanji", () => {
    expect(shouldAnnotateFurigana("㐀のテスト")).toBe(true);
    expect(shouldAnnotateFurigana("々", "ja")).toBe(true);
  });
});

describe("alignRubyWithWords", () => {
  test("maps ruby tokens to exact word timestamps without spaces", () => {
    const text = "日本語を勉強する";
    const rubyTokens: RubyToken[] = [
      { text: "日本語", reading: "にほんご", char_start: 0, char_end: 3 },
      { text: "を", reading: null, char_start: 3, char_end: 4 },
      { text: "勉強", reading: "べんきょう", char_start: 4, char_end: 6 },
      { text: "する", reading: null, char_start: 6, char_end: 8 },
    ];
    const words: WordTimestamp[] = [
      { word: "日本語", start: 0.0, end: 1.0 },
      { word: "を", start: 1.0, end: 1.2 },
      { word: "勉強", start: 1.2, end: 2.0 },
      { word: "する", start: 2.0, end: 2.5 },
    ];

    const aligned = alignRubyWithWords(text, rubyTokens, words);
    expect(aligned).toEqual([
      { token: rubyTokens[0], wordStart: 0.0, wordEnd: 1.0 },
      { token: rubyTokens[1], wordStart: 1.0, wordEnd: 1.2 },
      { token: rubyTokens[2], wordStart: 1.2, wordEnd: 2.0 },
      { token: rubyTokens[3], wordStart: 2.0, wordEnd: 2.5 },
    ]);
  });

  test("handles optional spaces in text and leading/trailing spaces in WordTimestamp", () => {
    const text = "東京 へ 行く";
    const rubyTokens: RubyToken[] = [
      { text: "東京", reading: "とうきょう", char_start: 0, char_end: 2 },
      { text: " ", reading: null, char_start: 2, char_end: 3 },
      { text: "へ", reading: null, char_start: 3, char_end: 4 },
      { text: " ", reading: null, char_start: 4, char_end: 5 },
      { text: "行", reading: "い", char_start: 5, char_end: 6 },
      { text: "く", reading: null, char_start: 6, char_end: 7 },
    ];
    const words: WordTimestamp[] = [
      { word: " 東京", start: 0.1, end: 0.8 },
      { word: " へ ", start: 0.8, end: 1.0 },
      { word: " 行く", start: 1.0, end: 1.6 },
    ];

    const aligned = alignRubyWithWords(text, rubyTokens, words);
    expect(aligned[0]).toEqual({ token: rubyTokens[0], wordStart: 0.1, wordEnd: 0.8 });
    expect(aligned[1]).toEqual({ token: rubyTokens[1] });
    expect(aligned[2]).toEqual({ token: rubyTokens[2], wordStart: 0.8, wordEnd: 1.0 });
    expect(aligned[3]).toEqual({ token: rubyTokens[3] });
    expect(aligned[4]).toEqual({ token: rubyTokens[4], wordStart: 1.0, wordEnd: 1.6 });
    expect(aligned[5]).toEqual({ token: rubyTokens[5], wordStart: 1.0, wordEnd: 1.6 });
  });

  test("maps split ruby tokens inside a single word timestamp", () => {
    const text = "食べる";
    const rubyTokens: RubyToken[] = [
      { text: "食", reading: "た", char_start: 0, char_end: 1 },
      { text: "べる", reading: null, char_start: 1, char_end: 3 },
    ];
    const words: WordTimestamp[] = [{ word: "食べる", start: 3.0, end: 3.7 }];

    const aligned = alignRubyWithWords(text, rubyTokens, words);
    expect(aligned).toEqual([
      { token: rubyTokens[0], wordStart: 3.0, wordEnd: 3.7 },
      { token: rubyTokens[1], wordStart: 3.0, wordEnd: 3.7 },
    ]);
  });

  test("maps a ruby token spanning multiple word timestamps using char_start", () => {
    const text = "日本語";
    const rubyTokens: RubyToken[] = [
      { text: "日本語", reading: "にほんご", char_start: 0, char_end: 3 },
    ];
    const words: WordTimestamp[] = [
      { word: "日本", start: 0.0, end: 0.5 },
      { word: "語", start: 0.5, end: 0.9 },
    ];

    const aligned = alignRubyWithWords(text, rubyTokens, words);
    expect(aligned).toEqual([
      { token: rubyTokens[0], wordStart: 0.0, wordEnd: 0.5 },
    ]);
  });

  test("returns unaligned tokens when words array is empty", () => {
    const rubyTokens: RubyToken[] = [
      { text: "猫", reading: "ねこ", char_start: 0, char_end: 1 },
    ];
    expect(alignRubyWithWords("猫", rubyTokens, [])).toEqual([
      { token: rubyTokens[0] },
    ]);
  });

  test("returns empty array when rubyTokens is empty", () => {
    expect(
      alignRubyWithWords("猫", [], [{ word: "猫", start: 0, end: 0.5 }])
    ).toEqual([]);
  });

  test("handles repeated words sequentially without jumping backwards", () => {
    const text = "猫と猫";
    const rubyTokens: RubyToken[] = [
      { text: "猫", reading: "ねこ", char_start: 0, char_end: 1 },
      { text: "と", reading: null, char_start: 1, char_end: 2 },
      { text: "猫", reading: "ねこ", char_start: 2, char_end: 3 },
    ];
    const words: WordTimestamp[] = [
      { word: "猫", start: 0.0, end: 0.4 },
      { word: "と", start: 0.4, end: 0.6 },
      { word: "猫", start: 0.6, end: 1.0 },
    ];

    const aligned = alignRubyWithWords(text, rubyTokens, words);
    expect(aligned[0]).toEqual({ token: rubyTokens[0], wordStart: 0.0, wordEnd: 0.4 });
    expect(aligned[1]).toEqual({ token: rubyTokens[1], wordStart: 0.4, wordEnd: 0.6 });
    expect(aligned[2]).toEqual({ token: rubyTokens[2], wordStart: 0.6, wordEnd: 1.0 });
  });
});
