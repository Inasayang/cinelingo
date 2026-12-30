import { describe, expect, it } from "bun:test";
import {
  emotionEmoji,
  eventBadge,
  extractFileExtension,
  findActiveSegmentIndex,
  findNearestSegmentIndex,
  formatBytes,
  formatTime,
} from "./time";

describe("time & formatting utilities", () => {
  it("formats durations cleanly", () => {
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(65)).toBe("01:05");
    expect(formatTime(3661)).toBe("01:01:01");
  });

  it("formats byte sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024 * 1024 * 228)).toBe("228.0 MB");
  });

  it("extracts uppercase file extensions", () => {
    expect(extractFileExtension("movie.The.Mosquito.mp4")).toBe("MP4");
    expect(extractFileExtension("movie.The.Mosquito.mkv")).toBe("MKV");
    expect(extractFileExtension("no_extension")).toBeNull();
    expect(extractFileExtension(".hidden")).toBeNull();
  });

  it("finds active segment via binary search", () => {
    const segs = [
      { start: 1.0, end: 3.0 },
      { start: 4.0, end: 6.5 },
      { start: 8.0, end: 10.0 },
    ];
    expect(findActiveSegmentIndex(segs, 0.2)).toBe(-1);
    expect(findActiveSegmentIndex(segs, 1.5)).toBe(0);
    expect(findActiveSegmentIndex(segs, 5.0)).toBe(1);
    expect(findActiveSegmentIndex(segs, 7.2)).toBe(-1);
    expect(findActiveSegmentIndex(segs, 9.8)).toBe(2);
  });

  it("finds nearest segment via binary search even during silent gaps", () => {
    const segs = [
      { start: 1.0, end: 3.0 },
      { start: 4.0, end: 6.5 },
      { start: 8.0, end: 10.0 },
    ];
    expect(findNearestSegmentIndex([], 1.0)).toBe(-1);
    expect(findNearestSegmentIndex(segs, 0.2)).toBe(0);
    expect(findNearestSegmentIndex(segs, 3.5)).toBe(0);
    expect(findNearestSegmentIndex(segs, 7.2)).toBe(1);
    expect(findNearestSegmentIndex(segs, 15.0)).toBe(2);
  });

  it("maps SenseVoice emotion & event tags", () => {
    expect(emotionEmoji("HAPPY")).toContain("开心");
    expect(eventBadge("Laughter")).toContain("笑声");
    expect(emotionEmoji(null)).toBeNull();
  });
});
