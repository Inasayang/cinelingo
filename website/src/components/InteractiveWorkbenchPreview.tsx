import React, { useEffect, useState } from "react";
import {
  Bookmark,
  BookmarkCheck,
  Languages,
  Pause,
  Play,
  Repeat,
  ZoomIn,
} from "lucide-react";
import { SAMPLE_SUBTITLE_LINES, type Locale } from "../data/catalog";
import type { SiteCopy } from "../data/i18n";
import cinelingo0Img from "../assets/cinelingo_0.png";
import cinelingo1Img from "../assets/cinelingo_1.png";

interface InteractiveWorkbenchPreviewProps {
  copy: SiteCopy["preview"];
  clickToZoomLabel: string;
  locale: Locale;
  onOpenLightbox: (index: number) => void;
}

type PreviewTab = "sandbox" | "dark-shot" | "light-shot";

export const InteractiveWorkbenchPreview: React.FC<
  InteractiveWorkbenchPreviewProps
> = ({ copy, clickToZoomLabel, locale, onOpenLightbox }) => {
  const [tab, setTab] = useState<PreviewTab>("sandbox");
  const [showFurigana, setShowFurigana] = useState(true);
  const [loopLine, setLoopLine] = useState(true);
  const [speed, setSpeed] = useState<0.75 | 1 | 1.25>(1);
  const [activeLineId, setActiveLineId] = useState(SAMPLE_SUBTITLE_LINES[1].id);
  const [activeTokenIndex, setActiveTokenIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [bookmarks, setBookmarks] = useState<Record<string, boolean>>({
    "ja-2": true,
  });
  const [notes, setNotes] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const line of SAMPLE_SUBTITLE_LINES) {
      if (line.defaultNote) {
        initial[line.id] = line.defaultNote;
      }
    }
    return initial;
  });

  const activeLine =
    SAMPLE_SUBTITLE_LINES.find((l) => l.id === activeLineId) ??
    SAMPLE_SUBTITLE_LINES[0];

  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.round(520 / speed);
    const timer = window.setInterval(() => {
      setActiveTokenIndex((prev) => {
        if (prev + 1 < activeLine.tokens.length) {
          return prev + 1;
        }
        if (loopLine) {
          return 0;
        }
        const currentIdx = SAMPLE_SUBTITLE_LINES.findIndex(
          (l) => l.id === activeLine.id
        );
        const nextLine =
          SAMPLE_SUBTITLE_LINES[(currentIdx + 1) % SAMPLE_SUBTITLE_LINES.length];
        setActiveLineId(nextLine.id);
        return 0;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [activeLine, isPlaying, loopLine, speed]);

  const activeToken =
    activeLine.tokens[activeTokenIndex] ?? activeLine.tokens[0];

  const handleSelectLine = (lineId: string) => {
    setActiveLineId(lineId);
    setActiveTokenIndex(0);
  };

  const handleSelectToken = (lineId: string, tokenIndex: number) => {
    setActiveLineId(lineId);
    setActiveTokenIndex(tokenIndex);
  };

  const toggleBookmark = (lineId: string) => {
    setBookmarks((prev) => ({ ...prev, [lineId]: !prev[lineId] }));
  };

  const formatTimestamp = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    const whole = Math.floor(rem);
    const tenths = Math.floor((rem - whole) * 10);
    return `${String(mins).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${tenths}`;
  };

  const progressPercent =
    activeLine.tokens.length > 1
      ? Math.round((activeTokenIndex / (activeLine.tokens.length - 1)) * 100)
      : 100;

  return (
    <section id="preview" className="py-16 sm:py-24">
      <div className="mx-auto max-w-[1060px] px-4 sm:px-6">
        {/* Alma-style 2-column editorial section header */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-6">
            <p className="text-xs font-medium text-[#85858d] dark:text-[#8b8b94]">
              {copy.kicker}
            </p>
            <h2 className="mt-2 font-serif text-[clamp(1.85rem,3.4vw,2.75rem)] font-normal leading-[1.15] tracking-[-0.02em] text-[#1c1c21] dark:text-[#ededf1]">
              <span className="block">{copy.sectionTitlePrimary}</span>
              <span className="block text-[#85858d] dark:text-[#8b8b94]">
                {copy.sectionTitleMuted}
              </span>
            </h2>
          </div>

          <div className="flex flex-col items-start gap-4 lg:col-span-6 lg:items-end">
            <p className="text-[15px] leading-relaxed text-[#4b4b53] lg:max-w-md lg:text-right dark:text-[#b4b4bd]">
              {copy.sectionDesc}
            </p>

            {/* Clean segmented view tabs */}
            <div
              role="tablist"
              aria-label={copy.kicker}
              className="inline-flex items-center rounded-[10px] border border-[#e3e3e8] bg-white p-1 dark:border-[#2e2e36] dark:bg-[#222227]"
            >
              {(
                [
                  { id: "sandbox", label: copy.tabSandbox },
                  { id: "dark-shot", label: copy.tabDarkShot },
                  { id: "light-shot", label: copy.tabLightShot },
                ] as const
              ).map((item) => {
                const selected = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setTab(item.id)}
                    className={`min-h-8 rounded-[7px] px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      selected
                        ? "bg-[#45474e] text-white dark:bg-[#e4e4e8] dark:text-[#1a1a1e]"
                        : "text-[#4b4b53] hover:text-[#1c1c21] dark:text-[#a6a6b0] dark:hover:text-[#ededf1]"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-8">
          {tab === "sandbox" ? (
            <div className="grid grid-cols-1 overflow-hidden rounded-[14px] border border-[#e3e3e8] bg-white lg:grid-cols-12 dark:border-[#2e2e36] dark:bg-[#222227]">
              {/* Left: Simulated Cinema Viewport + Synchronized Overlay */}
              <div className="flex flex-col justify-between border-b border-[#ececf0] bg-[#1a1a1e] text-[#ededf1] lg:col-span-6 lg:border-r lg:border-b-0 dark:border-[#2e2e36]">
                <div className="flex items-center justify-between border-b border-white/10 px-5 py-3 text-xs text-[#a6a6b0]">
                  <span className="font-mono tabular-nums">
                    {activeLine.lang === "ja"
                      ? "Kotoba-Whisper v2.0 · Vibrato UniDic"
                      : "NVIDIA Parakeet TDT 0.6B v3 · DirectML"}
                  </span>
                  <span className="font-mono tabular-nums text-[#ededf1]">
                    {formatTimestamp(activeToken.startSec)}
                  </span>
                </div>

                {/* Stage displaying live subtitle overlay over dimmed video scene */}
                <div className="relative flex min-h-[290px] flex-1 flex-col items-center justify-end overflow-hidden bg-[#141418] px-6 py-8">
                  <img
                    src={
                      activeLine.lang === "ja"
                        ? cinelingo0Img
                        : cinelingo1Img
                    }
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover object-left opacity-30 blur-[1.5px]"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/88 via-black/55 to-black/60"
                  />

                  <div className="relative z-10 mb-auto rounded-[8px] bg-black/55 px-3 py-1 text-center text-xs text-[#d4d4dc] backdrop-blur-xs">
                    {copy.activeWordLabel}:{" "}
                    <span className="font-mono font-semibold text-white">
                      {activeToken.surface}
                    </span>
                    <span className="mx-2" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-[#8de0ae]">
                      {formatTimestamp(activeToken.startSec)}
                    </span>
                  </div>

                  {/* Floating subtitle bar */}
                  <div className="relative z-10 w-full max-w-lg rounded-[12px] border border-white/15 bg-black/80 px-5 py-4 text-center backdrop-blur-md">
                    <div
                      className="flex flex-wrap items-baseline justify-center gap-x-1.5 gap-y-2 text-xl font-medium leading-loose text-white sm:text-2xl"
                      data-testid="overlay-subtitle"
                    >
                      {activeLine.tokens.map((tok, idx) => {
                        const isFocused = idx === activeTokenIndex;
                        return (
                          <button
                            key={`${activeLine.id}-ov-${idx}`}
                            type="button"
                            onClick={() =>
                              handleSelectToken(activeLine.id, idx)
                            }
                            className={`rounded-[5px] px-1 transition-colors ${
                              isFocused
                                ? "bg-white text-[#1c1c21]"
                                : "text-white hover:bg-white/15"
                            }`}
                          >
                            {showFurigana && tok.reading ? (
                              <ruby>
                                {tok.surface}
                                <rt
                                  className={
                                    isFocused
                                      ? "text-[#4b4b53]"
                                      : "text-[#b9b9c2]"
                                  }
                                >
                                  {tok.reading}
                                </rt>
                              </ruby>
                            ) : (
                              tok.surface
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2.5 text-sm text-[#a6a6b0]">
                      {activeLine.translation[locale]}
                    </p>
                  </div>
                </div>

                {/* Playback & Learning Control Bar */}
                <div className="border-t border-white/10 bg-[#202025] px-5 py-4">
                  <div className="mb-3 h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-[#e4e4e8] transition-all duration-150"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsPlaying((v) => !v)}
                        className="inline-flex min-h-9 items-center gap-2 rounded-[8px] bg-[#e4e4e8] px-3.5 text-xs font-semibold text-[#1a1a1e] whitespace-nowrap shrink-0 transition-colors hover:bg-white"
                      >
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isPlaying ? copy.pauseBtn : copy.playBtn}
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={showFurigana}
                        onClick={() => setShowFurigana((v) => !v)}
                        className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          showFurigana
                            ? "border-white/30 bg-white/12 text-white"
                            : "border-white/12 text-[#a6a6b0] hover:text-white"
                        }`}
                      >
                        <Languages
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        <span>{copy.furiganaLabel}</span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={loopLine}
                        onClick={() => setLoopLine((v) => !v)}
                        className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          loopLine
                            ? "border-white/30 bg-white/12 text-white"
                            : "border-white/12 text-[#a6a6b0] hover:text-white"
                        }`}
                      >
                        <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{copy.loopLabel}</span>
                      </button>
                    </div>

                    <div
                      role="group"
                      aria-label={copy.speedLabel}
                      className="inline-flex items-center rounded-[8px] bg-white/[0.06] p-0.5"
                    >
                      {([0.75, 1, 1.25] as const).map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          aria-pressed={speed === rate}
                          onClick={() => setSpeed(rate)}
                          className={`min-h-8 rounded-[6px] px-2 font-mono text-xs tabular-nums transition-colors ${
                            speed === rate
                              ? "bg-[#e4e4e8] text-[#1a1a1e]"
                              : "text-[#a6a6b0] hover:text-white"
                          }`}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Interactive Transcript Panel + Inline Study Note */}
              <div className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-6">
                <div>
                  <p className="text-xs text-[#85858d] dark:text-[#8b8b94]">
                    {copy.hintText}
                  </p>

                  <div className="mt-4 divide-y divide-[#ececf0] dark:divide-[#2e2e36]">
                    {SAMPLE_SUBTITLE_LINES.map((line) => {
                      const isCurrent = line.id === activeLine.id;
                      const isSaved = Boolean(bookmarks[line.id]);
                      return (
                        <div
                          key={line.id}
                          className={`py-3.5 transition-colors ${
                            isCurrent
                              ? "-mx-3 rounded-[10px] bg-[#f9f9fb] px-3 dark:bg-[#2a2a31]"
                              : ""
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => handleSelectLine(line.id)}
                              className="inline-flex items-center gap-2 font-mono text-xs tabular-nums text-[#85858d] hover:text-[#1c1c21] dark:text-[#8b8b94] dark:hover:text-[#ededf1]"
                            >
                              <span
                                className={
                                  isCurrent
                                    ? "font-semibold text-[#1c1c21] dark:text-[#ededf1]"
                                    : ""
                                }
                              >
                                {line.timeLabel}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{line.lang.toUpperCase()}</span>
                            </button>

                            <button
                              type="button"
                              aria-pressed={isSaved}
                              aria-label={`${isSaved ? copy.bookmarkedBtn : copy.bookmarkBtn} ${line.timeLabel}`}
                              onClick={() => toggleBookmark(line.id)}
                              className={`inline-flex min-h-8 items-center gap-1 rounded-[6px] px-2 text-xs transition-colors ${
                                isSaved
                                  ? "font-medium text-[#2f9e5b] dark:text-[#78d59b]"
                                  : "text-[#85858d] hover:text-[#1c1c21] dark:text-[#8b8b94] dark:hover:text-[#ededf1]"
                              }`}
                            >
                              {isSaved ? (
                                <BookmarkCheck
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Bookmark
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              )}
                              <span>
                                {isSaved
                                  ? copy.bookmarkedBtn
                                  : copy.bookmarkBtn}
                              </span>
                            </button>
                          </div>

                          <div className="mt-2 flex flex-wrap items-baseline gap-x-1 gap-y-1.5 text-[15px] leading-relaxed text-[#1c1c21] dark:text-[#ededf1]">
                            {line.tokens.map((tok, idx) => {
                              const focused =
                                isCurrent && idx === activeTokenIndex;
                              return (
                                <button
                                  key={`${line.id}-t-${idx}`}
                                  type="button"
                                  onClick={() =>
                                    handleSelectToken(line.id, idx)
                                  }
                                  className={`rounded-[5px] px-1 text-left transition-colors ${
                                    focused
                                      ? "bg-[#45474e] text-white dark:bg-[#e4e4e8] dark:text-[#1a1a1e]"
                                      : "hover:bg-[#ececef] dark:hover:bg-white/10"
                                  }`}
                                >
                                  {showFurigana && tok.reading ? (
                                    <ruby>
                                      {tok.surface}
                                      <rt
                                        className={
                                          focused
                                            ? "text-white/80 dark:text-[#4b4b53]"
                                            : "text-[#85858d] dark:text-[#8b8b94]"
                                        }
                                      >
                                        {tok.reading}
                                      </rt>
                                    </ruby>
                                  ) : (
                                    tok.surface
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Inline study note editor */}
                <div className="mt-4 border-t border-[#ececf0] pt-4 dark:border-[#2e2e36]">
                  <label
                    htmlFor="workbench-note-input"
                    className="block text-xs font-medium text-[#85858d] dark:text-[#8b8b94]"
                  >
                    {copy.noteLabel} · {activeLine.timeLabel}
                  </label>
                  <input
                    id="workbench-note-input"
                    type="text"
                    value={notes[activeLine.id] ?? ""}
                    onChange={(e) =>
                      setNotes((prev) => ({
                        ...prev,
                        [activeLine.id]: e.target.value,
                      }))
                    }
                    placeholder={copy.notePlaceholder}
                    className="mt-2 min-h-10 w-full rounded-[10px] border border-[#e3e3e8] bg-[#f9f9fb] px-3.5 text-sm text-[#1c1c21] placeholder:text-[#85858d] focus:border-[#45474e] focus:bg-white focus:outline-none dark:border-[#32323b] dark:bg-[#1a1a1e] dark:text-[#ededf1] dark:focus:border-[#8b8b94]"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-[14px] border border-[#e3e3e8] bg-white dark:border-[#2e2e36] dark:bg-[#222227]">
              <button
                type="button"
                onClick={() => onOpenLightbox(tab === "dark-shot" ? 0 : 1)}
                aria-label={`${clickToZoomLabel}: ${
                  tab === "dark-shot" ? copy.tabDarkShot : copy.tabLightShot
                }`}
                className="group relative block w-full cursor-zoom-in overflow-hidden text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#45474e]"
              >
                <img
                  src={tab === "dark-shot" ? cinelingo0Img : cinelingo1Img}
                  alt={
                    tab === "dark-shot" ? copy.tabDarkShot : copy.tabLightShot
                  }
                  referrerPolicy="no-referrer"
                  className="block h-auto w-full transition-transform duration-300 ease-out group-hover:scale-[1.012]"
                />
                <span className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-[8px] border border-white/15 bg-[#1c1c21]/80 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-sm backdrop-blur-xs transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
                  <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{clickToZoomLabel}</span>
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
