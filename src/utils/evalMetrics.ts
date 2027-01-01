/**
 * Pure TypeScript WER / CER evaluation metrics and subtitle parser for ASR benchmarking.
 */

export interface EditStats {
  distance: number;
  substitutions: number;
  deletions: number;
  insertions: number;
  refLength: number;
  /** Error rate in [0, +Infinity): distance / max(1, refLength). */
  rate: number;
  /** Clamped accuracy in [0, 1]: max(0, 1 - rate). */
  accuracy: number;
}

export interface EvalResult {
  metric: "wer" | "cer";
  wer: EditStats;
  cer: EditStats;
  primary: EditStats;
  refNormalized: string;
  hypNormalized: string;
}

const CJK_REGEX = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/;
const SPEAKER_TAG_REGEX = /^\s*\[S\d+\]\s*/gim;
const PUNCT_REGEX = /[\p{P}\p{S}]+/gu;

export function normalizeEvalText(raw: string, stripSpeakerTags = true): string {
  let s = raw ?? "";
  if (stripSpeakerTags) {
    s = s.replace(SPEAKER_TAG_REGEX, " ");
  }
  return s
    .toLowerCase()
    .replace(PUNCT_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isCjkDominant(text: string): boolean {
  let cjk = 0;
  let latin = 0;
  for (const ch of text) {
    if (CJK_REGEX.test(ch)) cjk += 1;
    else if (/[a-z0-9]/i.test(ch)) latin += 1;
  }
  return cjk > 0 && cjk >= latin;
}

export function computeEditStats<T>(ref: readonly T[], hyp: readonly T[]): EditStats {
  const n = ref.length;
  const m = hyp.length;

  if (n === 0 && m === 0) {
    return {
      distance: 0,
      substitutions: 0,
      deletions: 0,
      insertions: 0,
      refLength: 0,
      rate: 0,
      accuracy: 1,
    };
  }
  if (n === 0) {
    return {
      distance: m,
      substitutions: 0,
      deletions: 0,
      insertions: m,
      refLength: 0,
      rate: m,
      accuracy: 0,
    };
  }

  // DP tables: cost + backpointer (0 = match/sub, 1 = del, 2 = ins)
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  const bt: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

  for (let i = 1; i <= n; i++) {
    dp[i][0] = i;
    bt[i][0] = 1;
  }
  for (let j = 1; j <= m; j++) {
    dp[0][j] = j;
    bt[0][j] = 2;
  }

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const subCost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      const diag = dp[i - 1][j - 1] + subCost;
      const del = dp[i - 1][j] + 1;
      const ins = dp[i][j - 1] + 1;

      if (diag <= del && diag <= ins) {
        dp[i][j] = diag;
        bt[i][j] = 0;
      } else if (del <= ins) {
        dp[i][j] = del;
        bt[i][j] = 1;
      } else {
        dp[i][j] = ins;
        bt[i][j] = 2;
      }
    }
  }

  let substitutions = 0;
  let deletions = 0;
  let insertions = 0;
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const move = bt[i][j];
    if (move === 0) {
      if (ref[i - 1] !== hyp[j - 1]) substitutions += 1;
      i -= 1;
      j -= 1;
    } else if (move === 1) {
      deletions += 1;
      i -= 1;
    } else {
      insertions += 1;
      j -= 1;
    }
  }

  const distance = dp[n][m];
  const rate = distance / n;
  return {
    distance,
    substitutions,
    deletions,
    insertions,
    refLength: n,
    rate,
    accuracy: Math.max(0, 1 - rate),
  };
}

export function computeWer(refText: string, hypText: string): EditStats {
  const refNorm = normalizeEvalText(refText);
  const hypNorm = normalizeEvalText(hypText);
  const refWords = refNorm ? refNorm.split(" ") : [];
  const hypWords = hypNorm ? hypNorm.split(" ") : [];
  return computeEditStats(refWords, hypWords);
}

export function computeCer(refText: string, hypText: string): EditStats {
  const refChars = Array.from(normalizeEvalText(refText).replace(/\s+/g, ""));
  const hypChars = Array.from(normalizeEvalText(hypText).replace(/\s+/g, ""));
  return computeEditStats(refChars, hypChars);
}

export function evaluateTranscript(
  refText: string,
  hypText: string,
  lang: "auto" | "en" | "zh" | "ja" | "ko" | string = "auto"
): EvalResult {
  const refNormalized = normalizeEvalText(refText);
  const hypNormalized = normalizeEvalText(hypText);
  const wer = computeWer(refText, hypText);
  const cer = computeCer(refText, hypText);

  const l = lang.toLowerCase();
  const useCer =
    l === "zh" || l === "ja" || l === "ko" || l === "yue"
      ? true
      : l === "auto"
        ? isCjkDominant(refNormalized)
        : false;

  const metric: "wer" | "cer" = useCer ? "cer" : "wer";
  return {
    metric,
    wer,
    cer,
    primary: useCer ? cer : wer,
    refNormalized,
    hypNormalized,
  };
}

/**
 * Parse .srt, .vtt, or plain .txt subtitle files into plain spoken text lines.
 */
export function parseSubtitleText(content: string, ext = "txt"): string {
  const lower = ext.toLowerCase().replace(/^\./, "");
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  const textLines: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (lower === "vtt" && (line === "WEBVTT" || line.startsWith("NOTE"))) continue;
    if (/^\d+$/.test(line) && (lower === "srt" || lower === "vtt")) continue;
    if (/^\d{2}:\d{2}[:.]\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}[:.]\d{2}[,.]\d{3}/.test(line)) {
      continue;
    }
    if (/^\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}\.\d{3}/.test(line)) {
      continue;
    }
    const cleaned = line.replace(/^\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/, "");
    if (cleaned) textLines.push(cleaned);
  }

  return textLines.join(" ");
}
