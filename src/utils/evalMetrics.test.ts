import { describe, expect, test } from "bun:test";
import {
  computeCer,
  computeWer,
  evaluateTranscript,
  normalizeEvalText,
  parseSubtitleText,
} from "./evalMetrics";

describe("evalMetrics", () => {
  test("normalizeEvalText strips punctuation, case, and speaker tags", () => {
    expect(normalizeEvalText("[S1] Hello, World!  How are you?")).toBe(
      "hello world how are you"
    );
  });

  test("computeWer calculates substitutions, deletions, and insertions accurately", () => {
    const exact = computeWer("Hello world.", "hello world");
    expect(exact.distance).toBe(0);
    expect(exact.rate).toBe(0);
    expect(exact.accuracy).toBe(1);

    const stats = computeWer("the quick brown fox", "the fast brown fox jumps");
    expect(stats.substitutions).toBe(1);
    expect(stats.insertions).toBe(1);
    expect(stats.deletions).toBe(0);
    expect(stats.refLength).toBe(4);
    expect(stats.distance).toBe(2);
    expect(stats.rate).toBeCloseTo(0.5, 6);
  });

  test("computeCer evaluates Chinese and Japanese character error rates", () => {
    const stats = computeCer("今天天气真不错。", "今天天汽真错");
    expect(stats.refLength).toBe(7);
    expect(stats.substitutions).toBe(1);
    expect(stats.deletions).toBe(1);
    expect(stats.insertions).toBe(0);
    expect(stats.distance).toBe(2);
    expect(stats.rate).toBeCloseTo(2 / 7, 6);
  });

  test("evaluateTranscript picks CER for CJK and WER for English in auto mode", () => {
    const zhRes = evaluateTranscript("你好世界，欢迎使用", "你好世间，欢迎使用");
    expect(zhRes.metric).toBe("cer");
    expect(zhRes.primary.distance).toBe(1);

    const enRes = evaluateTranscript("I am learning English today.", "I am learning english tomorrow.");
    expect(enRes.metric).toBe("wer");
    expect(enRes.primary.distance).toBe(1);
  });

  test("parseSubtitleText parses SRT, VTT, and CineLingo TXT exports", () => {
    const srt = `1
00:00:01,000 --> 00:00:02,500
[S1] Hello world!

2
00:00:03,000 --> 00:00:04,000
Second line.
`;
    expect(parseSubtitleText(srt, "srt")).toBe("[S1] Hello world! Second line.");

    const vtt = `WEBVTT

00:00.500 --> 00:01.500
First line

00:02.000 --> 00:03.000
Second line
`;
    expect(parseSubtitleText(vtt, "vtt")).toBe("First line Second line");

    const txt = `[00:01] 你好世界
[00:05] 欢迎学习
`;
    expect(parseSubtitleText(txt, "txt")).toBe("你好世界 欢迎学习");
  });
});
