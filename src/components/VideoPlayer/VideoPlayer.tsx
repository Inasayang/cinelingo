import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  GripHorizontal,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useI18n } from "../../i18n";
import { api } from "../../services/tauri";
import { useAppStore } from "../../stores/appStore";
import { PLAYBACK_RATES, type SubtitleOverlayMode } from "../../types";
import { EASE_OUT_EXPO_TUPLE, TRANSITION_FAST } from "../../utils/motion";
import { extractFileExtension, formatTime } from "../../utils/time";
import { reflowSubtitleLines } from "../../utils/transcript";
import { AnimatedSelect } from "../ui/AnimatedPrimitives";
import {
  AmbientStage,
  BlurText,
  BorderBeam,
  ShimmerButton,
  SpotlightCard,
} from "../ui/MagicEffects";
import { RubyText } from "../ui/RubyText";

interface VideoPlayerProps {
  onOpenFile: () => void;
  onOpenRecent: (filePath: string) => void;
}

const SUBTITLE_POS_STORAGE_KEY = "cinelingo_subtitle_overlay_pos";
const DEFAULT_SUBTITLE_POS = { xPct: 0.5, yPct: 0.89 };

function readInitialSubtitlePos(): { xPct: number; yPct: number } {
  try {
    const raw = localStorage.getItem(SUBTITLE_POS_STORAGE_KEY);
    if (!raw) return DEFAULT_SUBTITLE_POS;
    const parsed = JSON.parse(raw) as { xPct?: unknown; yPct?: unknown };
    if (
      typeof parsed.xPct === "number" &&
      typeof parsed.yPct === "number" &&
      Number.isFinite(parsed.xPct) &&
      Number.isFinite(parsed.yPct)
    ) {
      return {
        xPct: Math.max(0.06, Math.min(0.94, parsed.xPct)),
        yPct: Math.max(0.06, Math.min(0.94, parsed.yPct)),
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SUBTITLE_POS;
}

const PLAYBACK_RATE_OPTIONS = PLAYBACK_RATES.map((rate) => ({
  value: rate,
  label: `${rate.toFixed(rate === 1 || rate === 2 ? 1 : 2)}x`,
}));

/**
 * Isolated leaf scrubber that subscribes to high-frequency `currentTime` updates
 * without forcing the 850-line VideoPlayer tree to re-render 4-15 times/sec.
 */
const VideoProgressBar: React.FC = React.memo(() => {
  const currentTime = useAppStore((s) => s.currentTime);
  const rawDuration = useAppStore((s) => s.duration);
  const decodedDuration = useAppStore((s) => s.decodedAudio?.duration_sec ?? 0);
  const lastSegmentEnd = useAppStore((s) =>
    s.segments.length > 0 ? s.segments[s.segments.length - 1].end : 0
  );
  const abLoop = useAppStore((s) => s.abLoop);
  const requestSeek = useAppStore((s) => s.requestSeek);

  // Fall back to decoded audio duration or last transcript end when containers like MKV
  // report Infinity / NaN / 0 for HTMLVideoElement.duration.
  const duration =
    Number.isFinite(rawDuration) && rawDuration > 0
      ? rawDuration
      : decodedDuration > 0
        ? decodedDuration
        : lastSegmentEnd > 0
          ? lastSegmentEnd
          : 0;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const abLeftPct =
    duration > 0 && abLoop.a !== null ? Math.min(100, (abLoop.a / duration) * 100) : null;
  const abWidthPct =
    duration > 0 && abLoop.a !== null && abLoop.b !== null && abLoop.b > abLoop.a
      ? Math.min(100 - (abLeftPct ?? 0), ((abLoop.b - abLoop.a) / duration) * 100)
      : null;

  return (
    <div className="mb-3 flex items-center gap-3">
      <span className="w-12 text-right font-mono text-xs text-muted tabular-nums dark:text-white/65">
        {formatTime(currentTime)}
      </span>
      <div
        className="group relative flex h-4 flex-1 cursor-pointer items-center"
        onClick={(e) => {
          if (!duration) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          requestSeek(ratio * duration);
        }}
      >
        <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-charcoal/15 transition-all duration-200 group-hover:h-2 dark:bg-charcoal">
          {abLeftPct !== null && abWidthPct !== null && (
            <div
              className="absolute top-0 bottom-0 bg-honey/65"
              style={{ left: `${abLeftPct}%`, width: `${abWidthPct}%` }}
            />
          )}
          <div
            className="h-full rounded-full bg-mint"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-white bg-mint opacity-0 shadow-md transition-all duration-150 group-hover:scale-105 group-hover:opacity-100 dark:border-black"
          style={{ left: `${progressPct}%` }}
        />
      </div>
      <span className="w-12 font-mono text-xs text-muted tabular-nums dark:text-white/65">
        {formatTime(duration)}
      </span>
    </div>
  );
});

export const VideoPlayer: React.FC<VideoPlayerProps> = React.memo(({
  onOpenFile,
  onOpenRecent,
}) => {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const subtitleOverlayRef = useRef<HTMLDivElement | null>(null);
  const pauseTimerRef = useRef<number | null>(null);
  const lastSavedPosRef = useRef<number>(0);
  const subtitleDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startXPct: number;
    startYPct: number;
    currentXPct: number;
    currentYPct: number;
    stageWidth: number;
    stageHeight: number;
    halfWidthPct: number;
    halfHeightPct: number;
  } | null>(null);

  const media = useAppStore((s) => s.media);
  const recentVideos = useAppStore((s) => s.recentVideos);
  const activeSegIdx = useAppStore((s) => s.activeSegmentIndex);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const playbackRate = useAppStore((s) => s.playbackRate);
  const volume = useAppStore((s) => s.volume);
  const muted = useAppStore((s) => s.muted);
  const seekTarget = useAppStore((s) => s.seekTarget);
  const segments = useAppStore((s) => s.segments);
  const loopSentenceIndex = useAppStore((s) => s.loopSentenceIndex);
  const shadowingPauseSec = useAppStore((s) => s.shadowingPauseSec);
  const abLoop = useAppStore((s) => s.abLoop);
  const subtitleOverlayMode = useAppStore((s) => s.subtitleOverlayMode);
  const showFurigana = useAppStore((s) => s.showFurigana);
  const furiganaMap = useAppStore((s) => s.furiganaMap);

  const setCurrentTime = useAppStore((s) => s.setCurrentTime);
  const setDuration = useAppStore((s) => s.setDuration);
  const setIsPlaying = useAppStore((s) => s.setIsPlaying);
  const setPlaybackRate = useAppStore((s) => s.setPlaybackRate);
  const setVolume = useAppStore((s) => s.setVolume);
  const setMuted = useAppStore((s) => s.setMuted);
  const requestSeek = useAppStore((s) => s.requestSeek);
  const setLoopSentenceIndex = useAppStore((s) => s.setLoopSentenceIndex);
  const setShadowingPauseSec = useAppStore((s) => s.setShadowingPauseSec);
  const setAbLoop = useAppStore((s) => s.setAbLoop);
  const setSubtitleOverlayMode = useAppStore((s) => s.setSubtitleOverlayMode);
  const setRecentVideos = useAppStore((s) => s.setRecentVideos);

  const handleDeleteRecent = async (e: React.MouseEvent, fileHash: string) => {
    e.stopPropagation();
    try {
      await api.deleteRecentVideo(fileHash);
      setRecentVideos(
        useAppStore
          .getState()
          .recentVideos.filter((item) => item.file_hash !== fileHash)
      );
    } catch (err) {
      console.error("Failed to delete recent video:", err);
    }
  };

  const [hasVideoError, setHasVideoError] = useState(false);
  const [inShadowingPause, setInShadowingPause] = useState(false);
  const [subtitlePos, setSubtitlePos] = useState<{ xPct: number; yPct: number }>(
    readInitialSubtitlePos
  );
  const [isDraggingSubtitle, setIsDraggingSubtitle] = useState(false);

  const persistSubtitlePos = (pos: { xPct: number; yPct: number }) => {
    try {
      localStorage.setItem(SUBTITLE_POS_STORAGE_KEY, JSON.stringify(pos));
    } catch {
      // ignore storage errors
    }
  };

  const handleSubtitlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return;
    const pillRect = e.currentTarget.getBoundingClientRect();

    e.currentTarget.setPointerCapture(e.pointerId);
    subtitleDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startXPct: subtitlePos.xPct,
      startYPct: subtitlePos.yPct,
      currentXPct: subtitlePos.xPct,
      currentYPct: subtitlePos.yPct,
      stageWidth: stageRect.width,
      stageHeight: stageRect.height,
      halfWidthPct: Math.min(0.44, pillRect.width / 2 / stageRect.width),
      halfHeightPct: Math.min(0.44, pillRect.height / 2 / stageRect.height),
    };
    setIsDraggingSubtitle(true);
  };

  // Ref-driven drag: update DOM style directly at 60-144fps with ZERO React re-renders
  const handleSubtitlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = subtitleDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();

    const dxPct = (e.clientX - drag.startClientX) / drag.stageWidth;
    const dyPct = (e.clientY - drag.startClientY) / drag.stageHeight;
    const minX = Math.max(0.05, drag.halfWidthPct + 0.015);
    const maxX = Math.min(0.95, 1 - drag.halfWidthPct - 0.015);
    const minY = Math.max(0.06, drag.halfHeightPct + 0.02);
    const maxY = Math.min(0.94, 1 - drag.halfHeightPct - 0.02);

    const nextX =
      minX <= maxX ? Math.max(minX, Math.min(maxX, drag.startXPct + dxPct)) : 0.5;
    const nextY =
      minY <= maxY ? Math.max(minY, Math.min(maxY, drag.startYPct + dyPct)) : 0.89;

    drag.currentXPct = nextX;
    drag.currentYPct = nextY;

    const el = subtitleOverlayRef.current;
    if (el) {
      el.style.left = `${nextX * 100}%`;
      el.style.top = `${nextY * 100}%`;
    }
  };

  const handleSubtitlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = subtitleDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const committed = { xPct: drag.currentXPct, yPct: drag.currentYPct };
    subtitleDragRef.current = null;
    setIsDraggingSubtitle(false);
    setSubtitlePos(committed);
    persistSubtitlePos(committed);
  };

  const handleSubtitleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setSubtitlePos(DEFAULT_SUBTITLE_POS);
    persistSubtitlePos(DEFAULT_SUBTITLE_POS);
  };

  const activeSegment = activeSegIdx >= 0 ? segments[activeSegIdx] : null;
  const activeOverlayLines = useMemo(
    () =>
      activeSegment && activeSegment.text.includes("\n")
        ? reflowSubtitleLines(activeSegment.text)
        : null,
    [activeSegment]
  );
  const shadowingPauseOptions = useMemo(
    () => [
      { value: 0, label: t("player.pause0s") },
      { value: 1, label: t("player.pause1s") },
      { value: 2, label: t("player.pause2s") },
      { value: 3, label: t("player.pause3s") },
    ],
    [t]
  );

  const clearShadowPauseTimer = () => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    setInShadowingPause(false);
  };

  useEffect(() => {
    setHasVideoError(false);
    clearShadowPauseTimer();
    lastSavedPosRef.current = media?.last_position_sec ?? 0;
  }, [media?.file_hash]);

  useEffect(() => {
    return () => clearShadowPauseTimer();
  }, []);

  // Sync playbackRate, volume, muted onto <video>
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
  }, [playbackRate, media?.media_url]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
  }, [volume, muted, media?.media_url]);

  // Execute programmatic seeks
  useEffect(() => {
    if (!seekTarget || !videoRef.current) return;
    clearShadowPauseTimer();
    videoRef.current.currentTime = seekTarget.time;
  }, [seekTarget]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    clearShadowPauseTimer();
    if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  };

  const jumpRelative = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    clearShadowPauseTimer();
    const next = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + delta));
    v.currentTime = next;
    setCurrentTime(next);
  };

  const jumpToSentenceOffset = (offset: -1 | 0 | 1) => {
    if (segments.length === 0) return;
    const now = useAppStore.getState().currentTime;
    let targetIdx = activeSegIdx;
    if (targetIdx < 0) {
      // Find first segment after currentTime
      const nextIdx = segments.findIndex((s) => s.start >= now);
      if (offset > 0) {
        targetIdx = nextIdx >= 0 ? nextIdx : segments.length - 1;
      } else {
        targetIdx = nextIdx > 0 ? nextIdx - 1 : 0;
      }
    } else {
      targetIdx = Math.max(0, Math.min(segments.length - 1, targetIdx + offset));
    }
    const seg = segments[targetIdx];
    if (!seg) return;
    if (loopSentenceIndex !== null) {
      setLoopSentenceIndex(targetIdx);
    }
    requestSeek(seg.start);
    if (videoRef.current?.paused) {
      void videoRef.current.play();
    }
  };

  const toggleSentenceLoop = () => {
    if (loopSentenceIndex !== null) {
      setLoopSentenceIndex(null);
      clearShadowPauseTimer();
      return;
    }
    if (activeSegIdx >= 0) {
      setLoopSentenceIndex(activeSegIdx);
    } else if (segments.length > 0) {
      const now = useAppStore.getState().currentTime;
      const idx = segments.findIndex((s) => s.end >= now);
      setLoopSentenceIndex(idx >= 0 ? idx : 0);
    }
  };

  // Global keyboard shortcuts (registered ONCE via ref to avoid add/remove churn)
  const keyHandlersRef = useRef({
    hasMedia: false,
    togglePlay,
    jumpRelative,
    jumpToSentenceOffset,
    toggleSentenceLoop,
  });
  keyHandlersRef.current = {
    hasMedia: Boolean(media),
    togglePlay,
    jumpRelative,
    jumpToSentenceOffset,
    toggleSentenceLoop,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const handlers = keyHandlersRef.current;
      if (!handlers.hasMedia) return;

      switch (e.code) {
        case "Space":
          e.preventDefault();
          handlers.togglePlay();
          break;
        case "ArrowLeft":
          e.preventDefault();
          handlers.jumpRelative(-3);
          break;
        case "ArrowRight":
          e.preventDefault();
          handlers.jumpRelative(3);
          break;
        case "ArrowUp":
          e.preventDefault();
          handlers.jumpToSentenceOffset(-1);
          break;
        case "ArrowDown":
          e.preventDefault();
          handlers.jumpToSentenceOffset(1);
          break;
        case "KeyR":
          e.preventDefault();
          handlers.jumpToSentenceOffset(0);
          break;
        case "KeyL":
          e.preventDefault();
          handlers.toggleSentenceLoop();
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const now = v.currentTime;
    setCurrentTime(now);
    if (useAppStore.getState().duration <= 0) {
      const dur = resolveVideoDuration(v);
      if (dur > 0) {
        setDuration(dur);
      }
    }

    // Debounced persist playback position every ~4s
    if (media && Math.abs(now - lastSavedPosRef.current) >= 4) {
      lastSavedPosRef.current = now;
      void api.savePlaybackPosition(
        media.file_hash,
        now,
        Number.isFinite(v.duration) ? v.duration : undefined
      );
    }

    // Single sentence loop (with optional shadowing pause)
    if (loopSentenceIndex !== null) {
      const seg = segments[loopSentenceIndex];
      if (seg && now >= seg.end) {
        if (shadowingPauseSec > 0 && pauseTimerRef.current === null) {
          v.pause();
          setInShadowingPause(true);
          pauseTimerRef.current = window.setTimeout(() => {
            pauseTimerRef.current = null;
            setInShadowingPause(false);
            if (videoRef.current) {
              videoRef.current.currentTime = seg.start;
              void videoRef.current.play();
            }
          }, shadowingPauseSec * 1000);
        } else if (shadowingPauseSec === 0) {
          v.currentTime = seg.start;
        }
        return;
      }
    }

    // A-B loop
    if (abLoop.a !== null && abLoop.b !== null && abLoop.b > abLoop.a && now >= abLoop.b) {
      v.currentTime = abLoop.a;
    }
  };

  const resolveVideoDuration = (v: HTMLVideoElement): number => {
    if (Number.isFinite(v.duration) && v.duration > 0) {
      return v.duration;
    }
    if (v.seekable && v.seekable.length > 0) {
      const seekEnd = v.seekable.end(v.seekable.length - 1);
      if (Number.isFinite(seekEnd) && seekEnd > 0) {
        return seekEnd;
      }
    }
    return 0;
  };

  const handleDurationChange = () => {
    const v = videoRef.current;
    if (!v) return;
    const dur = resolveVideoDuration(v);
    if (dur > 0) {
      setDuration(dur);
    }
  };

  const handleLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    const dur = resolveVideoDuration(v);
    setDuration(dur);
    v.playbackRate = playbackRate;
    if (
      media &&
      media.last_position_sec > 1 &&
      (dur <= 0 || media.last_position_sec < dur - 2)
    ) {
      v.currentTime = media.last_position_sec;
      setCurrentTime(media.last_position_sec);
    }
  };

  const handleAbButton = () => {
    const now = useAppStore.getState().currentTime;
    if (abLoop.a === null) {
      setAbLoop({ a: now, b: null });
    } else if (abLoop.b === null) {
      if (now > abLoop.a + 0.2) {
        setAbLoop({ a: abLoop.a, b: now });
      } else {
        setAbLoop({ a: now, b: null });
      }
    } else {
      setAbLoop({ a: null, b: null });
    }
  };

  const cycleOverlayMode = () => {
    const order: SubtitleOverlayMode[] = ["show", "blur", "hide"];
    const next = order[(order.indexOf(subtitleOverlayMode) + 1) % order.length];
    setSubtitleOverlayMode(next);
  };

  if (!media) {
    return (
      <div className="relative flex h-full flex-col items-center justify-center overflow-hidden bg-charcoal/[0.02] p-8 dark:bg-black">
        <AmbientStage />

        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.4, ease: EASE_OUT_EXPO_TUPLE }}
          className="relative z-10 w-full max-w-lg"
        >
          <SpotlightCard className="liquid-glass-panel rounded-2xl border border-charcoal/15 p-10 text-center dark:border-muted/30">
            <BorderBeam durationSec={8} color="#5ADF9F" borderWidth={1.5} />
            <motion.div
              whileHover={{ scale: 1.06, rotate: -2 }}
              className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-mint/20 text-charcoal ring-1 ring-mint/40 dark:bg-mint/15 dark:text-mint dark:ring-mint/30"
            >
              <Film className="h-7 w-7" />
            </motion.div>
            <BlurText
              as="h2"
              text={t("player.emptyTitle")}
              className="text-lg font-semibold tracking-tight text-black dark:text-white"
            />
            <p className="mt-2 text-sm text-muted dark:text-white/70">
              {t("player.emptySubtitle")}
            </p>
            <p className="mt-1 text-xs text-muted dark:text-white/50">{t("player.emptyFormats")}</p>
            <ShimmerButton
              onClick={onOpenFile}
              className="mt-6 rounded-xl px-5 py-2.5 text-sm"
            >
              <FolderOpen className="h-4 w-4" />
              {t("player.selectFile")}
            </ShimmerButton>
          </SpotlightCard>
        </motion.div>

        {recentVideos.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, delay: 0.08, ease: EASE_OUT_EXPO_TUPLE }}
            className="relative z-10 mt-8 w-full max-w-lg"
          >
            <div className="mb-2.5 flex items-center justify-between text-xs font-medium uppercase tracking-wider text-muted dark:text-white/50">
              <span>{t("player.recentHistory")}</span>
              <span>{t("player.recentCount", { count: recentVideos.length })}</span>
            </div>
            <div className="space-y-1.5">
              {recentVideos.slice(0, 5).map((item, idx) => {
                const ext = extractFileExtension(item.file_name);
                const isMkvOrWarn = ext === "MKV" || ext === "AVI" || ext === "FLV";
                return (
                <motion.div
                  key={item.file_hash}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.3,
                    delay: 0.12 + idx * 0.04,
                    ease: EASE_OUT_EXPO_TUPLE,
                  }}
                >
                  <SpotlightCard className="rounded-xl border border-charcoal/15 bg-white/90 backdrop-blur-sm transition hover:border-mint hover:shadow-xs dark:border-muted/30 dark:bg-charcoal/45 dark:hover:border-mint/70">
                    <div className="group flex items-center">
                      <button
                        onClick={() => onOpenRecent(item.file_path)}
                        title={item.file_path}
                        className="flex min-w-0 flex-1 items-center justify-between px-3.5 py-2.5 text-left"
                      >
                        <div className="min-w-0 flex-1 pr-3">
                          <div className="flex items-center gap-1.5">
                            <div className="min-w-0 flex-1 truncate text-sm font-medium text-charcoal dark:text-white">
                              {item.file_name}
                            </div>
                            {ext && (
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                  isMkvOrWarn
                                    ? "bg-cream/90 text-charcoal ring-1 ring-honey/70 dark:bg-honey/15 dark:text-honey dark:ring-honey/40"
                                    : "bg-charcoal/[0.07] text-muted dark:bg-charcoal dark:text-white/70"
                                }`}
                              >
                                {ext}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-xs text-muted dark:text-white/55">
                            <span>
                              {t("player.lastProgress", { time: formatTime(item.last_position_sec) })}
                            </span>
                            {item.cached_models.length > 0 && (
                              <span className="rounded bg-mint/20 px-1.5 py-0.5 text-[10px] font-medium text-charcoal dark:bg-mint/15 dark:text-mint">
                                {t("player.cachedBadge")}
                              </span>
                            )}
                          </div>
                        </div>
                        <Play className="h-4 w-4 shrink-0 text-muted transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-mint dark:text-white/50 dark:group-hover:text-mint" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => void handleDeleteRecent(e, item.file_hash)}
                        title={t("app.deleteRecentVideo")}
                        aria-label={t("app.deleteRecentVideo")}
                        className="mr-2.5 shrink-0 rounded-lg p-1.5 text-muted opacity-0 transition hover:bg-crimson/15 hover:text-crimson group-hover:opacity-100 focus:opacity-100 dark:text-white/50 dark:hover:bg-crimson/20 dark:hover:text-softred"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </SpotlightCard>
                </motion.div>
                );
              })}
            </div>
          </motion.div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-white dark:bg-black">
      {!media.is_browser_friendly && (
        <div className="flex items-center gap-2 border-b border-honey bg-cream/60 px-4 py-2 text-xs text-charcoal dark:border-honey/35 dark:bg-honey/15 dark:text-honey">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{t("player.unsupportedFormatWarn")}</span>
        </div>
      )}

      {/* Video Stage */}
      <div
        ref={stageRef}
        className="relative flex flex-1 items-center justify-center overflow-hidden bg-black"
      >
        <video
          ref={videoRef}
          key={media.media_url}
          src={media.media_url}
          className="h-full w-full cursor-pointer object-contain"
          onClick={togglePlay}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onDurationChange={handleDurationChange}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onError={() => setHasVideoError(true)}
        />

        {hasVideoError && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6 text-center">
            <div className="max-w-md rounded-xl border border-crimson/50 bg-black/90 p-4 text-sm text-softred">
              {t("player.videoError")}
            </div>
          </div>
        )}

        {/* Shadowing pause Liquid Glass indicator */}
        <AnimatePresence>
          {inShadowingPause && (
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.95 }}
              transition={TRANSITION_FAST}
              className="liquid-glass-pill pointer-events-none absolute top-4 right-4 flex items-center gap-1.5 rounded-full border border-white/40 px-3.5 py-1 text-xs font-semibold text-black"
            >
              <Sparkles className="h-3.5 w-3.5 animate-pulse" />
              {t("player.shadowingPause", { sec: shadowingPauseSec })}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Draggable Liquid Glass Subtitle Overlay */}
        {activeSegment && subtitleOverlayMode !== "hide" && (
          <div
            ref={subtitleOverlayRef}
            style={{
              left: `${subtitlePos.xPct * 100}%`,
              top: `${subtitlePos.yPct * 100}%`,
              transform: "translate(-50%, -50%)",
            }}
            onPointerDown={handleSubtitlePointerDown}
            onPointerMove={handleSubtitlePointerMove}
            onPointerUp={handleSubtitlePointerEnd}
            onPointerCancel={handleSubtitlePointerEnd}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={handleSubtitleDoubleClick}
            title={
              subtitleOverlayMode === "blur"
                ? `${t("player.blurTooltip")} · ${t("player.subtitleDragHint")}`
                : t("player.subtitleDragHint")
            }
            className={`group pointer-events-auto absolute z-20 max-w-[90%] select-none touch-none ${
              isDraggingSubtitle ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={activeSegment.segment_index}
                initial={{ opacity: 0, y: 6, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.99 }}
                transition={TRANSITION_FAST}
              >
                <div
                  style={{ fontSize: "calc(1rem * var(--overlay-subtitle-scale, 1))" }}
                  className={`liquid-glass-subtitle relative rounded-2xl border px-4.5 py-2 text-center leading-relaxed font-medium text-white transition duration-200 ${
                    isDraggingSubtitle
                      ? "border-mint/70 ring-1 ring-mint/45"
                      : "border-white/15 hover:border-white/30"
                  } ${
                    subtitleOverlayMode === "blur"
                      ? "blur-md hover:blur-none"
                      : ""
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full border border-white/20 bg-black/80 px-1.5 py-0.5 text-white/70 transition-opacity duration-150 ${
                      isDraggingSubtitle
                        ? "opacity-100 text-mint"
                        : "opacity-0 group-hover:opacity-100"
                    }`}
                  >
                    <GripHorizontal className="h-3 w-3" />
                  </span>
                  {showFurigana && furiganaMap[activeSegment.segment_index] ? (
                    <RubyText
                      text={activeSegment.text}
                      rubyTokens={furiganaMap[activeSegment.segment_index]}
                      variant="overlay"
                    />
                  ) : activeOverlayLines ? (
                    activeOverlayLines.map((line, lineIdx) => (
                      <div
                        key={lineIdx}
                        className={
                          lineIdx === 0
                            ? ""
                            : "mt-0.5 text-sm font-normal text-white/80"
                        }
                      >
                        {line}
                      </div>
                    ))
                  ) : (
                    activeSegment.text
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Liquid Glass Control Deck */}
      <div className="liquid-glass-header border-t border-charcoal/12 px-4 py-3 dark:border-muted/30">
        {/* Isolated high-frequency progress scrubber */}
        <VideoProgressBar />

        {/* Main transport + learning controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              onClick={() => jumpToSentenceOffset(-1)}
              title={t("player.prevSentence")}
              className="rounded-lg p-2 text-charcoal transition hover:bg-charcoal/8 hover:text-black active:scale-95 dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <SkipBack className="h-4 w-4" />
            </button>

            <motion.button
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.92 }}
              onClick={togglePlay}
              title={t("player.playPause")}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-mint text-black shadow-xs shadow-mint/35 transition-colors hover:bg-mint/85"
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 pl-0.5" />}
            </motion.button>

            <button
              onClick={() => jumpToSentenceOffset(0)}
              title={t("player.replaySentence")}
              className="rounded-lg p-2 text-charcoal transition hover:bg-charcoal/8 hover:text-black active:scale-95 dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              onClick={() => jumpToSentenceOffset(1)}
              title={t("player.nextSentence")}
              className="rounded-lg p-2 text-charcoal transition hover:bg-charcoal/8 hover:text-black active:scale-95 dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <SkipForward className="h-4 w-4" />
            </button>

            <div className="mx-1 h-4 w-px bg-charcoal/15 dark:bg-muted/40" />

            {/* Single sentence loop */}
            <button
              onClick={toggleSentenceLoop}
              title={t("player.sentenceLoopTitle")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                loopSentenceIndex !== null
                  ? "bg-mint/20 text-black ring-1 ring-mint dark:bg-mint/20 dark:text-mint dark:ring-mint/60"
                  : "text-muted hover:bg-charcoal/8 hover:text-black dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>{t("player.sentenceLoop")}</span>
            </button>

            {loopSentenceIndex !== null && (
              <AnimatedSelect
                value={shadowingPauseSec}
                onChange={setShadowingPauseSec}
                placement="top"
                title={t("player.pauseSelectTitle")}
                ariaLabel={t("player.pauseSelectTitle")}
                menuMinWidth={112}
                triggerClassName="py-1"
                options={shadowingPauseOptions}
              />
            )}

            {/* A-B Loop */}
            <button
              onClick={handleAbButton}
              title={t("player.abLoopTitle")}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                abLoop.a !== null
                  ? "bg-cream/80 text-charcoal ring-1 ring-honey dark:bg-honey/20 dark:text-honey dark:ring-honey/50"
                  : "text-muted hover:bg-charcoal/8 hover:text-black dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
              }`}
            >
              {abLoop.a === null
                ? t("player.abLabel")
                : abLoop.b === null
                  ? t("player.abSetB", { time: formatTime(abLoop.a) })
                  : `${formatTime(abLoop.a)}-${formatTime(abLoop.b)} ✕`}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Overlay subtitle mode */}
            <button
              onClick={cycleOverlayMode}
              title={t("player.overlayToggleTitle")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-charcoal/15 bg-white px-2.5 py-1.5 text-xs text-charcoal transition hover:border-charcoal/30 hover:text-black dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/85 dark:hover:border-muted/60 dark:hover:text-white"
            >
              {subtitleOverlayMode === "hide" ? (
                <EyeOff className="h-3.5 w-3.5 text-muted dark:text-white/45" />
              ) : (
                <Eye className="h-3.5 w-3.5 text-mint" />
              )}
              <span>
                {subtitleOverlayMode === "show"
                  ? t("player.overlayShow")
                  : subtitleOverlayMode === "blur"
                    ? t("player.overlayBlur")
                    : t("player.overlayHide")}
              </span>
            </button>

            {/* Playback speed */}
            <AnimatedSelect
              value={playbackRate}
              onChange={setPlaybackRate}
              placement="top"
              align="right"
              title={t("player.playbackSpeedTitle")}
              ariaLabel={t("player.playbackSpeedTitle")}
              menuMinWidth={92}
              triggerClassName="font-mono"
              options={PLAYBACK_RATE_OPTIONS}
            />

            {/* Volume */}
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setMuted(!muted)}
                className="rounded-lg p-1.5 text-charcoal transition hover:bg-charcoal/8 hover:text-black dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-white"
                title={muted ? t("player.unmute") : t("player.mute")}
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  setMuted(false);
                  setVolume(Number(e.target.value));
                }}
                className="h-1 w-16 accent-mint"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
