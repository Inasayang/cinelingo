import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowRightLeft,
  Check,
  ExternalLink,
  FolderCog,
  Gauge,
  Github,
  HardDrive,
  Info,
  Languages,
  Loader2,
  Moon,
  Palette,
  RefreshCw,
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
import type { AppUpdateInfo } from "../../types";
import { formatBytes } from "../../utils/time";
import {
  AnimatedCollapse,
  AnimatedModal,
  SlidingTabs,
} from "../ui/AnimatedPrimitives";
import { SpotlightCard } from "../ui/MagicEffects";

const FALLBACK_FONT_STACK =
  '"Inter", "Segoe UI", "Microsoft YaHei UI", "Yu Gothic UI", system-ui, -apple-system, sans-serif';

function buildFontPreviewStack(fontName: string): string {
  const trimmed = fontName.trim();
  if (!trimmed) return FALLBACK_FONT_STACK;
  const escaped = trimmed.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}", ${FALLBACK_FONT_STACK}`;
}

let cachedSystemFonts: string[] | null = null;
let cachedAppVersion: string | null = null;

const GITHUB_REPO_URL = "https://github.com/Inasayang/cinelingo";
const GITHUB_RELEASES_URL = "https://github.com/Inasayang/cinelingo/releases";

export const SettingsModal: React.FC = React.memo(() => {
  const show = useAppStore((s) => s.showSettingsModal);
  const setShow = useAppStore((s) => s.setShowSettingsModal);
  const handleClose = useCallback(() => setShow(false), [setShow]);

  return (
    <AnimatedModal
      open={show}
      onClose={handleClose}
      maxWidthClass="max-w-2xl"
      className="max-h-[86vh]"
    >
      <SettingsModalContent onClose={handleClose} />
    </AnimatedModal>
  );
});

const SettingsModalContent: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { locale, setLocale, t } = useI18n();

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
  const minimizeToTray = useAppStore((s) => s.minimizeToTray);
  const setMinimizeToTray = useAppStore((s) => s.setMinimizeToTray);
  const overlaySubtitleScale = useAppStore((s) => s.overlaySubtitleScale);
  const setOverlaySubtitleScale = useAppStore((s) => s.setOverlaySubtitleScale);
  const transcriptSubtitleScale = useAppStore((s) => s.transcriptSubtitleScale);
  const setTranscriptSubtitleScale = useAppStore((s) => s.setTranscriptSubtitleScale);
  const setGpuLoadLimitPercent = useAppStore((s) => s.setGpuLoadLimitPercent);

  const [systemFonts, setSystemFonts] = useState<string[] | null>(
    () => cachedSystemFonts
  );
  const [fontsLoading, setFontsLoading] = useState(false);
  const [fontsError, setFontsError] = useState<string | null>(null);
  const [fontSearch, setFontSearch] = useState("");
  const deferredFontSearch = useDeferredValue(fontSearch);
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

  const [appVersion, setAppVersion] = useState<string | null>(() => cachedAppVersion);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const fontListScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Load system fonts (cached at module level) & refresh directory info when modal opens
  useEffect(() => {
    if (!cachedSystemFonts) {
      setFontsLoading(true);
      setFontsError(null);
      void api
        .listSystemFonts()
        .then((fonts) => {
          cachedSystemFonts = fonts;
          if (mountedRef.current) {
            setSystemFonts(fonts);
          }
        })
        .catch((err) => {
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

    if (!cachedAppVersion) {
      void getVersion()
        .then((ver) => {
          cachedAppVersion = ver;
          if (mountedRef.current) {
            setAppVersion(ver);
          }
        })
        .catch(() => {});
    }
  }, [setAudioCacheDirInfo, setModelsOverview]);

  const filteredFonts = useMemo(() => {
    if (!systemFonts) return [];
    const q = deferredFontSearch.trim().toLowerCase();
    if (!q) return systemFonts;
    return systemFonts.filter((name) => name.toLowerCase().includes(q));
  }, [systemFonts, deferredFontSearch]);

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

  const handleOpenExternal = async (url: string) => {
    setUpdateError(null);
    try {
      await api.openExternalUrl(url);
    } catch (err) {
      setUpdateError(String(err));
    }
  };

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const info = await api.checkAppUpdate();
      if (!mountedRef.current) return;
      cachedAppVersion = info.current_version;
      setAppVersion(info.current_version);
      setUpdateInfo(info);
      if (info.has_update && info.release_url) {
        await api.openExternalUrl(info.release_url).catch(() => {});
      }
    } catch (err) {
      if (mountedRef.current) {
        setUpdateError(String(err));
      }
    } finally {
      if (mountedRef.current) {
        setCheckingUpdate(false);
      }
    }
  };

  return (
    <>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-charcoal/12 px-5 py-4 dark:border-muted/30">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-mint/20 text-charcoal ring-1 ring-mint/40 dark:bg-mint/15 dark:text-mint dark:ring-mint/30">
              <Settings className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-black dark:text-white">
                {t("settings.title")}
              </h2>
              <p className="mt-0.5 text-xs text-muted dark:text-white/65">
                {t("settings.subtitle")}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={t("transcript.closeBtn")}
            className="rounded-lg p-1.5 text-muted transition hover:bg-charcoal/8 hover:text-black active:scale-95 dark:text-white/65 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {/* Section 1: Appearance & Language */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 border-b border-charcoal/12 pb-2 dark:border-muted/30">
              <Palette className="h-3.5 w-3.5 text-mint" />
              <h3 className="text-xs font-semibold tracking-wide text-charcoal dark:text-white">
                {t("settings.sectionAppearance")}
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Theme Toggle (Spring SlidingTabs) */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-charcoal dark:text-white/85">
                  {t("settings.themeLabel")}
                </label>
                <SlidingTabs
                  layoutId="settings-theme-tabs"
                  gridColsClass="grid-cols-2"
                  value={theme}
                  onChange={setTheme}
                  options={[
                    {
                      value: "dark",
                      label: t("settings.themeDark"),
                      icon: <Moon className="h-3.5 w-3.5" />,
                    },
                    {
                      value: "light",
                      label: t("settings.themeLight"),
                      icon: <Sun className="h-3.5 w-3.5" />,
                    },
                  ]}
                />
              </div>

              {/* Interface Language (Spring SlidingTabs) */}
              <div className="space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-charcoal dark:text-white/85">
                  <Languages className="h-3.5 w-3.5 text-muted dark:text-white/55" />
                  {t("settings.languageLabel")}
                </label>
                <SlidingTabs
                  layoutId="settings-locale-tabs"
                  gridColsClass="grid-cols-3"
                  value={locale}
                  onChange={setLocale}
                  buttonClassName="px-2"
                  options={UI_LOCALE_OPTIONS.map((opt) => ({
                    value: opt.value,
                    label: opt.label,
                  }))}
                />
              </div>
            </div>

            {/* Minimize to System Tray */}
            <SpotlightCard className="flex items-center justify-between gap-4 rounded-xl border border-charcoal/15 bg-charcoal/[0.02] p-3.5 dark:border-muted/30 dark:bg-black/45">
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-medium text-charcoal dark:text-white">
                  {t("settings.minimizeToTrayLabel")}
                </div>
                <p className="text-[11px] leading-relaxed text-muted dark:text-white/55">
                  {t("settings.minimizeToTrayDesc")}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={minimizeToTray}
                onClick={() => {
                  const next = !minimizeToTray;
                  setMinimizeToTray(next);
                  void api.setMinimizeToTray(next).catch(() => {
                    setMinimizeToTray(!next);
                  });
                }}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  minimizeToTray
                    ? "border-mint bg-mint"
                    : "border-charcoal/20 bg-charcoal/15 dark:border-muted/40 dark:bg-charcoal"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                    minimizeToTray ? "translate-x-4" : "translate-x-0.5"
                  }`}
                />
              </button>
            </SpotlightCard>

            {/* Subtitle Font Sizes */}
            <SpotlightCard className="space-y-3 rounded-xl border border-charcoal/15 bg-charcoal/[0.02] p-3.5 dark:border-muted/30 dark:bg-black/45">
              <div className="flex items-center gap-1.5 text-xs font-medium text-charcoal dark:text-white">
                <Type className="h-3.5 w-3.5 text-mint" />
                <span>{t("settings.subtitleFontSizeLabel")}</span>
              </div>
              {[
                { key: "overlay", label: t("settings.overlaySubtitleSizeLabel"), value: overlaySubtitleScale, setValue: setOverlaySubtitleScale, previewSize: "calc(1rem * var(--overlay-subtitle-scale, 1))" },
                { key: "transcript", label: t("settings.transcriptSubtitleSizeLabel"), value: transcriptSubtitleScale, setValue: setTranscriptSubtitleScale, previewSize: "calc(0.875rem * var(--transcript-subtitle-scale, 1))" },
              ].map((ctrl) => (
                <div key={ctrl.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-muted dark:text-white/75">{ctrl.label}</span>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => ctrl.setValue(ctrl.value - 5)} disabled={ctrl.value <= 75} className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-charcoal/15 bg-white text-xs font-semibold text-charcoal transition hover:border-mint hover:bg-mint/10 disabled:opacity-40 dark:border-muted/35 dark:bg-charcoal/60 dark:text-white">-</button>
                      <span className="w-10 text-center font-mono text-[11px] text-charcoal tabular-nums dark:text-white">{ctrl.value}%</span>
                      <button type="button" onClick={() => ctrl.setValue(ctrl.value + 5)} disabled={ctrl.value >= 180} className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-charcoal/15 bg-white text-xs font-semibold text-charcoal transition hover:border-mint hover:bg-mint/10 disabled:opacity-40 dark:border-muted/35 dark:bg-charcoal/60 dark:text-white">+</button>
                      <button type="button" onClick={() => ctrl.setValue(100)} disabled={ctrl.value === 100} className="rounded-md border border-charcoal/15 px-1.5 py-0.5 text-[10px] text-muted transition hover:border-mint hover:text-black disabled:opacity-40 dark:border-muted/35 dark:text-white/60 dark:hover:text-white">{t("settings.subtitleFontSizeReset")}</button>
                    </div>
                  </div>
                  <input type="range" min={75} max={180} step={5} value={ctrl.value} onChange={(e) => ctrl.setValue(Number(e.target.value))} className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-charcoal/15 accent-mint dark:bg-charcoal" />
                  <div style={{ fontSize: ctrl.previewSize }} className="truncate rounded-lg bg-charcoal/[0.04] px-2.5 py-1 leading-relaxed text-charcoal dark:bg-white/[0.06] dark:text-white/90">{t("settings.subtitleFontSizePreview")}</div>
                </div>
              ))}
            </SpotlightCard>

            {/* Display Font Picker */}
            <SpotlightCard className="space-y-2.5 rounded-xl border border-charcoal/15 bg-charcoal/[0.02] p-3.5 dark:border-muted/30 dark:bg-black/45">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-charcoal dark:text-white">
                  <Type className="h-3.5 w-3.5 text-mint" />
                  {t("settings.fontLabel")}
                </label>
                <div className="flex items-center gap-2">
                  {systemFonts !== null && (
                    <span className="rounded-md bg-charcoal/8 px-2 py-0.5 text-[11px] text-muted dark:bg-charcoal dark:text-white/70">
                      {t("settings.fontCount", { count: systemFonts.length })}
                    </span>
                  )}
                  {fontFamily !== "" && (
                    <button
                      type="button"
                      onClick={() => setFontFamily("")}
                      className="inline-flex items-center gap-1 rounded-md border border-charcoal/15 bg-white px-2 py-0.5 text-[11px] font-medium text-charcoal transition hover:border-mint hover:text-black dark:border-muted/35 dark:bg-charcoal/60 dark:text-white/85 dark:hover:border-mint/70 dark:hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t("settings.fontReset")}
                    </button>
                  )}
                </div>
              </div>

              {/* Search Input */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted dark:text-white/45" />
                <input
                  type="text"
                  value={fontSearch}
                  onChange={(e) => setFontSearch(e.target.value)}
                  placeholder={t("settings.fontSearchPlaceholder")}
                  className="w-full rounded-lg border border-charcoal/15 bg-white py-1.5 pl-8 pr-3 text-xs text-black placeholder:text-muted focus:border-mint focus:outline-none dark:border-muted/35 dark:bg-charcoal/50 dark:text-white dark:placeholder:text-white/45"
                />
              </div>

              {/* Virtualized Scrollable Font List (avoids mounting hundreds of font faces at once) */}
              <div
                ref={fontListScrollRef}
                className="h-44 overflow-y-auto rounded-lg border border-charcoal/15 bg-white p-1.5 dark:border-muted/35 dark:bg-black/50"
              >
                {/* Pinned Default Font Option */}
                <button
                  type="button"
                  onClick={() => setFontFamily("")}
                  style={{ fontFamily: FALLBACK_FONT_STACK }}
                  className={`mb-1 flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                    fontFamily === ""
                      ? "bg-mint/20 font-medium text-black ring-1 ring-inset ring-mint dark:bg-mint/15 dark:text-mint"
                      : "text-charcoal hover:bg-charcoal/6 dark:text-white/80 dark:hover:bg-white/8"
                  }`}
                >
                  <span className="truncate">{t("settings.fontDefault")}</span>
                  {fontFamily === "" && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-charcoal dark:text-mint" />
                  )}
                </button>

                {fontsLoading && (
                  <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted dark:text-white/60">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-mint" />
                    <span>{t("settings.fontLoading")}</span>
                  </div>
                )}

                {!fontsLoading && fontsError && (
                  <div className="rounded-md bg-softred/15 px-2.5 py-2 text-xs text-crimson dark:bg-crimson/15 dark:text-softred">
                    {t("settings.fontLoadError")}
                  </div>
                )}

                {!fontsLoading && !fontsError && systemFonts !== null && (
                  <>
                    {filteredFonts.length === 0 ? (
                      <div className="py-4 text-center text-xs text-muted dark:text-white/55">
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
                                    ? "bg-mint/20 font-medium text-black ring-1 ring-inset ring-mint dark:bg-mint/15 dark:text-mint"
                                    : "text-charcoal hover:bg-charcoal/6 dark:text-white/80 dark:hover:bg-white/8"
                                }`}
                              >
                                <span className="truncate">{name}</span>
                                {active && (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-charcoal dark:text-mint" />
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
              <div className="rounded-lg border border-charcoal/15 bg-white px-3 py-2.5 dark:border-muted/35 dark:bg-black/50">
                <div className="mb-1 flex items-center justify-between text-[11px] text-muted dark:text-white/60">
                  <span>{t("settings.fontPreviewLabel")}</span>
                  <span className="truncate font-mono text-[10px] text-muted dark:text-white/45">
                    {fontFamily || t("settings.fontDefault")}
                  </span>
                </div>
                <p
                  style={{ fontFamily: buildFontPreviewStack(fontFamily) }}
                  className="text-sm leading-relaxed text-black dark:text-white"
                >
                  {t("settings.fontPreviewSample")}
                </p>
              </div>
            </SpotlightCard>
          </section>

          {/* Section 2: Storage Paths */}
          <section className="space-y-3.5">
            <div className="flex items-center gap-2 border-b border-charcoal/12 pb-2 dark:border-muted/30">
              <HardDrive className="h-3.5 w-3.5 text-mint" />
              <h3 className="text-xs font-semibold tracking-wide text-charcoal dark:text-white">
                {t("settings.sectionStorage")}
              </h3>
            </div>

            <AnimatedCollapse open={!!dirError}>
              {dirError && (
                <div className="rounded-lg border border-crimson/40 bg-softred/15 px-3 py-2 text-xs text-crimson dark:bg-crimson/15 dark:text-softred">
                  {dirError}
                </div>
              )}
            </AnimatedCollapse>

            {/* Models Directory */}
            <SpotlightCard className="space-y-2 rounded-xl border border-charcoal/15 bg-charcoal/[0.02] p-3.5 dark:border-muted/30 dark:bg-black/45">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-charcoal dark:text-white">
                    {t("settings.modelsDirLabel")}
                  </span>
                  {modelsOverview?.is_custom_models_dir && (
                    <span className="rounded bg-mint/20 px-1.5 py-0.5 text-[10px] font-medium text-charcoal dark:bg-mint/15 dark:text-mint">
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
                    className="inline-flex items-center gap-1 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1 text-xs text-charcoal transition hover:border-mint hover:text-black disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/85 dark:hover:border-mint/70 dark:hover:text-white"
                  >
                    <FolderCog className="h-3.5 w-3.5 text-mint" />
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
                      className="inline-flex items-center gap-1 rounded-lg border border-charcoal/15 bg-white px-2 py-1 text-xs text-muted transition hover:border-charcoal/30 hover:text-black disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/65 dark:hover:border-muted/60 dark:hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t("models.resetDefault")}
                    </button>
                  )}
                </div>
              </div>
              <div
                className="truncate rounded-lg border border-charcoal/15 bg-white px-2.5 py-1.5 font-mono text-[11px] text-charcoal dark:border-muted/35 dark:bg-black/50 dark:text-white/85"
                title={modelsOverview?.models_dir ?? ""}
              >
                {modelsOverview?.models_dir ?? "..."}
              </div>
              <p className="text-[11px] leading-relaxed text-muted dark:text-white/60">
                {t("settings.modelsDirHint")}
              </p>

              {pendingModelsDir && (
                <div className="space-y-2.5 rounded-lg border border-mint/50 bg-mint/10 p-2.5 dark:border-mint/35 dark:bg-mint/10">
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-charcoal dark:text-mint">
                      {t("settings.pendingPathLabel")}
                    </div>
                    <div
                      className="truncate rounded-md border border-charcoal/15 bg-white px-2 py-1 font-mono text-[11px] text-black dark:border-muted/35 dark:bg-black/60 dark:text-white"
                      title={pendingModelsDir.path}
                    >
                      {pendingModelsDir.path}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-xs text-charcoal dark:text-white/85">
                      <input
                        type="checkbox"
                        checked={migrateModels}
                        disabled={busyModels}
                        onChange={(e) => setMigrateModels(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-charcoal/25 accent-mint disabled:cursor-not-allowed disabled:opacity-50 dark:border-muted/50"
                      />
                      <span>{t("settings.migrateExistingModels")}</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyModels}
                        onClick={() => setPendingModelsDir(null)}
                        className="rounded-lg border border-charcoal/20 bg-white px-2.5 py-1 text-xs font-medium text-charcoal transition hover:bg-charcoal/6 disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/80 dark:hover:bg-charcoal"
                      >
                        {t("settings.cancel")}
                      </button>
                      <button
                        type="button"
                        disabled={modelsActionDisabled}
                        onClick={() => void handleApplyModelsDir()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-mint px-2.5 py-1 text-xs font-semibold text-black shadow-2xs transition hover:bg-mint/85 disabled:cursor-not-allowed disabled:opacity-50"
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
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-honey bg-cream/60 px-2.5 py-2 dark:border-honey/40 dark:bg-honey/12">
                    <span className="text-[11px] leading-relaxed text-charcoal dark:text-honey">
                      {t("settings.legacyModelsHint")}
                    </span>
                    <button
                      type="button"
                      disabled={modelsActionDisabled}
                      onClick={() => void handleMigrateModelsFromDefault()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-honey bg-white px-2.5 py-1 text-xs font-medium text-charcoal transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-40 dark:border-honey/45 dark:bg-black/50 dark:text-honey dark:hover:bg-honey/20"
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
                <div className="flex items-center gap-1.5 rounded-lg border border-mint/50 bg-mint/15 px-2.5 py-1.5 text-[11px] text-charcoal dark:border-mint/35 dark:bg-mint/12 dark:text-mint">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{modelsNotice}</span>
                </div>
              )}
            </SpotlightCard>

            {/* Audio Cache Directory */}
            <SpotlightCard className="space-y-2 rounded-xl border border-charcoal/15 bg-charcoal/[0.02] p-3.5 dark:border-muted/30 dark:bg-black/45">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-charcoal dark:text-white">
                    {t("settings.audioCacheDirLabel")}
                  </span>
                  {audioCacheDirInfo?.is_custom_cache_dir && (
                    <span className="rounded bg-mint/20 px-1.5 py-0.5 text-[10px] font-medium text-charcoal dark:bg-mint/15 dark:text-mint">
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
                    className="inline-flex items-center gap-1 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1 text-xs text-charcoal transition hover:border-mint hover:text-black disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/85 dark:hover:border-mint/70 dark:hover:text-white"
                  >
                    <FolderCog className="h-3.5 w-3.5 text-mint" />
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
                      className="inline-flex items-center gap-1 rounded-lg border border-charcoal/15 bg-white px-2 py-1 text-xs text-muted transition hover:border-charcoal/30 hover:text-black disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/65 dark:hover:border-muted/60 dark:hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t("models.resetDefault")}
                    </button>
                  )}
                </div>
              </div>
              <div
                className="truncate rounded-lg border border-charcoal/15 bg-white px-2.5 py-1.5 font-mono text-[11px] text-charcoal dark:border-muted/35 dark:bg-black/50 dark:text-white/85"
                title={audioCacheDirInfo?.cache_dir ?? ""}
              >
                {audioCacheDirInfo?.cache_dir ?? "..."}
              </div>
              <p className="text-[11px] leading-relaxed text-muted dark:text-white/60">
                {t("settings.audioCacheDirHint")}
              </p>

              {pendingAudioDir && (
                <div className="space-y-2.5 rounded-lg border border-mint/50 bg-mint/10 p-2.5 dark:border-mint/35 dark:bg-mint/10">
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-charcoal dark:text-mint">
                      {t("settings.pendingPathLabel")}
                    </div>
                    <div
                      className="truncate rounded-md border border-charcoal/15 bg-white px-2 py-1 font-mono text-[11px] text-black dark:border-muted/35 dark:bg-black/60 dark:text-white"
                      title={pendingAudioDir.path}
                    >
                      {pendingAudioDir.path}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-xs text-charcoal dark:text-white/85">
                      <input
                        type="checkbox"
                        checked={migrateAudio}
                        disabled={busyAudio}
                        onChange={(e) => setMigrateAudio(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-charcoal/25 accent-mint disabled:cursor-not-allowed disabled:opacity-50 dark:border-muted/50"
                      />
                      <span>{t("settings.migrateExistingAudio")}</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyAudio}
                        onClick={() => setPendingAudioDir(null)}
                        className="rounded-lg border border-charcoal/20 bg-white px-2.5 py-1 text-xs font-medium text-charcoal transition hover:bg-charcoal/6 disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/80 dark:hover:bg-charcoal"
                      >
                        {t("settings.cancel")}
                      </button>
                      <button
                        type="button"
                        disabled={audioActionDisabled}
                        onClick={() => void handleApplyAudioCacheDir()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-mint px-2.5 py-1 text-xs font-semibold text-black shadow-2xs transition hover:bg-mint/85 disabled:cursor-not-allowed disabled:opacity-50"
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
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-honey bg-cream/60 px-2.5 py-2 dark:border-honey/40 dark:bg-honey/12">
                    <span className="text-[11px] leading-relaxed text-charcoal dark:text-honey">
                      {t("settings.legacyAudioHint")}
                    </span>
                    <button
                      type="button"
                      disabled={audioActionDisabled}
                      onClick={() => void handleMigrateAudioFromDefault()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-honey bg-white px-2.5 py-1 text-xs font-medium text-charcoal transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-40 dark:border-honey/45 dark:bg-black/50 dark:text-honey dark:hover:bg-honey/20"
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
                <div className="flex items-center gap-1.5 rounded-lg border border-mint/50 bg-mint/15 px-2.5 py-1.5 text-[11px] text-charcoal dark:border-mint/35 dark:bg-mint/12 dark:text-mint">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{audioNotice}</span>
                </div>
              )}
            </SpotlightCard>
          </section>

          {/* Section 3: ASR Performance */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 border-b border-charcoal/12 pb-2 dark:border-muted/30">
              <Gauge className="h-3.5 w-3.5 text-mint" />
              <h3 className="text-xs font-semibold tracking-wide text-charcoal dark:text-white">
                {t("settings.sectionPerformance")}
              </h3>
            </div>

            <SpotlightCard className="space-y-2.5 rounded-xl border border-charcoal/15 bg-charcoal/[0.02] p-3.5 dark:border-muted/30 dark:bg-black/45">
              <label className="block text-xs font-medium text-charcoal dark:text-white">
                {t("settings.gpuLimitLabel")}
              </label>
              <SlidingTabs
                layoutId="settings-gpu-limit-tabs"
                gridColsClass="grid-cols-2 sm:grid-cols-4"
                value={gpuLoadLimitPercent}
                onChange={(val) => void handleGpuLimitChange(val)}
                options={gpuPresets.map((preset) => ({
                  value: preset.value,
                  label: preset.label,
                }))}
              />
              <p className="text-[11px] leading-relaxed text-muted dark:text-white/60">
                {t("settings.gpuLimitHint")}
              </p>
            </SpotlightCard>
          </section>

          {/* Section 4: About & Updates */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 border-b border-charcoal/12 pb-2 dark:border-muted/30">
              <Info className="h-3.5 w-3.5 text-mint" />
              <h3 className="text-xs font-semibold tracking-wide text-charcoal dark:text-white">
                {t("settings.sectionAbout")}
              </h3>
            </div>

            <SpotlightCard className="space-y-3 rounded-xl border border-charcoal/15 bg-charcoal/[0.02] p-3.5 dark:border-muted/30 dark:bg-black/45">
              {/* Current version + Check for updates */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-charcoal dark:text-white">
                    {t("settings.currentVersionLabel")}
                  </span>
                  <span className="rounded-md border border-charcoal/15 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-black dark:border-muted/40 dark:bg-charcoal/70 dark:text-mint">
                    {appVersion ? `v${appVersion}` : "—"}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={() => void handleCheckUpdate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-mint px-3 py-1.5 text-xs font-semibold text-black shadow-xs shadow-mint/30 transition hover:bg-mint/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {checkingUpdate ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {checkingUpdate
                      ? t("settings.checkingUpdate")
                      : t("settings.checkUpdate")}
                  </span>
                </button>
              </div>

              {/* Update result / error banner */}
              {updateInfo && updateInfo.has_update && updateInfo.latest_version && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-mint/50 bg-mint/15 px-3 py-2 text-xs text-charcoal dark:border-mint/35 dark:bg-mint/12 dark:text-mint">
                  <div className="flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {t("settings.updateAvailable", {
                        latest: updateInfo.latest_version,
                        current: updateInfo.current_version,
                      })}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleOpenExternal(updateInfo.release_url)}
                    className="inline-flex items-center gap-1 rounded-md border border-charcoal/20 bg-white px-2.5 py-1 text-[11px] font-semibold text-black transition hover:border-mint hover:bg-mint/20 dark:border-mint/40 dark:bg-black/60 dark:text-mint dark:hover:bg-mint/20"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {t("settings.updateDownloadBtn", {
                      version: updateInfo.latest_version,
                    })}
                  </button>
                </div>
              )}

              {updateInfo && !updateInfo.has_update && (
                <div className="flex items-center gap-1.5 rounded-lg border border-charcoal/15 bg-white px-3 py-2 text-xs text-charcoal dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/85">
                  <Check className="h-3.5 w-3.5 shrink-0 text-mint" />
                  <span>
                    {t("settings.updateUpToDate", {
                      version: updateInfo.current_version,
                    })}
                  </span>
                </div>
              )}

              {updateError && (
                <div className="rounded-lg border border-crimson/40 bg-softred/15 px-3 py-2 text-xs text-crimson dark:bg-crimson/15 dark:text-softred">
                  {t("settings.updateCheckFailed", { error: updateError })}
                </div>
              )}

              {/* GitHub repository link */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/10 pt-3 dark:border-muted/25">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-charcoal dark:text-white">
                    <Github className="h-3.5 w-3.5 text-muted dark:text-white/70" />
                    <span>{t("settings.repoLabel")}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleOpenExternal(GITHUB_REPO_URL)}
                    className="mt-1 block max-w-full truncate font-mono text-[11px] text-muted underline decoration-charcoal/25 underline-offset-2 transition hover:text-black hover:decoration-mint dark:text-white/65 dark:decoration-white/25 dark:hover:text-mint"
                    title={GITHUB_REPO_URL}
                  >
                    {GITHUB_REPO_URL}
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleOpenExternal(GITHUB_REPO_URL)}
                    className="inline-flex items-center gap-1 rounded-lg border border-charcoal/15 bg-white px-2.5 py-1.5 text-xs font-medium text-charcoal transition hover:border-mint hover:bg-mint/10 dark:border-muted/35 dark:bg-charcoal/60 dark:text-white dark:hover:border-mint/70"
                  >
                    <ExternalLink className="h-3 w-3 text-mint" />
                    {t("settings.openRepo")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenExternal(GITHUB_RELEASES_URL)}
                    className="inline-flex items-center gap-1 rounded-lg border border-charcoal/15 bg-white px-2.5 py-1.5 text-xs font-medium text-charcoal transition hover:border-charcoal/35 dark:border-muted/35 dark:bg-charcoal/60 dark:text-white/85 dark:hover:border-muted/70"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {t("settings.openReleases")}
                  </button>
                </div>
              </div>
            </SpotlightCard>
          </section>
        </div>
    </>
  );
};
