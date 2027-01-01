import React, { useMemo } from "react";
import {
  Bookmark,
  Check,
  Copy,
  Edit3,
  Play,
  Repeat,
  StickyNote,
} from "lucide-react";
import {
  getEmotionLabel,
  getEventLabel,
  type TranslationKey,
} from "../../i18n";
import { useAppStore } from "../../stores/appStore";
import type { RubyToken, TranscriptSegment, UiLocale, WordTimestamp } from "../../types";
import { formatTime } from "../../utils/time";
import { reflowSubtitleLines } from "../../utils/transcript";
import { RubyText } from "../ui/RubyText";

const CJK_CHAR_RE = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/;

type TranslateFn = (
  key: TranslationKey,
  params?: Record<string, string | number>
) => string;

/**
 * Isolated leaf that subscribes to high-frequency `currentTime` ONLY for the
 * single active sentence row, keeping all ~19 inactive visible virtual rows
 * at zero re-renders during playback.
 */
const ActiveWordSpans: React.FC<{
  words: WordTimestamp[];
  onSeek: (time: number) => void;
  t: TranslateFn;
}> = React.memo(({ words, onSeek, t }) => {
  const currentTime = useAppStore((s) => s.currentTime);
  return (
    <>
      {words.map((w, wi) => {
        const isWordActive =
          currentTime >= w.start && currentTime <= w.end + 0.08;
        const isCjk = CJK_CHAR_RE.test(w.word);
        return (
          <span
            key={wi}
            onClick={() => onSeek(w.start)}
            className={`${
              isCjk ? "mr-0 px-[1px]" : "mr-1 px-0.5"
            } inline-block cursor-pointer rounded transition ${
              isWordActive
                ? "bg-mint/35 text-black dark:bg-mint/30 dark:text-white"
                : "hover:bg-charcoal/10 dark:hover:bg-white/12"
            }`}
            title={t("transcript.jumpToWordTitle", {
              time: formatTime(w.start),
            })}
          >
            {w.word}
          </span>
        );
      })}
    </>
  );
});

const StaticWordSpans: React.FC<{
  words: WordTimestamp[];
  onSeek: (time: number) => void;
  t: TranslateFn;
}> = React.memo(({ words, onSeek, t }) => (
  <>
    {words.map((w, wi) => {
      const isCjk = CJK_CHAR_RE.test(w.word);
      return (
        <span
          key={wi}
          onClick={() => onSeek(w.start)}
          className={`${
            isCjk ? "mr-0 px-[1px]" : "mr-1 px-0.5"
          } inline-block cursor-pointer rounded transition hover:bg-charcoal/10 dark:hover:bg-white/12`}
          title={t("transcript.jumpToWordTitle", {
            time: formatTime(w.start),
          })}
        >
          {w.word}
        </span>
      );
    })}
  </>
));

const ActiveRubyTextLeaf: React.FC<{
  text: string;
  rubyTokens: RubyToken[];
  words: WordTimestamp[];
  onSeek: (time: number) => void;
  t: TranslateFn;
}> = React.memo(({ text, rubyTokens, words, onSeek, t }) => {
  const currentTime = useAppStore((s) => s.currentTime);
  return (
    <RubyText
      text={text}
      rubyTokens={rubyTokens}
      words={words}
      isActive={true}
      currentTime={currentTime}
      onWordClick={onSeek}
      wordTitle={(timeSec) =>
        t("transcript.jumpToWordTitle", {
          time: formatTime(timeSec),
        })
      }
      variant="transcript"
    />
  );
});

export interface TranscriptRowProps {
  seg: TranscriptSegment;
  locale: UiLocale;
  t: TranslateFn;
  isActive: boolean;
  isLooped: boolean;
  isEditing: boolean;
  editText: string;
  isNoteOpen: boolean;
  noteDraft: string;
  isCopied: boolean;
  showFurigana: boolean;
  rubyTokens?: RubyToken[];
  onSeek: (time: number) => void;
  onToggleLoop: (seg: TranscriptSegment, isLooped: boolean) => void;
  onToggleBookmark: (seg: TranscriptSegment) => void;
  onStartEdit: (seg: TranscriptSegment) => void;
  onChangeEditText: (text: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (seg: TranscriptSegment) => void;
  onToggleNote: (seg: TranscriptSegment, isNoteOpen: boolean) => void;
  onChangeNoteDraft: (text: string) => void;
  onCloseNote: () => void;
  onSaveNote: (seg: TranscriptSegment) => void;
  onCopy: (seg: TranscriptSegment) => void;
}

export const TranscriptRow: React.FC<TranscriptRowProps> = React.memo(
  ({
    seg,
    locale,
    t,
    isActive,
    isLooped,
    isEditing,
    editText,
    isNoteOpen,
    noteDraft,
    isCopied,
    showFurigana,
    rubyTokens,
    onSeek,
    onToggleLoop,
    onToggleBookmark,
    onStartEdit,
    onChangeEditText,
    onCancelEdit,
    onSaveEdit,
    onToggleNote,
    onChangeNoteDraft,
    onCloseNote,
    onSaveNote,
    onCopy,
  }) => {
    const emo = getEmotionLabel(seg.emotion, locale);
    const evt = getEventLabel(seg.event, locale);

    const hasValidWords = useMemo(
      () =>
        seg.words.length > 0 &&
        !seg.words.some((w) => w.word.includes("\uFFFD")),
      [seg.words]
    );

    const reflowedLines = useMemo(
      () => (seg.text.includes("\n") ? reflowSubtitleLines(seg.text) : null),
      [seg.text]
    );

    return (
      <div
        className={`group relative rounded-xl border p-3 transition-colors duration-200 ${
          isActive
            ? "border-mint bg-mint/12 shadow-xs ring-1 ring-mint/35 dark:border-mint/70 dark:bg-mint/12 dark:ring-mint/25"
            : isLooped
              ? "border-honey bg-cream/55 dark:border-honey/50 dark:bg-honey/10"
              : "border-charcoal/12 bg-white hover:border-charcoal/30 hover:bg-charcoal/[0.02] dark:border-muted/30 dark:bg-charcoal/35 dark:hover:border-muted/60 dark:hover:bg-charcoal/55"
        }`}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-2.5 bottom-2.5 left-0 w-1 rounded-r-full bg-mint"
          />
        )}

        {/* Header row: timestamp + badges + actions */}
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => onSeek(seg.start)}
              className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition ${
                isActive
                  ? "bg-mint font-semibold text-black"
                  : "bg-charcoal/[0.07] text-muted hover:bg-charcoal/15 hover:text-black dark:bg-charcoal dark:text-white/70 dark:hover:bg-muted/50 dark:hover:text-white"
              }`}
            >
              {formatTime(seg.start)}
            </button>

            {seg.language && (
              <span className="rounded bg-charcoal/[0.06] px-1.5 py-0.5 text-[10px] uppercase text-muted dark:bg-charcoal dark:text-white/65">
                {seg.language}
              </span>
            )}
            {emo && (
              <span className="rounded bg-cream/80 px-1.5 py-0.5 text-[10px] text-charcoal dark:bg-honey/15 dark:text-honey">
                {emo}
              </span>
            )}
            {evt && (
              <span className="rounded bg-coral/20 px-1.5 py-0.5 text-[10px] text-charcoal dark:bg-coral/15 dark:text-coral">
                {evt}
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5 opacity-60 transition group-hover:opacity-100">
            <button
              onClick={() => onSeek(seg.start)}
              title={t("transcript.playSentence")}
              className="rounded p-1 text-muted hover:bg-charcoal/10 hover:text-black dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <Play className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => onToggleLoop(seg, isLooped)}
              title={
                isLooped
                  ? t("transcript.stopLoopSentence")
                  : t("transcript.loopSentence")
              }
              className={`rounded p-1 transition ${
                isLooped
                  ? "bg-mint/25 text-black dark:bg-mint/20 dark:text-mint"
                  : "text-muted hover:bg-charcoal/10 hover:text-black dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => onToggleBookmark(seg)}
              title={
                seg.bookmarked
                  ? t("transcript.bookmarkRemove")
                  : t("transcript.bookmarkAdd")
              }
              className={`rounded p-1 transition ${
                seg.bookmarked
                  ? "text-coral dark:text-honey"
                  : "text-muted hover:bg-charcoal/10 hover:text-coral dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-honey"
              }`}
            >
              <Bookmark
                className={`h-3.5 w-3.5 ${seg.bookmarked ? "fill-current" : ""}`}
              />
            </button>
            <button
              onClick={() => onStartEdit(seg)}
              title={t("transcript.editText")}
              className="rounded p-1 text-muted hover:bg-charcoal/10 hover:text-black dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <Edit3 className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => onToggleNote(seg, isNoteOpen)}
              title={t("transcript.addNote")}
              className={`rounded p-1 transition ${
                seg.note
                  ? "text-charcoal dark:text-mint"
                  : "text-muted hover:bg-charcoal/10 hover:text-black dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
              }`}
            >
              <StickyNote className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => onCopy(seg)}
              title={
                isCopied ? t("transcript.copied") : t("transcript.copyText")
              }
              className="rounded p-1 text-muted hover:bg-charcoal/10 hover:text-black dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
            >
              {isCopied ? (
                <Check className="h-3.5 w-3.5 text-mint" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Segment text or inline editor */}
        {isEditing ? (
          <div className="space-y-2">
            <textarea
              value={editText}
              onChange={(e) => onChangeEditText(e.target.value)}
              rows={2}
              autoFocus
              className="w-full rounded-lg border border-mint bg-white p-2 text-sm text-black outline-none dark:border-mint/70 dark:bg-black dark:text-white"
            />
            <div className="flex justify-end gap-1.5">
              <button
                onClick={onCancelEdit}
                className="rounded-md px-2.5 py-1 text-xs text-muted hover:bg-charcoal/10 dark:text-white/65 dark:hover:bg-white/10"
              >
                {t("transcript.cancelBtn")}
              </button>
              <button
                onClick={() => onSaveEdit(seg)}
                className="rounded-md bg-mint px-2.5 py-1 text-xs font-semibold text-black hover:bg-mint/85"
              >
                {t("transcript.save")}
              </button>
            </div>
          </div>
        ) : showFurigana && rubyTokens ? (
          <div
            style={{ fontSize: "calc(0.875rem * var(--transcript-subtitle-scale, 1))" }}
            className="leading-[2.15] text-black dark:text-white"
            onDoubleClick={() => onStartEdit(seg)}
          >
            {isActive ? (
              <ActiveRubyTextLeaf
                text={seg.text}
                rubyTokens={rubyTokens}
                words={seg.words}
                onSeek={onSeek}
                t={t}
              />
            ) : (
              <RubyText
                text={seg.text}
                rubyTokens={rubyTokens}
                words={seg.words}
                isActive={false}
                onWordClick={onSeek}
                wordTitle={(timeSec) =>
                  t("transcript.jumpToWordTitle", {
                    time: formatTime(timeSec),
                  })
                }
                variant="transcript"
              />
            )}
          </div>
        ) : hasValidWords ? (
          <div
            style={{ fontSize: "calc(0.875rem * var(--transcript-subtitle-scale, 1))" }}
            className="leading-relaxed text-black dark:text-white"
            onDoubleClick={() => onStartEdit(seg)}
          >
            {isActive ? (
              <ActiveWordSpans words={seg.words} onSeek={onSeek} t={t} />
            ) : (
              <StaticWordSpans words={seg.words} onSeek={onSeek} t={t} />
            )}
          </div>
        ) : reflowedLines ? (
          <div
            onClick={() => onSeek(seg.start)}
            onDoubleClick={() => onStartEdit(seg)}
            className="cursor-pointer"
          >
            {reflowedLines.map((line, lineIdx) => (
              <p
                key={lineIdx}
                style={{
                  fontSize:
                    lineIdx === 0
                      ? "calc(0.875rem * var(--transcript-subtitle-scale, 1))"
                      : "calc(0.75rem * var(--transcript-subtitle-scale, 1))",
                }}
                className={
                  lineIdx === 0
                    ? "leading-relaxed text-black dark:text-white"
                    : "mt-0.5 leading-relaxed text-muted dark:text-white/75"
                }
              >
                {line}
              </p>
            ))}
          </div>
        ) : (
          <p
            onClick={() => onSeek(seg.start)}
            onDoubleClick={() => onStartEdit(seg)}
            style={{ fontSize: "calc(0.875rem * var(--transcript-subtitle-scale, 1))" }}
            className="cursor-pointer leading-relaxed text-black dark:text-white"
          >
            {seg.text}
          </p>
        )}

        {/* Existing note display or editor */}
        {isNoteOpen ? (
          <div className="mt-2 space-y-1.5 border-t border-charcoal/12 pt-2 dark:border-muted/30">
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => onChangeNoteDraft(e.target.value)}
              placeholder={t("transcript.notePlaceholder")}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  onSaveNote(seg);
                }
              }}
              className="w-full rounded-lg border border-charcoal/20 bg-white px-2.5 py-1.5 text-xs text-black placeholder-muted outline-none focus:border-mint dark:border-muted/40 dark:bg-black dark:text-white dark:placeholder-white/45"
            />
            <div className="flex justify-end gap-1.5">
              <button
                onClick={onCloseNote}
                className="rounded px-2 py-0.5 text-[11px] text-muted hover:bg-charcoal/10 dark:text-white/65 dark:hover:bg-white/10"
              >
                {t("transcript.closeBtn")}
              </button>
              <button
                onClick={() => onSaveNote(seg)}
                className="rounded bg-mint px-2 py-0.5 text-[11px] font-semibold text-black hover:bg-mint/85"
              >
                {t("transcript.saveNote")}
              </button>
            </div>
          </div>
        ) : (
          seg.note && (
            <div
              onClick={() => onToggleNote(seg, false)}
              className="mt-2 cursor-pointer rounded-lg bg-cream/65 px-2.5 py-1 text-xs text-charcoal dark:bg-mint/12 dark:text-mint"
            >
              {t("transcript.notePrefix", { note: seg.note })}
            </div>
          )
        )}
      </div>
    );
  }
);
