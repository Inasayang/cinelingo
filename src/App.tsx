import React, { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  AudioLines,
  Copy,
  Cpu,
  FolderOpen,
  History,
  Keyboard,
  Minus,
  Settings,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { ShortcutsModal } from "./components/LearningTools/ShortcutsModal";
import { ModelManagerModal } from "./components/ModelManager/ModelManagerModal";
import { SettingsModal } from "./components/Settings/SettingsModal";
import { TranscriptPanel } from "./components/TranscriptPanel/TranscriptPanel";
import { AnimatedDropdown } from "./components/ui/AnimatedPrimitives";
import { LiquidGlassDefs, LiquidGlassSurface } from "./components/ui/LiquidGlass";
import { ToastHost } from "./components/ui/ToastHost";
import { BorderBeam } from "./components/ui/MagicEffects";
import { VideoPlayer } from "./components/VideoPlayer/VideoPlayer";
import { useI18n } from "./i18n";
import { api, events, pickVideoFile } from "./services/tauri";
import {
  applyFontToDom,
  applyOverlaySubtitleScaleToDom,
  applyTranscriptSubtitleScaleToDom,
  applyLocaleToDom,
  applyThemeToDom,
  useAppStore,
} from "./stores/appStore";
import { TRANSITION_MODAL } from "./utils/motion";
import { extractFileExtension, formatTime } from "./utils/time";
import type { ModelDownloadProgressEvent, TranscriptSegment } from "./types";

export const App: React.FC = () => {
  const { locale, t } = useI18n();
  const theme = useAppStore((s) => s.theme);
  const fontFamily = useAppStore((s) => s.fontFamily);
  const overlaySubtitleScale = useAppStore((s) => s.overlaySubtitleScale);
  const transcriptSubtitleScale = useAppStore((s) => s.transcriptSubtitleScale);

  const media = useAppStore((s) => s.media);
  const recentVideos = useAppStore((s) => s.recentVideos);
  const modelsOverview = useAppStore((s) => s.modelsOverview);

  const setMedia = useAppStore((s) => s.setMedia);
  const setCachedTranscripts = useAppStore((s) => s.setCachedTranscripts);
  const bumpCacheRefreshToken = useAppStore((s) => s.bumpCacheRefreshToken);
  const setRecentVideos = useAppStore((s) => s.setRecentVideos);
  const setModelsOverview = useAppStore((s) => s.setModelsOverview);
  const setAudioCacheDirInfo = useAppStore((s) => s.setAudioCacheDirInfo);
  const setEmbeddedSubtitleTracks = useAppStore((s) => s.setEmbeddedSubtitleTracks);
  const setSelectedModelId = useAppStore((s) => s.setSelectedModelId);
  const setSelectedLanguage = useAppStore((s) => s.setSelectedLanguage);
  const setGpuLoadLimitPercent = useAppStore((s) => s.setGpuLoadLimitPercent);
  const setMinimizeToTray = useAppStore((s) => s.setMinimizeToTray);
  const pushToast = useAppStore((s) => s.pushToast);
  const setShowModelModal = useAppStore((s) => s.setShowModelModal);
  const setShowShortcutsModal = useAppStore((s) => s.setShowShortcutsModal);
  const setShowSettingsModal = useAppStore((s) => s.setShowSettingsModal);
  const appendSegmentsBatch = useAppStore((s) => s.appendSegmentsBatch);
  const updateAsrStatus = useAppStore((s) => s.updateAsrStatus);
  const completeAsrTask = useAppStore((s) => s.completeAsrTask);
  const failAsrTask = useAppStore((s) => s.failAsrTask);
  const updateDecodeStatus = useAppStore((s) => s.updateDecodeStatus);
  const completeDecodeTask = useAppStore((s) => s.completeDecodeTask);
  const failDecodeTask = useAppStore((s) => s.failDecodeTask);
  const updateDownloadProgress = useAppStore((s) => s.updateDownloadProgress);

  const [leftRatio, setLeftRatio] = useState(55);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const leftPaneRef = useRef<HTMLElement | null>(null);
  const rightPaneRef = useRef<HTMLElement | null>(null);
  const dragRatioRef = useRef<number>(55);

  const loadInitialData = useCallback(async () => {
    try {
      const [overview, recents, gpuLimit, audioCacheInfo, minimizeToTray] = await Promise.all([
        api.listModels(),
        api.getRecentVideos(),
        api.getAsrGpuLoadLimit().catch(() => 100),
        api.getAudioCacheDirInfo().catch(() => null),
        api.getMinimizeToTray().catch(() => false),
      ]);
      setModelsOverview(overview);
      setRecentVideos(recents);
      setGpuLoadLimitPercent(gpuLimit);
      setMinimizeToTray(minimizeToTray);
      if (audioCacheInfo) {
        setAudioCacheDirInfo(audioCacheInfo);
      }

      // Prefer an already downloaded ASR model as default selection
      const downloadedAsr = overview.models.find((m) => !m.is_vad && m.downloaded);
      if (downloadedAsr) {
        setSelectedModelId(downloadedAsr.id);
      }
    } catch (err) {
      console.error("Failed to initialize CineLingo:", err);
    }
  }, [
    setAudioCacheDirInfo,
    setGpuLoadLimitPercent,
    setMinimizeToTray,
    setModelsOverview,
    setRecentVideos,
    setSelectedModelId,
  ]);

  const openVideoPath = useCallback(
    async (filePath: string) => {
      setRecentOpen(false);
      await api.cancelTranscription().catch(() => {});
      await api.cancelAudioDecode().catch(() => {});
      const opened = await api.openMediaFile(filePath);
      setMedia(opened);
      if (opened.last_model_id) {
        setSelectedModelId(opened.last_model_id);
        setSelectedLanguage(opened.last_language ?? "auto");
      } else if (opened.cached_transcripts && opened.cached_transcripts.length > 0) {
        setSelectedModelId(opened.cached_transcripts[0].model_id);
        setSelectedLanguage(opened.cached_transcripts[0].language);
      } else if (opened.last_language) {
        setSelectedLanguage(opened.last_language);
      }
      const recents = await api.getRecentVideos().catch(() => []);
      setRecentVideos(recents);
      void api
        .listMp4SubtitleTracks(filePath)
        .then((tracks) => {
          if (useAppStore.getState().media?.file_hash === opened.file_hash) {
            setEmbeddedSubtitleTracks(tracks);
          }
        })
        .catch(() => {});
    },
    [
      setEmbeddedSubtitleTracks,
      setMedia,
      setRecentVideos,
      setSelectedLanguage,
      setSelectedModelId,
    ]
  );

  const handleOpenFileDialog = useCallback(async () => {
    const selected = await pickVideoFile({
      title: t("dialog.pickVideoTitle"),
      filterName: t("dialog.pickVideoFilter"),
    });
    if (selected) {
      await openVideoPath(selected);
    }
  }, [openVideoPath, t]);

  // Sync theme, locale, and display font to DOM on mount and whenever changed
  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    applyLocaleToDom(locale);
  }, [locale]);

  useEffect(() => {
    applyFontToDom(fontFamily);
  }, [fontFamily]);

  useEffect(() => { applyOverlaySubtitleScaleToDom(overlaySubtitleScale); }, [overlaySubtitleScale]);
  useEffect(() => { applyTranscriptSubtitleScaleToDom(transcriptSubtitleScale); }, [transcriptSubtitleScale]);

  const handleOpenFileClick = useCallback(() => {
    void handleOpenFileDialog();
  }, [handleOpenFileDialog]);

  const handleOpenRecentClick = useCallback(
    (filePath: string) => {
      void openVideoPath(filePath);
    },
    [openVideoPath]
  );

  const handleDeleteRecentVideo = useCallback(
    async (e: React.MouseEvent, fileHash: string) => {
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
    },
    [setRecentVideos]
  );

  // Sync maximized state for custom titlebar restore/maximize icon
  useEffect(() => {
    let active = true;
    const appWindow = getCurrentWindow();
    const syncMaximized = () => {
      void appWindow
        .isMaximized()
        .then((max) => {
          if (active) setIsMaximized(max);
        })
        .catch(() => {});
    };
    syncMaximized();
    const unlistenResize = appWindow.onResized(syncMaximized).catch(() => () => {});
    return () => {
      active = false;
      void unlistenResize.then((fn) => fn());
    };
  }, []);

  const handleMinimizeWindow = useCallback(() => {
    const win = getCurrentWindow();
    if (useAppStore.getState().minimizeToTray) {
      void win.hide().catch(() => {});
    } else {
      void win.minimize().catch(() => {});
    }
  }, []);

  const handleToggleMaximizeWindow = useCallback(() => {
    void getCurrentWindow()
      .toggleMaximize()
      .then(() => getCurrentWindow().isMaximized())
      .then((max) => setIsMaximized(max))
      .catch(() => {});
  }, []);

  const handleCloseWindow = useCallback(() => {
    void getCurrentWindow().close().catch(() => {});
  }, []);

  // Initial load + Tauri event subscriptions (with rAF batching for high-frequency streams)
  useEffect(() => {
    void loadInitialData();

    let pendingTaskId: string | null = null;
    let pendingSegments: TranscriptSegment[] = [];
    let segmentRafId: number | null = null;

    const flushPendingSegments = () => {
      if (segmentRafId !== null) {
        window.cancelAnimationFrame(segmentRafId);
        segmentRafId = null;
      }
      if (pendingSegments.length === 0) return;
      const batch = pendingSegments;
      const batchTaskId = pendingTaskId;
      pendingSegments = [];
      if (batchTaskId && useAppStore.getState().activeTaskId === batchTaskId) {
        appendSegmentsBatch(batch);
      }
    };

    const pendingDownloads = new Map<string, ModelDownloadProgressEvent>();
    let downloadRafId: number | null = null;

    const flushPendingDownloads = () => {
      if (downloadRafId !== null) {
        window.cancelAnimationFrame(downloadRafId);
        downloadRafId = null;
      }
      if (pendingDownloads.size === 0) return;
      for (const ev of pendingDownloads.values()) {
        updateDownloadProgress(ev);
      }
      pendingDownloads.clear();
    };

    const unlisteners: Promise<() => void>[] = [
      events.onAsrStatus((ev) => {
        if (ev.stage === "cancelled") {
          pendingSegments = [];
          pendingTaskId = null;
        }
        updateAsrStatus(ev.task_id, ev.stage, ev.message, ev.progress);
        if (ev.stage === "cancelled") {
          bumpCacheRefreshToken();
        }
      }),
      events.onAsrSegment((ev) => {
        if (useAppStore.getState().activeTaskId !== ev.task_id) return;
        if (pendingTaskId !== ev.task_id) {
          pendingSegments = [];
          pendingTaskId = ev.task_id;
        }
        pendingSegments.push(ev.segment);
        if (segmentRafId === null) {
          segmentRafId = window.requestAnimationFrame(flushPendingSegments);
        }
      }),
      events.onAsrDone((ev) => {
        flushPendingSegments();
        completeAsrTask(ev.task_id, ev.elapsed_sec, ev.from_cache);
        if (!ev.from_cache) { pushToast({ title: t("toast.asrDoneTitle"), message: t("toast.asrDoneBody", { sec: ev.elapsed_sec.toFixed(1) }), variant: "success" }); }
        void api.getRecentVideos().then(setRecentVideos).catch(() => {});
        const currentHash = useAppStore.getState().media?.file_hash;
        if (currentHash) {
          void api
            .listVideoTranscripts(currentHash)
            .then((list) => {
              if (useAppStore.getState().media?.file_hash === currentHash) {
                setCachedTranscripts(list);
              }
            })
            .catch(() => {});
        }
      }),
      events.onAsrError((ev) => {
        pendingSegments = [];
        pendingTaskId = null;
        failAsrTask(ev.task_id, ev.message);
        pushToast({ title: t("toast.asrErrorTitle"), message: ev.message, variant: "error" });
      }),
      events.onAudioDecodeStatus((ev) => {
        updateDecodeStatus(ev.task_id, ev.stage, ev.message, ev.progress);
      }),
      events.onAudioDecodeDone((ev) => {
        completeDecodeTask(ev.file_hash, ev.info);
        pushToast({ title: t("toast.decodeDoneTitle"), message: t("toast.decodeDoneBody"), variant: "success" });
      }),
      events.onAudioDecodeError((ev) => {
        failDecodeTask(ev.task_id, ev.message);
        pushToast({ title: t("toast.decodeErrorTitle"), message: ev.message, variant: "error" });
      }),
      events.onModelDownloadProgress((ev) => {
        if (ev.status === "done" || ev.status === "cancelled" || ev.status === "error") {
          pendingDownloads.delete(ev.model_id);
          updateDownloadProgress(ev);
          if (ev.status === "done") {
            void api.listModels().then(setModelsOverview).catch(() => {});
            const modelName = useAppStore.getState().modelsOverview?.models.find((m) => m.id === ev.model_id)?.name ?? ev.model_id;
            pushToast({ title: t("toast.modelDoneTitle"), message: t("toast.modelDoneBody", { model: modelName }), variant: "success" });
          } else if (ev.status === "error") {
            pushToast({ title: t("toast.modelErrorTitle"), message: ev.error ?? ev.model_id, variant: "error" });
          }
          return;
        }
        pendingDownloads.set(ev.model_id, ev);
        if (downloadRafId === null) {
          downloadRafId = window.requestAnimationFrame(flushPendingDownloads);
        }
      }),
    ];

    // Native Tauri drag-and-drop for local video files
    const dragUnlisten = getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "over") {
          setIsDragOver(true);
        } else if (event.payload.type === "leave") {
          setIsDragOver(false);
        } else if (event.payload.type === "drop") {
          setIsDragOver(false);
          const firstPath = event.payload.paths[0];
          if (firstPath) {
            void openVideoPath(firstPath);
          }
        }
      })
      .catch(() => () => {});

    return () => {
      if (segmentRafId !== null) window.cancelAnimationFrame(segmentRafId);
      if (downloadRafId !== null) window.cancelAnimationFrame(downloadRafId);
      unlisteners.forEach((p) => void p.then((fn) => fn()));
      void dragUnlisten.then((fn) => fn());
    };
  }, [
    appendSegmentsBatch,
    bumpCacheRefreshToken,
    completeAsrTask,
    completeDecodeTask,
    failAsrTask,
    failDecodeTask,
    loadInitialData,
    openVideoPath,
    setCachedTranscripts,
    setModelsOverview,
    setRecentVideos,
    updateAsrStatus,
    updateDecodeStatus,
    updateDownloadProgress,
  ]);

  // Ref-driven split-pane drag: zero React re-renders during mousemove; commit once on mouseup
  useEffect(() => {
    if (!draggingSplit) return;
    dragRatioRef.current = leftRatio;
    const onMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = Math.max(30, Math.min(72, ((e.clientX - rect.left) / rect.width) * 100));
      dragRatioRef.current = pct;
      if (leftPaneRef.current) {
        leftPaneRef.current.style.width = `${pct}%`;
      }
      if (rightPaneRef.current) {
        rightPaneRef.current.style.width = `${100 - pct}%`;
      }
    };
    const onUp = () => {
      setLeftRatio(dragRatioRef.current);
      setDraggingSplit(false);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [draggingSplit]);

  const downloadedAsrCount = (modelsOverview?.models ?? []).filter(
    (m) => !m.is_vad && m.downloaded
  ).length;

  return (
    <MotionConfig reducedMotion="user">
    <div className="relative flex h-screen flex-col overflow-hidden bg-white text-charcoal dark:bg-black dark:text-white">
      <LiquidGlassDefs />

      {/* Compact Custom Liquid Glass Titlebar */}
      <header
        data-tauri-drag-region
        className="liquid-glass-header relative z-30 flex h-9 shrink-0 select-none items-center justify-between border-b border-charcoal/12 pl-3 pr-0 dark:border-muted/30"
      >
        <div
          data-tauri-drag-region="deep"
          className="flex min-w-0 flex-1 items-center gap-2 pr-3"
        >
          <div className="flex shrink-0 items-center gap-1.5">
            <motion.div
              whileHover={{ scale: 1.06, rotate: -3 }}
              whileTap={{ scale: 0.95 }}
              className="flex h-5 w-5 items-center justify-center rounded-md bg-mint text-black shadow-xs shadow-mint/30"
            >
              <AudioLines className="h-3 w-3" />
            </motion.div>
            <span className="text-xs font-semibold tracking-tight text-black dark:text-white">
              {t("app.title")}
            </span>
          </div>

          {media && (
            <>
              <span className="text-[11px] text-muted/50 dark:text-muted">/</span>
              <motion.span
                key={media.file_hash}
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                className="max-w-xs truncate text-[11px] font-medium text-muted md:max-w-md dark:text-white/70"
                title={media.file_path}
              >
                {media.file_name}
              </motion.span>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center">
          <div
            data-tauri-drag-region="false"
            className="flex items-center gap-1.5 pr-2"
          >
            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={() => void handleOpenFileDialog()}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-charcoal/15 bg-white px-2 text-[11px] font-medium text-charcoal shadow-2xs transition hover:border-mint hover:bg-mint/10 dark:border-muted/35 dark:bg-charcoal/50 dark:text-white dark:hover:border-mint/70 dark:hover:bg-charcoal/80"
            >
              <FolderOpen className="h-3 w-3 text-mint" />
              {t("app.openVideo")}
            </motion.button>

            {/* Recent Videos Dropdown */}
            <div className="relative">
              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={() => setRecentOpen((v) => !v)}
                className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] transition ${
                  recentOpen
                    ? "border-mint bg-mint/15 text-black dark:border-mint dark:bg-mint/15 dark:text-mint"
                    : "border-charcoal/15 bg-white text-muted hover:border-charcoal/30 hover:text-black dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/75 dark:hover:border-muted/60 dark:hover:text-white"
                }`}
              >
                <History className="h-3 w-3" />
                {t("app.recentStudy")}
              </motion.button>
              <AnimatedDropdown
                open={recentOpen}
                onClose={() => setRecentOpen(false)}
                className="w-80"
              >
                {recentVideos.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-muted dark:text-white/55">
                    {t("app.noRecentVideos")}
                  </div>
                ) : (
                  <div className="max-h-72 space-y-1 overflow-y-auto">
                    {recentVideos.map((v) => {
                      const ext = extractFileExtension(v.file_name);
                      const isMkvOrWarn = ext === "MKV" || ext === "AVI" || ext === "FLV";
                      return (
                        <div
                          key={v.file_hash}
                          className="group flex items-center gap-1 rounded-lg transition hover:bg-mint/15 dark:hover:bg-white/8"
                        >
                          <button
                            onClick={() => void openVideoPath(v.file_path)}
                            title={v.file_path}
                            className="flex min-w-0 flex-1 flex-col px-3 py-2 text-left"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="min-w-0 flex-1 truncate text-xs font-medium text-charcoal dark:text-white">
                                {v.file_name}
                              </span>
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
                            <span className="mt-0.5 text-[11px] text-muted dark:text-white/55">
                              {t("app.progress", { time: formatTime(v.last_position_sec) })}
                              {v.cached_models.length > 0 ? ` · ${t("app.cachedSubtitles")}` : ""}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => void handleDeleteRecentVideo(e, v.file_hash)}
                            title={t("app.deleteRecentVideo")}
                            aria-label={t("app.deleteRecentVideo")}
                            className="mr-2 shrink-0 rounded-md p-1.5 text-muted opacity-0 transition hover:bg-crimson/15 hover:text-crimson group-hover:opacity-100 focus:opacity-100 dark:text-white/50 dark:hover:bg-crimson/20 dark:hover:text-softred"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </AnimatedDropdown>
            </div>

            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={() => setShowModelModal(true)}
              className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition ${
                downloadedAsrCount > 0
                  ? "border-charcoal/15 bg-white text-charcoal hover:border-charcoal/30 dark:border-muted/35 dark:bg-charcoal/50 dark:text-white dark:hover:border-muted/60"
                  : "border-honey bg-cream/60 text-charcoal hover:bg-cream dark:border-honey/50 dark:bg-honey/15 dark:text-honey dark:hover:bg-honey/25"
              }`}
            >
              <Cpu className="h-3 w-3" />
              <span>{t("app.modelManager")}</span>
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  downloadedAsrCount > 0
                    ? "bg-mint shadow-[0_0_8px_rgba(90,223,159,0.75)]"
                    : "bg-honey animate-pulse"
                }`}
              />
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={() => setShowSettingsModal(true)}
              title={t("app.settings")}
              aria-label={t("app.settings")}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-charcoal/15 bg-white px-2 text-[11px] font-medium text-charcoal transition hover:border-mint hover:bg-mint/10 hover:text-black dark:border-muted/35 dark:bg-charcoal/50 dark:text-white dark:hover:border-mint/70 dark:hover:bg-charcoal/80"
            >
              <Settings className="h-3 w-3 text-mint" />
              <span>{t("app.settings")}</span>
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.94 }}
              onClick={() => setShowShortcutsModal(true)}
              title={t("app.shortcuts")}
              aria-label={t("app.shortcuts")}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-charcoal/15 bg-white text-muted transition hover:border-charcoal/30 hover:text-black dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/70 dark:hover:border-muted/60 dark:hover:text-white"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </motion.button>
          </div>

          <div className="h-4 w-px bg-charcoal/12 dark:bg-muted/35" />

          {/* Custom Window Controls (flush to top-right edge) */}
          <div
            data-tauri-drag-region="false"
            className="flex h-9 items-center"
          >
            <button
              type="button"
              onClick={handleMinimizeWindow}
              title={t("window.minimize")}
              aria-label={t("window.minimize")}
              className="flex h-9 w-10 items-center justify-center text-muted transition-colors hover:bg-charcoal/8 hover:text-black dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleToggleMaximizeWindow}
              title={isMaximized ? t("window.restore") : t("window.maximize")}
              aria-label={isMaximized ? t("window.restore") : t("window.maximize")}
              className="flex h-9 w-10 items-center justify-center text-muted transition-colors hover:bg-charcoal/8 hover:text-black dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-white"
            >
              {isMaximized ? (
                <Copy className="h-2.5 w-2.5 -scale-x-100" />
              ) : (
                <Square className="h-2.5 w-2.5" />
              )}
            </button>
            <button
              type="button"
              onClick={handleCloseWindow}
              title={t("window.close")}
              aria-label={t("window.close")}
              className="flex h-9 w-10 items-center justify-center text-muted transition-colors hover:bg-crimson hover:text-white dark:text-white/75 dark:hover:bg-crimson dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Resizable Split Workspace */}
      <main
        ref={splitContainerRef}
        className={`flex flex-1 overflow-hidden ${draggingSplit ? "select-none" : ""}`}
      >
        <section
          ref={leftPaneRef}
          style={{ width: `${leftRatio}%` }}
          className={`h-full min-w-0 ${draggingSplit ? "pointer-events-none" : ""}`}
        >
          <VideoPlayer
            onOpenFile={handleOpenFileClick}
            onOpenRecent={handleOpenRecentClick}
          />
        </section>

        {/* Resizable Splitter with subtle hover pill */}
        <div
          onMouseDown={() => setDraggingSplit(true)}
          title={t("app.splitResizeTitle")}
          className={`group relative w-1.5 shrink-0 cursor-col-resize transition-colors ${
            draggingSplit
              ? "bg-mint"
              : "bg-charcoal/10 hover:bg-mint/70 dark:bg-charcoal/80 dark:hover:bg-mint/70"
          }`}
        >
          <div
            className={`pointer-events-none absolute top-1/2 left-1/2 h-8 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity ${
              draggingSplit
                ? "bg-black opacity-100"
                : "bg-mint opacity-0 group-hover:opacity-100"
            }`}
          />
        </div>

        <section
          ref={rightPaneRef}
          style={{ width: `${100 - leftRatio}%` }}
          className={`h-full min-w-0 ${draggingSplit ? "pointer-events-none" : ""}`}
        >
          <TranscriptPanel />
        </section>
      </main>

      {/* Liquid Glass + BorderBeam Drag & Drop Overlay */}
      <AnimatePresence>
        {isDragOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-md dark:bg-black/65"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={TRANSITION_MODAL}
            >
              <LiquidGlassSurface
                variant="modal"
                className="relative overflow-hidden rounded-2xl border border-mint/60 px-12 py-9 text-center"
              >
                <BorderBeam durationSec={3.5} color="#5ADF9F" borderWidth={2} />
                <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-mint/20 text-charcoal dark:text-mint">
                  <FolderOpen className="h-7 w-7" />
                </div>
                <div className="text-base font-semibold text-black dark:text-white">
                  {t("app.dragOverlay")}
                </div>
              </LiquidGlassSurface>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ModelManagerModal />
      <SettingsModal />
      <ShortcutsModal />
      <ToastHost />
    </div>
    </MotionConfig>
  );
};

export default App;
