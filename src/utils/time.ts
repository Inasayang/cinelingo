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

export function emotionEmoji(emotion?: string | null): string | null {
  if (!emotion) return null;
  const map: Record<string, string> = {
    HAPPY: "😊 开心",
    SAD: "😢 悲伤",
    ANGRY: "😠 愤怒",
    FEARFUL: "😨 紧张",
    DISGUSTED: "😒 厌恶",
    SURPRISED: "😲 惊讶",
  };
  return map[emotion] ?? emotion;
}

export function eventBadge(event?: string | null): string | null {
  if (!event) return null;
  const map: Record<string, string> = {
    BGM: "🎵 BGM",
    Applause: "👏 掌声",
    Laughter: "😄 笑声",
    Cry: "😭 哭声",
    Breath: "💨 呼吸",
    Cough: "😷 咳嗽",
  };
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
