import type { UiLocale } from "../types";

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

export function extractFileExtension(fileName: string): string | null {
  const dotIdx = fileName.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx >= fileName.length - 1) return null;
  const ext = fileName.slice(dotIdx + 1).trim();
  if (!ext || ext.length > 8) return null;
  return ext.toUpperCase();
}

const EMOTION_LABELS: Record<UiLocale, Record<string, string>> = {
  zh: {
    HAPPY: "😊 开心",
    SAD: "😢 悲伤",
    ANGRY: "😠 愤怒",
    FEARFUL: "😨 紧张",
    DISGUSTED: "😒 厌恶",
    SURPRISED: "😲 惊讶",
  },
  en: {
    HAPPY: "😊 Happy",
    SAD: "😢 Sad",
    ANGRY: "😠 Angry",
    FEARFUL: "😨 Fearful",
    DISGUSTED: "😒 Disgusted",
    SURPRISED: "😲 Surprised",
  },
  ja: {
    HAPPY: "😊 嬉しい",
    SAD: "😢 悲しい",
    ANGRY: "😠 怒り",
    FEARFUL: "😨 不安",
    DISGUSTED: "😒 嫌悪",
    SURPRISED: "😲 驚き",
  },
};

export function emotionEmoji(
  emotion?: string | null,
  locale: UiLocale = "zh"
): string | null {
  if (!emotion) return null;
  const map = EMOTION_LABELS[locale] ?? EMOTION_LABELS.zh;
  return map[emotion] ?? emotion;
}

const EVENT_LABELS: Record<UiLocale, Record<string, string>> = {
  zh: {
    BGM: "🎵 BGM",
    Applause: "👏 掌声",
    Laughter: "😄 笑声",
    Cry: "😭 哭声",
    Breath: "💨 呼吸",
    Cough: "😷 咳嗽",
  },
  en: {
    BGM: "🎵 BGM",
    Applause: "👏 Applause",
    Laughter: "😄 Laughter",
    Cry: "😭 Cry",
    Breath: "💨 Breath",
    Cough: "😷 Cough",
  },
  ja: {
    BGM: "🎵 BGM",
    Applause: "👏 拍手",
    Laughter: "😄 笑い声",
    Cry: "😭 泣き声",
    Breath: "💨 息遣い",
    Cough: "😷 咳",
  },
};

export function eventBadge(
  event?: string | null,
  locale: UiLocale = "zh"
): string | null {
  if (!event) return null;
  const map = EVENT_LABELS[locale] ?? EVENT_LABELS.zh;
  return map[event] ?? event;
}

export function findActiveSegmentIndex(
  segments: { start: number; end: number }[],
  currentTime: number
): number {
  if (segments.length === 0) return -1;
  // Binary search for the last segment whose start <= currentTime + 0.05
  let lo = 0;
  let hi = segments.length - 1;
  let candidate = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segments[mid].start <= currentTime + 0.05) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (candidate !== -1 && currentTime <= segments[candidate].end + 0.25) {
    return candidate;
  }
  return -1;
}

export function findNearestSegmentIndex(
  segments: { start: number; end: number }[],
  currentTime: number
): number {
  if (segments.length === 0) return -1;
  let lo = 0;
  let hi = segments.length - 1;
  let candidate = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segments[mid].start <= currentTime + 0.05) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return candidate;
}
