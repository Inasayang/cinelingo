import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderCog,
  FolderInput,
  HardDrive,
  Languages,
  Loader2,
  RotateCcw,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { getLocalizedModelMeta, type TranslationKey, useI18n } from "../../i18n";
import { api, pickLocalModelPath, pickModelsDirectory } from "../../services/tauri";
import { useAppStore } from "../../stores/appStore";
import type { ModelCategory, ModelStatusDto } from "../../types";
import { formatBytes } from "../../utils/time";

type CategoryFilter = "all" | ModelCategory;

const CATEGORY_META: {
  key: ModelCategory;
  titleKey: TranslationKey;
  shortTitleKey: TranslationKey;
  subtitleKey: TranslationKey;
}[] = [
  {
    key: "small",
    titleKey: "models.catSmall",
    shortTitleKey: "models.catSmallShort",
    subtitleKey: "models.catSmallSub",
  },
  {
    key: "medium",
    titleKey: "models.catMedium",
    shortTitleKey: "models.catMediumShort",
    subtitleKey: "models.catMediumSub",
  },
  {
    key: "large",
    titleKey: "models.catLarge",
    shortTitleKey: "models.catLargeShort",
    subtitleKey: "models.catLargeSub",
  },
  {
    key: "vad",
    titleKey: "models.catVad",
    shortTitleKey: "models.catVadShort",
    subtitleKey: "models.catVadSub",
  },
];

export const ModelManagerModal: React.FC = () => {
  const { locale, t } = useI18n();
  const show = useAppStore((s) => s.showModelModal);
  const setShow = useAppStore((s) => s.setShowModelModal);
  const overview = useAppStore((s) => s.modelsOverview);
  const setOverview = useAppStore((s) => s.setModelsOverview);
  const downloadProgress = useAppStore((s) => s.downloadProgress);
  const setSelectedModelId = useAppStore((s) => s.setSelectedModelId);

  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("all");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const groupedSections = useMemo(() => {
    const models = overview?.models ?? [];
    const sections = CATEGORY_META.map((meta) => ({
      key: meta.key,
      title: t(meta.titleKey),
      shortTitle: t(meta.shortTitleKey),
      subtitle: t(meta.subtitleKey),
      items: models.filter((m) => m.category === meta.key),
    })).filter((sec) => sec.items.length > 0);

    if (activeCategory === "all") return sections;
    return sections.filter((sec) => sec.key === activeCategory);
  }, [overview?.models, activeCategory, t]);

  if (!show || !overview) return null;

  const refreshModels = async () => {
    const next = await api.listModels();
    setOverview(next);
  };

  const hasActiveDownloads = Object.values(downloadProgress).some(
    (d) => d.status === "downloading"
  );

  const handleChangeModelsDir = async () => {
    setErrorMsg(null);
    const chosen = await pickModelsDirectory(
      overview.models_dir,
      t("dialog.pickModelsDirTitle")
    );
    if (!chosen) return;
    try {
      const next = await api.setModelsDir(chosen);
      setOverview(next);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleResetModelsDir = async () => {
    setErrorMsg(null);
    try {
      const next = await api.resetModelsDir();
      setOverview(next);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleDownload = async (modelId: string) => {
    setErrorMsg(null);
    try {
      await api.downloadModel(modelId);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleDelete = async (modelId: string) => {
    setErrorMsg(null);
    try {
      await api.deleteModel(modelId);
      await refreshModels();
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleImportLocal = async (modelId: string, isDirModel: boolean) => {
    setErrorMsg(null);
    const chosen = await pickLocalModelPath(isDirModel, {
      dirTitle: t("dialog.pickModelDirTitle"),
      fileTitle: t("dialog.pickModelFileTitle"),
      filterName: t("dialog.pickModelFileFilter"),
    });
    if (!chosen) return;
    try {
      await api.importLocalModel(modelId, chosen);
      await refreshModels();
      if (modelId !== "silero-vad") {
        setSelectedModelId(modelId);
      }
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const countByCategory = (key: CategoryFilter) => {
    if (key === "all") return overview.models.length;
    return overview.models.filter((m) => m.category === key).length;
  };

  const renderModelCard = (m: ModelStatusDto) => {
    const meta = getLocalizedModelMeta(m, locale);
    const dl = downloadProgress[m.id];
    const isDownloading = dl?.status === "downloading";
    const isDirModel =
      !m.is_vad &&
      (m.engine === "sensevoice-small" ||
        m.engine === "parakeet-tdt" ||
        m.engine === "qwen3-asr");
    const disabledWhisper = m.engine === "whisper-rs" && !overview.whisper_compiled;

    const engineBadge = m.is_vad
      ? {
          label: "Silero VAD",
          cls: "bg-sky-500/10 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
        }
      : m.engine === "sensevoice-small"
        ? {
            label: "SenseVoice ONNX",
            cls: "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
          }
        : m.engine === "parakeet-tdt"
          ? {
              label: "Parakeet TDT",
              cls: "bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
            }
          : m.engine === "qwen3-asr"
            ? {
                label: "Qwen3-ASR",
                cls: "bg-fuchsia-500/10 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300",
              }
            : {
                label: "whisper-rs",
                cls: "bg-indigo-500/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
              };

    const hasNativeGpu =
      m.gpu_support.includes("DirectML") ||
      m.gpu_support === "CUDA GPU" ||
      m.gpu_support === "Vulkan GPU";

    return (
      <div
        key={m.id}
        className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950/70 dark:hover:border-zinc-700"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {m.name}
              </h3>
              <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${engineBadge.cls}`}>
                {engineBadge.label}
              </span>
              <span className="rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-zinc-700 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-300">
                {m.precision}
              </span>
              <span
                className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                  hasNativeGpu
                    ? "bg-amber-500/15 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                    : "bg-zinc-200/80 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                }`}
              >
                {hasNativeGpu && <Zap className="h-2.5 w-2.5" />}
                {meta.gpu_support}
              </span>
              {m.downloaded && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {t("models.readyBadge", { size: formatBytes(m.disk_bytes) })}
                </span>
              )}
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              {meta.description}
            </p>

            {/* Suitable languages highlight row */}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/25 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-200">
                <Languages className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                {t("models.suitableLanguages", { languages: meta.supported_languages })}
              </span>
              <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                {meta.recommended_for}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
              <span>{t("models.sizeLabel", { size: m.size_label })}</span>
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3 w-3" />
                {t("models.ramLabel", { ram: m.ram_hint })}
              </span>
            </div>
          </div>

          {/* Actions */}
          <div className="flex shrink-0 items-center gap-1.5">
            {isDownloading ? (
              <button
                onClick={() => void api.cancelModelDownload(m.id)}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500 dark:bg-red-600/80 dark:hover:bg-red-500"
              >
                {t("models.cancel")}
              </button>
            ) : (
              <>
                {!m.downloaded && (
                  <button
                    disabled={disabledWhisper}
                    onClick={() => void handleDownload(m.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("models.download")}
                  </button>
                )}
                <button
                  onClick={() => void handleImportLocal(m.id, isDirModel)}
                  title={
                    isDirModel
                      ? t("models.importDirTitle")
                      : t("models.importFileTitle")
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-700 transition hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:text-white"
                >
                  <FolderInput className="h-3.5 w-3.5" />
                  {t("models.importLocal")}
                </button>
                {m.downloaded && (
                  <button
                    onClick={() => void handleDelete(m.id)}
                    title={t("models.deleteModelTitle")}
                    className="rounded-lg border border-zinc-200 p-1.5 text-zinc-500 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-red-500/40 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Download progress bar */}
        {isDownloading && dl && (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-[11px] text-indigo-600 dark:text-indigo-300">
              <span className="flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin" />
                {t("models.downloading", {
                  file: dl.file_name,
                  downloaded: formatBytes(dl.downloaded_bytes),
                  total: formatBytes(dl.total_bytes),
                })}
              </span>
              <span className="font-mono">
                {formatBytes(dl.speed_bps)}/s · {Math.round(dl.progress * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all"
                style={{ width: `${Math.round(dl.progress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {dl?.status === "error" && dl.error && (
          <div className="mt-2 rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700 dark:border-transparent dark:bg-red-950/50 dark:text-red-300">
            {t("models.downloadFailed", { error: dl.error })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm dark:bg-black/70">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div>
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {t("models.modalTitle")}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {overview.directml_enabled ? t("models.dmlReady") : t("models.cpuBuild")}
              {overview.whisper_gpu_enabled
                ? t("models.whisperGpuEnabled")
                : t("models.whisperGpuHint")}
            </p>
          </div>
          <button
            onClick={() => setShow(false)}
            className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Custom installation directory */}
        <div className="space-y-2 border-b border-zinc-200/80 bg-zinc-50 px-5 py-3 text-xs dark:border-zinc-800/80 dark:bg-zinc-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 text-zinc-700 dark:text-zinc-300">
              <HardDrive className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="shrink-0 text-zinc-500 dark:text-zinc-400">
                {t("models.installDir")}
              </span>
              <span
                className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-800 dark:text-zinc-200"
                title={overview.models_dir}
              >
                {overview.models_dir}
              </span>
              {overview.is_custom_models_dir && (
                <span className="shrink-0 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-700 dark:text-indigo-300">
                  {t("models.customBadge")}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                disabled={hasActiveDownloads}
                onClick={() => void handleChangeModelsDir()}
                title={
                  hasActiveDownloads
                    ? t("models.changeDirDisabled")
                    : t("models.changeDirTitle")
                }
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-zinc-700 transition hover:border-indigo-500/50 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-indigo-500/50 dark:hover:text-white"
              >
                <FolderCog className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                {t("models.changeDir")}
              </button>
              {overview.is_custom_models_dir && (
                <button
                  disabled={hasActiveDownloads}
                  onClick={() => void handleResetModelsDir()}
                  title={t("models.resetDefaultTitle", { dir: overview.default_models_dir })}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
                >
                  <RotateCcw className="h-3 w-3" />
                  {t("models.resetDefault")}
                </button>
              )}
            </div>
          </div>

          <div className="text-[11px] text-zinc-500">{t("models.dirHint")}</div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 border-b border-zinc-200/80 bg-white/95 px-5 py-2.5 dark:border-zinc-800/80 dark:bg-zinc-900/90">
          {(
            [
              { key: "all", label: t("models.tabAll") },
              ...CATEGORY_META.map((c) => ({ key: c.key, label: t(c.shortTitleKey) })),
            ] as { key: CategoryFilter; label: string }[]
          ).map((tab) => {
            const active = activeCategory === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveCategory(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/20"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-zinc-200/80 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                  }`}
                >
                  {countByCategory(tab.key)}
                </span>
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Categorized Model Sections */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {groupedSections.map((section) => (
            <div key={section.key} className="space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-200 pb-1.5 dark:border-zinc-800/70">
                <h3 className="text-xs font-semibold tracking-wide text-zinc-800 dark:text-zinc-200">
                  {section.title}
                </h3>
                <span className="text-[11px] text-zinc-500">{section.subtitle}</span>
              </div>
              <div className="space-y-2.5">{section.items.map(renderModelCard)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
