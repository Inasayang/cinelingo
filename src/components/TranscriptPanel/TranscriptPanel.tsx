import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  AudioWaveform,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Download,
  FileAudio,
  Gauge,
  Languages,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Subtitles,
  Tag,
  Trash2,
  Users,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import {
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
import { TRANSITION_FAST } from "../../utils/motion";
import { formatBytes, formatTime } from "../../utils/time";
import {
  findCachedTranscript,
  formatTranscriptTime,
  getModelCachedLanguages,
  resolveLanguageOnModelChange,
} from "../../utils/transcript";
import {
  AnimatedCollapse,
  AnimatedDropdown,
  AnimatedSelect,
  type AnimatedSelectGroup,
  type AnimatedSelectOption,
} from "../ui/AnimatedPrimitives";
import {
  AnimatedProgressBar,
  BorderBeam,
  NumberTicker,
  ShimmerButton,
} from "../ui/MagicEffects";
import { shouldAnnotateFurigana } from "../../utils/furigana";
import { TranscriptRow } from "./TranscriptRow";

export const TranscriptPanel: React.FC = React.memo(() => {
  const { locale, t } = useI18n();
  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledRowRef = useRef<number>(-1);
  const rafScrollRef = useRef<number | null>(null);

  const media = useAppStore((s) => s.media);
  const activeSegIdx = useAppStore((s) => s.activeSegmentIndex);
  const nearestSegIdx = useAppStore((s) => s.nearestSegmentIndex);
  const seekTarget = useAppStore((s) => s.seekTarget);
  const segments = useAppStore((s) => s.segments);
  const modelsOverview = useAppStore((s) => s.modelsOverview);
  const selectedModelId = useAppStore((s) => s.selectedModelId);
  const selectedLanguage = useAppStore((s) => s.selectedLanguage);
  const useGpu = useAppStore((s) => s.useGpu);
  const whisperBeamSearch = useAppStore((s) => s.whisperBeamSearch);
  const hotwords = useAppStore((s) => s.hotwords);
  const denoiseEnabled = useAppStore((s) => s.denoiseEnabled);
  const denoiseModelId = useAppStore((s) => s.denoiseModelId);
  const vocalSepEnabled = useAppStore((s) => s.vocalSepEnabled);
  const vocalSepModelId = useAppStore((s) => s.vocalSepModelId);
  const diarizationEnabled = useAppStore((s) => s.diarizationEnabled);
  const diarizationModelId = useAppStore((s) => s.diarizationModelId);
  const llmBaseUrl = useAppStore((s) => s.llmBaseUrl);
  const llmModel = useAppStore((s) => s.llmModel);
  const llmApiKey = useAppStore((s) => s.llmApiKey);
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
  const showFurigana = useAppStore((s) => s.showFurigana);
  const furiganaMap = useAppStore((s) => s.furiganaMap);
  const furiganaStatus = useAppStore((s) => s.furiganaStatus);
  const embeddedSubtitleTracks = useAppStore((s) => s.embeddedSubtitleTracks);

  const setSelectedModelId = useAppStore((s) => s.setSelectedModelId);
  const setSelectedLanguage = useAppStore((s) => s.setSelectedLanguage);
  const setUseGpu = useAppStore((s) => s.setUseGpu);
  const setWhisperBeamSearch = useAppStore((s) => s.setWhisperBeamSearch);
  const setHotwords = useAppStore((s) => s.setHotwords);
  const setDenoiseEnabled = useAppStore((s) => s.setDenoiseEnabled);
  const setDenoiseModelId = useAppStore((s) => s.setDenoiseModelId);
  const setVocalSepEnabled = useAppStore((s) => s.setVocalSepEnabled);
  const setVocalSepModelId = useAppStore((s) => s.setVocalSepModelId);
  const setDiarizationEnabled = useAppStore((s) => s.setDiarizationEnabled);
  const setDiarizationModelId = useAppStore((s) => s.setDiarizationModelId);
  const setLlmBaseUrl = useAppStore((s) => s.setLlmBaseUrl);
  const setLlmModel = useAppStore((s) => s.setLlmModel);
  const setLlmApiKey = useAppStore((s) => s.setLlmApiKey);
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
  const setShowFurigana = useAppStore((s) => s.setShowFurigana);
  const setFuriganaMap = useAppStore((s) => s.setFuriganaMap);
  const patchFuriganaForSegment = useAppStore((s) => s.patchFuriganaForSegment);
  const setFuriganaStatus = useAppStore((s) => s.setFuriganaStatus);
  const setShowModelModal = useAppStore((s) => s.setShowModelModal);
  const pushToast = useAppStore((s) => s.pushToast);

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [noteOpenIndex, setNoteOpenIndex] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [hotwordsOpen, setHotwordsOpen] = useState(false);
  const [denoiseOpen, setDenoiseOpen] = useState(false);
  const [vocalSepOpen, setVocalSepOpen] = useState(false);
  const [diarizationOpen, setDiarizationOpen] = useState(false);
  const [proofreadOpen, setProofreadOpen] = useState(false);
  const [isProofreading, setIsProofreading] = useState(false);
  const [proofreadStatus, setProofreadStatus] = useState<string | null>(null);
  const [proofreadError, setProofreadError] = useState<string | null>(null);
  const [selectedEmbeddedPrimary, setSelectedEmbeddedPrimary] = useState<number>(0);
  const [selectedEmbeddedSecondary, setSelectedEmbeddedSecondary] = useState<number>(-1);
  const [extractingEmbedded, setExtractingEmbedded] = useState(false);
  const [embeddedError, setEmbeddedError] = useState<string | null>(null);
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

  const formatCachedModelLabel = (modelId: string): string => {
    const singleMatch = /^embedded-track-(\d+)$/.exec(modelId);
    if (singleMatch) {
      return t("transcript.embeddedPillSingle", {
        index: Number(singleMatch[1]) + 1,
      });
    }
    const biMatch = /^embedded-bilingual-(\d+)-(\d+)$/.exec(modelId);
    if (biMatch) {
      return t("transcript.embeddedPillBilingual", {
        primary: Number(biMatch[1]) + 1,
        secondary: Number(biMatch[2]) + 1,
      });
    }
    return modelNameById.get(modelId) ?? modelId;
  };

  const embeddedPrimaryOptions = useMemo<AnimatedSelectOption<number>[]>(
    () =>
      embeddedSubtitleTracks.map((tr) => {
        const langLabel = getShortLanguageLabel(tr.language, locale);
        const base = t("transcript.embeddedTrackLabel", {
          index: tr.track_index + 1,
          lang: langLabel,
          count: tr.cue_count,
        });
        return {
          value: tr.track_index,
          label: tr.title ? `${base} · ${tr.title}` : base,
          meta: tr.codec,
        };
      }),
    [embeddedSubtitleTracks, locale, t]
  );

  const embeddedSecondaryOptions = useMemo<AnimatedSelectOption<number>[]>(
    () => [
      { value: -1, label: t("transcript.embeddedNoMerge") },
      ...embeddedSubtitleTracks
        .filter((tr) => tr.track_index !== selectedEmbeddedPrimary)
        .map((tr) => {
          const langLabel = getShortLanguageLabel(tr.language, locale);
          const base = t("transcript.embeddedTrackLabel", {
            index: tr.track_index + 1,
            lang: langLabel,
            count: tr.cue_count,
          });
          return {
            value: tr.track_index,
            label: `${t("transcript.embeddedMergePrefix")}${tr.title ? `${base} · ${tr.title}` : base}`,
          };
        }),
    ],
    [embeddedSubtitleTracks, selectedEmbeddedPrimary, locale, t]
  );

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

  const modelSelectGroups = useMemo<AnimatedSelectGroup<string>[]>(
    () =>
      asrModelsByCategory.map((group) => ({
        key: group.key,
        label: group.label,
        options: group.items.map((m) => {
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
          return {
            value: m.id,
            label: `${prefix}${m.name}`,
            triggerLabel: `${prefix}${m.name} (${m.size_label} · ${localizedMeta.short_lang_hint})`,
            meta: `${m.size_label} · ${localizedMeta.short_lang_hint}`,
          };
        }),
      })),
    [asrModelsByCategory, cachedTranscripts, locale, t]
  );

  const languageSelectOptions = useMemo<AnimatedSelectOption<string>[]>(
    () =>
      languageOptions.map((opt) => {
        const hasForLang =
          findCachedTranscript(cachedTranscripts, selectedModelId, opt.value) !== null;
        return {
          value: opt.value,
          label: `${opt.label}${hasForLang ? t("transcript.langOptionCachedSuffix") : ""}`,
        };
      }),
    [languageOptions, cachedTranscripts, selectedModelId, t]
  );

  const gpuLimitSelectOptions = useMemo<AnimatedSelectOption<number>[]>(() => {
    const opts: AnimatedSelectOption<number>[] = gpuLoadPresets.map((preset) => ({
      value: preset.value,
      label: preset.label,
    }));
    const hasCustom = !gpuLoadPresets.some(
      (preset) => preset.value === gpuLoadLimitPercent
    );
    if (hasCustom) {
      opts.push({
        value: gpuLoadLimitPercent,
        label: t("transcript.gpuLimitCustom", { percent: gpuLoadLimitPercent }),
      });
    }
    return opts;
  }, [gpuLoadPresets, gpuLoadLimitPercent, t]);

  const selectedModel = useMemo(
    () => asrModels.find((m) => m.id === selectedModelId) ?? asrModels[0] ?? null,
    [asrModels, selectedModelId]
  );

  const selectedModelMeta = useMemo(
    () => (selectedModel ? getLocalizedModelMeta(selectedModel, locale) : null),
    [selectedModel, locale]
  );

  const deferredSearchQuery = useDeferredValue(searchQuery);
  const hasFilter = deferredSearchQuery.trim().length > 0 || bookmarkedOnly;

  const filteredSegments = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q && !bookmarkedOnly) {
      return segments;
    }
    return segments.filter((seg) => {
      if (bookmarkedOnly && !seg.bookmarked) return false;
      if (q && !seg.text.toLowerCase().includes(q) && !seg.note.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [segments, deferredSearchQuery, bookmarkedOnly]);

  // O(1) lookup when unfiltered; O(log N) binary search by segment_index when filtered
  const activeFilteredRow = useMemo(() => {
    if (activeSegIdx < 0) return -1;
    if (!hasFilter) return activeSegIdx < filteredSegments.length ? activeSegIdx : -1;
    let lo = 0;
    let hi = filteredSegments.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const idx = filteredSegments[mid].segment_index;
      if (idx === activeSegIdx) return mid;
      if (idx < activeSegIdx) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }, [filteredSegments, activeSegIdx, hasFilter]);

  // Nearest row at or before currentTime (keeps list aligned even during silent gaps)
  const nearestFilteredRow = useMemo(() => {
    if (activeFilteredRow >= 0) return activeFilteredRow;
    if (filteredSegments.length === 0) return -1;
    if (!hasFilter) {
      return nearestSegIdx >= 0 && nearestSegIdx < filteredSegments.length
        ? nearestSegIdx
        : 0;
    }
    if (nearestSegIdx < 0) return 0;
    let lo = 0;
    let hi = filteredSegments.length - 1;
    let candidate = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (filteredSegments[mid].segment_index <= nearestSegIdx) {
        candidate = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return candidate;
  }, [activeFilteredRow, filteredSegments, nearestSegIdx, hasFilter]);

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
    setSelectedEmbeddedPrimary(0);
    setSelectedEmbeddedSecondary(-1);
    setEmbeddedError(null);
    lastScrolledRowRef.current = -1;
    setAutoScroll(true);
  }, [media?.file_hash, setAutoScroll]);

  useEffect(() => {
    if (embeddedSubtitleTracks.length === 0) return;
    setSelectedEmbeddedPrimary(embeddedSubtitleTracks[0].track_index);
    setSelectedEmbeddedSecondary(-1);
    setEmbeddedError(null);
  }, [embeddedSubtitleTracks]);

  // Batch-annotate Japanese furigana when enabled and dictionary is installed
  const furiganaCount = Object.keys(furiganaMap).length;
  useEffect(() => {
    if (!showFurigana) return;
    let cancelled = false;

    void api
      .getFuriganaStatus()
      .then(async (status) => {
        if (cancelled) return;
        setFuriganaStatus(status);
        if (!status.available || segments.length === 0) return;

        const existingMap = useAppStore.getState().furiganaMap;
        const missing = segments.filter(
          (seg) =>
            existingMap[seg.segment_index] === undefined &&
            shouldAnnotateFurigana(seg.text, seg.language, selectedLanguage)
        );
        if (missing.length === 0) return;

        const annotated = await api.annotateJapaneseFurigana(
          missing.map((s) => s.text)
        );
        if (cancelled) return;

        const nextMap = { ...useAppStore.getState().furiganaMap };
        missing.forEach((seg, idx) => {
          if (annotated[idx]) {
            nextMap[seg.segment_index] = annotated[idx];
          }
        });
        setFuriganaMap(nextMap);
      })
      .catch((err) => {
        console.error("Failed to annotate Japanese furigana:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [
    showFurigana,
    segments,
    selectedLanguage,
    modelsOverview,
    setFuriganaMap,
    setFuriganaStatus,
  ]);

  // Re-measure virtualized rows whenever furigana display changes line height
  useEffect(() => {
    rowVirtualizer.measure();
  }, [showFurigana, furiganaCount, rowVirtualizer]);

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

  const handleExtractEmbeddedSubtitles = async () => {
    if (!media || extractingEmbedded || isRunning) return;
    setEmbeddedError(null);
    setExtractingEmbedded(true);
    try {
      const secondary =
        selectedEmbeddedSecondary >= 0 &&
        selectedEmbeddedSecondary !== selectedEmbeddedPrimary
          ? selectedEmbeddedSecondary
          : null;
      const res = await api.extractMp4SubtitleTrack({
        filePath: media.file_path,
        fileHash: media.file_hash,
        trackIndex: selectedEmbeddedPrimary,
        secondaryTrackIndex: secondary,
      });
      setCachedTranscripts(res.cached_transcripts);
      setSelectedModelId(res.model_id);
      setSelectedLanguage(res.language);
      const meta = findCachedTranscript(
        res.cached_transcripts,
        res.model_id,
        res.language
      );
      applyCachedTranscript(res.segments, meta);
      void api.getRecentVideos().then(setRecentVideos).catch(() => {});
    } catch (err) {
      setEmbeddedError(String(err));
    } finally {
      setExtractingEmbedded(false);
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
        whisper_beam_search: whisperBeamSearch,
        hotwords,
        denoise_enabled: denoiseEnabled,
        denoise_model_id: denoiseModelId,
        vocal_sep_enabled: vocalSepEnabled,
        vocal_sep_model_id: vocalSepModelId,
        diarization_enabled: diarizationEnabled,
        diarization_model_id: diarizationModelId,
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

  const handleRunProofread = async () => {
    if (!media || segments.length === 0 || isProofreading) return;
    setIsProofreading(true);
    setProofreadStatus(null);
    setProofreadError(null);
    try {
      const patches = await api.proofreadTranscriptLlm({
        segments: segments.map((s) => ({
          segment_index: s.segment_index,
          text: s.text,
        })),
        language: selectedLanguage,
        hotwords,
        base_url: llmBaseUrl,
        api_key: llmApiKey,
        model: llmModel,
      });

      if (patches.length === 0) {
        const msg = t("transcript.proofreadNoChanges");
        setProofreadStatus(msg);
        pushToast({ title: t("toast.proofreadDoneTitle"), message: msg, variant: "info" });
      } else {
        for (const p of patches) {
          const orig = segments.find((s) => s.segment_index === p.segment_index);
          if (!orig) continue;
          patchSegment(p.segment_index, { text: p.corrected_text });
          if (orig.id > 0) {
            await api
              .updateSegment({
                fileHash: media.file_hash,
                modelId: selectedModelId,
                language: selectedLanguage,
                segmentIndex: p.segment_index,
                text: p.corrected_text,
                bookmarked: orig.bookmarked,
                note: orig.note,
              })
              .catch(() => {});
          }
        }
        const msg = t("transcript.proofreadDone", { count: patches.length });
        setProofreadStatus(msg);
        pushToast({ title: t("toast.proofreadDoneTitle"), message: msg, variant: "success" });
      }
    } catch (err) {
      setProofreadError(String(err));
    } finally {
      setIsProofreading(false);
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

  const persistSegmentUpdate = useCallback(
    async (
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
      const state = useAppStore.getState();
      if (!state.media) return;
      try {
        await api.updateSegment({
          fileHash: state.media.file_hash,
          modelId: state.selectedModelId,
          language: state.selectedLanguage,
          segmentIndex: seg.segment_index,
          text: nextText,
          bookmarked: nextBookmarked,
          note: nextNote,
        });
        if (updates.bookmarked !== undefined) {
          void api
            .listVideoTranscripts(state.media.file_hash)
            .then(setCachedTranscripts)
            .catch(() => {});
        }
        if (
          updates.text !== undefined &&
          state.showFurigana &&
          state.furiganaStatus?.available &&
          shouldAnnotateFurigana(nextText, seg.language, state.selectedLanguage)
        ) {
          void api
            .annotateJapaneseFurigana([nextText])
            .then((res) => {
              if (res[0]) {
                patchFuriganaForSegment(seg.segment_index, res[0]);
              }
            })
            .catch(() => {});
        }
      } catch (err) {
        console.error("Failed to save segment edit:", err);
      }
    },
    [patchFuriganaForSegment, patchSegment, setCachedTranscripts]
  );

  const editTextRef = useRef(editText);
  editTextRef.current = editText;
  const noteDraftRef = useRef(noteDraft);
  noteDraftRef.current = noteDraft;

  const handleRowToggleLoop = useCallback(
    (seg: TranscriptSegment, isLooped: boolean) => {
      if (isLooped) {
        setLoopSentenceIndex(null);
      } else {
        setLoopSentenceIndex(seg.segment_index);
        requestSeek(seg.start);
      }
    },
    [requestSeek, setLoopSentenceIndex]
  );

  const handleRowToggleBookmark = useCallback(
    (seg: TranscriptSegment) => {
      void persistSegmentUpdate(seg, { bookmarked: !seg.bookmarked });
    },
    [persistSegmentUpdate]
  );

  const handleRowStartEdit = useCallback((seg: TranscriptSegment) => {
    setEditingIndex(seg.segment_index);
    setEditText(seg.text);
  }, []);

  const handleRowCancelEdit = useCallback(() => {
    setEditingIndex(null);
  }, []);

  const handleRowSaveEdit = useCallback(
    (seg: TranscriptSegment) => {
      void persistSegmentUpdate(seg, { text: editTextRef.current.trim() });
      setEditingIndex(null);
    },
    [persistSegmentUpdate]
  );

  const handleRowToggleNote = useCallback(
    (seg: TranscriptSegment, isNoteOpen: boolean) => {
      if (isNoteOpen) {
        setNoteOpenIndex(null);
      } else {
        setNoteOpenIndex(seg.segment_index);
        setNoteDraft(seg.note);
      }
    },
    []
  );

  const handleRowCloseNote = useCallback(() => {
    setNoteOpenIndex(null);
  }, []);

  const handleRowSaveNote = useCallback(
    (seg: TranscriptSegment) => {
      void persistSegmentUpdate(seg, { note: noteDraftRef.current.trim() });
      setNoteOpenIndex(null);
    },
    [persistSegmentUpdate]
  );

  const handleRowCopy = useCallback((seg: TranscriptSegment) => {
    void navigator.clipboard.writeText(seg.text);
    setCopiedIndex(seg.segment_index);
    window.setTimeout(() => setCopiedIndex(null), 1200);
  }, []);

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
    pushToast({ title: t("toast.exportDoneTitle"), message: t("toast.exportDoneBody", { format: format.toUpperCase() }), variant: "success" });
  };

  return (
    <div className="flex h-full flex-col bg-white dark:bg-black">
      {/* 2-Step Decoupled Audio Decode & ASR Bar (Collapsible) */}
      <AnimatedCollapse open={asrPanelCollapsed}>
        <button
          type="button"
          onClick={toggleAsrPanelCollapsed}
          title={t("transcript.expandPanel")}
          className="group flex w-full items-center justify-between gap-2 border-b border-charcoal/12 bg-white/90 px-3 py-2 text-left text-xs backdrop-blur-sm transition hover:bg-charcoal/[0.04] dark:border-muted/30 dark:bg-black/70 dark:hover:bg-charcoal/50"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-charcoal/[0.06] px-1.5 py-0.5 text-[11px] font-medium text-charcoal dark:bg-charcoal dark:text-white">
              <Sparkles className="h-3 w-3 text-mint" />
              <span className="max-w-[180px] truncate">
                {selectedModel?.name ?? selectedModelId}
              </span>
            </span>
            <span className="shrink-0 text-[11px] text-muted dark:text-white/60">
              {getShortLanguageLabel(selectedLanguage, locale)}
            </span>

            {isRunning ? (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium ${
                  isPaused || isPausing
                    ? "bg-cream/80 text-charcoal dark:bg-honey/15 dark:text-honey"
                    : "bg-mint/20 text-charcoal dark:bg-mint/15 dark:text-mint"
                }`}
              >
                {isPaused ? (
                  <Pause className="h-3 w-3" />
                ) : (
                  <Loader2 className="h-3 w-3 animate-spin" />
                )}
                <NumberTicker value={Math.round(asrProgress * 100)} suffix="%" />
              </span>
            ) : isDecoding ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-mint/20 px-1.5 py-0.5 font-mono text-[11px] font-medium text-charcoal dark:bg-mint/15 dark:text-mint">
                <Loader2 className="h-3 w-3 animate-spin" />
                <NumberTicker value={Math.round(decodeProgress * 100)} suffix="%" />
              </span>
            ) : asrError || decodeError ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-crimson dark:text-softred" />
            ) : segments.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-mint/20 px-1.5 py-0.5 text-[11px] font-medium text-charcoal dark:bg-mint/15 dark:text-mint">
                <Check className="h-3 w-3" />
                <span>
                  {t("transcript.panelCollapsedCount", { count: segments.length })}
                </span>
              </span>
            ) : null}
          </div>

          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted transition group-hover:text-black dark:text-white/60 dark:group-hover:text-white">
            <span>{t("transcript.expandPanel")}</span>
            <ChevronDown className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-y-0.5" />
          </span>
        </button>
      </AnimatedCollapse>

      <AnimatedCollapse open={!asrPanelCollapsed}>
        <div className="border-b border-charcoal/12 bg-white/95 px-3 pt-3 pb-1.5 backdrop-blur-sm dark:border-muted/30 dark:bg-black/60">
        {/* Optional Strip: MP4 Embedded Soft Subtitles (only shown when detected) */}
        <AnimatedCollapse open={!!media && embeddedSubtitleTracks.length > 0}>
          <div className="mb-2.5 rounded-xl border border-mint/45 bg-mint/10 px-2.5 py-2 dark:border-mint/35 dark:bg-mint/10">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-mint/25 px-1.5 py-0.5 text-[11px] font-semibold text-black dark:bg-mint/20 dark:text-mint">
                <Subtitles className="h-3 w-3" />
                {t("transcript.embeddedBadge")}
              </span>

              <AnimatedSelect
                value={selectedEmbeddedPrimary}
                disabled={isRunning || extractingEmbedded}
                onChange={(val) => {
                  setSelectedEmbeddedPrimary(val);
                  if (selectedEmbeddedSecondary === val) {
                    setSelectedEmbeddedSecondary(-1);
                  }
                }}
                options={embeddedPrimaryOptions}
                title={t("transcript.embeddedPrimaryTitle")}
                ariaLabel={t("transcript.embeddedPrimaryTitle")}
                className="min-w-[170px] flex-1"
                menuMinWidth={240}
              />

              {embeddedSubtitleTracks.length >= 2 && (
                <AnimatedSelect
                  value={selectedEmbeddedSecondary}
                  disabled={isRunning || extractingEmbedded}
                  onChange={setSelectedEmbeddedSecondary}
                  options={embeddedSecondaryOptions}
                  title={t("transcript.embeddedSecondaryTitle")}
                  ariaLabel={t("transcript.embeddedSecondaryTitle")}
                  className="min-w-[150px] flex-1"
                  menuMinWidth={240}
                />
              )}

              <button
                type="button"
                disabled={isRunning || extractingEmbedded}
                onClick={() => void handleExtractEmbeddedSubtitles()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-mint px-2.5 py-1.5 text-xs font-semibold text-black transition hover:bg-mint/85 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {extractingEmbedded ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Subtitles className="h-3.5 w-3.5" />
                )}
                <span>
                  {extractingEmbedded
                    ? t("transcript.embeddedExtracting")
                    : t("transcript.embeddedExtractBtn")}
                </span>
              </button>
            </div>

            {embeddedError && (
              <div className="mt-2 flex items-start gap-1.5 rounded-md border border-crimson/40 bg-softred/15 px-2.5 py-1.5 text-[11px] text-crimson dark:bg-crimson/15 dark:text-softred">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="leading-relaxed">{embeddedError}</span>
              </div>
            )}
          </div>
        </AnimatedCollapse>

        {/* Step 1 Strip: Decoupled 16kHz Audio Decode Cache */}
        <div className="relative mb-2.5 overflow-hidden rounded-xl border border-charcoal/15 bg-charcoal/[0.02] px-2.5 py-2 dark:border-muted/30 dark:bg-charcoal/35">
          {isDecoding && (
            <BorderBeam durationSec={3.2} color="#5ADF9F" borderWidth={1.5} />
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span
                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tracking-tight ${
                  isDecoding
                    ? "bg-mint/25 text-black ring-1 ring-mint dark:bg-mint/20 dark:text-mint dark:ring-mint/45"
                    : decodedAudio
                      ? "bg-mint/20 text-charcoal ring-1 ring-mint/60 dark:bg-mint/15 dark:text-mint dark:ring-mint/35"
                      : "bg-charcoal/10 text-charcoal dark:bg-charcoal dark:text-white/80"
                }`}
              >
                {t("transcript.step1Badge")}
              </span>

              {isDecoding ? (
                <span className="flex min-w-0 flex-1 items-center justify-between gap-2 text-xs text-charcoal dark:text-mint">
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    <span className="truncate">
                      {localizeBackendStatus(decodeMessage, decodeStage, locale) ||
                        t("transcript.decodingDefault")}
                    </span>
                  </span>
                  <NumberTicker
                    value={Math.round(decodeProgress * 100)}
                    suffix="%"
                    className="shrink-0 font-mono text-[11px]"
                  />
                </span>
              ) : decodedAudio ? (
                <span
                  className="inline-flex min-w-0 items-center gap-1 truncate rounded-md bg-mint/15 px-2 py-0.5 text-[11px] font-medium text-charcoal dark:bg-mint/12 dark:text-mint"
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
                <span className="truncate text-[11px] text-muted dark:text-white/55">
                  {t("transcript.notDecodedHint")}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {isDecoding ? (
                <button
                  type="button"
                  onClick={() => void handleCancelDecode()}
                  className="inline-flex items-center gap-1 rounded-md bg-crimson px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-crimson/85 active:scale-95"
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
                    className="rounded-md border border-charcoal/15 bg-white p-1 text-muted transition hover:border-charcoal/35 hover:text-black active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/35 dark:bg-charcoal/60 dark:text-white/65 dark:hover:border-muted/70 dark:hover:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!media || isRunning}
                    onClick={() => void handleDeleteDecodedCache()}
                    title={t("transcript.deleteAudioCacheTitle")}
                    className="rounded-md border border-charcoal/15 bg-white p-1 text-muted transition hover:border-crimson/50 hover:bg-softred/15 hover:text-crimson active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/35 dark:bg-charcoal/60 dark:text-white/65 dark:hover:border-crimson/50 dark:hover:bg-crimson/15 dark:hover:text-softred"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={!media || isRunning}
                  onClick={() => void handleDecodeAudio(false)}
                  className="inline-flex items-center gap-1 rounded-md border border-mint/70 bg-mint/15 px-2.5 py-1 text-[11px] font-medium text-charcoal transition hover:bg-mint/25 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-mint/45 dark:bg-mint/15 dark:text-mint dark:hover:bg-mint/25"
                >
                  <FileAudio className="h-3.5 w-3.5" />
                  {t("transcript.decodeAudio")}
                </button>
              )}
            </div>
          </div>

          {isDecoding && (
            <AnimatedProgressBar
              progress={decodeProgress}
              tone="mint"
              heightClass="h-1"
              className="mt-1.5"
            />
          )}

          {!isDecoding && decodeError && (
            <div className="mt-2 flex items-start gap-1.5 rounded-md border border-crimson/40 bg-softred/15 px-2.5 py-1.5 text-[11px] text-crimson dark:bg-crimson/15 dark:text-softred">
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
                ? "bg-cream/80 text-charcoal ring-1 ring-honey dark:bg-honey/20 dark:text-honey dark:ring-honey/45"
                : isRunning
                  ? "bg-mint/25 text-black ring-1 ring-mint dark:bg-mint/20 dark:text-mint dark:ring-mint/45"
                  : "bg-charcoal/10 text-charcoal dark:bg-charcoal dark:text-white/80"
            }`}
          >
            {t("transcript.step2Badge")}
          </span>

          {/* Model selection: categorized by Small / Medium / Large */}
          <AnimatedSelect
            value={selectedModelId}
            disabled={isRunning}
            onChange={handleModelChange}
            groups={modelSelectGroups}
            title={t("transcript.modelSelectTitle")}
            ariaLabel={t("transcript.modelSelectTitle")}
            className="min-w-[200px] flex-1"
            menuMinWidth={380}
          />

          {/* Language selector */}
          <AnimatedSelect
            value={selectedLanguage}
            disabled={isRunning}
            onChange={handleLanguageChange}
            options={languageSelectOptions}
            title={t("transcript.langSelectTitle")}
            ariaLabel={t("transcript.langSelectTitle")}
            menuMinWidth={200}
          />

          {/* GPU / CPU acceleration toggle */}
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setUseGpu(!useGpu)}
            title={useGpu ? t("transcript.gpuTitle") : t("transcript.cpuTitle")}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95 disabled:opacity-50 ${
              useGpu
                ? "border-mint/70 bg-mint/15 text-charcoal hover:bg-mint/25 dark:border-mint/45 dark:bg-mint/15 dark:text-mint dark:hover:bg-mint/25"
                : "border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/65 dark:hover:text-white"
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>{useGpu ? "GPU" : "CPU"}</span>
          </button>

          {/* Optional Whisper Beam Search toggle (temperature fallback is always enabled) */}
          {selectedModel?.engine === "whisper-rs" && (
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setWhisperBeamSearch(!whisperBeamSearch)}
              title={
                whisperBeamSearch
                  ? t("transcript.beamSearchOnTitle")
                  : t("transcript.beamSearchOffTitle")
              }
              aria-pressed={whisperBeamSearch}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95 disabled:opacity-50 ${
                whisperBeamSearch
                  ? "border-mint/70 bg-mint/15 text-charcoal hover:bg-mint/25 dark:border-mint/45 dark:bg-mint/15 dark:text-mint dark:hover:bg-mint/25"
                  : "border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/65 dark:hover:text-white"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t("transcript.beamSearchLabel")}</span>
            </button>
          )}

          {/* Hotwords / proper-noun contextual biasing (Whisper & Qwen3-ASR) */}
          {(selectedModel?.engine === "whisper-rs" ||
            selectedModel?.engine === "qwen3-asr") && (
            <div className="relative">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setHotwordsOpen((v) => !v)}
                title={t("transcript.hotwordsTitle")}
                aria-expanded={hotwordsOpen}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95 disabled:opacity-50 ${
                  hotwords.trim()
                    ? "border-mint/70 bg-mint/15 text-charcoal hover:bg-mint/25 dark:border-mint/45 dark:bg-mint/15 dark:text-mint dark:hover:bg-mint/25"
                    : "border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/65 dark:hover:text-white"
                }`}
              >
                <Tag className="h-3.5 w-3.5" />
                <span>{t("transcript.hotwordsLabel")}</span>
              </button>
              <AnimatedDropdown
                open={hotwordsOpen}
                align="left"
                onClose={() => setHotwordsOpen(false)}
                className="w-72 p-2.5"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-charcoal dark:text-white">
                    {t("transcript.hotwordsLabel")}
                  </span>
                  {hotwords.trim() && (
                    <button
                      type="button"
                      onClick={() => setHotwords("")}
                      className="text-[11px] text-muted transition hover:text-crimson dark:text-white/60 dark:hover:text-softred"
                    >
                      {t("transcript.hotwordsClear")}
                    </button>
                  )}
                </div>
                <textarea
                  rows={3}
                  value={hotwords}
                  onChange={(e) => setHotwords(e.target.value)}
                  placeholder={t("transcript.hotwordsPlaceholder")}
                  className="w-full resize-none rounded-lg border border-charcoal/15 bg-white px-2 py-1.5 text-xs text-charcoal outline-none transition placeholder:text-muted/60 focus:border-mint dark:border-muted/35 dark:bg-black/50 dark:text-white dark:placeholder:text-white/40 dark:focus:border-mint"
                />
                <p className="mt-1.5 text-[10px] leading-relaxed text-muted dark:text-white/55">
                  {t("transcript.hotwordsHint")}
                </p>
              </AnimatedDropdown>
            </div>
          )}

          {/* Optional Neural Speech Denoising / Enhancement toggle + model picker */}
          {(() => {
            const denoiseModels = (modelsOverview?.models ?? []).filter((m) =>
              m.id.startsWith("gtcrn-")
            );
            const activeDenoiseModel =
              denoiseModels.find((m) => m.id === denoiseModelId) ?? denoiseModels[0];
            const denoiseReady = activeDenoiseModel?.downloaded ?? false;
            const denoiseOptions: AnimatedSelectOption<string>[] = denoiseModels.map((m) => ({
              value: m.id,
              label: m.name,
              meta: m.downloaded ? t("transcript.denoiseReady") : t("transcript.denoiseMissing"),
            }));

            return (
              <div className="relative">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setDenoiseOpen((v) => !v)}
                  title={t("transcript.denoiseTitle")}
                  aria-expanded={denoiseOpen}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95 disabled:opacity-50 ${
                    denoiseEnabled && denoiseReady
                      ? "border-mint/70 bg-mint/15 text-charcoal hover:bg-mint/25 dark:border-mint/45 dark:bg-mint/15 dark:text-mint dark:hover:bg-mint/25"
                      : denoiseEnabled && !denoiseReady
                        ? "border-honey bg-cream/60 text-charcoal hover:bg-cream dark:border-honey/50 dark:bg-honey/15 dark:text-honey"
                        : "border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/65 dark:hover:text-white"
                  }`}
                >
                  <AudioWaveform className="h-3.5 w-3.5" />
                  <span>{t("transcript.denoiseLabel")}</span>
                </button>
                <AnimatedDropdown
                  open={denoiseOpen}
                align="left"
                  onClose={() => setDenoiseOpen(false)}
                  className="w-72 p-2.5"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-charcoal dark:text-white">
                      {t("transcript.denoiseEnable")}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={denoiseEnabled}
                      onClick={() => setDenoiseEnabled(!denoiseEnabled)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                        denoiseEnabled
                          ? "border-mint bg-mint"
                          : "border-charcoal/20 bg-charcoal/15 dark:border-muted/40 dark:bg-charcoal"
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                          denoiseEnabled ? "translate-x-4" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>

                  {denoiseOptions.length > 0 && (
                    <div className="space-y-1">
                      <span className="block text-[10px] font-medium text-muted dark:text-white/60">
                        {t("transcript.denoiseModelLabel")}
                      </span>
                      <AnimatedSelect
                        value={activeDenoiseModel?.id ?? denoiseModelId}
                        onChange={(val) => setDenoiseModelId(val)}
                        options={denoiseOptions}
                        className="w-full"
                        menuMinWidth={250}
                      />
                    </div>
                  )}

                  {activeDenoiseModel && !denoiseReady && (
                    <div className="mt-2 rounded-lg border border-honey/60 bg-cream/60 p-2 text-[10px] leading-relaxed text-charcoal dark:border-honey/40 dark:bg-honey/15 dark:text-honey">
                      <p>{t("transcript.denoiseDownloadHint")}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setDenoiseOpen(false);
                          setShowModelModal(true);
                        }}
                        className="mt-1.5 inline-flex items-center rounded-md bg-honey px-2 py-1 text-[10px] font-semibold text-black transition hover:bg-cream"
                      >
                        {t("transcript.denoiseOpenModels")}
                      </button>
                    </div>
                  )}
                </AnimatedDropdown>
              </div>
            );
          })()}

          {/* Optional Vocal / BGM Separation toggle + model picker */}
          {(() => {
            const sepModels = (modelsOverview?.models ?? []).filter((m) =>
              m.id.startsWith("uvr-mdx-")
            );
            const activeSepModel =
              sepModels.find((m) => m.id === vocalSepModelId) ?? sepModels[0];
            const sepReady = activeSepModel?.downloaded ?? false;
            const sepOptions: AnimatedSelectOption<string>[] = sepModels.map((m) => ({
              value: m.id,
              label: m.name,
              meta: m.downloaded ? t("transcript.denoiseReady") : t("transcript.denoiseMissing"),
            }));

            return (
              <div className="relative">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setVocalSepOpen((v) => !v)}
                  title={t("transcript.vocalSepTitle")}
                  aria-expanded={vocalSepOpen}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95 disabled:opacity-50 ${
                    vocalSepEnabled && sepReady
                      ? "border-mint/70 bg-mint/15 text-charcoal hover:bg-mint/25 dark:border-mint/45 dark:bg-mint/15 dark:text-mint dark:hover:bg-mint/25"
                      : vocalSepEnabled && !sepReady
                        ? "border-honey bg-cream/60 text-charcoal hover:bg-cream dark:border-honey/50 dark:bg-honey/15 dark:text-honey"
                        : "border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/65 dark:hover:text-white"
                  }`}
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>{t("transcript.vocalSepLabel")}</span>
                </button>
                <AnimatedDropdown
                  open={vocalSepOpen}
                align="left"
                  onClose={() => setVocalSepOpen(false)}
                  className="w-72 p-2.5"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-charcoal dark:text-white">
                      {t("transcript.vocalSepEnable")}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={vocalSepEnabled}
                      onClick={() => setVocalSepEnabled(!vocalSepEnabled)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                        vocalSepEnabled
                          ? "border-mint bg-mint"
                          : "border-charcoal/20 bg-charcoal/15 dark:border-muted/40 dark:bg-charcoal"
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                          vocalSepEnabled ? "translate-x-4" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>

                  {sepOptions.length > 0 && (
                    <div className="space-y-1">
                      <span className="block text-[10px] font-medium text-muted dark:text-white/60">
                        {t("transcript.vocalSepModelLabel")}
                      </span>
                      <AnimatedSelect
                        value={activeSepModel?.id ?? vocalSepModelId}
                        onChange={(val) => setVocalSepModelId(val)}
                        options={sepOptions}
                        className="w-full"
                        menuMinWidth={250}
                      />
                    </div>
                  )}

                  {activeSepModel && !sepReady && (
                    <div className="mt-2 rounded-lg border border-honey/60 bg-cream/60 p-2 text-[10px] leading-relaxed text-charcoal dark:border-honey/40 dark:bg-honey/15 dark:text-honey">
                      <p>{t("transcript.vocalSepDownloadHint")}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setVocalSepOpen(false);
                          setShowModelModal(true);
                        }}
                        className="mt-1.5 inline-flex items-center rounded-md bg-honey px-2 py-1 text-[10px] font-semibold text-black transition hover:bg-cream"
                      >
                        {t("transcript.denoiseOpenModels")}
                      </button>
                    </div>
                  )}
                </AnimatedDropdown>
              </div>
            );
          })()}

          {/* Optional Speaker Diarization toggle + model picker */}
          {(() => {
            const spkModels = (modelsOverview?.models ?? []).filter((m) =>
              m.id.startsWith("campplus-")
            );
            const activeSpkModel =
              spkModels.find((m) => m.id === diarizationModelId) ?? spkModels[0];
            const spkReady = activeSpkModel?.downloaded ?? false;
            const spkOptions: AnimatedSelectOption<string>[] = spkModels.map((m) => ({
              value: m.id,
              label: m.name,
              meta: m.downloaded ? t("transcript.denoiseReady") : t("transcript.denoiseMissing"),
            }));

            return (
              <div className="relative">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setDiarizationOpen((v) => !v)}
                  title={t("transcript.diarizationTitle")}
                  aria-expanded={diarizationOpen}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95 disabled:opacity-50 ${
                    diarizationEnabled && spkReady
                      ? "border-mint/70 bg-mint/15 text-charcoal hover:bg-mint/25 dark:border-mint/45 dark:bg-mint/15 dark:text-mint dark:hover:bg-mint/25"
                      : diarizationEnabled && !spkReady
                        ? "border-honey bg-cream/60 text-charcoal hover:bg-cream dark:border-honey/50 dark:bg-honey/15 dark:text-honey"
                        : "border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/65 dark:hover:text-white"
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>{t("transcript.diarizationLabel")}</span>
                </button>
                <AnimatedDropdown
                  open={diarizationOpen}
                align="left"
                  onClose={() => setDiarizationOpen(false)}
                  className="w-72 p-2.5"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-charcoal dark:text-white">
                      {t("transcript.diarizationEnable")}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={diarizationEnabled}
                      onClick={() => setDiarizationEnabled(!diarizationEnabled)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                        diarizationEnabled
                          ? "border-mint bg-mint"
                          : "border-charcoal/20 bg-charcoal/15 dark:border-muted/40 dark:bg-charcoal"
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                          diarizationEnabled ? "translate-x-4" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>

                  {spkOptions.length > 0 && (
                    <div className="space-y-1">
                      <span className="block text-[10px] font-medium text-muted dark:text-white/60">
                        {t("transcript.diarizationModelLabel")}
                      </span>
                      <AnimatedSelect
                        value={activeSpkModel?.id ?? diarizationModelId}
                        onChange={(val) => setDiarizationModelId(val)}
                        options={spkOptions}
                        className="w-full"
                        menuMinWidth={250}
                      />
                    </div>
                  )}

                  {activeSpkModel && !spkReady && (
                    <div className="mt-2 rounded-lg border border-honey/60 bg-cream/60 p-2 text-[10px] leading-relaxed text-charcoal dark:border-honey/40 dark:bg-honey/15 dark:text-honey">
                      <p>{t("transcript.diarizationDownloadHint")}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setDiarizationOpen(false);
                          setShowModelModal(true);
                        }}
                        className="mt-1.5 inline-flex items-center rounded-md bg-honey px-2 py-1 text-[10px] font-semibold text-black transition hover:bg-cream"
                      >
                        {t("transcript.denoiseOpenModels")}
                      </button>
                    </div>
                  )}
                </AnimatedDropdown>
              </div>
            );
          })()}

          {/* Optional LLM Context Proofreading (OpenAI-compatible / Ollama) */}
          <div className="relative">
            <button
              type="button"
              disabled={isRunning || segments.length === 0}
              onClick={() => setProofreadOpen((v) => !v)}
              title={t("transcript.proofreadTitle")}
              aria-expanded={proofreadOpen}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95 disabled:opacity-50 ${
                proofreadOpen
                  ? "border-mint/70 bg-mint/15 text-charcoal dark:border-mint/45 dark:bg-mint/15 dark:text-mint"
                  : "border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/65 dark:hover:text-white"
              }`}
            >
              {isProofreading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              <span>{t("transcript.proofreadLabel")}</span>
            </button>
            <AnimatedDropdown
              open={proofreadOpen}
                align="left"
              onClose={() => setProofreadOpen(false)}
              className="w-80 p-3"
            >
              {(() => {
                const providers = [
                  { id: "ollama", label: "Ollama", meta: t("transcript.proofreadProviderLocalFree"), baseUrl: "http://localhost:11434/v1", model: "qwen2.5:7b" },
                  { id: "lmstudio", label: "LM Studio", meta: t("transcript.proofreadProviderLocalFree"), baseUrl: "http://localhost:1234/v1", model: "local-model" },
                  { id: "gemini", label: "Google Gemini", meta: t("transcript.proofreadProviderFreeTier"), baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
                  { id: "groq", label: "Groq", meta: t("transcript.proofreadProviderFreeTier"), baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
                  { id: "siliconflow", label: "SiliconFlow", meta: t("transcript.proofreadProviderFreeTier"), baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-7B-Instruct" },
                  { id: "openrouter", label: "OpenRouter", meta: t("transcript.proofreadProviderFreeTier"), baseUrl: "https://openrouter.ai/api/v1", model: "meta-llama/llama-3.3-70b-instruct:free" },
                  { id: "deepseek", label: "DeepSeek", meta: t("transcript.proofreadProviderPaid"), baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
                  { id: "dashscope", label: "Qwen (DashScope)", meta: t("transcript.proofreadProviderPaid"), baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
                  { id: "openai", label: "OpenAI", meta: t("transcript.proofreadProviderPaid"), baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
                ];
                let normUrl = llmBaseUrl.trim(); while (normUrl.endsWith("/")) normUrl = normUrl.slice(0, -1); const matched = providers.find((p) => p.baseUrl === normUrl);
                const presetOptions: AnimatedSelectOption<string>[] = [
                  ...providers.map((p) => ({ value: p.id, label: p.label, meta: p.meta })),
                  { value: "custom", label: t("transcript.proofreadProviderCustom") },
                ];
                return (
                  <div className="space-y-2">
                    <div>
                      <label className="mb-0.5 block text-[10px] font-medium text-muted dark:text-white/60">
                        {t("transcript.proofreadProvider")}
                      </label>
                      <AnimatedSelect
                        value={matched?.id ?? "custom"}
                        onChange={(id) => {
                          const p = providers.find((item) => item.id === id);
                          if (p) {
                            setLlmBaseUrl(p.baseUrl);
                            setLlmModel(p.model);
                          }
                        }}
                        options={presetOptions}
                        className="w-full"
                        menuMinWidth={270}
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] font-medium text-muted dark:text-white/60">
                        {t("transcript.proofreadBaseUrl")}
                      </label>
                  <input
                    type="text"
                    value={llmBaseUrl}
                    onChange={(e) => setLlmBaseUrl(e.target.value)}
                    placeholder="http://localhost:11434/v1"
                    className="w-full rounded-lg border border-charcoal/15 bg-white px-2 py-1 text-xs text-charcoal outline-none focus:border-mint dark:border-muted/35 dark:bg-black/50 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-medium text-muted dark:text-white/60">
                    {t("transcript.proofreadModel")}
                  </label>
                  <input
                    type="text"
                    value={llmModel}
                    onChange={(e) => setLlmModel(e.target.value)}
                    placeholder="qwen2.5:7b"
                    className="w-full rounded-lg border border-charcoal/15 bg-white px-2 py-1 text-xs text-charcoal outline-none focus:border-mint dark:border-muted/35 dark:bg-black/50 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-medium text-muted dark:text-white/60">
                    {t("transcript.proofreadApiKey")}
                  </label>
                  <input
                    type="password"
                    value={llmApiKey}
                    onChange={(e) => setLlmApiKey(e.target.value)}
                    placeholder="sk-..."
                    className="w-full rounded-lg border border-charcoal/15 bg-white px-2 py-1 text-xs text-charcoal outline-none focus:border-mint dark:border-muted/35 dark:bg-black/50 dark:text-white"
                  />
                </div>

                <button
                  type="button"
                  disabled={isProofreading || segments.length === 0}
                  onClick={() => void handleRunProofread()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-mint px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-mint/85 disabled:opacity-50"
                >
                  {isProofreading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>{t("transcript.proofreadRunning")}</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-3.5 w-3.5" />
                      <span>{t("transcript.proofreadRun")}</span>
                    </>
                  )}
                </button>

                {proofreadStatus && (
                  <p className="text-[11px] font-medium text-charcoal dark:text-mint">
                    {proofreadStatus}
                  </p>
                )}
                {proofreadError && (
                  <p className="break-words text-[10px] leading-relaxed text-crimson dark:text-softred">
                    {proofreadError}
                  </p>
                )}
                  </div>
                );
              })()}
            </AnimatedDropdown>
          </div>

          {/* Dynamic GPU Load Limit selector (adjustable live mid-transcription) */}
          {useGpu && (
            <AnimatedSelect
              value={gpuLoadLimitPercent}
              onChange={(val) => void handleGpuLoadLimitChange(val)}
              options={gpuLimitSelectOptions}
              title={t("transcript.gpuLimitTitle")}
              ariaLabel={t("transcript.gpuLimitAria")}
              menuMinWidth={150}
              leadingIcon={
                <Gauge
                  className={`h-3.5 w-3.5 shrink-0 ${
                    gpuLoadLimitPercent < 100
                      ? "text-charcoal dark:text-mint"
                      : "text-muted dark:text-white/60"
                  }`}
                />
              }
              triggerClassName={
                gpuLoadLimitPercent < 100
                  ? "!border-mint/70 !bg-mint/15 !text-charcoal hover:!border-mint dark:!border-mint/45 dark:!bg-mint/15 dark:!text-mint"
                  : ""
              }
            />
          )}

          {/* Start / Pause / Resume / Cancel buttons */}
          {isRunning ? (
            <div className="flex items-center gap-1.5">
              {isPaused ? (
                <button
                  type="button"
                  onClick={() => void handleResumeTranscribe()}
                  className="inline-flex items-center gap-1 rounded-lg bg-mint px-2.5 py-1.5 text-xs font-semibold text-black transition hover:bg-mint/85"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  {t("transcript.resume")}
                </button>
              ) : isPausing ? (
                <button
                  type="button"
                  disabled
                  className="inline-flex cursor-not-allowed items-center gap-1 rounded-lg border border-honey bg-cream/70 px-2.5 py-1.5 text-xs font-medium text-charcoal opacity-80 dark:border-honey/45 dark:bg-honey/15 dark:text-honey"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t("transcript.pausing")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePauseTranscribe()}
                  className="inline-flex items-center gap-1 rounded-lg border border-honey bg-cream/70 px-2.5 py-1.5 text-xs font-medium text-charcoal transition hover:bg-cream dark:border-honey/45 dark:bg-honey/15 dark:text-honey dark:hover:bg-honey/25"
                >
                  <Pause className="h-3.5 w-3.5" />
                  {t("transcript.pause")}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCancelTranscribe()}
                title={t("transcript.stopTitle")}
                className="inline-flex items-center gap-1 rounded-lg bg-crimson px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-crimson/85"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                {t("transcript.stop")}
              </button>
            </div>
          ) : selectedModel && !selectedModel.downloaded && !hasCachedTranscript ? (
            <ShimmerButton
              type="button"
              onClick={() => setShowModelModal(true)}
              className="rounded-lg px-3.5 py-1.5 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t("transcript.goDownloadModel")}
            </ShimmerButton>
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-honey bg-cream/70 px-3 py-1.5 text-xs font-medium text-charcoal transition hover:bg-cream active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-honey/45 dark:bg-honey/15 dark:text-honey dark:hover:bg-honey/25"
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
                className="inline-flex items-center gap-1 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1.5 text-xs font-medium text-charcoal transition hover:border-crimson/50 hover:bg-softred/15 hover:text-crimson active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/80 dark:hover:border-crimson/50 dark:hover:bg-crimson/15 dark:hover:text-softred"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t("transcript.deleteBtn")}</span>
              </button>
            </div>
          ) : (
            <ShimmerButton
              type="button"
              onClick={() => void handleStartTranscribe(false)}
              disabled={!media || isDecoding || isLoadingCache}
              className="rounded-lg px-3.5 py-1.5 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t("transcript.generateTranscript")}
            </ShimmerButton>
          )}
        </div>

        {/* Selected model suitable-language & compute badge hint bar */}
        {selectedModel && selectedModelMeta && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-charcoal/12 bg-charcoal/[0.02] px-2.5 py-1.5 text-[11px] dark:border-muted/30 dark:bg-charcoal/35">
            <span className="inline-flex items-center gap-1.5 text-charcoal dark:text-white/80">
              <Languages className="h-3.5 w-3.5 shrink-0 text-mint" />
              <span className="text-muted dark:text-white/55">
                {t("transcript.suitableLanguages")}
              </span>
              <span className="font-medium text-black dark:text-white">
                {selectedModelMeta.supported_languages}
              </span>
            </span>
            <span className="inline-flex items-center gap-2 text-muted dark:text-white/60">
              <span className="rounded bg-mint/20 px-1.5 py-0.5 text-[10px] font-medium text-charcoal dark:bg-mint/15 dark:text-mint">
                {selectedModelMeta.gpu_support}
              </span>
              <span>{selectedModelMeta.recommended_for}</span>
            </span>
          </div>
        )}

        {/* Quick-switch pills bar for all cached transcripts of this video */}
        {media && cachedTranscripts.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-charcoal/12 bg-charcoal/[0.02] px-2.5 py-1.5 text-[11px] dark:border-muted/30 dark:bg-charcoal/35">
            <span className="shrink-0 text-muted dark:text-white/60">
              {t("transcript.cachedPillsLabel")}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {cachedTranscripts.map((meta) => {
                const isCurrent =
                  meta.model_id === selectedModelId &&
                  meta.language === selectedLanguage;
                const modelName = formatCachedModelLabel(meta.model_id);
                const langShort = getShortLanguageLabel(meta.language, locale);
                return (
                  <div
                    key={`${meta.model_id}::${meta.language}`}
                    className={`inline-flex items-center rounded-full border text-[11px] font-medium transition ${
                      isCurrent
                        ? "border-mint bg-mint/20 text-black dark:border-mint/60 dark:bg-mint/15 dark:text-mint"
                        : "border-charcoal/20 bg-white text-charcoal hover:border-charcoal/40 hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/80 dark:hover:border-muted/70 dark:hover:text-white"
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
                        <Check className="h-3 w-3 shrink-0 text-charcoal dark:text-mint" />
                      )}
                      <span>
                        {modelName} · {langShort} ·{" "}
                        {t("transcript.cachedCountSuffix", {
                          count: meta.segment_count,
                        })}
                      </span>
                      {meta.bookmarked_count > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-coral dark:text-honey">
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
                      className="mr-1 rounded-full p-0.5 text-muted transition hover:bg-softred/25 hover:text-crimson disabled:cursor-not-allowed disabled:opacity-40 dark:text-white/55 dark:hover:bg-crimson/20 dark:hover:text-softred"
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
        <AnimatedCollapse open={!isRunning && confirmAction?.type === "regenerate"}>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-honey bg-cream/70 px-3 py-2 text-xs text-charcoal dark:border-honey/45 dark:bg-honey/15 dark:text-honey">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-coral dark:text-honey" />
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
                className="rounded-md bg-coral px-2.5 py-1 text-[11px] font-semibold text-black transition hover:bg-coral/85 active:scale-95"
              >
                {t("transcript.confirmRegenerateBtn")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-md border border-charcoal/20 bg-white px-2.5 py-1 text-[11px] text-charcoal transition hover:bg-charcoal/6 hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/80 dark:hover:bg-charcoal dark:hover:text-white"
              >
                {t("transcript.cancelBtn")}
              </button>
            </div>
          </div>
        </AnimatedCollapse>

        <AnimatedCollapse open={!isRunning && confirmAction?.type === "delete"}>
          {confirmAction?.type === "delete" && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-crimson/45 bg-softred/15 px-3 py-2 text-xs text-crimson dark:border-crimson/45 dark:bg-crimson/15 dark:text-softred">
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-crimson dark:text-softred" />
                <span className="leading-relaxed">
                  {t("transcript.confirmDelete", {
                    model: formatCachedModelLabel(confirmAction.modelId),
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
                  className="rounded-md bg-crimson px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-crimson/85 active:scale-95"
                >
                  {t("transcript.confirmDeleteBtn")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="rounded-md border border-charcoal/20 bg-white px-2.5 py-1 text-[11px] text-charcoal transition hover:bg-charcoal/6 hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/80 dark:hover:bg-charcoal dark:hover:text-white"
                >
                  {t("transcript.cancelBtn")}
                </button>
              </div>
            </div>
          )}
        </AnimatedCollapse>

        {/* Status / Progress / Error banner */}
        {isRunning && (
          <div className="relative mt-2.5 overflow-hidden rounded-xl border border-charcoal/15 bg-charcoal/[0.02] px-2.5 py-2 dark:border-muted/30 dark:bg-charcoal/35">
            {!isPaused && (
              <BorderBeam
                durationSec={3.6}
                color={isPausing ? "#FFD893" : "#5ADF9F"}
                borderWidth={1.5}
              />
            )}
            <div
              className={`mb-1.5 flex items-center justify-between gap-2 text-xs ${
                isPaused || isPausing
                  ? "text-charcoal dark:text-honey"
                  : "text-charcoal dark:text-mint"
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
                  <span className="shrink-0 rounded bg-cream/80 px-1.5 py-0.5 text-[10px] font-medium text-charcoal ring-1 ring-honey dark:bg-honey/15 dark:text-honey dark:ring-honey/40">
                    {t("transcript.pausedGpuReleased")}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {!isPaused && !isPausing && useGpu && gpuLoadLimitPercent < 100 && (
                  <span className="rounded bg-mint/20 px-1.5 py-0.5 text-[10px] font-medium text-charcoal ring-1 ring-mint/60 dark:bg-mint/15 dark:text-mint dark:ring-mint/35">
                    {t("transcript.throttleBadge", { percent: gpuLoadLimitPercent })}
                  </span>
                )}
                <NumberTicker
                  value={Math.round(asrProgress * 100)}
                  suffix="%"
                  className="font-mono font-medium"
                />
              </span>
            </div>
            <AnimatedProgressBar
              progress={asrProgress}
              tone={isPaused || isPausing ? "honey" : "mint"}
              paused={isPaused}
            />
          </div>
        )}

        {!isRunning && asrError && (
          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-crimson/40 bg-softred/15 px-3 py-2 text-xs text-crimson dark:border-crimson/45 dark:bg-crimson/15 dark:text-softred">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="leading-relaxed">{asrError}</div>
              {decodedAudio && (
                <div className="text-[11px] font-medium text-charcoal dark:text-mint">
                  {t("transcript.audioCachePreservedHint")}
                </div>
              )}
            </div>
          </div>
        )}

        {!isRunning &&
          !asrError &&
          (hasCachedTranscript || (asrStage === "done" && segments.length > 0)) && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-mint/50 bg-mint/15 px-2.5 py-1.5 text-[11px] text-charcoal dark:border-mint/35 dark:bg-mint/12 dark:text-mint">
              <span className="truncate">
                {fromCache
                  ? `${t("transcript.cachedLoaded", {
                      model: formatCachedModelLabel(selectedModelId),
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
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 text-[11px] text-muted transition hover:bg-charcoal/8 hover:text-black dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <ChevronUp className="h-3.5 w-3.5" />
            <span>{t("transcript.collapsePanel")}</span>
          </button>
        </div>
      </div>
      </AnimatedCollapse>

      {/* Search, filter & export bar */}
      <div className="flex items-center gap-2 border-b border-charcoal/12 bg-charcoal/[0.02] px-3 py-2 dark:border-muted/30 dark:bg-black">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted dark:text-white/45" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("transcript.searchPlaceholder")}
            className="w-full rounded-lg border border-charcoal/20 bg-white py-1 pr-7 pl-8 text-xs text-black placeholder-muted outline-none focus:border-mint dark:border-muted/35 dark:bg-charcoal/50 dark:text-white dark:placeholder-white/45"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted hover:text-black dark:text-white/50 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          onClick={() => setBookmarkedOnly(!bookmarkedOnly)}
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
            bookmarkedOnly
              ? "bg-cream text-charcoal ring-1 ring-honey dark:bg-honey/20 dark:text-honey dark:ring-honey/50"
              : "border border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/70 dark:hover:text-white"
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
              ? "bg-mint/25 text-black ring-1 ring-mint dark:bg-mint/20 dark:text-mint dark:ring-mint/50"
              : "border border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/70 dark:hover:text-white"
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

        <button
          type="button"
          onClick={() => setShowFurigana(!showFurigana)}
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
            showFurigana
              ? "bg-mint/25 text-black ring-1 ring-mint dark:bg-mint/20 dark:text-mint dark:ring-mint/50"
              : "border border-charcoal/20 bg-white text-muted hover:text-black dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/70 dark:hover:text-white"
          }`}
          title={
            showFurigana
              ? t("transcript.furiganaOnTitle")
              : t("transcript.furiganaOffTitle")
          }
        >
          <Languages className="h-3.5 w-3.5" />
          <span>{t("transcript.furigana")}</span>
        </button>

        {/* Export dropdown */}
        <div className="relative">
          <button
            onClick={() => setExportMenuOpen((v) => !v)}
            disabled={segments.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1 text-xs text-charcoal transition hover:border-charcoal/40 hover:text-black active:scale-95 disabled:opacity-40 dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/80 dark:hover:border-muted/65 dark:hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            {t("transcript.exportBtn")}
          </button>
          <AnimatedDropdown
            open={exportMenuOpen}
            onClose={() => setExportMenuOpen(false)}
            className="min-w-[10.5rem]"
          >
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
                className="w-full whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-xs text-charcoal transition hover:bg-mint/15 hover:text-black dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-white"
              >
                {label}
              </button>
            ))}
          </AnimatedDropdown>
        </div>
      </div>

      {/* Inline guidance when Furigana is enabled but no Vibrato dictionary is installed */}
      <AnimatedCollapse
        open={showFurigana && furiganaStatus !== null && !furiganaStatus.available}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-honey bg-cream/70 px-3 py-2 text-xs text-charcoal dark:border-honey/40 dark:bg-honey/15 dark:text-honey">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-coral dark:text-honey" />
            <span className="leading-relaxed">{t("transcript.furiganaNeedDict")}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowModelModal(true)}
            className="shrink-0 rounded-md bg-mint px-2.5 py-1 text-[11px] font-semibold text-black transition hover:bg-mint/85 active:scale-95"
          >
            {t("transcript.furiganaDownloadBtn")}
          </button>
        </div>
      </AnimatedCollapse>

      {/* Transcript virtual list */}
      <div className="relative flex-1 overflow-hidden">
        {filteredSegments.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center">
            {isLoadingCache && segments.length === 0 ? (
              <div className="inline-flex items-center gap-2 text-sm font-medium text-charcoal dark:text-white/80">
                <Loader2 className="h-4 w-4 animate-spin text-mint" />
                <span>{t("transcript.loadingCache")}</span>
              </div>
            ) : !media ? (
              <>
                <div className="text-sm font-medium text-charcoal dark:text-white/80">
                  {t("transcript.emptyNoMediaTitle")}
                </div>
                <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-muted dark:text-white/55">
                  {t("transcript.emptyNoMediaSub")}
                </p>
              </>
            ) : isPaused ? (
              <div className="text-sm font-medium text-charcoal dark:text-white/80">
                {t("transcript.emptyAsrPaused")}
              </div>
            ) : isRunning ? (
              <div className="text-sm font-medium text-charcoal dark:text-white/80">
                {asrStage === "starting"
                  ? t("transcript.emptyAsrStarting")
                  : t("transcript.emptyAsrRunning")}
              </div>
            ) : segments.length > 0 ? (
              <div className="text-sm font-medium text-charcoal dark:text-white/80">
                {t("transcript.emptyFilterNoMatch")}
              </div>
            ) : (
              <>
                <div className="text-sm font-medium text-black dark:text-white">
                  {t("transcript.emptyUncachedTitle", {
                    model: selectedModel?.name ?? selectedModelId,
                    lang: getShortLanguageLabel(selectedLanguage, locale),
                  })}
                </div>
                {cachedTranscripts.length > 0 ? (
                  <p className="mt-2 max-w-sm text-xs leading-relaxed text-muted dark:text-white/65">
                    {t("transcript.emptyUncachedOtherHint", {
                      count: cachedTranscripts.length,
                    })}
                  </p>
                ) : (
                  <p className="mt-2 max-w-sm text-xs leading-relaxed text-muted dark:text-white/55">
                    {t("transcript.emptyUncachedDefaultHint")}
                  </p>
                )}
                <div className="mt-4">
                  {selectedModel && !selectedModel.downloaded ? (
                    <ShimmerButton
                      type="button"
                      onClick={() => setShowModelModal(true)}
                      className="rounded-lg px-4 py-2 text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {t("transcript.goDownloadModel")}
                    </ShimmerButton>
                  ) : (
                    <ShimmerButton
                      type="button"
                      disabled={isDecoding}
                      onClick={() => void handleStartTranscribe(false)}
                      className="rounded-lg px-4 py-2 text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {t("transcript.generateNow")}
                    </ShimmerButton>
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
                const isEditing = editingIndex === seg.segment_index;
                const isNoteOpen = noteOpenIndex === seg.segment_index;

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
                    <TranscriptRow
                      seg={seg}
                      locale={locale}
                      t={t}
                      isActive={seg.segment_index === activeSegIdx}
                      isLooped={seg.segment_index === loopSentenceIndex}
                      isEditing={isEditing}
                      editText={isEditing ? editText : ""}
                      isNoteOpen={isNoteOpen}
                      noteDraft={isNoteOpen ? noteDraft : ""}
                      isCopied={copiedIndex === seg.segment_index}
                      showFurigana={showFurigana}
                      rubyTokens={furiganaMap[seg.segment_index]}
                      onSeek={requestSeek}
                      onToggleLoop={handleRowToggleLoop}
                      onToggleBookmark={handleRowToggleBookmark}
                      onStartEdit={handleRowStartEdit}
                      onChangeEditText={setEditText}
                      onCancelEdit={handleRowCancelEdit}
                      onSaveEdit={handleRowSaveEdit}
                      onToggleNote={handleRowToggleNote}
                      onChangeNoteDraft={setNoteDraft}
                      onCloseNote={handleRowCloseNote}
                      onSaveNote={handleRowSaveNote}
                      onCopy={handleRowCopy}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Floating Liquid Glass "back to active sentence" button */}
        <AnimatePresence>
          {!autoScroll && nearestFilteredRow >= 0 && (
            <motion.button
              initial={{ opacity: 0, y: 12, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.94 }}
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              transition={TRANSITION_FAST}
              onClick={() => {
                setAutoScroll(true);
                scrollToRowCentered(nearestFilteredRow, true);
              }}
              className="liquid-glass-pill absolute right-5 bottom-4 inline-flex items-center gap-1.5 rounded-full border border-white/40 px-3.5 py-1.5 text-xs font-semibold text-black"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {t("transcript.jumpToCurrent")}
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
});
