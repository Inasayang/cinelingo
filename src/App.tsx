import React, { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  AudioLines,
  Cpu,
  FolderOpen,
  History,
  Keyboard,
  Languages,
  Moon,
  Sun,
} from "lucide-react";
import { ShortcutsModal } from "./components/LearningTools/ShortcutsModal";
import { ModelManagerModal } from "./components/ModelManager/ModelManagerModal";
import { TranscriptPanel } from "./components/TranscriptPanel/TranscriptPanel";
import { VideoPlayer } from "./components/VideoPlayer/VideoPlayer";
import { UI_LOCALE_OPTIONS, useI18n, type UiLocale } from "./i18n";
import { api, events, pickVideoFile } from "./services/tauri";
import { applyLocaleToDom, applyThemeToDom, useAppStore } from "./stores/appStore";
import { formatTime } from "./utils/time";

export const App: React.FC = () => {
  const { locale, setLocale, t } = useI18n();
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);

  const media = useAppStore((s) => s.media);
  const recentVideos = useAppStore((s) => s.recentVideos);
  const modelsOverview = useAppStore((s) => s.modelsOverview);

  const setMedia = useAppStore((s) => s.setMedia);
  const setCachedTranscripts = useAppStore((s) => s.setCachedTranscripts);
  const bumpCacheRefreshToken = useAppStore((s) => s.bumpCacheRefreshToken);
  const setRecentVideos = useAppStore((s) => s.setRecentVideos);
  const setModelsOverview = useAppStore((s) => s.setModelsOverview);
  const setSelectedModelId = useAppStore((s) => s.setSelectedModelId);
  const setSelectedLanguage = useAppStore((s) => s.setSelectedLanguage);
  const setGpuLoadLimitPercent = useAppStore((s) => s.setGpuLoadLimitPercent);
  const setShowModelModal = useAppStore((s) => s.setShowModelModal);
  const setShowShortcutsModal = useAppStore((s) => s.setShowShortcutsModal);
  const appendSegment = useAppStore((s) => s.appendSegment);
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
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const loadInitialData = useCallback(async () => {
    try {
      const [overview, recents, gpuLimit] = await Promise.all([
        api.listModels(),
        api.getRecentVideos(),
        api.getAsrGpuLoadLimit().catch(() => 100),
      ]);
      setModelsOverview(overview);
      setRecentVideos(recents);
      setGpuLoadLimitPercent(gpuLimit);

      // Prefer an already downloaded ASR model as default selection
      const downloadedAsr = overview.models.find((m) => !m.is_vad && m.downloaded);
      if (downloadedAsr) {
        setSelectedModelId(downloadedAsr.id);
      }
    } catch (err) {
      console.error("Failed to initialize CineLingo:", err);
    }
  }, [setGpuLoadLimitPercent, setModelsOverview, setRecentVideos, setSelectedModelId]);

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
    },
    [setMedia, setRecentVideos, setSelectedLanguage, setSelectedModelId]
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

  // Sync theme and locale to DOM on mount and whenever changed
  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    applyLocaleToDom(locale);
  }, [locale]);

  // Initial load + Tauri event subscriptions
  useEffect(() => {
    void loadInitialData();

    const unlisteners: Promise<() => void>[] = [
      events.onAsrStatus((ev) => {
        updateAsrStatus(ev.task_id, ev.stage, ev.message, ev.progress);
        if (ev.stage === "cancelled") {
          bumpCacheRefreshToken();
        }
      }),
      events.onAsrSegment((ev) => {
        if (useAppStore.getState().activeTaskId === ev.task_id) {
          appendSegment(ev.segment);
        }
      }),
      events.onAsrDone((ev) => {
        completeAsrTask(ev.task_id, ev.elapsed_sec, ev.from_cache);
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
        failAsrTask(ev.task_id, ev.message);
      }),
      events.onAudioDecodeStatus((ev) => {
        updateDecodeStatus(ev.task_id, ev.stage, ev.message, ev.progress);
      }),
      events.onAudioDecodeDone((ev) => {
        completeDecodeTask(ev.file_hash, ev.info);
      }),
      events.onAudioDecodeError((ev) => {
        failDecodeTask(ev.task_id, ev.message);
      }),
      events.onModelDownloadProgress((ev) => {
        updateDownloadProgress(ev);
        if (ev.status === "done") {
          void api.listModels().then(setModelsOverview).catch(() => {});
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
      unlisteners.forEach((p) => void p.then((fn) => fn()));
      void dragUnlisten.then((fn) => fn());
    };
  }, [
    appendSegment,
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

  // Split-pane drag handling
  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setLeftRatio(Math.max(30, Math.min(72, pct)));
    };
    const onUp = () => setDraggingSplit(false);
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
    <div className="relative flex h-screen flex-col overflow-hidden bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Top Header */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4 dark:border-zinc-800/80 dark:bg-zinc-950">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm shadow-indigo-600/30">
              <AudioLines className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              {t("app.title")}
            </span>
          </div>

          {media && (
            <>
              <span className="text-zinc-300 dark:text-zinc-700">/</span>
              <span
                className="max-w-md truncate text-xs font-medium text-zinc-600 dark:text-zinc-300"
                title={media.file_path}
              >
                {media.file_name}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => void handleOpenFileDialog()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            {t("app.openVideo")}
          </button>

          {/* Recent Videos Dropdown */}
          <div className="relative">
            <button
              onClick={() => setRecentOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-600 transition hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-white"
            >
              <History className="h-3.5 w-3.5" />
              {t("app.recentStudy")}
            </button>
            {recentOpen && (
              <div className="absolute right-0 z-40 mt-1.5 w-80 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-2xl">
                {recentVideos.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-zinc-500">
                    {t("app.noRecentVideos")}
                  </div>
                ) : (
                  <div className="max-h-72 space-y-1 overflow-y-auto">
                    {recentVideos.map((v) => (
                      <button
                        key={v.file_hash}
                        onClick={() => void openVideoPath(v.file_path)}
                        className="flex w-full flex-col rounded-lg px-3 py-2 text-left transition hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      >
                        <span className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                          {v.file_name}
                        </span>
                        <span className="mt-0.5 text-[11px] text-zinc-500">
                          {t("app.progress", { time: formatTime(v.last_position_sec) })}
                          {v.cached_models.length > 0 ? ` · ${t("app.cachedSubtitles")}` : ""}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            onClick={() => setShowModelModal(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              downloadedAsrCount > 0
                ? "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-900"
                : "border-amber-500/40 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>{t("app.modelManager")}</span>
            <span
              className={`h-2 w-2 rounded-full ${
                downloadedAsrCount > 0
                  ? "bg-emerald-500 dark:bg-emerald-400"
                  : "bg-amber-500 dark:bg-amber-400 animate-pulse"
              }`}
            />
          </button>

          {/* Compact UI Language Switcher */}
          <div
            title={t("app.languageSwitcherTitle")}
            className="inline-flex h-[30px] items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 text-xs text-zinc-700 transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700"
          >
            <Languages className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value as UiLocale)}
              title={t("app.languageSwitcherTitle")}
              aria-label={t("app.languageSwitcherTitle")}
              className="cursor-pointer bg-transparent text-xs font-medium text-zinc-700 outline-none dark:bg-zinc-900 dark:text-zinc-200"
            >
              {UI_LOCALE_OPTIONS.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  {opt.shortLabel}
                </option>
              ))}
            </select>
          </div>

          {/* Theme Toggle (Light / Dark) */}
          <button
            onClick={toggleTheme}
            title={theme === "dark" ? t("app.themeToLight") : t("app.themeToDark")}
            aria-label={theme === "dark" ? t("app.themeToLight") : t("app.themeToDark")}
            className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-500 transition hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-white"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-indigo-600" />
            )}
          </button>

          <button
            onClick={() => setShowShortcutsModal(true)}
            title={t("app.shortcuts")}
            aria-label={t("app.shortcuts")}
            className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-500 transition hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-white"
          >
            <Keyboard className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Resizable Split Workspace */}
      <main
        ref={splitContainerRef}
        className={`flex flex-1 overflow-hidden ${draggingSplit ? "select-none" : ""}`}
      >
        <section
          style={{ width: `${leftRatio}%` }}
          className={`h-full min-w-0 ${draggingSplit ? "pointer-events-none" : ""}`}
        >
          <VideoPlayer
            onOpenFile={() => void handleOpenFileDialog()}
            onOpenRecent={(p) => void openVideoPath(p)}
          />
        </section>

        {/* Resizable Splitter */}
        <div
          onMouseDown={() => setDraggingSplit(true)}
          title={t("app.splitResizeTitle")}
          className={`w-1 shrink-0 cursor-col-resize transition ${
            draggingSplit
              ? "bg-indigo-500"
              : "bg-zinc-200 hover:bg-indigo-500/70 dark:bg-zinc-800/90 dark:hover:bg-indigo-500/70"
          }`}
        />

        <section
          style={{ width: `${100 - leftRatio}%` }}
          className={`h-full min-w-0 ${draggingSplit ? "pointer-events-none" : ""}`}
        >
          <TranscriptPanel />
        </section>
      </main>

      {/* Drag & drop overlay */}
      {isDragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-indigo-50/80 backdrop-blur-sm dark:bg-indigo-950/75">
          <div className="rounded-2xl border-2 border-dashed border-indigo-500 bg-white/95 px-10 py-8 text-center shadow-2xl dark:border-indigo-400 dark:bg-zinc-900/90">
            <FolderOpen className="mx-auto mb-3 h-10 w-10 text-indigo-600 dark:text-indigo-400" />
            <div className="text-base font-semibold text-zinc-900 dark:text-white">
              {t("app.dragOverlay")}
            </div>
          </div>
        </div>
      )}

      <ModelManagerModal />
      <ShortcutsModal />
    </div>
  );
};

export default App;
