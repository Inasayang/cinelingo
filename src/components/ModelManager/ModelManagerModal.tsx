import React, { useCallback, useMemo, useState } from "react";
import {
  ArrowUpCircle,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderCog,
  FolderInput,
  HardDrive,
  History,
  Languages,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Unlock,
  X,
  Zap,
} from "lucide-react";
import {
  getLanguageOptions,
  getLocalizedModelMeta,
  type TranslationKey,
  useI18n,
} from "../../i18n";
import { api, pickLocalModelPath, pickModelsDirectory } from "../../services/tauri";
import { useAppStore } from "../../stores/appStore";
import type {
  AsrEngineKind,
  HfModelCandidate,
  HfRepoInspectResult,
  ModelCategory,
  ModelStatusDto,
} from "../../types";
import { formatBytes } from "../../utils/time";
import {
  AnimatedCollapse,
  AnimatedModal,
  AnimatedSelect,
  SlidingTabs,
} from "../ui/AnimatedPrimitives";
import {
  AnimatedProgressBar,
  BorderBeam,
  NumberTicker,
  ShimmerButton,
  SpotlightCard,
} from "../ui/MagicEffects";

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

export const ModelManagerModal: React.FC = React.memo(() => {
  const show = useAppStore((s) => s.showModelModal);
  const hasOverview = useAppStore((s) => s.modelsOverview !== null);
  const setShow = useAppStore((s) => s.setShowModelModal);
  const handleClose = useCallback(() => setShow(false), [setShow]);

  return (
    <AnimatedModal
      open={show && hasOverview}
      onClose={handleClose}
      maxWidthClass="max-w-3xl"
      className="max-h-[88vh]"
    >
      <ModelManagerModalContent onClose={handleClose} />
    </AnimatedModal>
  );
});

const ENGINE_OVERRIDE_OPTIONS: { value: AsrEngineKind; label: string }[] = [
  { value: "whisper-rs", label: "whisper-rs (.bin)" },
  { value: "tiny-asr", label: "TinyASR (.tzf / .tzf.gz)" },
  { value: "sensevoice-small", label: "SenseVoice ONNX" },
  { value: "parakeet-tdt", label: "Parakeet TDT ONNX" },
  { value: "qwen3-asr", label: "Qwen3-ASR ONNX" },
  { value: "cohere-transcribe", label: "Cohere Transcribe ONNX" },
  { value: "llama-gguf", label: "GGUF (llama-server)" },
];

const HF_EXAMPLE_REPOS = ["ggerganov/whisper.cpp", "TelegramMessenger/TinyASR"] as const;

function shortSha(sha: string | null | undefined): string {
  if (!sha) return "";
  return sha.slice(0, 7);
}

const ModelManagerModalContent: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { locale, t } = useI18n();
  const overview = useAppStore((s) => s.modelsOverview);
  const setOverview = useAppStore((s) => s.setModelsOverview);
  const downloadProgress = useAppStore((s) => s.downloadProgress);
  const setSelectedModelId = useAppStore((s) => s.setSelectedModelId);

  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("all");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Version check & per-model upgrade options
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [keepBackupById, setKeepBackupById] = useState<Record<string, boolean>>({});
  const [busyVersionModelId, setBusyVersionModelId] = useState<string | null>(null);

  // Collapsible HuggingFace add panel state
  const [showHfPanel, setShowHfPanel] = useState(false);
  const [hfInput, setHfInput] = useState("");
  const [hfRevision, setHfRevision] = useState("");
  const [hfInspecting, setHfInspecting] = useState(false);
  const [hfInspectResult, setHfInspectResult] = useState<HfRepoInspectResult | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [hfDisplayName, setHfDisplayName] = useState("");
  const [hfEngine, setHfEngine] = useState<AsrEngineKind>("whisper-rs");
  const [hfDefaultLang, setHfDefaultLang] = useState("auto");
  const [hfPinOnAdd, setHfPinOnAdd] = useState(false);
  const [hfAdding, setHfAdding] = useState(false);

  const languageOptions = useMemo(() => getLanguageOptions(locale), [locale]);

  const selectedCandidate = useMemo<HfModelCandidate | null>(() => {
    if (!hfInspectResult || !selectedCandidateId) return null;
    return (
      hfInspectResult.candidates.find((c) => c.suggested_id === selectedCandidateId) ?? null
    );
  }, [hfInspectResult, selectedCandidateId]);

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

  const modelsList = overview?.models ?? [];

  const refreshModels = async () => {
    const next = await api.listModels();
    setOverview(next);
  };

  const hasActiveDownloads = Object.values(downloadProgress).some(
    (d) => d.status === "downloading"
  );

  const handleChangeModelsDir = async () => {
    if (!overview) return;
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

  const handleCheckUpdates = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setCheckingUpdates(true);
    try {
      const next = await api.checkModelUpdates(null);
      setOverview(next);
      const count = next.models.filter((m) => m.has_update).length;
      setNoticeMsg(
        count > 0
          ? t("models.updatesFound", { count })
          : t("models.allUpToDate")
      );
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setCheckingUpdates(false);
    }
  };

  const selectCandidate = (cand: HfModelCandidate) => {
    setSelectedCandidateId(cand.suggested_id);
    setHfDisplayName(cand.suggested_name);
    setHfEngine(cand.engine);
    setHfDefaultLang("auto");
  };

  const handleInspectHf = async (overrideInput?: string) => {
    const query = (overrideInput ?? hfInput).trim();
    if (!query) return;
    if (overrideInput !== undefined) {
      setHfInput(overrideInput);
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setHfInspecting(true);
    try {
      const res = await api.inspectHuggingfaceRepo(
        query,
        hfRevision.trim() || null
      );
      setHfInspectResult(res);
      if (res.candidates.length > 0) {
        selectCandidate(res.candidates[0]);
      } else {
        setSelectedCandidateId(null);
      }
    } catch (err) {
      setHfInspectResult(null);
      setSelectedCandidateId(null);
      setErrorMsg(String(err));
    } finally {
      setHfInspecting(false);
    }
  };

  const handleAddHfModel = async () => {
    if (!selectedCandidate) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    setHfAdding(true);
    try {
      const finalName = hfDisplayName.trim() || selectedCandidate.suggested_name;
      const next = await api.addHuggingfaceModel({
        suggested_id: selectedCandidate.suggested_id,
        name: finalName,
        engine: hfEngine,
        precision: selectedCandidate.precision,
        hf_repo: selectedCandidate.hf_repo,
        hf_revision: selectedCandidate.hf_revision,
        commit_sha: selectedCandidate.commit_sha,
        entry_file: selectedCandidate.entry_file,
        files: selectedCandidate.files,
        file_snapshots: selectedCandidate.file_snapshots,
        total_bytes: selectedCandidate.total_bytes,
        default_language_hint: hfDefaultLang === "auto" ? null : hfDefaultLang,
        pin_version: hfPinOnAdd,
        start_download: true,
      });
      setOverview(next);
      setShowHfPanel(false);
      setHfInspectResult(null);
      setSelectedCandidateId(null);
      setNoticeMsg(t("models.hfAddedSuccess", { name: finalName }));
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setHfAdding(false);
    }
  };

  const handleRemoveCustomModel = async (modelId: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyVersionModelId(modelId);
    try {
      const next = await api.removeCustomModel(modelId);
      setOverview(next);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyVersionModelId(null);
    }
  };

  const handleTogglePin = async (model: ModelStatusDto) => {
    setErrorMsg(null);
    setBusyVersionModelId(model.id);
    try {
      const next = await api.setModelVersionPin(model.id, !model.pinned);
      setOverview(next);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyVersionModelId(null);
    }
  };

  const handleUpgradeModel = async (modelId: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    const keepBackup = keepBackupById[modelId] ?? true;
    try {
      const next = await api.upgradeModel(modelId, keepBackup);
      setOverview(next);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleRollbackModel = async (modelId: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyVersionModelId(modelId);
    try {
      const next = await api.rollbackModelVersion(modelId);
      setOverview(next);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyVersionModelId(null);
    }
  };

  const handleCleanupBackup = async (modelId: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyVersionModelId(modelId);
    try {
      const next = await api.cleanupModelBackup(modelId);
      setOverview(next);
      setNoticeMsg(t("models.versionBackupFreed"));
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyVersionModelId(null);
    }
  };

  const countByCategory = (key: CategoryFilter) => {
    if (key === "all") return modelsList.length;
    return modelsList.filter((m) => m.category === key).length;
  };

  const renderModelCard = (m: ModelStatusDto) => {
    const meta = getLocalizedModelMeta(m, locale);
    const dl = downloadProgress[m.id];
    const isDownloading = dl?.status === "downloading";
    const isDirModel =
      !m.is_vad &&
      (m.engine === "sensevoice-small" ||
        m.engine === "parakeet-tdt" ||
        m.engine === "qwen3-asr" ||
        m.engine === "cohere-transcribe" ||
        m.engine === "llama-gguf" ||
        m.engine === "tiny-asr");
    const disabledWhisper = m.engine === "whisper-rs" && !(overview?.whisper_compiled ?? false);

    const engineBadge = m.id.startsWith("vibrato-")
      ? {
          label: "Vibrato Dict",
          cls: "bg-cream/80 text-charcoal dark:bg-honey/15 dark:text-honey",
        }
      : m.is_vad
        ? {
            label: "Silero VAD",
            cls: "bg-cream/80 text-charcoal dark:bg-honey/15 dark:text-honey",
          }
      : m.engine === "sensevoice-small"
        ? {
            label: "SenseVoice ONNX",
            cls: "bg-mint/20 text-charcoal dark:bg-mint/15 dark:text-mint",
          }
        : m.engine === "parakeet-tdt"
          ? {
              label: "Parakeet TDT",
              cls: "bg-mint/15 text-charcoal dark:bg-mint/15 dark:text-mint",
            }
          : m.engine === "qwen3-asr"
            ? {
                label: "Qwen3-ASR",
                cls: "bg-coral/20 text-charcoal dark:bg-coral/15 dark:text-coral",
              }
            : m.engine === "cohere-transcribe"
              ? {
                  label: "Cohere Transcribe",
                  cls: "bg-mint/20 text-charcoal dark:bg-mint/15 dark:text-mint",
                }
              : m.engine === "llama-gguf"
                ? {
                    label: "GGUF",
                    cls: "bg-cream/80 text-charcoal dark:bg-honey/15 dark:text-honey",
                  }
            : m.engine === "tiny-asr"
              ? {
                  label: "TinyASR Rust",
                  cls: "bg-mint/25 text-charcoal dark:bg-mint/15 dark:text-mint",
                }
              : {
                  label: "whisper-rs",
                  cls: "bg-charcoal/10 text-charcoal dark:bg-white/10 dark:text-white/85",
                };

    const hasNativeGpu =
      m.gpu_support.includes("DirectML") ||
      m.gpu_support === "CUDA GPU" ||
      m.gpu_support === "Vulkan GPU";

    return (
      <SpotlightCard
        key={m.id}
        className="rounded-xl border border-charcoal/15 bg-charcoal/[0.02] p-4 transition hover:border-mint dark:border-muted/30 dark:bg-black/50 dark:hover:border-mint/60"
      >
        {isDownloading && (
          <BorderBeam durationSec={3.4} color="#5ADF9F" borderWidth={1.5} />
        )}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-semibold text-black dark:text-white">
                {m.name}
              </h3>
              <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${engineBadge.cls}`}>
                {engineBadge.label}
              </span>
              <span className="rounded-md border border-charcoal/15 bg-white px-1.5 py-0.5 font-mono text-[10px] text-charcoal dark:border-muted/35 dark:bg-charcoal/70 dark:text-white/85">
                {m.precision}
              </span>
              <span
                className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                  hasNativeGpu
                    ? "bg-cream/80 text-charcoal dark:bg-honey/15 dark:text-honey"
                    : "bg-charcoal/10 text-muted dark:bg-charcoal dark:text-white/65"
                }`}
              >
                {hasNativeGpu && <Zap className="h-2.5 w-2.5" />}
                {meta.gpu_support}
              </span>
              {m.downloaded && (
                <span className="inline-flex items-center gap-1 rounded-md bg-mint/20 px-1.5 py-0.5 text-[10px] font-medium text-charcoal dark:bg-mint/15 dark:text-mint">
                  <CheckCircle2 className="h-3 w-3" />
                  {t("models.readyBadge", { size: formatBytes(m.disk_bytes) })}
                </span>
              )}
              {m.is_custom_model && m.hf_repo && (
                <button
                  type="button"
                  onClick={() =>
                    void api.openExternalUrl(`https://huggingface.co/${m.hf_repo}`)
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-charcoal/20 bg-white px-1.5 py-0.5 text-[10px] font-medium text-charcoal transition hover:border-mint dark:border-muted/40 dark:bg-charcoal/70 dark:text-white/85 dark:hover:border-mint/70"
                >
                  {t("models.hfSourceBadge", { repo: m.hf_repo })}
                  <ExternalLink className="h-2.5 w-2.5" />
                </button>
              )}
              {m.downloaded && m.installed_commit_sha && m.hf_repo && (
                <span className="inline-flex items-center gap-1 rounded-md border border-charcoal/15 bg-white px-1.5 py-0.5 font-mono text-[10px] text-charcoal dark:border-muted/35 dark:bg-charcoal/60 dark:text-white/80">
                  <button
                    type="button"
                    onClick={() =>
                      void api.openExternalUrl(
                        `https://huggingface.co/${m.hf_repo}/commit/${m.installed_commit_sha}`
                      )
                    }
                    className="hover:underline"
                  >
                    {(m.tracked_revision ?? "main")} @ {shortSha(m.installed_commit_sha)}
                  </button>
                  <button
                    type="button"
                    disabled={busyVersionModelId === m.id}
                    onClick={() => void handleTogglePin(m)}
                    title={
                      m.pinned ? t("models.versionUnpinTitle") : t("models.versionPinTitle")
                    }
                    className={`rounded p-0.5 transition hover:bg-charcoal/10 dark:hover:bg-white/10 ${
                      m.pinned ? "text-honey dark:text-honey" : "text-muted dark:text-white/55"
                    }`}
                  >
                    {m.pinned ? (
                      <Lock className="h-2.5 w-2.5" />
                    ) : (
                      <Unlock className="h-2.5 w-2.5" />
                    )}
                  </button>
                </span>
              )}
              {m.downloaded &&
                !m.installed_commit_sha &&
                (m.is_custom_path || m.hf_repo) && (
                  <span className="rounded-md bg-charcoal/10 px-1.5 py-0.5 text-[10px] font-medium text-muted dark:bg-charcoal dark:text-white/65">
                    {t("models.versionLocalImported")}
                  </span>
                )}
              {m.downloaded && m.has_update && !isDownloading && (
                <span className="inline-flex items-center gap-1 rounded-md bg-mint/25 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-charcoal dark:bg-mint/20 dark:text-mint">
                  <ArrowUpCircle className="h-3 w-3" />
                  {t("models.versionUpdateBadge", {
                    sha: shortSha(m.remote_commit_sha),
                  })}
                </span>
              )}
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-muted dark:text-white/70">
              {meta.description}
            </p>

            {/* Suitable languages highlight row */}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-mint/40 bg-mint/15 px-2 py-0.5 text-[11px] font-medium text-charcoal dark:border-mint/30 dark:bg-mint/12 dark:text-mint">
                <Languages className="h-3 w-3 text-charcoal dark:text-mint" />
                {t("models.suitableLanguages", { languages: meta.supported_languages })}
              </span>
              <span className="text-[11px] text-muted dark:text-white/65">
                {meta.recommended_for}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-muted dark:text-white/55">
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
                className="rounded-lg bg-crimson px-3 py-1.5 text-xs font-medium text-white transition hover:bg-crimson/85"
              >
                {t("models.cancel")}
              </button>
            ) : (
              <>
                {!m.downloaded && (
                  <ShimmerButton
                    disabled={disabledWhisper}
                    onClick={() => void handleDownload(m.id)}
                    className="rounded-lg px-3 py-1.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("models.download")}
                  </ShimmerButton>
                )}
                <button
                  onClick={() => void handleImportLocal(m.id, isDirModel)}
                  title={
                    isDirModel
                      ? t("models.importDirTitle")
                      : t("models.importFileTitle")
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1.5 text-xs text-charcoal transition hover:border-charcoal/40 hover:text-black dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/85 dark:hover:border-muted/70 dark:hover:text-white"
                >
                  <FolderInput className="h-3.5 w-3.5" />
                  {t("models.importLocal")}
                </button>
                {m.downloaded && (
                  <button
                    onClick={() => void handleDelete(m.id)}
                    title={t("models.deleteModelTitle")}
                    className="rounded-lg border border-charcoal/15 p-1.5 text-muted transition hover:border-crimson/50 hover:bg-softred/15 hover:text-crimson dark:border-muted/35 dark:text-white/60 dark:hover:border-crimson/50 dark:hover:bg-crimson/15 dark:hover:text-softred"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
                {m.is_custom_model && (
                  <button
                    disabled={busyVersionModelId === m.id}
                    onClick={() => void handleRemoveCustomModel(m.id)}
                    title={t("models.hfRemoveTitle")}
                    className="rounded-lg border border-crimson/35 px-2 py-1.5 text-[11px] font-medium text-crimson transition hover:bg-softred/15 disabled:opacity-40 dark:border-crimson/40 dark:text-softred dark:hover:bg-crimson/15"
                  >
                    {t("models.hfRemoveBtn")}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Version upgrade / rollback / backup cleanup bar */}
        {!isDownloading &&
          ((m.downloaded && m.has_update) || m.has_backup) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-charcoal/10 pt-2.5 text-[11px] dark:border-muted/25">
              {m.downloaded && m.has_update && (
                <>
                  <button
                    disabled={busyVersionModelId === m.id}
                    onClick={() => void handleUpgradeModel(m.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-mint px-2.5 py-1 font-medium text-black transition hover:opacity-90 disabled:opacity-40"
                  >
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                    {t("models.versionUpgradeBtn")}
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-muted dark:text-white/70">
                    <input
                      type="checkbox"
                      checked={keepBackupById[m.id] ?? true}
                      onChange={(e) =>
                        setKeepBackupById((prev) => ({
                          ...prev,
                          [m.id]: e.target.checked,
                        }))
                      }
                      className="h-3.5 w-3.5 accent-mint"
                    />
                    {t("models.versionKeepBackup")}
                  </label>
                </>
              )}
              {m.has_backup && (
                <>
                  <button
                    disabled={busyVersionModelId === m.id}
                    onClick={() => void handleRollbackModel(m.id)}
                    title={t("models.versionRollbackTitle", {
                      sha: shortSha(m.backup_commit_sha) || "prev",
                    })}
                    className="inline-flex items-center gap-1 rounded-lg border border-honey/60 bg-cream/60 px-2.5 py-1 font-medium text-charcoal transition hover:bg-cream disabled:opacity-40 dark:border-honey/40 dark:bg-honey/15 dark:text-honey dark:hover:bg-honey/25"
                  >
                    <History className="h-3 w-3" />
                    {t("models.versionRollbackBtn")}
                  </button>
                  <button
                    disabled={busyVersionModelId === m.id}
                    onClick={() => void handleCleanupBackup(m.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1 text-muted transition hover:border-charcoal/40 hover:text-black disabled:opacity-40 dark:border-muted/35 dark:bg-charcoal/60 dark:text-white/70 dark:hover:text-white"
                  >
                    <Trash2 className="h-3 w-3" />
                    {t("models.versionCleanupBackup", {
                      size: formatBytes(m.backup_bytes),
                    })}
                  </button>
                </>
              )}
            </div>
          )}

        {/* Download progress bar */}
        {isDownloading && dl && (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-[11px] text-charcoal dark:text-mint">
              <span className="flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin" />
                {t("models.downloading", {
                  file: dl.file_name,
                  downloaded: formatBytes(dl.downloaded_bytes),
                  total: formatBytes(dl.total_bytes),
                })}
              </span>
              <span className="font-mono">
                {formatBytes(dl.speed_bps)}/s ·{" "}
                <NumberTicker value={Math.round(dl.progress * 100)} suffix="%" />
              </span>
            </div>
            <AnimatedProgressBar progress={dl.progress} tone="mint" />
          </div>
        )}

        {dl?.status === "error" && dl.error && (
          <div className="mt-2 rounded border border-crimson/40 bg-softred/15 px-2.5 py-1.5 text-xs text-crimson dark:bg-crimson/15 dark:text-softred">
            {t("models.downloadFailed", { error: dl.error })}
          </div>
        )}
      </SpotlightCard>
    );
  };

  if (!overview) return null;

  return (
    <>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-charcoal/12 px-5 py-4 dark:border-muted/30">
          <div>
            <h2 className="text-base font-semibold text-black dark:text-white">
              {t("models.modalTitle")}
            </h2>
            <p className="mt-0.5 text-xs text-muted dark:text-white/65">
              {overview.directml_enabled ? t("models.dmlReady") : t("models.cpuBuild")}
              {overview.whisper_gpu_enabled
                ? t("models.whisperGpuEnabled")
                : t("models.whisperGpuHint")}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted transition hover:bg-charcoal/8 hover:text-black active:scale-95 dark:text-white/65 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Custom installation directory */}
        <div className="space-y-2 border-b border-charcoal/12 bg-charcoal/[0.03] px-5 py-3 text-xs dark:border-muted/30 dark:bg-black/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 text-charcoal dark:text-white/85">
              <HardDrive className="h-3.5 w-3.5 shrink-0 text-mint" />
              <span className="shrink-0 text-muted dark:text-white/60">
                {t("models.installDir")}
              </span>
              <span
                className="min-w-0 flex-1 truncate font-mono text-[11px] text-black dark:text-white"
                title={overview.models_dir}
              >
                {overview.models_dir}
              </span>
              {overview.is_custom_models_dir && (
                <span className="shrink-0 rounded bg-mint/20 px-1.5 py-0.5 text-[10px] font-medium text-charcoal dark:bg-mint/15 dark:text-mint">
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
                className="inline-flex items-center gap-1 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1 text-charcoal transition hover:border-mint hover:text-black active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/85 dark:hover:border-mint/70 dark:hover:text-white"
              >
                <FolderCog className="h-3.5 w-3.5 text-mint" />
                {t("models.changeDir")}
              </button>
              {overview.is_custom_models_dir && (
                <button
                  disabled={hasActiveDownloads}
                  onClick={() => void handleResetModelsDir()}
                  title={t("models.resetDefaultTitle", { dir: overview.default_models_dir })}
                  className="inline-flex items-center gap-1 rounded-lg border border-charcoal/15 bg-white px-2 py-1 text-muted transition hover:border-charcoal/30 hover:text-black active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/35 dark:bg-charcoal/50 dark:text-white/65 dark:hover:border-muted/60 dark:hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  {t("models.resetDefault")}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted dark:text-white/55">
            <span>{t("models.dirHint")}</span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={hasActiveDownloads || checkingUpdates}
                onClick={() => void handleCheckUpdates()}
                className="inline-flex items-center gap-1 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1 text-charcoal transition hover:border-mint hover:text-black active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/85 dark:hover:border-mint/70 dark:hover:text-white"
              >
                <RefreshCw
                  className={`h-3 w-3 text-mint ${checkingUpdates ? "animate-spin" : ""}`}
                />
                {checkingUpdates
                  ? t("models.checkingUpdates")
                  : t("models.checkUpdatesBtn")}
              </button>
              <button
                type="button"
                onClick={() => setShowHfPanel((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-medium transition active:scale-95 ${
                  showHfPanel
                    ? "border-mint bg-mint/20 text-charcoal dark:border-mint/60 dark:bg-mint/15 dark:text-mint"
                    : "border-charcoal/20 bg-white text-charcoal hover:border-mint dark:border-muted/40 dark:bg-charcoal/60 dark:text-white/85 dark:hover:border-mint/70"
                }`}
              >
                <Plus className="h-3 w-3" />
                {t("models.hfToggleBtn")}
              </button>
            </div>
          </div>

          <AnimatedCollapse open={showHfPanel}>
            <div className="mt-2 space-y-3 rounded-xl border border-charcoal/15 bg-white p-3.5 dark:border-muted/35 dark:bg-charcoal/35">
              <div>
                <h3 className="text-xs font-semibold text-black dark:text-white">
                  {t("models.hfPanelTitle")}
                </h3>
                <p className="mt-0.5 text-[11px] text-muted dark:text-white/60">
                  {t("models.hfPanelSubtitle")}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={hfInput}
                  onChange={(e) => setHfInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleInspectHf();
                  }}
                  placeholder={t("models.hfInputPlaceholder")}
                  className="min-w-[220px] flex-1 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1.5 text-xs text-black placeholder:text-muted/70 focus:border-mint focus:outline-none dark:border-muted/40 dark:bg-black/60 dark:text-white dark:placeholder:text-white/40"
                />
                <input
                  type="text"
                  value={hfRevision}
                  onChange={(e) => setHfRevision(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleInspectHf();
                  }}
                  title={t("models.hfRevisionLabel")}
                  placeholder={t("models.hfRevisionPlaceholder")}
                  className="w-28 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1.5 font-mono text-xs text-black placeholder:text-muted/70 focus:border-mint focus:outline-none dark:border-muted/40 dark:bg-black/60 dark:text-white dark:placeholder:text-white/40"
                />
                <button
                  type="button"
                  disabled={hfInspecting || !hfInput.trim()}
                  onClick={() => void handleInspectHf()}
                  className="inline-flex items-center gap-1 rounded-lg bg-mint px-3 py-1.5 text-xs font-medium text-black transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {hfInspecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  {hfInspecting ? t("models.hfParsing") : t("models.hfParseBtn")}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted dark:text-white/55">
                  {t("models.hfExampleLabel")}
                </span>
                {HF_EXAMPLE_REPOS.map((repo) => (
                  <button
                    key={repo}
                    type="button"
                    disabled={hfInspecting}
                    onClick={() => void handleInspectHf(repo)}
                    className="rounded-md border border-charcoal/15 bg-charcoal/[0.04] px-2 py-0.5 font-mono text-[10px] text-charcoal transition hover:border-mint dark:border-muted/35 dark:bg-black/50 dark:text-white/80 dark:hover:border-mint/70"
                  >
                    {repo}
                  </button>
                ))}
              </div>

              {hfInspectResult && (
                <div className="space-y-2.5 border-t border-charcoal/10 pt-2.5 dark:border-muted/25">
                  <div className="text-[11px] text-muted dark:text-white/65">
                    {hfInspectResult.candidates.length > 0
                      ? t("models.hfCandidateCount", {
                          count: hfInspectResult.candidates.length,
                          revision: hfInspectResult.revision,
                          sha: shortSha(hfInspectResult.commit_sha),
                        })
                      : t("models.hfEmptyCandidates")}
                  </div>

                  {hfInspectResult.candidates.length > 0 && (
                    <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                      {hfInspectResult.candidates.map((cand) => {
                        const active = cand.suggested_id === selectedCandidateId;
                        return (
                          <button
                            key={cand.suggested_id}
                            type="button"
                            onClick={() => selectCandidate(cand)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                              active
                                ? "border-mint bg-mint/15 text-black dark:border-mint dark:bg-mint/15 dark:text-white"
                                : "border-charcoal/15 bg-white text-charcoal hover:border-mint/60 dark:border-muted/30 dark:bg-black/40 dark:text-white/85"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate font-medium">
                                  {cand.suggested_name}
                                </span>
                                {cand.is_direct_match && (
                                  <span className="rounded bg-mint/25 px-1.5 py-0.5 text-[10px] font-medium text-charcoal dark:bg-mint/20 dark:text-mint">
                                    {t("models.hfDirectMatchBadge")}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px]">
                              <span className="rounded bg-charcoal/10 px-1.5 py-0.5 text-charcoal dark:bg-white/10 dark:text-white/80">
                                {cand.engine}
                              </span>
                              <span className="rounded border border-charcoal/15 px-1.5 py-0.5 dark:border-muted/35">
                                {cand.precision}
                              </span>
                              <span className="text-muted dark:text-white/60">
                                {cand.size_label}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {selectedCandidate && (
                    <div className="space-y-2.5 rounded-lg border border-charcoal/12 bg-charcoal/[0.02] p-3 dark:border-muted/30 dark:bg-black/40">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <label className="space-y-1 text-[11px] sm:col-span-1">
                          <span className="text-muted dark:text-white/65">
                            {t("models.hfDisplayNameLabel")}
                          </span>
                          <input
                            type="text"
                            value={hfDisplayName}
                            onChange={(e) => setHfDisplayName(e.target.value)}
                            className="w-full rounded-lg border border-charcoal/20 bg-white px-2 py-1 text-xs text-black focus:border-mint focus:outline-none dark:border-muted/40 dark:bg-black/60 dark:text-white"
                          />
                        </label>
                        <div className="space-y-1 text-[11px]">
                          <span className="text-muted dark:text-white/65">
                            {t("models.hfEngineLabel")}
                          </span>
                          <AnimatedSelect
                            value={hfEngine}
                            onChange={setHfEngine}
                            options={ENGINE_OVERRIDE_OPTIONS}
                            triggerClassName="w-full rounded-lg border border-charcoal/20 bg-white px-2 py-1 text-xs text-black dark:border-muted/40 dark:bg-black/60 dark:text-white"
                          />
                        </div>
                        <div className="space-y-1 text-[11px]">
                          <span className="text-muted dark:text-white/65">
                            {t("models.hfDefaultLangLabel")}
                          </span>
                          <AnimatedSelect
                            value={hfDefaultLang}
                            onChange={setHfDefaultLang}
                            options={languageOptions}
                            triggerClassName="w-full rounded-lg border border-charcoal/20 bg-white px-2 py-1 text-xs text-black dark:border-muted/40 dark:bg-black/60 dark:text-white"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-charcoal dark:text-white/80">
                          <input
                            type="checkbox"
                            checked={hfPinOnAdd}
                            onChange={(e) => setHfPinOnAdd(e.target.checked)}
                            className="h-3.5 w-3.5 accent-mint"
                          />
                          {t("models.hfPinOnAdd")}
                        </label>
                        <ShimmerButton
                          disabled={hfAdding}
                          onClick={() => void handleAddHfModel()}
                          className="rounded-lg px-3 py-1.5 text-xs"
                        >
                          {hfAdding ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          {hfAdding
                            ? t("models.hfAdding")
                            : t("models.hfAddAndDownload")}
                        </ShimmerButton>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </AnimatedCollapse>
        </div>

        {/* Category Filter Tabs (Spring SlidingTabs) */}
        <div className="border-b border-charcoal/12 bg-white/80 px-5 py-2.5 dark:border-muted/30 dark:bg-black/30">
          <SlidingTabs
            layoutId="model-manager-category-tabs"
            value={activeCategory}
            onChange={setActiveCategory}
            options={(
              [
                { key: "all", label: t("models.tabAll") },
                ...CATEGORY_META.map((c) => ({ key: c.key, label: t(c.shortTitleKey) })),
              ] as { key: CategoryFilter; label: string }[]
            ).map((tab) => ({
              value: tab.key,
              label: tab.label,
              badge: countByCategory(tab.key),
            }))}
          />
        </div>

        {noticeMsg && (
          <div className="mx-5 mt-3 rounded-lg border border-mint/45 bg-mint/15 px-3 py-2 text-xs text-charcoal dark:border-mint/35 dark:bg-mint/12 dark:text-mint">
            {noticeMsg}
          </div>
        )}

        {errorMsg && (
          <div className="mx-5 mt-3 rounded-lg border border-crimson/40 bg-softred/15 px-3 py-2 text-xs text-crimson dark:bg-crimson/15 dark:text-softred">
            {errorMsg}
          </div>
        )}

        {/* Categorized Model Sections */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {groupedSections.map((section) => (
            <div key={section.key} className="space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-charcoal/12 pb-1.5 dark:border-muted/30">
                <h3 className="text-xs font-semibold tracking-wide text-charcoal dark:text-white">
                  {section.title}
                </h3>
                <span className="text-[11px] text-muted dark:text-white/55">{section.subtitle}</span>
              </div>
              <div className="space-y-2.5">{section.items.map(renderModelCard)}</div>
            </div>
          ))}
        </div>
    </>
  );
};
