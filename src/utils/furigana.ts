import type { RubyToken, WordTimestamp } from "../types";

const KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF\u3005]/;
const KANA_RE = /[\u3040-\u30FF]/;

export interface AlignedRubyToken {
  token: RubyToken;
  wordStart?: number;
  wordEnd?: number;
}

interface WordCharSpan {
  startChar: number;
  endChar: number;
  start: number;
  end: number;
}

/**
 * Determines whether a transcript segment should be sent for Japanese furigana annotation.
 * Requires at least one kanji character, and either a Japanese language hint or kana presence
 * so pure Chinese text is not annotated when the language is not Japanese.
 */
export function shouldAnnotateFurigana(
  text: string,
  segmentLang?: string | null,
  selectedLang?: string
): boolean {
  if (!text || !KANJI_RE.test(text)) {
    return false;
  }

  if (
    segmentLang?.toLowerCase() === "ja" ||
    selectedLang?.toLowerCase() === "ja"
  ) {
    return true;
  }

  return KANA_RE.test(text);
}

/**
 * Finds the first index >= fromIndex where `needle` matches `haystack` (character arrays).
 */
function findSubarrayIndex(
  haystack: string[],
  needle: string[],
  fromIndex: number
): number {
  const nLen = needle.length;
  const maxStart = haystack.length - nLen;
  for (let i = fromIndex; i <= maxStart; i++) {
    let matched = true;
    for (let j = 0; j < nLen; j++) {
      if (haystack[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return i;
    }
  }
  return -1;
}

/**
 * Aligns Japanese RubyTokens with word-level timestamps by sequentially matching
 * each WordTimestamp's text inside `text` (tolerating optional spaces) and mapping
 * each RubyToken's `char_start` to the overlapping WordTimestamp span.
 */
export function alignRubyWithWords(
  text: string,
  rubyTokens: RubyToken[],
  words: WordTimestamp[]
): AlignedRubyToken[] {
  if (rubyTokens.length === 0) {
    return [];
  }

  if (!words || words.length === 0) {
    return rubyTokens.map((token) => ({ token }));
  }

  const textChars = Array.from(text);
  const spans: WordCharSpan[] = [];
  let cursor = 0;

  for (const w of words) {
    const trimmed = w.word.trim();
    if (!trimmed) {
      continue;
    }

    // Skip optional spaces before the next word
    while (cursor < textChars.length && /\s/.test(textChars[cursor])) {
      cursor++;
    }

    const wordChars = Array.from(trimmed);
    const matchStart = findSubarrayIndex(textChars, wordChars, cursor);
    if (matchStart !== -1) {
      const matchEnd = matchStart + wordChars.length;
      spans.push({
        startChar: matchStart,
        endChar: matchEnd,
        start: w.start,
        end: w.end,
      });
      cursor = matchEnd;
    }
  }

  if (spans.length === 0) {
    return rubyTokens.map((token) => ({ token }));
  }

  return rubyTokens.map((token) => {
    // Primary match: token.char_start falls inside [startChar, endChar)
    let matched = spans.find(
      (s) => token.char_start >= s.startChar && token.char_start < s.endChar
    );

    // Fallback for non-whitespace tokens whose range overlaps a word span
    if (!matched && token.text.trim().length > 0) {
      matched = spans.find(
        (s) => s.startChar < token.char_end && s.endChar > token.char_start
      );
    }

    if (matched) {
      return {
        token,
        wordStart: matched.start,
        wordEnd: matched.end,
      };
    }

    return { token };
  });
}
