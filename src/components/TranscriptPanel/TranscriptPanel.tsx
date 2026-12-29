import React, { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertCircle,
  Bookmark,
  Check,
  Copy,
  Crosshair,
  Download,
  Edit3,
  FileAudio,
  Gauge,
  Languages,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Search,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { api, pickExportSavePath } from "../../services/tauri";
import { useAppStore } from "../../stores/appStore";
import {
  GPU_LOAD_PRESETS,
  LANGUAGE_OPTIONS,
  type CachedTranscriptMeta,
  type ExportFormat,
  type TranscriptSegment,
} from "../../types";
import {
  emotionEmoji,
  eventBadge,
  findActiveSegmentIndex,
  formatBytes,
  formatTime,
} from "../../utils/time";
import {
  findCachedTranscript,
  formatLanguageShortLabel,
  formatTranscriptTime,
  getModelCachedLanguages,
  resolveLanguageOnModelChange,
} from "../../utils/transcript";

export const TranscriptPanel: React.FC = () => {
  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const programmaticScrollRef = useRef(false);

  const media = useAppStore((s) => s.media);
  const currentTime = useAppStore((s) => s.currentTime);
  const segments = useAppStore((s) => s.segments);
  const modelsOverview = useAppStore((s) => s.modelsOverview);
  const selectedModelId = useAppStore((s) => s.selectedModelId);
  const selectedLanguage = useAppStore((s) => s.selectedLanguage);
  const useGpu = useAppStore((s) => s.useGpu);
  const gpuLoadLimitPercent = useAppStore((s) => s.gpuLoadLimitPercent);
  const activeTaskId = useAppStore((s) => s.activeTaskId);
  const asrStage = useAppStore((s) => s.asrStage);
  const asrMessage = useAppStore((s) => s.asrMessage);
  const asrProgress = useAppStore((s) => s.asrProgress);
  const asrError = useAppStore((s) => s.asrError);
  const fromCache = useAppStore((s) => s.fromCache);
  const lastElapsedSec = useAppStore((s) => s.lastElapsedSec);
  const cachedTranscripts = useAppStore((s) => s.cachedTranscripts);
  const activeCachedMeta = useAppStore((s) => s.activeCachedMeta);
  const isLoadingCache = useAppStore((s) => s.isLoadingCache);
  const cacheRefreshToken = useAppStore((s) => s.cacheRefreshToken);
  const decodedAudio = useAppStore((s) => s.decodedAudio);
  const decodeTaskId = useAppStore((s) => s.decodeTaskId);
  const decodeMessage = useAppStore((s) => s.decodeMessage);
  const decodeProgress = useAppStore((s) => s.decodeProgress);
  const decodeError = useAppStore((s) => s.decodeError);
  const loopSentenceIndex = useAppStore((s) => s.loopSentenceIndex);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const bookmarkedOnly = useAppStore((s) => s.bookmarkedOnly);
  const autoScroll = useAppStore((s) => s.autoScroll);

  const setSelectedModelId = useAppStore((s) => s.setSelectedModelId);
  const setSelectedLanguage = useAppStore((s) => s.setSelectedLanguage);
  const setUseGpu = useAppStore((s) => s.setUseGpu);
  const setGpuLoadLimitPercent = useAppStore((s) => s.setGpuLoadLimitPercent);
  const patchSegment = useAppStore((s) => s.patchSegment);
  const setCachedTranscripts = useAppStore((s) => s.setCachedTranscripts);
  const setIsLoadingCache = useAppStore((s) => s.setIsLoadingCache);
  const applyCachedTranscript = useAppStore((s) => s.applyCachedTranscript);
  const clearTranscriptForUncached = useAppStore((s) => s.clearTranscriptForUncached);
  const setDecodedAudio = useAppStore((s) => s.setDecodedAudio);
  const beginDecodeTask = useAppStore((s) => s.beginDecodeTask);
  const beginAsrTask = useAppStore((s) => s.beginAsrTask);
  const requestSeek = useAppStore((s) => s.requestSeek);
  const setLoopSentenceIndex = useAppStore((s) => s.setLoopSentenceIndex);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const setBookmarkedOnly = useAppStore((s) => s.setBookmarkedOnly);
  const setAutoScroll = useAppStore((s) => s.setAutoScroll);
  const setShowModelModal = useAppStore((s) => s.setShowModelModal);

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [noteOpenIndex, setNoteOpenIndex] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"regenerate" | "delete" | null>(
    null
  );

  const asrModels = useMemo(
    () => (modelsOverview?.models ?? []).filter((m) => !m.is_vad),
    [modelsOverview]
  );

  const modelNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of asrModels) {
      map.set(m.id, m.name);
    }
    return map;
  }, [asrModels]);

  const asrModelsByCategory = useMemo(() => {
    const groups: { key: "small" | "medium" | "large"; label: string; items: typeof asrModels }[] = [
      { key: "small", label: "轻量小模型（极速 · 低占用）", items: [] },
      { key: "medium", label: "均衡中模型（速度与精度兼顾）", items: [] },
      { key: "large", label: "高精度大模型（最高准确率）", items: [] },
    ];
    for (const m of asrModels) {
      const target = groups.find((g) => g.key === m.category);
      if (target) target.items.push(m);
    }
    return groups.filter((g) => g.items.length > 0);
  }, [asrModels]);

  const selectedModel = useMemo(
    () => asrModels.find((m) => m.id === selectedModelId) ?? asrModels[0] ?? null,
    [asrModels, selectedModelId]
  );

  const activeSegIdx = useMemo(
    () => findActiveSegmentIndex(segments, currentTime),
    [segments, currentTime]
  );

  const filteredSegments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return segments.filter((seg) => {
      if (bookmarkedOnly && !seg.bookmarked) return false;
      if (q && !seg.text.toLowerCase().includes(q) && !seg.note.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [segments, searchQuery, bookmarkedOnly]);

  const activeFilteredRow = useMemo(() => {
    if (activeSegIdx < 0) return -1;
    return filteredSegments.findIndex((s) => s.segment_index === activeSegIdx);
  }, [filteredSegments, activeSegIdx]);

  const rowVirtualizer = useVirtualizer({
    count: filteredSegments.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => 92,
    overscan: 8,
  });

  const isRunning = activeTaskId !== null;
  const isPaused = isRunning && asrStage === "paused";
  const isPausing = isRunning && asrStage === "pausing";
  const isDecoding = decodeTaskId !== null;
  const hasCustomGpuLimit = !GPU_LOAD_PRESETS.some(
    (preset) => preset.value === gpuLoadLimitPercent
  );
  const bookmarkedCount = useMemo(
    () => segments.filter((s) => s.bookmarked).length,
    [segments]
  );
  const currentCachedMeta = useMemo(
    () =>
      findCachedTranscript(cachedTranscripts, selectedModelId, selectedLanguage) ??
      activeCachedMeta,
    [cachedTranscripts, selectedModelId, selectedLanguage, activeCachedMeta]
  );
  const hasCachedTranscript =
    !isRunning && segments.length > 0 && (fromCache || currentCachedMeta !== null);

  // Auto-scroll to active segment
  useEffect(() => {
    if (!autoScroll || activeFilteredRow < 0) return;
    programmaticScrollRef.current = true;
    rowVirtualizer.scrollToIndex(activeFilteredRow, {
      align: "center",
      behavior: "smooth",
    });
    const timer = window.setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 350);
    return () => window.clearTimeout(timer);
  }, [activeFilteredRow, autoScroll, rowVirtualizer]);

  // Reset transient panel UI state when switching videos
  useEffect(() => {
    setEditingIndex(null);
    setNoteOpenIndex(null);
    setConfirmAction(null);
    setExportMenuOpen(false);
  }, [media?.file_hash]);

  // When media, model, language, or cacheRefreshToken changes, check local SQLite cache automatically
  useEffect(() => {
    if (!media || activeTaskId) return;
    let cancelled = false;
    setIsLoadingCache(true);
    void api
      .loadCachedTranscript(media.file_hash, selectedModelId, selectedLanguage)
      .then((cached) => {
        if (cancelled || useAppStore.getState().activeTaskId) return;
        if (cached && cached.length > 0) {
          const meta = findCachedTranscript(
            useAppStore.getState().cachedTranscripts,
            selectedModelId,
            selectedLanguage
          );
          applyCachedTranscript(cached, meta);
          void api
            .setVideoActiveModel(media.file_hash, selectedModelId, selectedLanguage)
            .catch(() => {});
        } else {
          clearTranscriptForUncached();
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsLoadingCache(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [media?.file_hash, selectedModelId, selectedLanguage, cacheRefreshToken]);

  const handleModelChange = (nextModelId: string) => {
    setEditingIndex(null);
    setNoteOpenIndex(null);
    setConfirmAction(null);
    const nextLang = resolveLanguageOnModelChange(
      cachedTranscripts,
      nextModelId,
      selectedLanguage
    );
    setSelectedModelId(nextModelId);
    if (nextLang !== selectedLanguage) {
      setSelectedLanguage(nextLang);
    }
  };

  const handleLanguageChange = (nextLang: string) => {
    setEditingIndex(null);
    setNoteOpenIndex(null);
    setConfirmAction(null);
    setSelectedLanguage(nextLang);
  };

  const handleSelectCachedPill = (meta: CachedTranscriptMeta) => {
    if (isRunning) return;
    setEditingIndex(null);
    setNoteOpenIndex(null);
    setConfirmAction(null);
    setSelectedModelId(meta.model_id);
    setSelectedLanguage(meta.language);
  };

  const handleDeleteCachedTranscript = async () => {
    if (!media || isRunning) return;
    try {
      await api.deleteCachedTranscript(
        media.file_hash,
        selectedModelId,
        selectedLanguage
      );
      const nextList = await api.listVideoTranscripts(media.file_hash);
      setCachedTranscripts(nextList);
      clearTranscriptForUncached();
      setEditingIndex(null);
      setNoteOpenIndex(null);
      setConfirmAction(null);
    } catch (err) {
      useAppStore.setState({ asrError: String(err) });
      setConfirmAction(null);
    }
  };

  const handleDecodeAudio = async (forceRedecode: boolean) => {
    if (!media) return;
    try {
      const taskId = await api.decodeMediaAudio(
        media.file_path,
        media.file_hash,
        forceRedecode
      );
      beginDecodeTask(taskId);
    } catch (err) {
      useAppStore.setState({ decodeError: String(err) });
    }
  };

  const handleCancelDecode = async () => {
    await api.cancelAudioDecode().catch(() => {});
  };

  const handleDeleteDecodedCache = async () => {
    if (!media) return;
    try {
      await api.deleteDecodedAudioCache(media.file_hash);
      setDecodedAudio(null);
    } catch (err) {
      useAppStore.setState({ decodeError: String(err) });
    }
  };

  const handleGpuLoadLimitChange = async (nextPercent: number) => {
    setGpuLoadLimitPercent(nextPercent);
    try {
      const applied = await api.setAsrGpuLoadLimit(nextPercent);
      if (typeof applied === "number" && !Number.isNaN(applied)) {
        setGpuLoadLimitPercent(applied);
      }
    } catch (err) {
      console.error("Failed to update GPU load limit:", err);
    }
  };

  const handleStartTranscribe = async (forceRetranscribe: boolean) => {
    if (!media) return;
    setConfirmAction(null);
    if (selectedModel && !selectedModel.downloaded) {
      setShowModelModal(true);
      return;
    }
    try {
      const taskId = await api.startTranscription({
        file_path: media.file_path,
        file_hash: media.file_hash,
        model_id: selectedModelId,
        language: selectedLanguage,
        force_retranscribe: forceRetranscribe,
        use_gpu: useGpu,
        gpu_load_limit_percent: gpuLoadLimitPercent,
      });
      beginAsrTask(taskId);
    } catch (err) {
      useAppStore.setState({ asrError: String(err) });
    }
  };

  const handlePauseTranscribe = async () => {
    try {
      await api.pauseTranscription();
    } catch (err) {
      console.error("Failed to pause transcription:", err);
    }
  };

  const handleResumeTranscribe = async () => {
    try {
      await api.resumeTranscription();
    } catch (err) {
      console.error("Failed to resume transcription:", err);
    }
  };

  const handleCancelTranscribe = async () => {
    await api.cancelTranscription();
  };

  const persistSegmentUpdate = async (
    seg: TranscriptSegment,
    updates: Partial<Pick<TranscriptSegment, "text" | "bookmarked" | "note">>
  ) => {
    const nextText = updates.text ?? seg.text;
    const nextBookmarked = updates.bookmarked ?? seg.bookmarked;
    const nextNote = updates.note ?? seg.note;
    patchSegment(seg.segment_index, {
      text: nextText,
      bookmarked: nextBookmarked,
      note: nextNote,
    });
    if (!media) return;
    try {
      await api.updateSegment({
        fileHash: media.file_hash,
        modelId: selectedModelId,
        language: selectedLanguage,
        segmentIndex: seg.segment_index,
        text: nextText,
        bookmarked: nextBookmarked,
        note: nextNote,
      });
      if (updates.bookmarked !== undefined) {
        void api
          .listVideoTranscripts(media.file_hash)
          .then(setCachedTranscripts)
          .catch(() => {});
      }
    } catch (err) {
      console.error("Failed to save segment edit:", err);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    setExportMenuOpen(false);
    if (!media || segments.length === 0) return;
    const savePath = await pickExportSavePath(media.file_name, format);
    if (!savePath) return;
    await api.exportTranscript(savePath, format, media.file_name, segments);
  };

  return (
    <div className="flex h-full flex-col bg-zinc-950">
      {/* 2-Step Decoupled Audio Decode & ASR Bar */}
      <div className="border-b border-zinc-800/80 bg-zinc-900/60 p-3">
        {/* Step 1 Strip: Decoupled 16kHz Audio Decode Cache */}
        <div className="mb-2.5 rounded-lg border border-zinc-800/90 bg-zinc-950/70 px-2.5 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span
                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tracking-tight ${
                  isDecoding
                    ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40"
                    : decodedAudio
                      ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                      : "bg-zinc-800 text-zinc-300"
                }`}
              >
                1. 音频解码
              </span>

              {isDecoding ? (
                <span className="flex min-w-0 flex-1 items-center justify-between gap-2 text-xs text-indigo-300">
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    <span className="truncate">
                      {decodeMessage || "正在解码 16kHz 音频..."}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px]">
                    {Math.round(decodeProgress * 100)}%
                  </span>
                </span>
              ) : decodedAudio ? (
                <span
                  className="inline-flex min-w-0 items-center gap-1 truncate rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300"
                  title={decodedAudio.wav_path}
                >
                  <Check className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    已缓存 16kHz 音频 ({formatTime(decodedAudio.duration_sec)} ·{" "}
                    {formatBytes(decodedAudio.file_size_bytes)})
                  </span>
                </span>
              ) : (
                <span className="truncate text-[11px] text-zinc-500">
                  未解码（点击右侧按钮先解码保存，或直接识别时自动保存）
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {isDecoding ? (
                <button
                  type="button"
                  onClick={() => void handleCancelDecode()}
                  className="inline-flex items-center gap-1 rounded-md bg-red-600/90 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-red-500"
                >
                  <Square className="h-3 w-3 fill-current" />
                  停止解码
                </button>
              ) : decodedAudio ? (
                <>
                  <button
                    type="button"
                    disabled={!media || isRunning}
                    onClick={() => void handleDecodeAudio(true)}
                    title="重新解码并覆盖本地 16kHz 音频缓存"
                    className="rounded-md border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!media || isRunning}
                    onClick={() => void handleDeleteDecodedCache()}
                    title="清除音频缓存"
                    className="rounded-md border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 transition hover:border-red-500/40 hover:bg-red-950/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={!media || isRunning}
                  onClick={() => void handleDecodeAudio(false)}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 transition hover:bg-indigo-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileAudio className="h-3.5 w-3.5" />
                  解码音频
                </button>
              )}
            </div>
          </div>

          {isDecoding && (
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all duration-200"
                style={{
                  width: `${Math.max(4, Math.round(decodeProgress * 100))}%`,
                }}
              />
            </div>
          )}

          {!isDecoding && decodeError && (
            <div className="mt-2 flex items-start gap-1.5 rounded-md border border-red-500/30 bg-red-950/40 px-2.5 py-1.5 text-[11px] text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="leading-relaxed">{decodeError}</span>
            </div>
          )}
        </div>

        {/* Step 2 Strip: ASR Recognition */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tracking-tight ${
              isPaused || isPausing
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                : isRunning
                  ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40"
                  : "bg-zinc-800 text-zinc-300"
            }`}
          >
            2. 语音识别
          </span>

          {/* Model selection: categorized by Small / Medium / Large */}
          <select
            value={selectedModelId}
            disabled={isRunning}
            onChange={(e) => handleModelChange(e.target.value)}
            className="min-w-[200px] flex-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-100 outline-none transition focus:border-indigo-500 disabled:opacity-50"
            title="选择本地语音识别模型（按小/中/大模型分类）"
          >
            {asrModelsByCategory.map((group) => (
              <optgroup key={group.key} label={group.label}>
                {group.items.map((m) => {
                  const cachedLangs = getModelCachedLanguages(cachedTranscripts, m.id);
                  const prefix =
                    cachedLangs.length > 1
                      ? `★ [已有${cachedLangs.length}份字幕] `
                      : cachedLangs.length === 1
                        ? "★ [已有字幕] "
                        : m.downloaded
                          ? "✓ "
                          : "↓ ";
                  return (
                    <option key={m.id} value={m.id}>
                      {prefix}
                      {m.name} ({m.size_label} · {m.short_lang_hint})
                    </option>
                  );
                })}
              </optgroup>
            ))}
          </select>

          {/* Language selector */}
          <select
            value={selectedLanguage}
            disabled={isRunning}
            onChange={(e) => handleLanguageChange(e.target.value)}
            className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 outline-none transition focus:border-indigo-500 disabled:opacity-50"
            title="识别语言"
          >
            {LANGUAGE_OPTIONS.map((opt) => {
              const hasForLang =
                findCachedTranscript(cachedTranscripts, selectedModelId, opt.value) !==
                null;
              return (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                  {hasForLang ? " · 已有字幕" : ""}
                </option>
              );
            })}
          </select>

          {/* GPU / CPU acceleration toggle */}
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setUseGpu(!useGpu)}
            title={
              useGpu
                ? "当前：GPU 优先加速（ONNX 引擎直连 DirectML 显卡，失败自动回退 CPU）"
                : "当前：强制使用 CPU 推理"
            }
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
              useGpu
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/20"
                : "border-zinc-700/80 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>{useGpu ? "GPU" : "CPU"}</span>
          </button>

          {/* Dynamic GPU Load Limit selector (adjustable live mid-transcription) */}
          {useGpu && (
            <div
              title="GPU 占空比负载上限（支持识别中途实时调整，通过分片间休眠降低平均 GPU 占用与发热）"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs transition ${
                gpuLoadLimitPercent < 100
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : "border-zinc-700/80 bg-zinc-900 text-zinc-300 hover:border-zinc-600"
              }`}
            >
              <Gauge
                className={`h-3.5 w-3.5 shrink-0 ${
                  gpuLoadLimitPercent < 100 ? "text-emerald-400" : "text-zinc-400"
                }`}
              />
              <select
                aria-label="GPU 负载上限"
                value={gpuLoadLimitPercent}
                onChange={(e) => void handleGpuLoadLimitChange(Number(e.target.value))}
                className="cursor-pointer bg-transparent pr-0.5 text-xs font-medium text-inherit outline-none"
              >
                {GPU_LOAD_PRESETS.map((preset) => (
                  <option
                    key={preset.value}
                    value={preset.value}
                    className="bg-zinc-900 text-zinc-100"
                  >
                    {preset.label}
                  </option>
                ))}
                {hasCustomGpuLimit && (
                  <option
                    value={gpuLoadLimitPercent}
                    className="bg-zinc-900 text-zinc-100"
                  >
                    {gpuLoadLimitPercent}% 自定义
                  </option>
                )}
              </select>
            </div>
          )}

          {/* Start / Pause / Resume / Cancel buttons */}
          {isRunning ? (
            <div className="flex items-center gap-1.5">
              {isPaused ? (
                <button
                  type="button"
                  onClick={() => void handleResumeTranscribe()}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  继续
                </button>
              ) : isPausing ? (
                <button
                  type="button"
                  disabled
                  className="inline-flex cursor-not-allowed items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-300 opacity-80"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  暂停中...
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePauseTranscribe()}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/25"
                >
                  <Pause className="h-3.5 w-3.5" />
                  暂停
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCancelTranscribe()}
                title="停止并取消当前识别任务"
                className="inline-flex items-center gap-1 rounded-lg bg-red-600/90 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-red-500"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                停止
              </button>
            </div>
          ) : selectedModel && !selectedModel.downloaded && !hasCachedTranscript ? (
            <button
              type="button"
              onClick={() => setShowModelModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-500"
            >
              <Sparkles className="h-3.5 w-3.5" />
              去下载模型
            </button>
          ) : hasCachedTranscript ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (selectedModel && !selectedModel.downloaded) {
                    setShowModelModal(true);
                    return;
                  }
                  setConfirmAction("regenerate");
                }}
                disabled={!media || isDecoding}
                title="使用当前模型与语言重新生成字幕"
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:border-amber-400/60 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重新生成
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction("delete")}
                disabled={!media || isDecoding}
                title="删除该字幕"
                aria-label="删除该字幕"
                className="rounded-lg border border-zinc-700/80 bg-zinc-900 p-1.5 text-zinc-400 transition hover:border-red-500/40 hover:bg-red-950/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleStartTranscribe(false)}
              disabled={!media || isDecoding || isLoadingCache}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              生成字幕
            </button>
          )}
        </div>

        {/* Selected model suitable-language & compute badge hint bar */}
        {selectedModel && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-zinc-300">
              <Languages className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              <span className="text-zinc-400">适合语言：</span>
              <span className="font-medium text-indigo-200">
                {selectedModel.supported_languages}
              </span>
            </span>
            <span className="inline-flex items-center gap-2 text-zinc-500">
              <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 text-[10px] text-emerald-300/90">
                {selectedModel.gpu_support}
              </span>
              <span>{selectedModel.recommended_for}</span>
            </span>
          </div>
        )}

        {/* Quick-switch pills bar for all cached transcripts of this video */}
        {media && cachedTranscripts.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1.5 text-[11px]">
            <span className="shrink-0 text-zinc-400">已生成字幕：</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {cachedTranscripts.map((meta) => {
                const isCurrent =
                  meta.model_id === selectedModelId &&
                  meta.language === selectedLanguage;
                const modelName = modelNameById.get(meta.model_id) ?? meta.model_id;
                return (
                  <button
                    key={`${meta.model_id}::${meta.language}`}
                    type="button"
                    disabled={isRunning}
                    onClick={() => handleSelectCachedPill(meta)}
                    title={
                      meta.created_at
                        ? `切换到 ${modelName} (${formatLanguageShortLabel(meta.language)}) · 生成于 ${formatTranscriptTime(meta.created_at)}`
                        : `切换到 ${modelName} (${formatLanguageShortLabel(meta.language)})`
                    }
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isCurrent
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-500/20"
                        : "border-zinc-700/80 bg-zinc-900 text-zinc-300 hover:border-zinc-600 hover:bg-zinc-800 hover:text-zinc-100"
                    }`}
                  >
                    {isCurrent && (
                      <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                    )}
                    <span>
                      {modelName} · {formatLanguageShortLabel(meta.language)} ·{" "}
                      {meta.segment_count}句
                    </span>
                    {meta.bookmarked_count > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-amber-300">
                        <Bookmark className="h-2.5 w-2.5 fill-current" />
                        <span>{meta.bookmarked_count}</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Inline confirmation banner for regenerate / delete */}
        {!isRunning && confirmAction === "regenerate" && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-xs text-amber-200">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span className="leading-relaxed">
                确认使用「{selectedModel?.name ?? selectedModelId} ·{" "}
                {formatLanguageShortLabel(selectedLanguage)}」重新生成字幕？将覆盖该组合当前缓存的{" "}
                {segments.length} 句字幕
                {bookmarkedCount > 0 ? `及 ${bookmarkedCount} 条收藏/笔记` : ""}
                （不影响其他模型或语言版本）。
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmAction(null);
                  void handleStartTranscribe(true);
                }}
                className="rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-amber-500"
              >
                确认重新生成
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
              >
                取消
              </button>
            </div>
          </div>
        )}

        {!isRunning && confirmAction === "delete" && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span className="leading-relaxed">
                确认删除「{selectedModel?.name ?? selectedModelId} ·{" "}
                {formatLanguageShortLabel(selectedLanguage)}」的本地字幕缓存？此操作不影响其他模型/语言的字幕及
                16kHz 音频缓存。
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleDeleteCachedTranscript()}
                className="rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-red-500"
              >
                确认删除
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
              >
                取消
              </button>
            </div>
          </div>
        )}

        {/* Status / Progress / Error banner */}
        {isRunning && (
          <div className="mt-2.5">
            <div
              className={`mb-1 flex items-center justify-between gap-2 text-xs ${
                isPaused || isPausing ? "text-amber-300" : "text-indigo-300"
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {isPaused ? (
                  <Pause className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                )}
                <span className="truncate">
                  {asrMessage || (isPaused ? "识别已暂停" : isPausing ? "正在暂停..." : "正在识别...")}
                </span>
                {isPaused && (
                  <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200/90 ring-1 ring-amber-500/30">
                    已暂停，GPU 算力已释放
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {!isPaused && !isPausing && useGpu && gpuLoadLimitPercent < 100 && (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                    限流 {gpuLoadLimitPercent}%
                  </span>
                )}
                <span className="font-mono">{Math.round(asrProgress * 100)}%</span>
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  isPaused || isPausing ? "bg-amber-500" : "bg-indigo-500"
                }`}
                style={{ width: `${Math.max(4, Math.round(asrProgress * 100))}%` }}
              />
            </div>
          </div>
        )}

        {!isRunning && asrError && (
          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-950/40 px-3 py-2 text-xs text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="leading-relaxed">{asrError}</div>
              {decodedAudio && (
                <div className="text-[11px] font-medium text-emerald-300">
                  ✓ 音频解码缓存已保存，切换模型或重试将直接跳过解码。
                </div>
              )}
            </div>
          </div>
        )}

        {!isRunning &&
          !asrError &&
          (hasCachedTranscript || (asrStage === "done" && segments.length > 0)) && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
              <span className="truncate">
                {fromCache
                  ? `✓ 已加载「${selectedModel?.name ?? selectedModelId} · ${formatLanguageShortLabel(selectedLanguage)}」本地字幕 · 共 ${segments.length} 句${
                      currentCachedMeta?.created_at
                        ? ` · 生成于 ${formatTranscriptTime(currentCachedMeta.created_at)}`
                        : ""
                    }`
                  : `✓ 识别完成 · 共 ${segments.length} 句${
                      lastElapsedSec !== null
                        ? ` · 耗时 ${lastElapsedSec.toFixed(1)}s`
                        : ""
                    }`}
              </span>
            </div>
          )}
      </div>

      {/* Search, filter & export bar */}
      <div className="flex items-center gap-2 border-b border-zinc-800/70 bg-zinc-950 px-3 py-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索字幕或笔记..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900/80 py-1 pr-7 pl-8 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-indigo-500"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          onClick={() => setBookmarkedOnly(!bookmarkedOnly)}
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
            bookmarkedOnly
              ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
              : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
          }`}
          title="仅查看收藏句"
        >
          <Bookmark className="h-3.5 w-3.5" />
          <span>{bookmarkedCount}</span>
        </button>

        {/* Export dropdown */}
        <div className="relative">
          <button
            onClick={() => setExportMenuOpen((v) => !v)}
            disabled={segments.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            导出
          </button>
          {exportMenuOpen && (
            <div className="absolute right-0 z-30 mt-1 w-36 rounded-xl border border-zinc-800 bg-zinc-900 p-1 shadow-xl">
              {(
                [
                  ["srt", "导出 SRT 字幕"],
                  ["vtt", "导出 VTT 字幕"],
                  ["txt", "导出纯文本 TXT"],
                  ["md", "导出学习笔记 MD"],
                ] as [ExportFormat, string][]
              ).map(([fmt, label]) => (
                <button
                  key={fmt}
                  onClick={() => void handleExport(fmt)}
                  className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Transcript virtual list */}
      <div className="relative flex-1 overflow-hidden">
        {filteredSegments.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center">
            {isLoadingCache && segments.length === 0 ? (
              <div className="inline-flex items-center gap-2 text-sm font-medium text-zinc-300">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                <span>正在加载缓存字幕...</span>
              </div>
            ) : !media ? (
              <div className="text-sm font-medium text-zinc-300">
                请先在左侧打开一个本地视频
              </div>
            ) : isPaused ? (
              <div className="text-sm font-medium text-zinc-300">
                识别已暂停，点击上方「继续」可从当前进度无缝恢复
              </div>
            ) : isRunning ? (
              <div className="text-sm font-medium text-zinc-300">
                正在解码并识别语音，识别结果将逐句实时显示...
              </div>
            ) : segments.length > 0 ? (
              <div className="text-sm font-medium text-zinc-300">
                没有匹配的字幕结果
              </div>
            ) : (
              <>
                <div className="text-sm font-medium text-zinc-200">
                  「{selectedModel?.name ?? selectedModelId} ·{" "}
                  {formatLanguageShortLabel(selectedLanguage)}」尚未为当前视频生成字幕
                </div>
                {cachedTranscripts.length > 0 ? (
                  <p className="mt-2 max-w-sm text-xs leading-relaxed text-zinc-400">
                    当前视频已有 {cachedTranscripts.length}{" "}
                    份其他模型/语言字幕，可点击上方胶囊直接切换查看，或为当前组合生成新字幕。
                  </p>
                ) : (
                  <p className="mt-2 max-w-xs text-xs leading-relaxed text-zinc-500">
                    支持{" "}
                    <span className="text-zinc-300">
                      SenseVoice-Small (极速 / 中英日韩粤)
                    </span>{" "}
                    与{" "}
                    <span className="text-zinc-300">
                      whisper-rs large-v3-turbo (高精度 / 词级定位)
                    </span>
                    ，识别结果按「模型 + 语言」独立缓存到本地 SQLite。
                  </p>
                )}
                <div className="mt-4">
                  {selectedModel && !selectedModel.downloaded ? (
                    <button
                      type="button"
                      onClick={() => setShowModelModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-500"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      去下载模型
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isDecoding}
                      onClick={() => void handleStartTranscribe(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      立即生成字幕
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <div
            ref={scrollParentRef}
            onScroll={() => {
              if (!programmaticScrollRef.current && autoScroll) {
                setAutoScroll(false);
              }
            }}
            className="h-full overflow-y-auto px-3 py-2"
          >
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const seg = filteredSegments[virtualRow.index];
                const isActive = seg.segment_index === activeSegIdx;
                const isLooped = seg.segment_index === loopSentenceIndex;
                const isEditing = editingIndex === seg.segment_index;
                const isNoteOpen = noteOpenIndex === seg.segment_index;
                const emo = emotionEmoji(seg.emotion);
                const evt = eventBadge(seg.event);

                return (
                  <div
                    key={seg.segment_index}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className="pb-2"
                  >
                    <div
                      className={`group rounded-xl border p-3 transition ${
                        isActive
                          ? "border-indigo-500/60 bg-indigo-500/12 shadow-sm shadow-indigo-500/10"
                          : isLooped
                            ? "border-amber-500/40 bg-amber-500/8"
                            : "border-zinc-800/70 bg-zinc-900/45 hover:border-zinc-700 hover:bg-zinc-900/80"
                      }`}
                    >
                      {/* Header row: timestamp + badges + actions */}
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            onClick={() => requestSeek(seg.start)}
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition ${
                              isActive
                                ? "bg-indigo-500 text-white"
                                : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                            }`}
                          >
                            {formatTime(seg.start)}
                          </button>

                          {seg.language && (
                            <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                              {seg.language}
                            </span>
                          )}
                          {emo && (
                            <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] text-violet-300">
                              {emo}
                            </span>
                          )}
                          {evt && (
                            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
                              {evt}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 opacity-60 transition group-hover:opacity-100">
                          <button
                            onClick={() => requestSeek(seg.start)}
                            title="跳转到此句播放"
                            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (isLooped) {
                                setLoopSentenceIndex(null);
                              } else {
                                setLoopSentenceIndex(seg.segment_index);
                                requestSeek(seg.start);
                              }
                            }}
                            title={isLooped ? "取消单句循环" : "单句循环此句"}
                            className={`rounded p-1 transition ${
                              isLooped
                                ? "bg-indigo-500/25 text-indigo-300"
                                : "text-zinc-400 hover:bg-zinc-800 hover:text-white"
                            }`}
                          >
                            <Repeat className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              void persistSegmentUpdate(seg, { bookmarked: !seg.bookmarked })
                            }
                            title={seg.bookmarked ? "取消收藏" : "收藏难句"}
                            className={`rounded p-1 transition ${
                              seg.bookmarked
                                ? "text-amber-400"
                                : "text-zinc-400 hover:bg-zinc-800 hover:text-amber-300"
                            }`}
                          >
                            <Bookmark
                              className={`h-3.5 w-3.5 ${seg.bookmarked ? "fill-current" : ""}`}
                            />
                          </button>
                          <button
                            onClick={() => {
                              setEditingIndex(seg.segment_index);
                              setEditText(seg.text);
                            }}
                            title="编辑校对文本"
                            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (isNoteOpen) {
                                setNoteOpenIndex(null);
                              } else {
                                setNoteOpenIndex(seg.segment_index);
                                setNoteDraft(seg.note);
                              }
                            }}
                            title="添加/查看笔记"
                            className={`rounded p-1 transition ${
                              seg.note
                                ? "text-emerald-400"
                                : "text-zinc-400 hover:bg-zinc-800 hover:text-white"
                            }`}
                          >
                            <StickyNote className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              void navigator.clipboard.writeText(seg.text);
                              setCopiedIndex(seg.segment_index);
                              window.setTimeout(() => setCopiedIndex(null), 1200);
                            }}
                            title="复制文本"
                            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                          >
                            {copiedIndex === seg.segment_index ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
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
                            onChange={(e) => setEditText(e.target.value)}
                            rows={2}
                            autoFocus
                            className="w-full rounded-lg border border-indigo-500/60 bg-zinc-950 p-2 text-sm text-zinc-100 outline-none"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => setEditingIndex(null)}
                              className="rounded-md px-2.5 py-1 text-xs text-zinc-400 hover:bg-zinc-800"
                            >
                              取消
                            </button>
                            <button
                              onClick={() => {
                                void persistSegmentUpdate(seg, { text: editText.trim() });
                                setEditingIndex(null);
                              }}
                              className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                            >
                              保存
                            </button>
                          </div>
                        </div>
                      ) : seg.words.length > 0 &&
                        !seg.words.some((w) => w.word.includes("\uFFFD")) ? (
                        <div
                          className="text-sm leading-relaxed text-zinc-100"
                          onDoubleClick={() => {
                            setEditingIndex(seg.segment_index);
                            setEditText(seg.text);
                          }}
                        >
                          {seg.words.map((w, wi) => {
                            const isWordActive =
                              isActive && currentTime >= w.start && currentTime <= w.end + 0.08;
                            const isCjk = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(
                              w.word
                            );
                            return (
                              <span
                                key={wi}
                                onClick={() => requestSeek(w.start)}
                                className={`${
                                  isCjk ? "mr-0 px-[1px]" : "mr-1 px-0.5"
                                } inline-block cursor-pointer rounded transition ${
                                  isWordActive
                                    ? "bg-indigo-500/40 text-white"
                                    : "hover:bg-zinc-700/70"
                                }`}
                                title={`跳转到 ${formatTime(w.start)}`}
                              >
                                {w.word}
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <p
                          onClick={() => requestSeek(seg.start)}
                          onDoubleClick={() => {
                            setEditingIndex(seg.segment_index);
                            setEditText(seg.text);
                          }}
                          className="cursor-pointer text-sm leading-relaxed text-zinc-100"
                        >
                          {seg.text}
                        </p>
                      )}

                      {/* Existing note display or editor */}
                      {isNoteOpen ? (
                        <div className="mt-2 space-y-1.5 border-t border-zinc-800 pt-2">
                          <input
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="记录生词、连读、语法点..."
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                void persistSegmentUpdate(seg, { note: noteDraft.trim() });
                                setNoteOpenIndex(null);
                              }
                            }}
                            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-emerald-500"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => setNoteOpenIndex(null)}
                              className="rounded px-2 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800"
                            >
                              关闭
                            </button>
                            <button
                              onClick={() => {
                                void persistSegmentUpdate(seg, { note: noteDraft.trim() });
                                setNoteOpenIndex(null);
                              }}
                              className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] text-white hover:bg-emerald-500"
                            >
                              保存笔记
                            </button>
                          </div>
                        </div>
                      ) : (
                        seg.note && (
                          <div
                            onClick={() => {
                              setNoteOpenIndex(seg.segment_index);
                              setNoteDraft(seg.note);
                            }}
                            className="mt-2 cursor-pointer rounded-lg bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300/90"
                          >
                            笔记：{seg.note}
                          </div>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Floating "back to active sentence" button */}
        {!autoScroll && activeFilteredRow >= 0 && (
          <button
            onClick={() => {
              setAutoScroll(true);
              rowVirtualizer.scrollToIndex(activeFilteredRow, {
                align: "center",
                behavior: "smooth",
              });
            }}
            className="absolute right-5 bottom-4 inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500"
          >
            <Crosshair className="h-3.5 w-3.5" />
            回到当前句
          </button>
        )}
      </div>
    </div>
  );
};
