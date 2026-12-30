import React, { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowRightLeft,
  Check,
  FolderCog,
  Gauge,
  HardDrive,
  Languages,
  Loader2,
  Moon,
  Palette,
  RotateCcw,
  Search,
  Settings,
  Sun,
  Type,
  X,
} from "lucide-react";
import { getGpuLoadPresets, UI_LOCALE_OPTIONS, useI18n } from "../../i18n";
import {
  api,
  pickAudioCacheDirectory,
  pickModelsDirectory,
} from "../../services/tauri";
import { useAppStore } from "../../stores/appStore";
import { formatBytes } from "../../utils/time";

const FALLBACK_FONT_STACK =
  '"Inter", "Segoe UI", "Microsoft YaHei UI", "Yu Gothic UI", system-ui, -apple-system, sans-serif';

function buildFontPreviewStack(fontName: string): string {
  const trimmed = fontName.trim();
  if (!trimmed) return FALLBACK_FONT_STACK;
  const escaped = trimmed.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}", ${FALLBACK_FONT_STACK}`;
}

export const SettingsModal: React.FC = () => {
  const { locale, setLocale, t } = useI18n();
  const show = useAppStore((s) => s.showSettingsModal);
  const setShow = useAppStore((s) => s.setShowSettingsModal);

  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const fontFamily = useAppStore((s) => s.fontFamily);
  const setFontFamily = useAppStore((s) => s.setFontFamily);

  const modelsOverview = useAppStore((s) => s.modelsOverview);
  const setModelsOverview = useAppStore((s) => s.setModelsOverview);
  const downloadProgress = useAppStore((s) => s.downloadProgress);

  const audioCacheDirInfo = useAppStore((s) => s.audioCacheDirInfo);
  const setAudioCacheDirInfo = useAppStore((s) => s.setAudioCacheDirInfo);
  const decodeTaskId = useAppStore((s) => s.decodeTaskId);
  const activeTaskId = useAppStore((s) => s.activeTaskId);
  const setDecodedAudio = useAppStore((s) => s.setDecodedAudio);

  const gpuLoadLimitPercent = useAppStore((s) => s.gpuLoadLimitPercent);
  const setGpuLoadLimitPercent = useAppStore((s) => s.setGpuLoadLimitPercent);

  const [systemFonts, setSystemFonts] = useState<string[] | null>(null);
  const [fontsLoading, setFontsLoading] = useState(false);
  const [fontsError, setFontsError] = useState<string | null>(null);
  const [fontSearch, setFontSearch] = useState("");
  const [dirError, setDirError] = useState<string | null>(null);

  const [pendingModelsDir, setPendingModelsDir] = useState<{
    path: string;
    isReset: boolean;
  } | null>(null);
  const [migrateModels, setMigrateModels] = useState(true);
  const [busyModels, setBusyModels] = useState(false);
  const [modelsNotice, setModelsNotice] = useState<string | null>(null);

  const [pendingAudioDir, setPendingAudioDir] = useState<{
    path: string;
    isReset: boolean;
  } | null>(null);
  const [migrateAudio, setMigrateAudio] = useState(true);
  const [busyAudio, setBusyAudio] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const fontsFetchStartedRef = useRef(false);
  const fontListScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Close on Escape key
  useEffect(() => {
    if (!show) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShow(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [show, setShow]);

  // Lazy-load system fonts & refresh directory info when modal opens; reset transient states on close
  useEffect(() => {
    if (!show) {
      setDirError(null);
      setPendingModelsDir(null);
      setMigrateModels(true);
      setModelsNotice(null);
      setPendingAudioDir(null);
      setMigrateAudio(true);
      setAudioNotice(null);
      return;
    }
    setDirError(null);

    if (!fontsFetchStartedRef.current) {
      fontsFetchStartedRef.current = true;
      setFontsLoading(true);
      setFontsError(null);
      void api
        .listSystemFonts()
        .then((fonts) => {
          if (mountedRef.current) {
            setSystemFonts(fonts);
          }
        })
        .catch((err) => {
          fontsFetchStartedRef.current = false;
          if (mountedRef.current) {
            setFontsError(String(err));
          }
        })
        .finally(() => {
          if (mountedRef.current) {
            setFontsLoading(false);
          }
        });
    }

    void api
      .getAudioCacheDirInfo()
      .then((info) => {
        if (mountedRef.current) {
          setAudioCacheDirInfo(info);
        }
      })
      .catch(() => {});

    void api
      .listModels()
      .then((overview) => {
        if (mountedRef.current) {
          setModelsOverview(overview);
        }
      })
      .catch(() => {});
  }, [show, setAudioCacheDirInfo, setModelsOverview]);

  const filteredFonts = useMemo(() => {
    if (!systemFonts) return [];
    const q = fontSearch.trim().toLowerCase();
    if (!q) return systemFonts;
    return systemFonts.filter((name) => name.toLowerCase().includes(q));
  }, [systemFonts, fontSearch]);

  const fontVirtualizer = useVirtualizer({
    count: filteredFonts.length,
    getScrollElement: () => fontListScrollRef.current,
    estimateSize: () => 30,
    overscan: 5,
  });

  useEffect(() => {
    if (fontListScrollRef.current) {
      fontListScrollRef.current.scrollTop = 0;
    }
  }, [fontSearch]);

  const gpuPresets = useMemo(() => getGpuLoadPresets(locale), [locale]);

  if (!show) return null;

  const hasActiveDownloads = Object.values(downloadProgress).some(
    (d) => d.status === "downloading"
  );
  const isDecoding = decodeTaskId !== null;
  const isAsrRunning = activeTaskId !== null;
  const modelsActionDisabled = hasActiveDownloads || isAsrRunning || busyModels;
  const audioActionDisabled = isDecoding || isAsrRunning || busyAudio;

  const formatMigrationNotice = (
    kind: "models" | "audio",
    migrated: boolean,
    migration: { moved_items: number; moved_bytes: number; skipped_items: number }
  ): string => {
    if (!migrated) {
      return t("settings.dirUpdated");
    }
    if (migration.moved_items > 0) {
      const skipped =
        migration.skipped_items > 0
          ? t("settings.migratedSkippedSuffix", {
              count: migration.skipped_items,
            })
          : "";
      return t(
        kind === "models" ? "settings.modelsMigrated" : "settings.audioMigrated",
        {
          moved: migration.moved_items,
          size: formatBytes(migration.moved_bytes),
          skipped,
        }
      );
    }
    return t("settings.migratedNone");
  };

  const refreshCurrentMediaDecodedAudio = () => {
    const currentMedia = useAppStore.getState().media;
    if (!currentMedia) return;
    void api
      .getDecodedAudioInfo(currentMedia.file_hash)
      .then((info) => {
        if (useAppStore.getState().media?.file_hash === currentMedia.file_hash) {
          setDecodedAudio(info);
        }
      })
      .catch(() => {});
  };

  const handleChangeModelsDir = async () => {
    const chosen = await pickModelsDirectory(
      pendingModelsDir?.path ?? modelsOverview?.models_dir,
      t("dialog.pickModelsDirTitle")
    );
    if (!chosen) return;
    if (chosen === modelsOverview?.models_dir) {
      setPendingModelsDir(null);
      return;
    }
    setDirError(null);
    setModelsNotice(null);
    setPendingModelsDir({ path: chosen, isReset: false });
  };

  const handleResetModelsDir = () => {
    if (!modelsOverview) return;
    setDirError(null);
    setModelsNotice(null);
    setPendingModelsDir({
      path: modelsOverview.default_models_dir,
      isReset: true,
    });
  };

  const handleApplyModelsDir = async () => {
    if (!pendingModelsDir || modelsActionDisabled) return;
    setDirError(null);
    setModelsNotice(null);
    setBusyModels(true);
    try {
      const res = await api.applyModelsDir(
        pendingModelsDir.isReset ? null : pendingModelsDir.path,
        migrateModels
      );
      setModelsOverview(res.overview);
      if (mountedRef.current) {
        setPendingModelsDir(null);
        setModelsNotice(
          formatMigrationNotice("models", migrateModels, res.migration)
        );
      }
    } catch (err) {
      if (mountedRef.current) {
        setDirError(String(err));
      }
    } finally {
      if (mountedRef.current) {
        setBusyModels(false);
      }
    }
  };

  const handleMigrateModelsFromDefault = async () => {
    if (modelsActionDisabled) return;
    setDirError(null);
    setModelsNotice(null);
    setBusyModels(true);
    try {
      const res = await api.migrateModelsFromDefault();
      setModelsOverview(res.overview);
      if (mountedRef.current) {
        setModelsNotice(formatMigrationNotice("models", true, res.migration));
      }
    } catch (err) {
      if (mountedRef.current) {
        setDirError(String(err));
      }
    } finally {
      if (mountedRef.current) {
        setBusyModels(false);
      }
    }
  };

  const handleChangeAudioCacheDir = async () => {
    const chosen = await pickAudioCacheDirectory(
      pendingAudioDir?.path ?? audioCacheDirInfo?.cache_dir,
      t("dialog.pickAudioCacheDirTitle")
    );
    if (!chosen) return;
    if (chosen === audioCacheDirInfo?.cache_dir) {
      setPendingAudioDir(null);
      return;
    }
    setDirError(null);
    setAudioNotice(null);
    setPendingAudioDir({ path: chosen, isReset: false });
  };

  const handleResetAudioCacheDir = () => {
    if (!audioCacheDirInfo) return;
    setDirError(null);
    setAudioNotice(null);
    setPendingAudioDir({
      path: audioCacheDirInfo.default_cache_dir,
      isReset: true,
    });
  };

  const handleApplyAudioCacheDir = async () => {
    if (!pendingAudioDir || audioActionDisabled) return;
    setDirError(null);
    setAudioNotice(null);
    setBusyAudio(true);
    try {
      const res = await api.applyAudioCacheDir(
        pendingAudioDir.isReset ? null : pendingAudioDir.path,
        migrateAudio
      );
      setAudioCacheDirInfo(res.info);
      refreshCurrentMediaDecodedAudio();
      if (mountedRef.current) {
        setPendingAudioDir(null);
        setAudioNotice(
          formatMigrationNotice("audio", migrateAudio, res.migration)
        );
      }
    } catch (err) {
      if (mountedRef.current) {
        setDirError(String(err));
      }
    } finally {
      if (mountedRef.current) {
        setBusyAudio(false);
      }
    }
  };

  const handleMigrateAudioFromDefault = async () => {
    if (audioActionDisabled) return;
    setDirError(null);
    setAudioNotice(null);
    setBusyAudio(true);
    try {
      const res = await api.migrateAudioCacheFromDefault();
      setAudioCacheDirInfo(res.info);
      refreshCurrentMediaDecodedAudio();
      if (mountedRef.current) {
        setAudioNotice(formatMigrationNotice("audio", true, res.migration));
      }
    } catch (err) {
      if (mountedRef.current) {
        setDirError(String(err));
      }
    } finally {
      if (mountedRef.current) {
        setBusyAudio(false);
      }
    }
  };

  const handleGpuLimitChange = async (percent: number) => {
    setGpuLoadLimitPercent(percent);
    try {
      const applied = await api.setAsrGpuLoadLimit(percent);
      setGpuLoadLimitPercent(applied);
    } catch (err) {
      setDirError(String(err));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm dark:bg-black/70"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setShow(false);
        }
      }}
    >
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <Settings className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {t("settings.title")}
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {t("settings.subtitle")}
              </p>
            </div>
          </div>
          <button
            onClick={() => setShow(false)}
            aria-label={t("transcript.closeBtn")}
            className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {/* Section 1: Appearance & Language */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 border-b border-zinc-200 pb-2 dark:border-zinc-800/80">
              <Palette className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-xs font-semibold tracking-wide text-zinc-800 dark:text-zinc-200">
                {t("settings.sectionAppearance")}
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Theme Toggle */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  {t("settings.themeLabel")}
                </label>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-zinc-200 bg-zinc-100/80 p-1 dark:border-zinc-800 dark:bg-zinc-950">
                  <button
                    type="button"
                    onClick={() => setTheme("dark")}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      theme === "dark"
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    {t("settings.themeDark")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme("light")}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      theme === "light"
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    {t("settings.themeLight")}
                  </button>
                </div>
              </div>

              {/* Interface Language */}
              <div className="space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  <Languages className="h-3.5 w-3.5 text-zinc-400" />
                  {t("settings.languageLabel")}
                </label>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-200 bg-zinc-100/80 p-1 dark:border-zinc-800 dark:bg-zinc-950">
                  {UI_LOCALE_OPTIONS.map((opt) => {
                    const active = locale === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setLocale(opt.value)}
                        className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                          active
                            ? "bg-indigo-600 text-white shadow-sm"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Display Font Picker */}
            <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200">
                  <Type className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  {t("settings.fontLabel")}
                </label>
                <div className="flex items-center gap-2">
                  {systemFonts !== null && (
                    <span className="rounded-md bg-zinc-200/80 px-2 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                      {t("settings.fontCount", { count: systemFonts.length })}
                    </span>
                  )}
                  {fontFamily !== "" && (
                    <button
                      type="button"
                      onClick={() => setFontFamily("")}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-600 transition hover:border-indigo-500/50 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-indigo-500/50 dark:hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t("settings.fontReset")}
                    </button>
                  )}
                </div>
              </div>

              {/* Search Input */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={fontSearch}
                  onChange={(e) => setFontSearch(e.target.value)}
                  placeholder={t("settings.fontSearchPlaceholder")}
                  className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500"
                />
              </div>

              {/* Virtualized Scrollable Font List (avoids mounting hundreds of font faces at once) */}
              <div
                ref={fontListScrollRef}
                className="h-44 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-1.5 dark:border-zinc-800 dark:bg-zinc-900"
              >
                {/* Pinned Default Font Option */}
                <button
                  type="button"
                  onClick={() => setFontFamily("")}
                  style={{ fontFamily: FALLBACK_FONT_STACK }}
                  className={`mb-1 flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                    fontFamily === ""
                      ? "bg-indigo-500/10 font-medium text-indigo-700 ring-1 ring-inset ring-indigo-500/50 dark:bg-indigo-500/15 dark:text-indigo-200"
                      : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  <span className="truncate">{t("settings.fontDefault")}</span>
                  {fontFamily === "" && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  )}
                </button>

                {fontsLoading && (
                  <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                    <span>{t("settings.fontLoading")}</span>
                  </div>
                )}

                {!fontsLoading && fontsError && (
                  <div className="rounded-md bg-red-50 px-2.5 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                    {t("settings.fontLoadError")}
                  </div>
                )}

                {!fontsLoading && !fontsError && systemFonts !== null && (
                  <>
                    {filteredFonts.length === 0 ? (
                      <div className="py-4 text-center text-xs text-zinc-500">
                        {t("settings.fontNoMatch")}
                      </div>
                    ) : (
                      <div
                        style={{
                          height: `${fontVirtualizer.getTotalSize()}px`,
                          width: "100%",
                          position: "relative",
                        }}
                      >
                        {fontVirtualizer.getVirtualItems().map((virtualRow) => {
                          const name = filteredFonts[virtualRow.index];
                          const active = fontFamily === name;
                          return (
                            <div
                              key={name}
                              style={{
                                position: "absolute",
                                top: 0,
                                left: 0,
                                width: "100%",
                                height: `${virtualRow.size}px`,
                                transform: `translateY(${virtualRow.start}px)`,
                              }}
                              className="pb-0.5"
                            >
                              <button
                                type="button"
                                onClick={() => setFontFamily(name)}
                                style={{ fontFamily: buildFontPreviewStack(name) }}
                                className={`flex h-full w-full items-center justify-between rounded-md px-2.5 text-left text-xs transition ${
                                  active
                                    ? "bg-indigo-500/10 font-medium text-indigo-700 ring-1 ring-inset ring-indigo-500/50 dark:bg-indigo-500/15 dark:text-indigo-200"
                                    : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                                }`}
                              >
                                <span className="truncate">{name}</span>
                                {active && (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Live Preview Box */}
              <div className="rounded-lg border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>{t("settings.fontPreviewLabel")}</span>
                  <span className="truncate font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
                    {fontFamily || t("settings.fontDefault")}
                  </span>
                </div>
                <p
                  style={{ fontFamily: buildFontPreviewStack(fontFamily) }}
                  className="text-sm leading-relaxed text-zinc-900 dark:text-zinc-100"
                >
                  {t("settings.fontPreviewSample")}
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Storage Paths */}
          <section className="space-y-3.5">
            <div className="flex items-center gap-2 border-b border-zinc-200 pb-2 dark:border-zinc-800/80">
              <HardDrive className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-xs font-semibold tracking-wide text-zinc-800 dark:text-zinc-200">
                {t("settings.sectionStorage")}
              </h3>
            </div>

            {dirError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300">
                {dirError}
              </div>
            )}

            {/* Models Directory */}
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    {t("settings.modelsDirLabel")}
                  </span>
                  {modelsOverview?.is_custom_models_dir && (
                    <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                      {t("models.customBadge")}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={modelsActionDisabled}
                    onClick={() => void handleChangeModelsDir()}
                    title={
                      hasActiveDownloads
                        ? t("models.changeDirDisabled")
                        : t("models.changeDirTitle")
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs text-zinc-700 transition hover:border-indigo-500/50 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-indigo-500/50 dark:hover:text-white"
                  >
                    <FolderCog className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    {t("models.changeDir")}
                  </button>
                  {modelsOverview?.is_custom_models_dir && (
                    <button
                      type="button"
                      disabled={modelsActionDisabled}
                      onClick={handleResetModelsDir}
                      title={t("models.resetDefaultTitle", {
                        dir: modelsOverview.default_models_dir,
                      })}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t("models.resetDefault")}
                    </button>
                  )}
                </div>
              </div>
              <div
                className="truncate rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5 font-mono text-[11px] text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                title={modelsOverview?.models_dir ?? ""}
              >
                {modelsOverview?.models_dir ?? "..."}
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                {t("settings.modelsDirHint")}
              </p>

              {pendingModelsDir && (
                <div className="space-y-2.5 rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5 dark:border-indigo-500/30 dark:bg-indigo-950/30">
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                      {t("settings.pendingPathLabel")}
                    </div>
                    <div
                      className="truncate rounded-md border border-indigo-200/80 bg-white px-2 py-1 font-mono text-[11px] text-zinc-800 dark:border-indigo-500/25 dark:bg-zinc-900 dark:text-zinc-200"
                      title={pendingModelsDir.path}
                    >
                      {pendingModelsDir.path}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={migrateModels}
                        disabled={busyModels}
                        onChange={(e) => setMigrateModels(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-zinc-300 accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700"
                      />
                      <span>{t("settings.migrateExistingModels")}</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyModels}
                        onClick={() => setPendingModelsDir(null)}
                        className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        {t("settings.cancel")}
                      </button>
                      <button
                        type="button"
                        disabled={modelsActionDisabled}
                        onClick={() => void handleApplyModelsDir()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busyModels && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {busyModels
                          ? migrateModels
                            ? t("settings.migrating")
                            : t("settings.applying")
                          : t("settings.apply")}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {!pendingModelsDir &&
                modelsOverview?.is_custom_models_dir &&
                modelsOverview.has_default_legacy_models && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-2 dark:border-amber-500/30 dark:bg-amber-950/30">
                    <span className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                      {t("settings.legacyModelsHint")}
                    </span>
                    <button
                      type="button"
                      disabled={modelsActionDisabled}
                      onClick={() => void handleMigrateModelsFromDefault()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-800 transition hover:bg-amber-100/70 disabled:cursor-not-allowed disabled:opacity-40 dark:border-amber-500/40 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
                    >
                      {busyModels ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ArrowRightLeft className="h-3 w-3" />
                      )}
                      {busyModels
                        ? t("settings.migrating")
                        : t("settings.migrateFromDefault")}
                    </button>
                  </div>
                )}

              {modelsNotice && (
                <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{modelsNotice}</span>
                </div>
              )}
            </div>

            {/* Audio Cache Directory */}
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    {t("settings.audioCacheDirLabel")}
                  </span>
                  {audioCacheDirInfo?.is_custom_cache_dir && (
                    <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                      {t("models.customBadge")}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={audioActionDisabled}
                    onClick={() => void handleChangeAudioCacheDir()}
                    title={
                      isDecoding
                        ? t("settings.audioCacheDirDisabled")
                        : t("dialog.pickAudioCacheDirTitle")
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs text-zinc-700 transition hover:border-indigo-500/50 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-indigo-500/50 dark:hover:text-white"
                  >
                    <FolderCog className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    {t("models.changeDir")}
                  </button>
                  {audioCacheDirInfo?.is_custom_cache_dir && (
                    <button
                      type="button"
                      disabled={audioActionDisabled}
                      onClick={handleResetAudioCacheDir}
                      title={t("models.resetDefaultTitle", {
                        dir: audioCacheDirInfo.default_cache_dir,
                      })}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t("models.resetDefault")}
                    </button>
                  )}
                </div>
              </div>
              <div
                className="truncate rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5 font-mono text-[11px] text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                title={audioCacheDirInfo?.cache_dir ?? ""}
              >
                {audioCacheDirInfo?.cache_dir ?? "..."}
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                {t("settings.audioCacheDirHint")}
              </p>

              {pendingAudioDir && (
                <div className="space-y-2.5 rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5 dark:border-indigo-500/30 dark:bg-indigo-950/30">
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                      {t("settings.pendingPathLabel")}
                    </div>
                    <div
                      className="truncate rounded-md border border-indigo-200/80 bg-white px-2 py-1 font-mono text-[11px] text-zinc-800 dark:border-indigo-500/25 dark:bg-zinc-900 dark:text-zinc-200"
                      title={pendingAudioDir.path}
                    >
                      {pendingAudioDir.path}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={migrateAudio}
                        disabled={busyAudio}
                        onChange={(e) => setMigrateAudio(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-zinc-300 accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700"
                      />
                      <span>{t("settings.migrateExistingAudio")}</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyAudio}
                        onClick={() => setPendingAudioDir(null)}
                        className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        {t("settings.cancel")}
                      </button>
                      <button
                        type="button"
                        disabled={audioActionDisabled}
                        onClick={() => void handleApplyAudioCacheDir()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busyAudio && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {busyAudio
                          ? migrateAudio
                            ? t("settings.migrating")
                            : t("settings.applying")
                          : t("settings.apply")}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {!pendingAudioDir &&
                audioCacheDirInfo?.is_custom_cache_dir &&
                audioCacheDirInfo.has_default_legacy_cache && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-2 dark:border-amber-500/30 dark:bg-amber-950/30">
                    <span className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                      {t("settings.legacyAudioHint")}
                    </span>
                    <button
                      type="button"
                      disabled={audioActionDisabled}
                      onClick={() => void handleMigrateAudioFromDefault()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-800 transition hover:bg-amber-100/70 disabled:cursor-not-allowed disabled:opacity-40 dark:border-amber-500/40 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
                    >
                      {busyAudio ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ArrowRightLeft className="h-3 w-3" />
                      )}
                      {busyAudio
                        ? t("settings.migrating")
                        : t("settings.migrateFromDefault")}
                    </button>
                  </div>
                )}

              {audioNotice && (
                <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{audioNotice}</span>
                </div>
              )}
            </div>
          </section>

          {/* Section 3: ASR Performance */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 border-b border-zinc-200 pb-2 dark:border-zinc-800/80">
              <Gauge className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-xs font-semibold tracking-wide text-zinc-800 dark:text-zinc-200">
                {t("settings.sectionPerformance")}
              </h3>
            </div>

            <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200">
                {t("settings.gpuLimitLabel")}
              </label>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {gpuPresets.map((preset) => {
                  const active = gpuLoadLimitPercent === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => void handleGpuLimitChange(preset.value)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                        active
                          ? "border-indigo-500 bg-indigo-600 text-white shadow-sm shadow-indigo-600/20"
                          : "border-zinc-200 bg-white text-zinc-700 hover:border-indigo-500/40 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-indigo-500/40 dark:hover:text-white"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                {t("settings.gpuLimitHint")}
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
