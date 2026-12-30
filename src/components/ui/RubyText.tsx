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

export const RubyText: React.FC<RubyTextProps> = ({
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

  if (!alignedTokens) {
    return <>{text}</>;
  }

  if (variant === "overlay") {
    const resolvedOverlayRtClass =
      rtClassName ??
      "text-[0.58em] font-normal leading-none tracking-tight text-white/80 select-none";

    return (
      <>
        {alignedTokens.map(({ token }, idx) =>
          token.reading ? (
            <ruby key={idx}>
              {token.text}
              <rt className={resolvedOverlayRtClass}>{token.reading}</rt>
            </ruby>
          ) : (
            <React.Fragment key={idx}>{token.text}</React.Fragment>
          )
        )}
      </>
    );
  }

  const resolvedTranscriptRtClass =
    rtClassName ??
    "text-[0.62em] font-normal leading-none tracking-tight text-muted dark:text-white/60 select-none";

  return (
    <>
      {alignedTokens.map(({ token, wordStart, wordEnd }, idx) => {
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
      })}
    </>
  );
};
