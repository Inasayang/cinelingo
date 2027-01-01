import { ARCH_MATRIX_COPY } from "../data/archMatrix";
import React, { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Search,
  X,
} from "lucide-react";
import {
  ASR_MODELS,
  type AsrModelEntry,
  type Locale,
} from "../data/catalog";
import type { SiteCopy } from "../data/i18n";
import {
  buildModelFileUrl,
  buildModelPowerShellDownloadCmd,
  buildModelRepoUrl,
  filterModels,
  type ModelFilterCategory,
} from "../utils/releaseHelpers";

interface EngineMatrixProps {
  copy: SiteCopy["engines"];
  locale: Locale;
}

export const EngineMatrix: React.FC<EngineMatrixProps> = ({ copy, locale }) => {
  const [category, setCategory] = useState<ModelFilterCategory>("all");
  const [query, setQuery] = useState("");
  const [expandedModelId, setExpandedModelId] = useState<string | null>(null);
  const [copiedModelId, setCopiedModelId] = useState<string | null>(null);

  const filtered = useMemo(
    () => filterModels(ASR_MODELS, category, query, locale),
    [category, locale, query]
  );

  const tabs: Array<{ id: ModelFilterCategory; label: string }> = [
    { id: "all", label: copy.tabs.all },
    { id: "small", label: copy.tabs.small },
    { id: "medium", label: copy.tabs.medium },
    { id: "large", label: copy.tabs.large },
    { id: "addon", label: copy.tabs.addon },
  ];

  const handleCopyBatchCmd = async (model: AsrModelEntry) => {
    const cmd = buildModelPowerShellDownloadCmd(model);
    try {
      await navigator.clipboard.writeText(cmd);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    setCopiedModelId(model.id);
    window.setTimeout(() => {
      setCopiedModelId((cur) => (cur === model.id ? null : cur));
    }, 1800);
  };

  return (
    <section id="engines" className="py-16 sm:py-24">
      <div className="mx-auto max-w-[1060px] px-4 sm:px-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-[#85858d] dark:text-[#8b8b94]">
            {copy.kicker}
          </p>
          <h2 className="mt-2 font-serif text-[clamp(1.85rem,3.4vw,2.75rem)] font-normal leading-[1.15] tracking-[-0.02em] text-[#1c1c21] dark:text-[#ededf1]">
            <span>{copy.sectionTitlePrimary}</span>
            <span className="text-[#85858d] dark:text-[#8b8b94]">
              {" "}
              {copy.sectionTitleMuted}
            </span>
          </h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[#4b4b53] dark:text-[#b4b4bd]">
            {copy.sectionDesc}
          </p>
        </div>


        {/* Supported Architectures, Formats & Roadmap */}
        {(() => {
          const info = ARCH_MATRIX_COPY[locale];
          return (
            <div className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-[14px] border border-[#e3e3e8] bg-white p-5 dark:border-[#2e2e36] dark:bg-[#222227]">
                <h3 className="text-sm font-semibold text-[#1c1c21] dark:text-[#ededf1]">{info.currentTitle}</h3>
                <div className="mt-3">
                  <div className="text-[11px] font-medium text-[#85858d] dark:text-[#8b8b94]">{info.formatsLabel}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {info.formats.map((f) => (<span key={f} className="rounded-[6px] border border-[#e3e3e8] bg-[#f9f9fb] px-2 py-0.5 font-mono text-[11px] font-medium text-[#1c1c21] dark:border-[#32323b] dark:bg-[#2a2a31] dark:text-[#ededf1]">{f}</span>))}
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-[11px] font-medium text-[#85858d] dark:text-[#8b8b94]">{info.enginesLabel}</div>
                  <ul className="mt-1.5 grid grid-cols-1 gap-1 text-xs text-[#4b4b53] sm:grid-cols-2 dark:text-[#b4b4bd]">
                    {info.engines.map((e) => (<li key={e} className="truncate">• {e}</li>))}
                  </ul>
                </div>
                <div className="mt-3">
                  <div className="text-[11px] font-medium text-[#85858d] dark:text-[#8b8b94]">{info.addonsLabel}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {info.addons.map((a) => (<span key={a} className="rounded-[6px] bg-[#f1f1f4] px-2 py-0.5 text-[11px] text-[#4b4b53] dark:bg-[#2b2b33] dark:text-[#b4b4bd]">{a}</span>))}
                  </div>
                </div>
              </div>
              <div className="rounded-[14px] border border-[#e3e3e8] bg-white p-5 dark:border-[#2e2e36] dark:bg-[#222227]">
                <h3 className="text-sm font-semibold text-[#1c1c21] dark:text-[#ededf1]">{info.roadmapTitle}</h3>
                <div className="mt-3">
                  <div className="text-[11px] font-medium text-[#85858d] dark:text-[#8b8b94]">{info.plannedLabel}</div>
                  <ul className="mt-1.5 space-y-1 text-xs text-[#4b4b53] dark:text-[#b4b4bd]">
                    {info.planned.map((item) => (<li key={item}>→ {item}</li>))}
                  </ul>
                </div>
                <div className="mt-4 border-t border-[#ececf0] pt-3 dark:border-[#2e2e36]">
                  <div className="text-[11px] font-medium text-[#85858d] dark:text-[#8b8b94]">{info.unsupportedLabel}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {info.unsupported.map((u) => (<span key={u} className="rounded-[6px] border border-[#e3e3e8] bg-[#f9f9fb] px-2 py-0.5 font-mono text-[11px] text-[#85858d] dark:border-[#32323b] dark:bg-[#1a1a1e] dark:text-[#8b8b94]">✕ {u}</span>))}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Category Filter Tabs & Search */}
        <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label={copy.kicker}
            className="flex flex-wrap items-center gap-1 rounded-[10px] border border-[#e3e3e8] bg-white p-1 dark:border-[#2e2e36] dark:bg-[#222227]"
          >
            {tabs.map((item) => {
              const active = category === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(item.id)}
                  className={`min-h-8 rounded-[7px] px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? "bg-[#45474e] text-white dark:bg-[#e4e4e8] dark:text-[#1a1a1e]"
                      : "text-[#4b4b53] hover:text-[#1c1c21] dark:text-[#a6a6b0] dark:hover:text-[#ededf1]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#85858d]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={copy.searchPlaceholder}
              placeholder={copy.searchPlaceholder}
              className="min-h-10 w-full rounded-[10px] border border-[#e3e3e8] bg-white py-2 pr-9 pl-10 text-sm text-[#1c1c21] placeholder:text-[#85858d] focus:border-[#45474e] focus:outline-none dark:border-[#2e2e36] dark:bg-[#222227] dark:text-[#ededf1] dark:focus:border-[#8b8b94]"
            />
            {query && (
              <button
                type="button"
                aria-label={copy.resetFilter}
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-[6px] text-[#85858d] hover:text-[#1c1c21] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <p
          className="mt-4 text-xs text-[#85858d] tabular-nums dark:text-[#8b8b94]"
          data-testid="engine-count"
        >
          {copy.countLabel(filtered.length, ASR_MODELS.length)}
        </p>

        {/* Clean Alma-style white bordered directory card */}
        {filtered.length === 0 ? (
          <div className="mt-4 rounded-[14px] border border-[#e3e3e8] bg-white px-6 py-12 text-center dark:border-[#2e2e36] dark:bg-[#222227]">
            <p className="text-sm text-[#4b4b53] dark:text-[#a6a6b0]">
              {copy.emptyState}
            </p>
            <button
              type="button"
              onClick={() => {
                setCategory("all");
                setQuery("");
              }}
              className="mt-4 inline-flex min-h-9 items-center rounded-[8px] border border-[#e3e3e8] bg-[#f9f9fb] px-4 text-xs font-medium text-[#1c1c21] transition-colors hover:bg-[#f1f1f4] dark:border-[#32323b] dark:bg-[#2a2a31] dark:text-[#ededf1]"
            >
              {copy.resetFilter}
            </button>
          </div>
        ) : (
          <div className="mt-3 overflow-hidden rounded-[14px] border border-[#e3e3e8] bg-white dark:border-[#2e2e36] dark:bg-[#222227]">
            {/* Desktop table header */}
            <div className="hidden grid-cols-12 gap-4 border-b border-[#ececf0] bg-[#f9f9fb] px-5 py-3 text-xs font-medium text-[#85858d] lg:grid dark:border-[#2e2e36] dark:bg-[#27272d] dark:text-[#8b8b94]">
              <div className="col-span-4">{copy.columns.model}</div>
              <div className="col-span-2">{copy.columns.footprint}</div>
              <div className="col-span-3">{copy.columns.scenario}</div>
              <div className="col-span-3 text-right">{copy.columns.download}</div>
            </div>

            <div className="divide-y divide-[#ececf0] dark:divide-[#2e2e36]">
              {filtered.map((model) => {
                const isMultiFile = model.files.length > 1;
                const isExpanded = expandedModelId === model.id;
                const repoUrl = buildModelRepoUrl(model);
                const singleDirectUrl = !isMultiFile
                  ? buildModelFileUrl(model.files[0])
                  : null;

                return (
                  <div key={model.id} className="px-5 py-4">
                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start lg:gap-4">
                      {/* Model Identity & Engine */}
                      <div className="lg:col-span-4">
                        <div className="text-sm font-semibold text-[#1c1c21] dark:text-[#ededf1]">
                          {model.name}
                        </div>
                        <div className="mt-1 text-xs text-[#85858d] dark:text-[#8b8b94]">
                          <span>{model.engine}</span>
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono">{model.precision}</span>
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono">{model.backend}</span>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-[#4b4b53] dark:text-[#a6a6b0]">
                          {model.description[locale]}
                        </p>
                      </div>

                      {/* Footprint */}
                      <div className="font-mono text-xs tabular-nums text-[#1c1c21] lg:col-span-2 dark:text-[#ededf1]">
                        <div>{model.sizeLabel}</div>
                        <div className="mt-0.5 text-[#85858d] dark:text-[#8b8b94]">
                          RAM {model.ramHint}
                        </div>
                      </div>

                      {/* Scenario & Languages */}
                      <div className="lg:col-span-3">
                        <div className="text-xs font-medium text-[#1c1c21] dark:text-[#ededf1]">
                          {model.recommendedFor[locale]}
                        </div>
                        <div className="mt-1 text-xs text-[#85858d] dark:text-[#8b8b94]">
                          {model.languages[locale]}
                        </div>
                      </div>

                      {/* Direct Hugging Face / GitHub Download Controls */}
                      <div className="flex flex-wrap items-center gap-2 lg:col-span-3 lg:justify-end">
                        {singleDirectUrl ? (
                          <a
                            href={singleDirectUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            download
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#45474e] px-3 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#383a40] dark:bg-[#e4e4e8] dark:text-[#1a1a1e] dark:hover:bg-white"
                          >
                            <Download
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>{copy.directDownloadBtn}</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedModelId(isExpanded ? null : model.id)
                            }
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#45474e] px-3 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#383a40] dark:bg-[#e4e4e8] dark:text-[#1a1a1e] dark:hover:bg-white"
                          >
                            <span>
                              {isExpanded
                                ? copy.hideFilesBtn
                                : copy.filesBtn(model.files.length)}
                            </span>
                            <ChevronDown
                              className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                                isExpanded ? "rotate-180" : ""
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                        )}

                        <a
                          href={repoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-9 items-center gap-1 rounded-[8px] border border-[#e3e3e8] bg-white px-3 text-xs font-medium text-[#4b4b53] whitespace-nowrap shrink-0 transition-colors hover:bg-[#f9f9fb] hover:text-[#1c1c21] dark:border-[#32323b] dark:bg-[#27272d] dark:text-[#b4b4bd] dark:hover:text-[#ededf1]"
                        >
                          <span>{copy.repoLink}</span>
                          <ExternalLink
                            className="h-3 w-3 shrink-0"
                            aria-hidden="true"
                          />
                        </a>
                      </div>
                    </div>

                    {/* Multi-file direct Hugging Face download drawer */}
                    {isMultiFile && isExpanded && (
                      <div className="mt-4 rounded-[10px] border border-[#ececf0] bg-[#f9f9fb] p-4 dark:border-[#2e2e36] dark:bg-[#1a1a1e]">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ececf0] pb-3 dark:border-[#2e2e36]">
                          <span className="font-mono text-xs text-[#85858d] dark:text-[#8b8b94]">
                            {model.repo}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyBatchCmd(model)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1c1c21] hover:underline dark:text-[#ededf1]"
                          >
                            {copiedModelId === model.id ? (
                              <Check
                                className="h-3.5 w-3.5 text-[#2f9e5b]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Copy
                                className="h-3.5 w-3.5 text-[#85858d]"
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {copiedModelId === model.id
                                ? copy.copiedCmd
                                : copy.copyBatchCmd}
                            </span>
                          </button>
                        </div>

                        <ul className="mt-2 divide-y divide-[#ececf0] dark:divide-[#2a2a31]">
                          {model.files.map((file) => {
                            const url = buildModelFileUrl(file);
                            return (
                              <li
                                key={file.filename}
                                className="flex flex-wrap items-center justify-between gap-2 py-2"
                              >
                                <span className="font-mono text-xs text-[#1c1c21] dark:text-[#ededf1]">
                                  {file.filename}
                                </span>
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  download
                                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4b4b53] hover:text-[#1c1c21] hover:underline dark:text-[#b4b4bd] dark:hover:text-white"
                                >
                                  <Download
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>{copy.directDownloadBtn}</span>
                                </a>
                              </li>
                            );
                          })}
                        </ul>

                        <p className="mt-3 border-t border-[#ececf0] pt-3 text-xs text-[#85858d] dark:border-[#2e2e36] dark:text-[#8b8b94]">
                          {copy.importHint(model.id)}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
