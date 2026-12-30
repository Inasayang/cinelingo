import React, { useMemo } from "react";
import type { RubyToken, WordTimestamp } from "../../types";
import { alignRubyWithWords, type AlignedRubyToken } from "../../utils/furigana";

export interface RubyTextProps {
  text: string;
  rubyTokens?: RubyToken[];
  words?: WordTimestamp[];
  isActive?: boolean;
  currentTime?: number;
  onWordClick?: (timeSec: number) => void;
  wordTitle?: (timeSec: number) => string;
  rtClassName?: string;
  variant?: "transcript" | "overlay";
}

function splitAlignedTokensIntoLines(
  tokens: AlignedRubyToken[]
): AlignedRubyToken[][] {
  const lines: AlignedRubyToken[][] = [[]];
  for (const item of tokens) {
    const raw = item.token.text;
    if (!raw.includes("\n")) {
      lines[lines.length - 1].push(item);
      continue;
    }
    const parts = raw.split("\n");
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        lines.push([]);
      }
      const part = parts[i];
      if (part.length > 0) {
        lines[lines.length - 1].push({
          ...item,
          token: {
            ...item.token,
            text: part,
          },
        });
      }
    }
  }
  return lines;
}

export const RubyText: React.FC<RubyTextProps> = React.memo(({
  text,
  rubyTokens,
  words,
  isActive = false,
  currentTime = 0,
  onWordClick,
  wordTitle,
  rtClassName,
  variant = "transcript",
}) => {
  const hasValidWords = useMemo(
    () =>
      Boolean(
        variant === "transcript" &&
          words &&
          words.length > 0 &&
          !words.some((w) => w.word.includes("\uFFFD"))
      ),
    [variant, words]
  );

  const alignedTokens = useMemo<AlignedRubyToken[] | null>(() => {
    if (!rubyTokens || rubyTokens.length === 0) {
      return null;
    }
    if (!hasValidWords || !words) {
      return rubyTokens.map((token) => ({ token }));
    }
    return alignRubyWithWords(text, rubyTokens, words);
  }, [text, rubyTokens, words, hasValidWords]);

  const splitLines = useMemo<AlignedRubyToken[][] | null>(() => {
    if (!alignedTokens) return null;
    const hasMultiline = alignedTokens.some(({ token }) =>
      token.text.includes("\n")
    );
    return hasMultiline ? splitAlignedTokensIntoLines(alignedTokens) : null;
  }, [alignedTokens]);

  const secondaryLineClass =
    variant === "overlay"
      ? "mt-0.5 text-sm font-normal text-white/80"
      : "mt-0.5 text-xs leading-relaxed text-muted dark:text-white/75";

  if (!alignedTokens) {
    if (!text.includes("\n")) {
      return <>{text}</>;
    }
    const textLines = text.split("\n");
    return (
      <>
        {textLines.map((line, lineIdx) => (
          <div
            key={lineIdx}
            className={lineIdx > 0 ? secondaryLineClass : undefined}
          >
            {line}
          </div>
        ))}
      </>
    );
  }

  if (variant === "overlay") {
    const resolvedOverlayRtClass =
      rtClassName ??
      "text-[0.58em] font-normal leading-none tracking-tight text-white/80 select-none";

    const renderOverlayTokens = (tokens: AlignedRubyToken[]) =>
      tokens.map(({ token }, idx) =>
        token.reading ? (
          <ruby key={idx}>
            {token.text}
            <rt className={resolvedOverlayRtClass}>{token.reading}</rt>
          </ruby>
        ) : (
          <React.Fragment key={idx}>{token.text}</React.Fragment>
        )
      );

    if (!splitLines) {
      return <>{renderOverlayTokens(alignedTokens)}</>;
    }

    return (
      <>
        {splitLines.map((lineTokens, lineIdx) => (
          <div
            key={lineIdx}
            className={lineIdx > 0 ? secondaryLineClass : undefined}
          >
            {renderOverlayTokens(lineTokens)}
          </div>
        ))}
      </>
    );
  }

  const resolvedTranscriptRtClass =
    rtClassName ??
    "text-[0.62em] font-normal leading-none tracking-tight text-muted dark:text-white/60 select-none";

  const renderTranscriptTokens = (tokens: AlignedRubyToken[]) =>
    tokens.map(({ token, wordStart, wordEnd }, idx) => {
      const content = token.reading ? (
        <ruby>
          {token.text}
          <rt className={resolvedTranscriptRtClass}>{token.reading}</rt>
        </ruby>
      ) : (
        token.text
      );

      if (wordStart !== undefined && wordEnd !== undefined && onWordClick) {
        const isWordActive =
          isActive && currentTime >= wordStart && currentTime <= wordEnd + 0.08;

        return (
          <span
            key={idx}
            onClick={() => onWordClick(wordStart)}
            title={wordTitle ? wordTitle(wordStart) : undefined}
            className={`inline-block cursor-pointer rounded px-[1px] transition ${
              isWordActive
                ? "bg-mint/35 text-black dark:bg-mint/30 dark:text-white"
                : "hover:bg-charcoal/10 dark:hover:bg-white/12"
            }`}
          >
            {content}
          </span>
        );
      }

      return <React.Fragment key={idx}>{content}</React.Fragment>;
    });

  if (!splitLines) {
    return <>{renderTranscriptTokens(alignedTokens)}</>;
  }

  return (
    <>
      {splitLines.map((lineTokens, lineIdx) => (
        <div
          key={lineIdx}
          className={lineIdx > 0 ? secondaryLineClass : undefined}
        >
          {renderTranscriptTokens(lineTokens)}
        </div>
      ))}
    </>
  );
});
