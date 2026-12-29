import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api } from "../../services/tauri";
import { useAppStore } from "../../stores/appStore";
import { PLAYBACK_RATES, type SubtitleOverlayMode } from "../../types";
import { findActiveSegmentIndex, formatTime } from "../../utils/time";

interface VideoPlayerProps {
  onOpenFile: () => void;
  onOpenRecent: (filePath: string) => void;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  onOpenFile,
  onOpenRecent,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pauseTimerRef = useRef<number | null>(null);
  const lastSavedPosRef = useRef<number>(0);

  const media = useAppStore((s) => s.media);
  const recentVideos = useAppStore((s) => s.recentVideos);
  const currentTime = useAppStore((s) => s.currentTime);
  const duration = useAppStore((s) => s.duration);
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

  const [videoError, setVideoError] = useState<string | null>(null);
  const [inShadowingPause, setInShadowingPause] = useState(false);

  const activeSegIdx = useMemo(
    () => findActiveSegmentIndex(segments, currentTime),
    [segments, currentTime]
  );
  const activeSegment = activeSegIdx >= 0 ? segments[activeSegIdx] : null;

  const clearShadowPauseTimer = () => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    setInShadowingPause(false);
  };

  useEffect(() => {
    setVideoError(null);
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
    let targetIdx = activeSegIdx;
    if (targetIdx < 0) {
      // Find first segment after currentTime
      const nextIdx = segments.findIndex((s) => s.start >= currentTime);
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
      const idx = segments.findIndex((s) => s.end >= currentTime);
      setLoopSentenceIndex(idx >= 0 ? idx : 0);
    }
  };

  // Global keyboard shortcuts for language learning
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
      if (!media) return;

      switch (e.code) {
        case "Space":
          e.preventDefault();
          togglePlay();
          break;
        case "ArrowLeft":
          e.preventDefault();
          jumpRelative(-3);
          break;
        case "ArrowRight":
          e.preventDefault();
          jumpRelative(3);
          break;
        case "ArrowUp":
          e.preventDefault();
          jumpToSentenceOffset(-1);
          break;
        case "ArrowDown":
          e.preventDefault();
          jumpToSentenceOffset(1);
          break;
        case "KeyR":
          e.preventDefault();
          jumpToSentenceOffset(0);
          break;
        case "KeyL":
          e.preventDefault();
          toggleSentenceLoop();
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime;
    setCurrentTime(t);

    // Debounced persist playback position every ~4s
    if (media && Math.abs(t - lastSavedPosRef.current) >= 4) {
      lastSavedPosRef.current = t;
      void api.savePlaybackPosition(
        media.file_hash,
        t,
        Number.isFinite(v.duration) ? v.duration : undefined
      );
    }

    // Single sentence loop (with optional shadowing pause)
    if (loopSentenceIndex !== null) {
      const seg = segments[loopSentenceIndex];
      if (seg && t >= seg.end) {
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
    if (abLoop.a !== null && abLoop.b !== null && abLoop.b > abLoop.a && t >= abLoop.b) {
      v.currentTime = abLoop.a;
    }
  };

  const handleLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    setDuration(v.duration || 0);
    v.playbackRate = playbackRate;
    if (media && media.last_position_sec > 1 && media.last_position_sec < v.duration - 2) {
      v.currentTime = media.last_position_sec;
      setCurrentTime(media.last_position_sec);
    }
  };

  const handleAbButton = () => {
    if (abLoop.a === null) {
      setAbLoop({ a: currentTime, b: null });
    } else if (abLoop.b === null) {
      if (currentTime > abLoop.a + 0.2) {
        setAbLoop({ a: abLoop.a, b: currentTime });
      } else {
        setAbLoop({ a: currentTime, b: null });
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
      <div className="flex h-full flex-col items-center justify-center bg-zinc-950 p-8">
        <div className="flex w-full max-w-lg flex-col items-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-10 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
            <Film className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-semibold text-zinc-100">打开本地视频开始精听学习</h2>
          <p className="mt-2 text-sm text-zinc-400">
            直接拖拽视频文件到窗口内，或点击下方按钮选择本地文件
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            纯 Rust 无 FFmpeg 模式 · 原生支持 MP4 / WebM / MOV / M4A / MP3 / WAV
          </p>
          <button
            onClick={onOpenFile}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 active:scale-[0.99]"
          >
            <FolderOpen className="h-4 w-4" />
            选择本地视频 / 音频
          </button>
        </div>

        {recentVideos.length > 0 && (
          <div className="mt-8 w-full max-w-lg">
            <div className="mb-2.5 flex items-center justify-between text-xs font-medium uppercase tracking-wider text-zinc-500">
              <span>最近学习记录</span>
              <span>{recentVideos.length} 项</span>
            </div>
            <div className="space-y-1.5">
              {recentVideos.slice(0, 5).map((item) => (
                <button
                  key={item.file_hash}
                  onClick={() => onOpenRecent(item.file_path)}
                  className="flex w-full items-center justify-between rounded-xl border border-zinc-800/70 bg-zinc-900/50 px-3.5 py-2.5 text-left transition hover:border-indigo-500/40 hover:bg-zinc-900"
                >
                  <div className="min-w-0 flex-1 pr-3">
                    <div className="truncate text-sm font-medium text-zinc-200">
                      {item.file_name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500">
                      <span>上次进度 {formatTime(item.last_position_sec)}</span>
                      {item.cached_models.length > 0 && (
                        <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-400">
                          已缓存字幕
                        </span>
                      )}
                    </div>
                  </div>
                  <Play className="h-4 w-4 shrink-0 text-zinc-500" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const abLeftPct =
    duration > 0 && abLoop.a !== null ? Math.min(100, (abLoop.a / duration) * 100) : null;
  const abWidthPct =
    duration > 0 && abLoop.a !== null && abLoop.b !== null && abLoop.b > abLoop.a
      ? Math.min(100 - (abLeftPct ?? 0), ((abLoop.b - abLoop.a) / duration) * 100)
      : null;

  return (
    <div className="flex h-full flex-col bg-zinc-950">
      {!media.is_browser_friendly && (
        <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-xs text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            当前文件格式可能不被 WebView2 原生播放器支持（无 FFmpeg 模式）。如遇黑屏或无声，请优先使用 MP4 (H.264/AAC) 或 WebM。
          </span>
        </div>
      )}

      {/* Video Stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
        <video
          ref={videoRef}
          key={media.media_url}
          src={media.media_url}
          className="h-full w-full cursor-pointer object-contain"
          onClick={togglePlay}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onError={() =>
            setVideoError(
              "视频播放失败：当前浏览器内核不支持此编码格式（例如 MKV/AC3/DTS），建议使用 MP4 (H.264+AAC) 或 WebM。"
            )
          }
        />

        {videoError && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6 text-center">
            <div className="max-w-md rounded-xl border border-red-500/30 bg-red-950/50 p-4 text-sm text-red-200">
              {videoError}
            </div>
          </div>
        )}

        {/* Shadowing pause indicator */}
        {inShadowingPause && (
          <div className="pointer-events-none absolute top-4 right-4 flex items-center gap-1.5 rounded-full border border-indigo-400/40 bg-indigo-950/85 px-3 py-1 text-xs font-medium text-indigo-200 backdrop-blur">
            <Sparkles className="h-3.5 w-3.5 animate-pulse" />
            跟读停顿中 ({shadowingPauseSec}s)...
          </div>
        )}

        {/* Subtitle Overlay */}
        {activeSegment && subtitleOverlayMode !== "hide" && (
          <div className="pointer-events-auto absolute right-6 bottom-5 left-6 flex justify-center">
            <div
              className={`max-w-[90%] rounded-xl bg-black/75 px-4 py-2 text-center text-base leading-relaxed font-medium text-white shadow-xl backdrop-blur-sm transition ${
                subtitleOverlayMode === "blur"
                  ? "cursor-help select-none blur-md hover:blur-none"
                  : ""
              }`}
              title={subtitleOverlayMode === "blur" ? "盲听模式：悬停鼠标查看字幕" : undefined}
            >
              {activeSegment.text}
            </div>
          </div>
        )}
      </div>

      {/* Control Deck */}
      <div className="border-t border-zinc-800/80 bg-zinc-900/90 px-4 py-3">
        {/* Progress bar */}
        <div className="mb-3 flex items-center gap-3">
          <span className="w-12 text-right font-mono text-xs text-zinc-400 tabular-nums">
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
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-zinc-800 transition-all group-hover:h-2">
              {abLeftPct !== null && abWidthPct !== null && (
                <div
                  className="absolute top-0 bottom-0 bg-amber-500/40"
                  style={{ left: `${abLeftPct}%`, width: `${abWidthPct}%` }}
                />
              )}
              <div
                className="h-full rounded-full bg-indigo-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div
              className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover:opacity-100"
              style={{ left: `${progressPct}%` }}
            />
          </div>
          <span className="w-12 font-mono text-xs text-zinc-400 tabular-nums">
            {formatTime(duration)}
          </span>
        </div>

        {/* Main transport + learning controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              onClick={() => jumpToSentenceOffset(-1)}
              title="上一句 (↑)"
              className="rounded-lg p-2 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
            >
              <SkipBack className="h-4 w-4" />
            </button>

            <button
              onClick={togglePlay}
              title="播放 / 暂停 (Space)"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-500"
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 pl-0.5" />}
            </button>

            <button
              onClick={() => jumpToSentenceOffset(0)}
              title="重播当前句 (R)"
              className="rounded-lg p-2 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              onClick={() => jumpToSentenceOffset(1)}
              title="下一句 (↓)"
              className="rounded-lg p-2 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
            >
              <SkipForward className="h-4 w-4" />
            </button>

            <div className="mx-1 h-4 w-px bg-zinc-800" />

            {/* Single sentence loop */}
            <button
              onClick={toggleSentenceLoop}
              title="单句循环 (L)"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                loopSentenceIndex !== null
                  ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/50"
                  : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>单句循环</span>
            </button>

            {loopSentenceIndex !== null && (
              <select
                value={shadowingPauseSec}
                onChange={(e) => setShadowingPauseSec(Number(e.target.value))}
                title="单句循环跟读停顿秒数"
                className="rounded-lg border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-200 outline-none focus:border-indigo-500"
              >
                <option value={0}>停顿 0s</option>
                <option value={1}>跟读停顿 1s</option>
                <option value={2}>跟读停顿 2s</option>
                <option value={3}>跟读停顿 3s</option>
              </select>
            )}

            {/* A-B Loop */}
            <button
              onClick={handleAbButton}
              title="设置 A-B 复读区间"
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                abLoop.a !== null
                  ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                  : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              {abLoop.a === null
                ? "A-B"
                : abLoop.b === null
                  ? `A ${formatTime(abLoop.a)} → 设B`
                  : `${formatTime(abLoop.a)}-${formatTime(abLoop.b)} ✕`}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Overlay subtitle mode */}
            <button
              onClick={cycleOverlayMode}
              title="切换视频字幕叠加模式（显示 / 盲听模糊 / 隐藏）"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white"
            >
              {subtitleOverlayMode === "hide" ? (
                <EyeOff className="h-3.5 w-3.5 text-zinc-500" />
              ) : (
                <Eye className="h-3.5 w-3.5 text-indigo-400" />
              )}
              <span>
                {subtitleOverlayMode === "show"
                  ? "字幕显示"
                  : subtitleOverlayMode === "blur"
                    ? "盲听模糊"
                    : "字幕隐藏"}
              </span>
            </button>

            {/* Playback speed */}
            <select
              value={playbackRate}
              onChange={(e) => setPlaybackRate(Number(e.target.value))}
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 font-mono text-xs text-zinc-200 outline-none hover:border-zinc-700 focus:border-indigo-500"
              title="播放倍速"
            >
              {PLAYBACK_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate.toFixed(rate === 1 || rate === 2 ? 1 : 2)}x
                </option>
              ))}
            </select>

            {/* Volume */}
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setMuted(!muted)}
                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
                title={muted ? "取消静音" : "静音"}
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
                className="h-1 w-16 accent-indigo-500"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
