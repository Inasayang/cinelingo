import React, { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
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
import {
  getEmotionLabel,
  getEventLabel,
  getGpuLoadPresets,
  getLanguageOptions,
  getLocalizedModelMeta,
  getShortLanguageLabel,
  localizeBackendStatus,
  useI18n,
} from "../../i18n";
import { api, pickExportSavePath } from "../../services/tauri";
import { useAppStore } from "../../stores/appStore";
import type {
  CachedTranscriptMeta,
  ExportFormat,
  TranscriptSegment,
} from "../../types";
import {
  findActiveSegmentIndex,
  formatBytes,
  formatTime,
} from "../../utils/time";
import {
  findCachedTranscript,
  formatTranscriptTime,
  getModelCachedLanguages,
  resolveLanguageOnModelChange,
} from "../../utils/transcript";

export const TranscriptPanel: React.FC = () => {
  const { locale, t } = useI18n();
  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledRowRef = useRef<number>(-1);
  const rafScrollRef = useRef<number | null>(null);

  const media = useAppStore((s) => s.media);
  const currentTime = useAppStore((s) => s.currentTime);
  const seekTarget = useAppStore((s) => s.seekTarget);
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
  const decodeStage = useAppStore((s) => s.decodeStage);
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
  const setRecentVideos = useAppStore((s) => s.setRecentVideos);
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
  const [asrPanelCollapsed, setAsrPanelCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("cinelingo_asr_panel_collapsed") === "true";
    } catch {
      return false;
    }
  });

  const toggleAsrPanelCollapsed = () => {
    setAsrPanelCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("cinelingo_asr_panel_collapsed", String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const [confirmAction, setConfirmAction] = useState<
    | { type: "regenerate" }
    | { type: "delete"; modelId: string; language: string }
    | null
  >(null);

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

  const languageOptions = useMemo(() => getLanguageOptions(locale), [locale]);
  const gpuLoadPresets = useMemo(() => getGpuLoadPresets(locale), [locale]);

  const asrModelsByCategory = useMemo(() => {
    const groups: { key: "small" | "medium" | "large"; label: string; items: typeof asrModels }[] = [
      { key: "small", label: t("transcript.catSmallGroup"), items: [] },
      { key: "medium", label: t("transcript.catMediumGroup"), items: [] },
      { key: "large", label: t("transcript.catLargeGroup"), items: [] },
    ];
    for (const m of asrModels) {
      const target = groups.find((g) => g.key === m.category);
      if (target) target.items.push(m);
    }
    return groups.filter((g) => g.items.length > 0);
  }, [asrModels, t]);

  const selectedModel = useMemo(
    () => asrModels.find((m) => m.id === selectedModelId) ?? asrModels[0] ?? null,
    [asrModels, selectedModelId]
  );

  const selectedModelMeta = useMemo(
    () => (selectedModel ? getLocalizedModelMeta(selectedModel, locale) : null),
    [selectedModel, locale]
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

  // Nearest row at or before currentTime (keeps list aligned even during silent gaps between lines)
  const nearestFilteredRow = useMemo(() => {
    if (activeFilteredRow >= 0) return activeFilteredRow;
    if (filteredSegments.length === 0) return -1;
    let lo = 0;
    let hi = filteredSegments.length - 1;
    let candidate = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (filteredSegments[mid].start <= currentTime + 0.05) {
        candidate = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return candidate;
  }, [activeFilteredRow, filteredSegments, currentTime]);

  const rowVirtualizer = useVirtualizer({
    count: filteredSegments.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => 92,
    overscan: 8,
  });

  const scrollToRowCentered = (rowIndex: number, forceInstant = false) => {
    if (rowIndex < 0 || rowIndex >= filteredSegments.length) return;
    if (rafScrollRef.current !== null) {
      window.cancelAnimationFrame(rafScrollRef.current);
      rafScrollRef.current = null;
    }

    const prevRow = lastScrolledRowRef.current;
    const isFarJump = forceInstant || prevRow < 0 || Math.abs(rowIndex - prevRow) > 6;
    lastScrolledRowRef.current = rowIndex;

    rowVirtualizer.scrollToIndex(rowIndex, {
      align: "center",
      behavior: isFarJump ? "auto" : "smooth",
    });

    // For long jumps with dynamically measured virtual rows, run a follow-up alignment
    // pass after TanStack Virtual measures the newly mounted items.
    if (isFarJump) {
      rafScrollRef.current = window.requestAnimationFrame(() => {
        rafScrollRef.current = null;
        rowVirtualizer.scrollToIndex(rowIndex, {
          align: "center",
          behavior: "auto",
        });
      });
    }
  };

  useEffect(() => {
    return () => {
      if (rafScrollRef.current !== null) {
        window.cancelAnimationFrame(rafScrollRef.current);
      }
    };
  }, []);

  const isRunning = activeTaskId !== null;
  const isPaused = isRunning && asrStage === "paused";
  const isPausing = isRunning && asrStage === "pausing";
  const isDecoding = decodeTaskId !== null;
  const hasCustomGpuLimit = !gpuLoadPresets.some(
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

  // Auto-scroll to active segment as playback advances or transcript switches
  useEffect(() => {
    if (!autoScroll || nearestFilteredRow < 0) return;
    scrollToRowCentered(nearestFilteredRow);
  }, [nearestFilteredRow, autoScroll, filteredSegments.length]);

  // Re-align immediately on explicit user seeks (even if nearestFilteredRow didn't change)
  useEffect(() => {
    if (!seekTarget || !autoScroll || nearestFilteredRow < 0) return;
    scrollToRowCentered(nearestFilteredRow, true);
  }, [seekTarget?.seq]);

  // Reset transient panel UI state when switching videos
  useEffect(() => {
    setEditingIndex(null);
    setNoteOpenIndex(null);
    setConfirmAction(null);
    setExportMenuOpen(false);
    lastScrolledRowRef.current = -1;
    setAutoScroll(true);
  }, [media?.file_hash, setAutoScroll]);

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

  const handleDeleteCachedTranscript = async (
    targetModelId: string,
    targetLanguage: string
  ) => {
    if (!media || isRunning) return;
    try {
      await api.deleteCachedTranscript(
        media.file_hash,
        targetModelId,
        targetLanguage
      );
      const nextList = await api.listVideoTranscripts(media.file_hash);
      setCachedTranscripts(nextList);
      void api.getRecentVideos().then(setRecentVideos).catch(() => {});
      if (targetModelId === selectedModelId && targetLanguage === selectedLanguage) {
        clearTranscriptForUncached();
        setEditingIndex(null);
        setNoteOpenIndex(null);
      }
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
    const exportFormatLabelKey: Record<
      ExportFormat,
      "dialog.exportSrt" | "dialog.exportVtt" | "dialog.exportTxt" | "dialog.exportMd"
    > = {
      srt: "dialog.exportSrt",
      vtt: "dialog.exportVtt",
      txt: "dialog.exportTxt",
      md: "dialog.exportMd",
    };
    const exportLabel = t(exportFormatLabelKey[format]);
    const savePath = await pickExportSavePath(media.file_name, format, {
      title: t("dialog.exportTitle", { format: exportLabel }),
      filterName: exportLabel,
    });
    if (!savePath) return;
    await api.exportTranscript(savePath, format, media.file_name, segments);
  };

  return (
    <div className="flex h-full flex-col bg-zinc-50 dark:bg-zinc-950">
      {/* 2-Step Decoupled Audio Decode & ASR Bar (Collapsible) */}
      {asrPanelCollapsed ? (
        <button
          type="button"
          onClick={toggleAsrPanelCollapsed}
          title={t("transcript.expandPanel")}
          className="group flex w-full items-center justify-between gap-2 border-b border-zinc-200 bg-white/90 px-3 py-2 text-left text-xs transition hover:bg-zinc-100/80 dark:border-zinc-800/80 dark:bg-zinc-900/70 dark:hover:bg-zinc-800/70"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              <Sparkles className="h-3 w-3 text-indigo-500 dark:text-indigo-400" />
              <span className="max-w-[180px] truncate">
                {selectedModel?.name ?? selectedModelId}
              </span>
            </span>
            <span className="shrink-0 text-[11px] text-zinc-500 dark:text-zinc-400">
              {getShortLanguageLabel(selectedLanguage, locale)}
            </span>

            {isRunning ? (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium ${
                  isPaused || isPausing
                    ? "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                    : "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                }`}
              >
                {isPaused ? (
                  <Pause className="h-3 w-3" />
                ) : (
                  <Loader2 className="h-3 w-3 animate-spin" />
                )}
                <span>{Math.round(asrProgress * 100)}%</span>
              </span>
            ) : isDecoding ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>{Math.round(decodeProgress * 100)}%</span>
              </span>
            ) : asrError || decodeError ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500 dark:text-red-400" />
            ) : segments.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                <Check className="h-3 w-3" />
                <span>
                  {t("transcript.panelCollapsedCount", { count: segments.length })}
                </span>
              </span>
            ) : null}
          </div>

          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-zinc-500 transition group-hover:text-zinc-900 dark:text-zinc-400 dark:group-hover:text-zinc-100">
            <span>{t("transcript.expandPanel")}</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
        </button>
      ) : (
        <div className="border-b border-zinc-200 bg-white/90 px-3 pt-3 pb-1.5 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        {/* Step 1 Strip: Decoupled 16kHz Audio Decode Cache */}
        <div className="mb-2.5 rounded-lg border border-zinc-200 bg-zinc-50/80 px-2.5 py-2 dark:border-zinc-800/90 dark:bg-zinc-950/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span
                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tracking-tight ${
                  isDecoding
                    ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-500/30 dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-500/40"
                    : decodedAudio
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30"
                      : "bg-zinc-200/80 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                }`}
              >
                {t("transcript.step1Badge")}
              </span>

              {isDecoding ? (
                <span className="flex min-w-0 flex-1 items-center justify-between gap-2 text-xs text-indigo-700 dark:text-indigo-300">
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    <span className="truncate">
                      {localizeBackendStatus(decodeMessage, decodeStage, locale) ||
                        t("transcript.decodingDefault")}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px]">
                    {Math.round(decodeProgress * 100)}%
                  </span>
                </span>
              ) : decodedAudio ? (
                <span
                  className="inline-flex min-w-0 items-center gap-1 truncate rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                  title={decodedAudio.wav_path}
                >
                  <Check className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {t("transcript.cachedAudio", {
                      duration: formatTime(decodedAudio.duration_sec),
                      size: formatBytes(decodedAudio.file_size_bytes),
                    })}
                  </span>
                </span>
              ) : (
                <span className="truncate text-[11px] text-zinc-500">
                  {t("transcript.notDecodedHint")}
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
                  {t("transcript.stopDecode")}
                </button>
              ) : decodedAudio ? (
                <>
                  <button
                    type="button"
                    disabled={!media || isRunning}
                    onClick={() => void handleDecodeAudio(true)}
                    title={t("transcript.redecodeTitle")}
                    className="rounded-md border border-zinc-200 bg-white p-1 text-zinc-500 transition hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!media || isRunning}
                    onClick={() => void handleDeleteDecodedCache()}
                    title={t("transcript.deleteAudioCacheTitle")}
                    className="rounded-md border border-zinc-200 bg-white p-1 text-zinc-500 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-red-500/40 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={!media || isRunning}
                  onClick={() => void handleDecodeAudio(false)}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25"
                >
                  <FileAudio className="h-3.5 w-3.5" />
                  {t("transcript.decodeAudio")}
                </button>
              )}
            </div>
          </div>

          {isDecoding && (
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all duration-200"
                style={{
                  width: `${Math.max(4, Math.round(decodeProgress * 100))}%`,
                }}
              />
            </div>
          )}

          {!isDecoding && decodeError && (
            <div className="mt-2 flex items-start gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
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
                ? "bg-amber-50 text-amber-700 ring-1 ring-amber-500/30 dark:bg-amber-500/20 dark:text-amber-300 dark:ring-amber-500/40"
                : isRunning
                  ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-500/30 dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-500/40"
                  : "bg-zinc-200/80 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
            }`}
          >
            {t("transcript.step2Badge")}
          </span>

          {/* Model selection: categorized by Small / Medium / Large */}
          <select
            value={selectedModelId}
            disabled={isRunning}
            onChange={(e) => handleModelChange(e.target.value)}
            className="min-w-[200px] flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-900 outline-none transition focus:border-indigo-500 disabled:opacity-50 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-100"
            title={t("transcript.modelSelectTitle")}
          >
            {asrModelsByCategory.map((group) => (
              <optgroup
                key={group.key}
                label={group.label}
                className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {group.items.map((m) => {
                  const cachedLangs = getModelCachedLanguages(cachedTranscripts, m.id);
                  const localizedMeta = getLocalizedModelMeta(m, locale);
                  const prefix =
                    cachedLangs.length > 1
                      ? t("transcript.modelOptionCachedMany", {
                          count: cachedLangs.length,
                        })
                      : cachedLangs.length === 1
                        ? t("transcript.modelOptionCachedOne")
                        : m.downloaded
                          ? "✓ "
                          : "↓ ";
                  return (
                    <option
                      key={m.id}
                      value={m.id}
                      className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
                    >
                      {prefix}
                      {m.name} ({m.size_label} · {localizedMeta.short_lang_hint})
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
            className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-800 outline-none transition focus:border-indigo-500 disabled:opacity-50 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-200"
            title={t("transcript.langSelectTitle")}
          >
            {languageOptions.map((opt) => {
              const hasForLang =
                findCachedTranscript(cachedTranscripts, selectedModelId, opt.value) !==
                null;
              return (
                <option
                  key={opt.value}
                  value={opt.value}
                  className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  {opt.label}
                  {hasForLang ? t("transcript.langOptionCachedSuffix") : ""}
                </option>
              );
            })}
          </select>

          {/* GPU / CPU acceleration toggle */}
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setUseGpu(!useGpu)}
            title={useGpu ? t("transcript.gpuTitle") : t("transcript.cpuTitle")}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
              useGpu
                ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                : "border-zinc-300 bg-white text-zinc-600 hover:text-zinc-900 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>{useGpu ? "GPU" : "CPU"}</span>
          </button>

          {/* Dynamic GPU Load Limit selector (adjustable live mid-transcription) */}
          {useGpu && (
            <div
              title={t("transcript.gpuLimitTitle")}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs transition ${
                gpuLoadLimitPercent < 100
                  ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200"
                  : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-600"
              }`}
            >
              <Gauge
                className={`h-3.5 w-3.5 shrink-0 ${
                  gpuLoadLimitPercent < 100
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              />
              <select
                aria-label={t("transcript.gpuLimitAria")}
                value={gpuLoadLimitPercent}
                onChange={(e) => void handleGpuLoadLimitChange(Number(e.target.value))}
                className="cursor-pointer bg-transparent pr-0.5 text-xs font-medium text-inherit outline-none"
              >
                {gpuLoadPresets.map((preset) => (
                  <option
                    key={preset.value}
                    value={preset.value}
                    className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {preset.label}
                  </option>
                ))}
                {hasCustomGpuLimit && (
                  <option
                    value={gpuLoadLimitPercent}
                    className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {t("transcript.gpuLimitCustom", { percent: gpuLoadLimitPercent })}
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
                  {t("transcript.resume")}
                </button>
              ) : isPausing ? (
                <button
                  type="button"
                  disabled
                  className="inline-flex cursor-not-allowed items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-700 opacity-80 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t("transcript.pausing")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePauseTranscribe()}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-700 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25"
                >
                  <Pause className="h-3.5 w-3.5" />
                  {t("transcript.pause")}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCancelTranscribe()}
                title={t("transcript.stopTitle")}
                className="inline-flex items-center gap-1 rounded-lg bg-red-600/90 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-red-500"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                {t("transcript.stop")}
              </button>
            </div>
          ) : selectedModel && !selectedModel.downloaded && !hasCachedTranscript ? (
            <button
              type="button"
              onClick={() => setShowModelModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-500"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t("transcript.goDownloadModel")}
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
                  setConfirmAction({ type: "regenerate" });
                }}
                disabled={!media || isDecoding}
                title={t("transcript.regenerateTitle")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700 transition hover:border-amber-400 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:border-amber-400/60 dark:hover:bg-amber-500/20"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t("transcript.regenerate")}
              </button>
              <button
                type="button"
                onClick={() =>
                  setConfirmAction({
                    type: "delete",
                    modelId: selectedModelId,
                    language: selectedLanguage,
                  })
                }
                disabled={!media || isDecoding}
                title={t("transcript.deleteTranscriptTitle")}
                aria-label={t("transcript.deleteTranscriptTitle")}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-red-500/40 dark:hover:bg-red-950/40 dark:hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t("transcript.deleteBtn")}</span>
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
              {t("transcript.generateTranscript")}
            </button>
          )}
        </div>

        {/* Selected model suitable-language & compute badge hint bar */}
        {selectedModel && selectedModelMeta && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50/80 px-2.5 py-1.5 text-[11px] dark:border-zinc-800/80 dark:bg-zinc-950/60">
            <span className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300">
              <Languages className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="text-zinc-500 dark:text-zinc-400">
                {t("transcript.suitableLanguages")}
              </span>
              <span className="font-medium text-indigo-700 dark:text-indigo-200">
                {selectedModelMeta.supported_languages}
              </span>
            </span>
            <span className="inline-flex items-center gap-2 text-zinc-500">
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:bg-zinc-800/90 dark:text-emerald-300/90">
                {selectedModelMeta.gpu_support}
              </span>
              <span>{selectedModelMeta.recommended_for}</span>
            </span>
          </div>
        )}

        {/* Quick-switch pills bar for all cached transcripts of this video */}
        {media && cachedTranscripts.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50/80 px-2.5 py-1.5 text-[11px] dark:border-zinc-800/80 dark:bg-zinc-950/60">
            <span className="shrink-0 text-zinc-500 dark:text-zinc-400">
              {t("transcript.cachedPillsLabel")}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {cachedTranscripts.map((meta) => {
                const isCurrent =
                  meta.model_id === selectedModelId &&
                  meta.language === selectedLanguage;
                const modelName = modelNameById.get(meta.model_id) ?? meta.model_id;
                const langShort = getShortLanguageLabel(meta.language, locale);
                return (
                  <div
                    key={`${meta.model_id}::${meta.language}`}
                    className={`inline-flex items-center rounded-full border text-[11px] font-medium transition ${
                      isCurrent
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-500/20 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-200 dark:ring-emerald-500/20"
                        : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => handleSelectCachedPill(meta)}
                      title={
                        meta.created_at
                          ? t("transcript.switchCachedPillTitleWithTime", {
                              model: modelName,
                              lang: langShort,
                              time: formatTranscriptTime(meta.created_at),
                            })
                          : t("transcript.switchCachedPillTitle", {
                              model: modelName,
                              lang: langShort,
                            })
                      }
                      className="inline-flex items-center gap-1 py-0.5 pr-1 pl-2.5 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isCurrent && (
                        <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      )}
                      <span>
                        {modelName} · {langShort} ·{" "}
                        {t("transcript.cachedCountSuffix", {
                          count: meta.segment_count,
                        })}
                      </span>
                      {meta.bookmarked_count > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-300">
                          <Bookmark className="h-2.5 w-2.5 fill-current" />
                          <span>{meta.bookmarked_count}</span>
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isRunning || isDecoding}
                      onClick={() =>
                        setConfirmAction({
                          type: "delete",
                          modelId: meta.model_id,
                          language: meta.language,
                        })
                      }
                      title={t("transcript.deleteTranscriptTitle")}
                      aria-label={t("transcript.deleteTranscriptTitle")}
                      className="mr-1 rounded-full p-0.5 text-zinc-400 transition hover:bg-red-100 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-500 dark:hover:bg-red-950/60 dark:hover:text-red-300"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Inline confirmation banner for regenerate / delete */}
        {!isRunning && confirmAction?.type === "regenerate" && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/35 dark:text-amber-200">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="leading-relaxed">
                {bookmarkedCount > 0
                  ? t("transcript.confirmRegenerateWithBookmarks", {
                      model: selectedModel?.name ?? selectedModelId,
                      lang: getShortLanguageLabel(selectedLanguage, locale),
                      count: segments.length,
                      bookmarks: bookmarkedCount,
                    })
                  : t("transcript.confirmRegenerate", {
                      model: selectedModel?.name ?? selectedModelId,
                      lang: getShortLanguageLabel(selectedLanguage, locale),
                      count: segments.length,
                    })}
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
                {t("transcript.confirmRegenerateBtn")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-[11px] text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
              >
                {t("transcript.cancelBtn")}
              </button>
            </div>
          </div>
        )}

        {!isRunning && confirmAction?.type === "delete" && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-200">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <span className="leading-relaxed">
                {t("transcript.confirmDelete", {
                  model:
                    modelNameById.get(confirmAction.modelId) ??
                    confirmAction.modelId,
                  lang: getShortLanguageLabel(confirmAction.language, locale),
                })}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void handleDeleteCachedTranscript(
                    confirmAction.modelId,
                    confirmAction.language
                  )
                }
                className="rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-red-500"
              >
                {t("transcript.confirmDeleteBtn")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-[11px] text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
              >
                {t("transcript.cancelBtn")}
              </button>
            </div>
          </div>
        )}

        {/* Status / Progress / Error banner */}
        {isRunning && (
          <div className="mt-2.5">
            <div
              className={`mb-1 flex items-center justify-between gap-2 text-xs ${
                isPaused || isPausing
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-indigo-700 dark:text-indigo-300"
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {isPaused ? (
                  <Pause className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                )}
                <span className="truncate">
                  {localizeBackendStatus(asrMessage, asrStage, locale) ||
                    (isPaused
                      ? t("transcript.statusPausedFallback")
                      : isPausing
                        ? t("transcript.statusPausingFallback")
                        : t("transcript.statusRunningFallback"))}
                </span>
                {isPaused && (
                  <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200/90 dark:ring-amber-500/30">
                    {t("transcript.pausedGpuReleased")}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {!isPaused && !isPausing && useGpu && gpuLoadLimitPercent < 100 && (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 ring-1 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30">
                    {t("transcript.throttleBadge", { percent: gpuLoadLimitPercent })}
                  </span>
                )}
                <span className="font-mono">{Math.round(asrProgress * 100)}%</span>
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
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
          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="leading-relaxed">{asrError}</div>
              {decodedAudio && (
                <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  {t("transcript.audioCachePreservedHint")}
                </div>
              )}
            </div>
          </div>
        )}

        {!isRunning &&
          !asrError &&
          (hasCachedTranscript || (asrStage === "done" && segments.length > 0)) && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200">
              <span className="truncate">
                {fromCache
                  ? `${t("transcript.cachedLoaded", {
                      model: selectedModel?.name ?? selectedModelId,
                      lang: getShortLanguageLabel(selectedLanguage, locale),
                      count: segments.length,
                    })}${
                      currentCachedMeta?.created_at
                        ? t("transcript.cachedGeneratedAt", {
                            time: formatTranscriptTime(currentCachedMeta.created_at),
                          })
                        : ""
                    }`
                  : `${t("transcript.transcribeDone", {
                      count: segments.length,
                    })}${
                      lastElapsedSec !== null
                        ? t("transcript.elapsedSec", {
                            sec: lastElapsedSec.toFixed(1),
                          })
                        : ""
                    }`}
              </span>
            </div>
          )}

        {/* Collapse handle */}
        <div className="mt-1.5 flex justify-center">
          <button
            type="button"
            onClick={toggleAsrPanelCollapsed}
            title={t("transcript.collapsePanel")}
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 text-[11px] text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <ChevronUp className="h-3.5 w-3.5" />
            <span>{t("transcript.collapsePanel")}</span>
          </button>
        </div>
      </div>
      )}

      {/* Search, filter & export bar */}
      <div className="flex items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800/70 dark:bg-zinc-950">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("transcript.searchPlaceholder")}
            className="w-full rounded-lg border border-zinc-300 bg-white py-1 pr-7 pl-8 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-200 dark:placeholder-zinc-500"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          onClick={() => setBookmarkedOnly(!bookmarkedOnly)}
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
            bookmarkedOnly
              ? "bg-amber-100 text-amber-800 ring-1 ring-amber-400/60 dark:bg-amber-500/20 dark:text-amber-300 dark:ring-amber-500/40"
              : "border border-zinc-300 bg-white text-zinc-600 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
          }`}
          title={t("transcript.bookmarkedOnlyTitle")}
        >
          <Bookmark className="h-3.5 w-3.5" />
          <span>{bookmarkedCount}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const next = !autoScroll;
            setAutoScroll(next);
            if (next && nearestFilteredRow >= 0) {
              scrollToRowCentered(nearestFilteredRow, true);
            }
          }}
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
            autoScroll
              ? "bg-indigo-100 text-indigo-800 ring-1 ring-indigo-400/60 dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-500/40"
              : "border border-zinc-300 bg-white text-zinc-600 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
          }`}
          title={
            autoScroll
              ? t("transcript.autoScrollOnTitle")
              : t("transcript.autoScrollOffTitle")
          }
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span>{t("transcript.autoScroll")}</span>
        </button>

        {/* Export dropdown */}
        <div className="relative">
          <button
            onClick={() => setExportMenuOpen((v) => !v)}
            disabled={segments.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs text-zinc-700 transition hover:border-zinc-400 hover:text-zinc-950 disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            {t("transcript.exportBtn")}
          </button>
          {exportMenuOpen && (
            <div className="absolute right-0 z-30 mt-1 min-w-[10.5rem] rounded-xl border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
              {(
                [
                  ["srt", t("transcript.exportSrt")],
                  ["vtt", t("transcript.exportVtt")],
                  ["txt", t("transcript.exportTxt")],
                  ["md", t("transcript.exportMd")],
                ] as [ExportFormat, string][]
              ).map(([fmt, label]) => (
                <button
                  key={fmt}
                  onClick={() => void handleExport(fmt)}
                  className="w-full whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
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
              <div className="inline-flex items-center gap-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400" />
                <span>{t("transcript.loadingCache")}</span>
              </div>
            ) : !media ? (
              <>
                <div className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  {t("transcript.emptyNoMediaTitle")}
                </div>
                <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-500">
                  {t("transcript.emptyNoMediaSub")}
                </p>
              </>
            ) : isPaused ? (
              <div className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {t("transcript.emptyAsrPaused")}
              </div>
            ) : isRunning ? (
              <div className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {asrStage === "starting"
                  ? t("transcript.emptyAsrStarting")
                  : t("transcript.emptyAsrRunning")}
              </div>
            ) : segments.length > 0 ? (
              <div className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {t("transcript.emptyFilterNoMatch")}
              </div>
            ) : (
              <>
                <div className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
                  {t("transcript.emptyUncachedTitle", {
                    model: selectedModel?.name ?? selectedModelId,
                    lang: getShortLanguageLabel(selectedLanguage, locale),
                  })}
                </div>
                {cachedTranscripts.length > 0 ? (
                  <p className="mt-2 max-w-sm text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {t("transcript.emptyUncachedOtherHint", {
                      count: cachedTranscripts.length,
                    })}
                  </p>
                ) : (
                  <p className="mt-2 max-w-sm text-xs leading-relaxed text-zinc-500">
                    {t("transcript.emptyUncachedDefaultHint")}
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
                      {t("transcript.goDownloadModel")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isDecoding}
                      onClick={() => void handleStartTranscribe(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {t("transcript.generateNow")}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <div
            ref={scrollParentRef}
            onWheel={() => {
              if (autoScroll) setAutoScroll(false);
            }}
            onTouchStart={() => {
              if (autoScroll) setAutoScroll(false);
            }}
            onPointerDown={(e) => {
              // Pause auto-scroll if user grabs the vertical scrollbar directly
              const el = scrollParentRef.current;
              if (el && autoScroll && e.clientX >= el.getBoundingClientRect().right - 16) {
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
                const emo = getEmotionLabel(seg.emotion, locale);
                const evt = getEventLabel(seg.event, locale);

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
                          ? "border-indigo-400 bg-indigo-50/90 shadow-sm shadow-indigo-500/10 dark:border-indigo-500/60 dark:bg-indigo-500/12"
                          : isLooped
                            ? "border-amber-400/70 bg-amber-50/80 dark:border-amber-500/40 dark:bg-amber-500/8"
                            : "border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50/90 dark:border-zinc-800/70 dark:bg-zinc-900/45 dark:hover:border-zinc-700 dark:hover:bg-zinc-900/80"
                      }`}
                    >
                      {/* Header row: timestamp + badges + actions */}
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            onClick={() => requestSeek(seg.start)}
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition ${
                              isActive
                                ? "bg-indigo-600 text-white dark:bg-indigo-500"
                                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                            }`}
                          >
                            {formatTime(seg.start)}
                          </button>

                          {seg.language && (
                            <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] uppercase text-zinc-600 dark:bg-zinc-800/90 dark:text-zinc-400">
                              {seg.language}
                            </span>
                          )}
                          {emo && (
                            <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                              {emo}
                            </span>
                          )}
                          {evt && (
                            <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                              {evt}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 opacity-60 transition group-hover:opacity-100">
                          <button
                            onClick={() => requestSeek(seg.start)}
                            title={t("transcript.playSentence")}
                            className="rounded p-1 text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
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
                            title={
                              isLooped
                                ? t("transcript.stopLoopSentence")
                                : t("transcript.loopSentence")
                            }
                            className={`rounded p-1 transition ${
                              isLooped
                                ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300"
                                : "text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                            }`}
                          >
                            <Repeat className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              void persistSegmentUpdate(seg, { bookmarked: !seg.bookmarked })
                            }
                            title={
                              seg.bookmarked
                                ? t("transcript.bookmarkRemove")
                                : t("transcript.bookmarkAdd")
                            }
                            className={`rounded p-1 transition ${
                              seg.bookmarked
                                ? "text-amber-500 dark:text-amber-400"
                                : "text-zinc-500 hover:bg-zinc-200/80 hover:text-amber-600 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-amber-300"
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
                            title={t("transcript.editText")}
                            className="rounded p-1 text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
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
                            title={t("transcript.addNote")}
                            className={`rounded p-1 transition ${
                              seg.note
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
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
                            title={
                              copiedIndex === seg.segment_index
                                ? t("transcript.copied")
                                : t("transcript.copyText")
                            }
                            className="rounded p-1 text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                          >
                            {copiedIndex === seg.segment_index ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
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
                            className="w-full rounded-lg border border-indigo-400 bg-white p-2 text-sm text-zinc-900 outline-none dark:border-indigo-500/60 dark:bg-zinc-950 dark:text-zinc-100"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => setEditingIndex(null)}
                              className="rounded-md px-2.5 py-1 text-xs text-zinc-600 hover:bg-zinc-200/80 dark:text-zinc-400 dark:hover:bg-zinc-800"
                            >
                              {t("transcript.cancelBtn")}
                            </button>
                            <button
                              onClick={() => {
                                void persistSegmentUpdate(seg, { text: editText.trim() });
                                setEditingIndex(null);
                              }}
                              className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                            >
                              {t("transcript.save")}
                            </button>
                          </div>
                        </div>
                      ) : seg.words.length > 0 &&
                        !seg.words.some((w) => w.word.includes("\uFFFD")) ? (
                        <div
                          className="text-sm leading-relaxed text-zinc-900 dark:text-zinc-100"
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
                                    ? "bg-indigo-600/20 text-indigo-950 dark:bg-indigo-500/40 dark:text-white"
                                    : "hover:bg-zinc-200/80 dark:hover:bg-zinc-700/70"
                                }`}
                                title={t("transcript.jumpToWordTitle", {
                                  time: formatTime(w.start),
                                })}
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
                          className="cursor-pointer text-sm leading-relaxed text-zinc-900 dark:text-zinc-100"
                        >
                          {seg.text}
                        </p>
                      )}

                      {/* Existing note display or editor */}
                      {isNoteOpen ? (
                        <div className="mt-2 space-y-1.5 border-t border-zinc-200 pt-2 dark:border-zinc-800">
                          <input
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder={t("transcript.notePlaceholder")}
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                void persistSegmentUpdate(seg, { note: noteDraft.trim() });
                                setNoteOpenIndex(null);
                              }
                            }}
                            className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-emerald-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:placeholder-zinc-500"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => setNoteOpenIndex(null)}
                              className="rounded px-2 py-0.5 text-[11px] text-zinc-600 hover:bg-zinc-200/80 dark:text-zinc-400 dark:hover:bg-zinc-800"
                            >
                              {t("transcript.closeBtn")}
                            </button>
                            <button
                              onClick={() => {
                                void persistSegmentUpdate(seg, { note: noteDraft.trim() });
                                setNoteOpenIndex(null);
                              }}
                              className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] text-white hover:bg-emerald-500"
                            >
                              {t("transcript.saveNote")}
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
                            className="mt-2 cursor-pointer rounded-lg bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300/90"
                          >
                            {t("transcript.notePrefix", { note: seg.note })}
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
        {!autoScroll && nearestFilteredRow >= 0 && (
          <button
            onClick={() => {
              setAutoScroll(true);
              scrollToRowCentered(nearestFilteredRow, true);
            }}
            className="absolute right-5 bottom-4 inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500"
          >
            <Crosshair className="h-3.5 w-3.5" />
            {t("transcript.jumpToCurrent")}
          </button>
        )}
      </div>
    </div>
  );
};
