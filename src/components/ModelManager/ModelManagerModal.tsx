import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderCog,
  FolderInput,
  Globe,
  HardDrive,
  Languages,
  Loader2,
  RotateCcw,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { api, pickLocalModelPath, pickModelsDirectory } from "../../services/tauri";
import { useAppStore } from "../../stores/appStore";
import type { ModelCategory, ModelStatusDto } from "../../types";
import { formatBytes } from "../../utils/time";

type CategoryFilter = "all" | ModelCategory;

const CATEGORY_META: {
  key: ModelCategory;
  title: string;
  shortTitle: string;
  subtitle: string;
}[] = [
  {
    key: "small",
    title: "轻量小模型",
    shortTitle: "小模型",
    subtitle: "约 230–270 MB · 极速识别、低内存占用，适合轻薄本与日常快听",
  },
  {
    key: "medium",
    title: "均衡中模型",
    shortTitle: "中模型",
    subtitle: "约 540–580 MB · 速度与精度平衡，英语及多语种日常精听推荐",
  },
  {
    key: "large",
    title: "高精度大模型",
    shortTitle: "大模型",
    subtitle: "约 870 MB–1.1 GB · 最高识别精度，适合长难句、复杂口音与全精度需求",
  },
  {
    key: "vad",
    title: "辅助断句组件",
    shortTitle: "断句组件",
    subtitle: "双引擎共用语音端点检测，提升断句自然度并减少静音幻觉",
  },
];

export const ModelManagerModal: React.FC = () => {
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
      ...meta,
      items: models.filter((m) => m.category === meta.key),
    })).filter((sec) => sec.items.length > 0);

    if (activeCategory === "all") return sections;
    return sections.filter((sec) => sec.key === activeCategory);
  }, [overview?.models, activeCategory]);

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
    const chosen = await pickModelsDirectory(overview.models_dir);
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

  const handleToggleMirror = async () => {
    setErrorMsg(null);
    await api.setMirrorEnabled(!overview.use_mirror);
    await refreshModels();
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

  const handleImportLocal = async (modelId: string, isSenseVoiceDir: boolean) => {
    setErrorMsg(null);
    const chosen = await pickLocalModelPath(isSenseVoiceDir);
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
    const dl = downloadProgress[m.id];
    const isDownloading = dl?.status === "downloading";
    const isDirModel =
      !m.is_vad &&
      (m.engine === "sensevoice-small" ||
        m.engine === "parakeet-tdt" ||
        m.engine === "qwen3-asr");
    const disabledWhisper = m.engine === "whisper-rs" && !overview.whisper_compiled;

    const engineBadge = m.is_vad
      ? { label: "Silero VAD", cls: "bg-sky-500/15 text-sky-300" }
      : m.engine === "sensevoice-small"
        ? { label: "SenseVoice ONNX", cls: "bg-emerald-500/15 text-emerald-300" }
        : m.engine === "parakeet-tdt"
          ? { label: "Parakeet TDT", cls: "bg-teal-500/15 text-teal-300" }
          : m.engine === "qwen3-asr"
            ? { label: "Qwen3-ASR", cls: "bg-fuchsia-500/15 text-fuchsia-300" }
            : { label: "whisper-rs", cls: "bg-indigo-500/15 text-indigo-300" };

    const hasNativeGpu =
      m.gpu_support.includes("DirectML") ||
      m.gpu_support === "CUDA GPU" ||
      m.gpu_support === "Vulkan GPU";

    return (
      <div
        key={m.id}
        className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 transition hover:border-zinc-700"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-semibold text-zinc-100">{m.name}</h3>
              <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${engineBadge.cls}`}>
                {engineBadge.label}
              </span>
              <span className="rounded-md border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {m.precision}
              </span>
              <span
                className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                  hasNativeGpu
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-zinc-800 text-zinc-400"
                }`}
              >
                {hasNativeGpu && <Zap className="h-2.5 w-2.5" />}
                {m.gpu_support}
              </span>
              {m.downloaded && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  已就绪 ({formatBytes(m.disk_bytes)})
                </span>
              )}
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{m.description}</p>

            {/* Suitable languages highlight row */}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/25 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-200">
                <Languages className="h-3 w-3 text-indigo-400" />
                适合语言：{m.supported_languages}
              </span>
              <span className="text-[11px] text-zinc-400">{m.recommended_for}</span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
              <span>体积：{m.size_label}</span>
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3 w-3" />
                内存/显存：{m.ram_hint}
              </span>
            </div>
          </div>

          {/* Actions */}
          <div className="flex shrink-0 items-center gap-1.5">
            {isDownloading ? (
              <button
                onClick={() => void api.cancelModelDownload(m.id)}
                className="rounded-lg bg-red-600/80 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500"
              >
                取消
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
                    下载
                  </button>
                )}
                <button
                  onClick={() => void handleImportLocal(m.id, isDirModel)}
                  title={
                    isDirModel
                      ? "导入包含该模型完整文件的本地目录"
                      : "导入本地已下载的模型文件"
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-600 hover:text-white"
                >
                  <FolderInput className="h-3.5 w-3.5" />
                  本地导入
                </button>
                {m.downloaded && (
                  <button
                    onClick={() => void handleDelete(m.id)}
                    title="删除本地模型"
                    className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 transition hover:border-red-500/40 hover:bg-red-950/40 hover:text-red-300"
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
            <div className="mb-1 flex items-center justify-between text-[11px] text-indigo-300">
              <span className="flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin" />
                正在下载 {dl.file_name} ({formatBytes(dl.downloaded_bytes)} /{" "}
                {formatBytes(dl.total_bytes)})
              </span>
              <span className="font-mono">
                {formatBytes(dl.speed_bps)}/s · {Math.round(dl.progress * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all"
                style={{ width: `${Math.round(dl.progress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {dl?.status === "error" && dl.error && (
          <div className="mt-2 rounded bg-red-950/50 px-2.5 py-1.5 text-xs text-red-300">
            下载失败：{dl.error}（支持断点续传，可切换镜像后重试）
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">本地离线 ASR 模型管理</h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              {overview.directml_enabled
                ? "DirectML GPU 加速已就绪（SenseVoice / Parakeet TDT 直连显卡）"
                : "当前为 CPU 推理构建"}
              {overview.whisper_gpu_enabled
                ? " · Whisper GPU 加速已启用"
                : " · Whisper 需装 CUDA/Vulkan SDK 后启用显卡编译"}
            </p>
          </div>
          <button
            onClick={() => setShow(false)}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Custom installation directory + Mirror toggle */}
        <div className="space-y-2.5 border-b border-zinc-800/80 bg-zinc-950/60 px-5 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 text-zinc-300">
              <HardDrive className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              <span className="shrink-0 text-zinc-400">模型安装目录：</span>
              <span
                className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-200"
                title={overview.models_dir}
              >
                {overview.models_dir}
              </span>
              {overview.is_custom_models_dir && (
                <span className="shrink-0 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-300">
                  自定义
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                disabled={hasActiveDownloads}
                onClick={() => void handleChangeModelsDir()}
                title={
                  hasActiveDownloads
                    ? "请先等待当前下载完成或取消后再更改目录"
                    : "选择新的本地文件夹作为模型下载与安装目录"
                }
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-zinc-200 transition hover:border-indigo-500/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <FolderCog className="h-3.5 w-3.5 text-indigo-400" />
                更改目录
              </button>
              {overview.is_custom_models_dir && (
                <button
                  disabled={hasActiveDownloads}
                  onClick={() => void handleResetModelsDir()}
                  title={`恢复默认目录：${overview.default_models_dir}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" />
                  恢复默认
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500">
              新下载的模型将保存到上述目录；更改目录不会删除旧目录中的文件，若目标目录已有模型将自动识别。
            </span>
            <button
              onClick={() => void handleToggleMirror()}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 transition ${
                overview.use_mirror
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-zinc-700 bg-zinc-900 text-zinc-300"
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              {overview.use_mirror ? "下载源：国内镜像 (hf-mirror.com)" : "下载源：HuggingFace 官方"}
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 border-b border-zinc-800/80 bg-zinc-900/90 px-5 py-2.5">
          {(
            [
              { key: "all", label: "全部模型" },
              ...CATEGORY_META.map((c) => ({ key: c.key, label: c.shortTitle })),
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
                    : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    active ? "bg-white/20 text-white" : "bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {countByCategory(tab.key)}
                </span>
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 rounded-lg border border-red-500/30 bg-red-950/50 px-3 py-2 text-xs text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Categorized Model Sections */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {groupedSections.map((section) => (
            <div key={section.key} className="space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-800/70 pb-1.5">
                <h3 className="text-xs font-semibold tracking-wide text-zinc-200">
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
