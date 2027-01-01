import React, { useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Folder,
  HardDrive,
  Monitor,
  Smartphone,
  Terminal,
} from "lucide-react";
import {
  GITHUB_REPO_URL,
  SOURCE_BUILD_PRESETS,
  type BuildVariantId,
  type InstallerPackage,
  type Locale,
} from "../data/catalog";
import type { SiteCopy } from "../data/i18n";
import type { ResolvedReleaseData } from "../utils/githubRelease";

interface DownloadSectionProps {
  copy: SiteCopy["download"];
  locale: Locale;
  releaseData: ResolvedReleaseData;
  onSelectPackage: (pkg: InstallerPackage) => void;
}

export const DownloadSection: React.FC<DownloadSectionProps> = ({
  copy,
  locale,
  releaseData,
  onSelectPackage,
}) => {
  const [sourcePresetId, setSourcePresetId] =
    useState<BuildVariantId>("cuda-directml");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const { primaryExe, secondaryMsi, androidApk } = releaseData;

  const activePreset =
    SOURCE_BUILD_PRESETS.find((p) => p.id === sourcePresetId) ??
    SOURCE_BUILD_PRESETS[0];

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for restricted clipboard contexts
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1800);
  };

  return (
    <section id="download" className="py-16 sm:py-24">
      <div className="mx-auto max-w-[1060px] px-4 sm:px-6">
        {/* Alma-style "Get CineLingo." Header Row */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#85858d] dark:text-[#8b8b94]">
              {copy.kicker}
            </p>
            <h2 className="mt-2 font-serif text-[clamp(2rem,3.6vw,3rem)] font-normal leading-[1.12] tracking-[-0.02em] text-[#1c1c21] dark:text-[#ededf1]">
              {copy.sectionTitle}
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-[#4b4b53] dark:text-[#b4b4bd]">
              {copy.sectionDesc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[#85858d] tabular-nums dark:text-[#8b8b94]">
            <span>
              <span>{copy.versionLabel}</span>{" "}
              <span className="font-mono font-medium text-[#1c1c21] dark:text-[#ededf1]">
                v{releaseData.version}
              </span>
            </span>
            <a
              href={releaseData.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#1c1c21] transition-colors hover:underline hover:underline-offset-4 dark:text-[#ededf1]"
            >
              <span>GitHub Releases</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Alma-style Unified Platform Download Card */}
        <div className="mt-8 overflow-hidden rounded-[14px] border border-[#e3e3e8] bg-white divide-y divide-[#ececf0] dark:border-[#2e2e36] dark:bg-[#222227] dark:divide-[#2e2e36]">
          {/* Row 1: Unified Windows Release (.exe & .msi) */}
          <div className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[#f1f1f4] text-[#4b4b53] dark:bg-[#2c2c34] dark:text-[#b4b4bd]">
                <Monitor className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <div className="text-[15px] font-semibold text-[#1c1c21] dark:text-[#ededf1]">
                  {copy.platformRowLabel}
                </div>
                <p className="mt-0.5 text-xs text-[#85858d] dark:text-[#8b8b94]">
                  {copy.platformRowHint}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onSelectPackage(primaryExe)}
                className="inline-flex min-h-10 items-center gap-2 rounded-[8px] bg-[#45474e] px-4 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#383a40] dark:bg-[#e4e4e8] dark:text-[#1a1a1e] dark:hover:bg-white"
              >
                <span>{copy.primaryExeBtn}</span>
                <span className="font-mono text-[11px] opacity-75">.exe</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectPackage(secondaryMsi)}
                className="inline-flex min-h-10 items-center gap-2 rounded-[8px] border border-[#e3e3e8] bg-white px-4 text-xs font-medium text-[#1c1c21] whitespace-nowrap shrink-0 transition-colors hover:bg-[#f9f9fb] dark:border-[#32323b] dark:bg-[#27272d] dark:text-[#ededf1] dark:hover:bg-[#303038]"
              >
                <span>{copy.secondaryMsiBtn}</span>
                <span className="font-mono text-[11px] text-[#85858d] dark:text-[#8b8b94]">
                  .msi
                </span>
              </button>
            </div>
          </div>

          {/* Row 2: Android Support (auto-upgrades to live APK download if present in GitHub Release) */}
          <div className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[#f1f1f4] text-[#4b4b53] dark:bg-[#2c2c34] dark:text-[#b4b4bd]">
                <Smartphone className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="text-[15px] font-semibold text-[#1c1c21] dark:text-[#ededf1]">
                    {copy.androidRowLabel}
                  </span>
                  {!androidApk && (
                    <span className="text-xs text-[#85858d] dark:text-[#8b8b94]">
                      · {copy.androidRowStatus}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#85858d] dark:text-[#8b8b94]">
                  {copy.androidRowHint}
                </p>
              </div>
            </div>

            <div className="flex items-center">
              {androidApk ? (
                <button
                  type="button"
                  onClick={() => onSelectPackage(androidApk)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-[8px] border border-[#e3e3e8] bg-white px-4 text-xs font-medium text-[#1c1c21] whitespace-nowrap shrink-0 transition-colors hover:bg-[#f9f9fb] dark:border-[#32323b] dark:bg-[#27272d] dark:text-[#ededf1] dark:hover:bg-[#303038]"
                >
                  <span>{copy.androidDownloadBtn}</span>
                  <span className="font-mono text-[11px] text-[#85858d] dark:text-[#8b8b94]">
                    .apk
                  </span>
                </button>
              ) : (
                <span className="font-mono text-xs text-[#85858d] whitespace-nowrap shrink-0 dark:text-[#8b8b94]">
                  {copy.androidBadgeText}
                </span>
              )}
            </div>
          </div>

          {/* Row 3: System metadata */}
          <div className="flex flex-col gap-2 bg-[#f9f9fb] px-6 py-3.5 text-xs text-[#85858d] sm:flex-row sm:items-center sm:justify-between dark:bg-[#1e1e23] dark:text-[#8b8b94]">
            <span>{copy.systemReqNote}</span>
            <span className="font-mono tabular-nums">
              {primaryExe.filename} ({primaryExe.sizeLabel}) ·{" "}
              {secondaryMsi.filename} ({secondaryMsi.sizeLabel})
            </span>
          </div>
        </div>

        {/* Bottom 2-column split: Source Build + Local Data Directory */}
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
          {/* Source build commands */}
          <div className="flex flex-col justify-between rounded-[14px] border border-[#e3e3e8] bg-white p-6 lg:col-span-7 dark:border-[#2e2e36] dark:bg-[#222227]">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#f1f1f4] text-[#4b4b53] dark:bg-[#2c2c34] dark:text-[#b4b4bd]">
                    <Terminal className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="text-[15px] font-semibold text-[#1c1c21] dark:text-[#ededf1]">
                    {copy.sourceSectionTitle}
                  </h3>
                </div>
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-xs text-[#4b4b53] transition-colors hover:text-[#1c1c21] hover:underline dark:text-[#a6a6b0] dark:hover:text-[#ededf1]"
                >
                  <span>Inasayang/cinelingo</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
              <p className="mt-2 text-sm text-[#4b4b53] dark:text-[#a6a6b0]">
                {copy.sourceSectionDesc}
              </p>

              <div
                role="tablist"
                aria-label={copy.sourceSectionTitle}
                className="mt-4 flex flex-wrap items-center gap-1 rounded-[10px] border border-[#ececf0] bg-[#f9f9fb] p-1 dark:border-[#2e2e36] dark:bg-[#1a1a1e]"
              >
                {SOURCE_BUILD_PRESETS.map((preset) => {
                  const active = preset.id === activePreset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSourcePresetId(preset.id)}
                      className={`min-h-8 rounded-[7px] px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? "bg-white text-[#1c1c21] shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:bg-[#2e2e36] dark:text-[#ededf1]"
                          : "text-[#85858d] hover:text-[#1c1c21] dark:text-[#8b8b94] dark:hover:text-[#ededf1]"
                      }`}
                    >
                      {preset.label[locale]}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 space-y-3.5">
                <div>
                  <div className="flex items-center justify-between text-xs text-[#85858d] dark:text-[#8b8b94]">
                    <span>{copy.devLabel}</span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy("dev-cmd", activePreset.devCommand)
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1c1c21] hover:underline dark:text-[#ededf1]"
                    >
                      {copiedKey === "dev-cmd" ? (
                        <Check className="h-3.5 w-3.5 text-[#2f9e5b]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#85858d]" aria-hidden="true" />
                      )}
                      <span>
                        {copiedKey === "dev-cmd"
                          ? copy.copied
                          : copy.copyCommand}
                      </span>
                    </button>
                  </div>
                  <pre className="mt-1.5 overflow-x-auto rounded-[10px] border border-[#ececf0] bg-[#f9f9fb] px-3.5 py-2.5 font-mono text-xs text-[#1c1c21] dark:border-[#2e2e36] dark:bg-[#1a1a1e] dark:text-[#ededf1]">
                    <code>{activePreset.devCommand}</code>
                  </pre>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs text-[#85858d] dark:text-[#8b8b94]">
                    <span>{copy.buildLabel}</span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy("build-cmd", activePreset.buildCommand)
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1c1c21] hover:underline dark:text-[#ededf1]"
                    >
                      {copiedKey === "build-cmd" ? (
                        <Check className="h-3.5 w-3.5 text-[#2f9e5b]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#85858d]" aria-hidden="true" />
                      )}
                      <span>
                        {copiedKey === "build-cmd"
                          ? copy.copied
                          : copy.copyCommand}
                      </span>
                    </button>
                  </div>
                  <pre className="mt-1.5 overflow-x-auto rounded-[10px] border border-[#ececf0] bg-[#f9f9fb] px-3.5 py-2.5 font-mono text-xs text-[#1c1c21] dark:border-[#2e2e36] dark:bg-[#1a1a1e] dark:text-[#ededf1]">
                    <code>{activePreset.buildCommand}</code>
                  </pre>
                </div>
              </div>
            </div>

            <p className="mt-5 border-t border-[#ececf0] pt-4 text-xs text-[#85858d] dark:border-[#2e2e36] dark:text-[#8b8b94]">
              <span className="font-medium text-[#1c1c21] dark:text-[#ededf1]">
                {copy.reqLabel}:{" "}
              </span>
              {activePreset.requirement[locale]}
            </p>
          </div>

          {/* Local Data Directory Transparency */}
          <div className="flex flex-col justify-between rounded-[14px] border border-[#e3e3e8] bg-white p-6 lg:col-span-5 dark:border-[#2e2e36] dark:bg-[#222227]">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#f1f1f4] text-[#4b4b53] dark:bg-[#2c2c34] dark:text-[#b4b4bd]">
                  <HardDrive className="h-4 w-4" aria-hidden="true" />
                </div>
                <h3 className="text-[15px] font-semibold text-[#1c1c21] dark:text-[#ededf1]">
                  {copy.dataDirTitle}
                </h3>
              </div>
              <p className="mt-2 text-sm text-[#4b4b53] dark:text-[#a6a6b0]">
                {copy.dataDirDesc}
              </p>

              <div className="mt-4 rounded-[10px] border border-[#ececf0] bg-[#f9f9fb] p-4 font-mono text-xs dark:border-[#2e2e36] dark:bg-[#1a1a1e]">
                <div className="flex items-center gap-2 font-semibold text-[#1c1c21] dark:text-[#ededf1]">
                  <Folder className="h-3.5 w-3.5 text-[#85858d]" aria-hidden="true" />
                  <span>%APPDATA%\com.cinelingo.app\</span>
                </div>
                <ul className="mt-3 space-y-3 border-t border-[#ececf0] pt-3 dark:border-[#2e2e36]">
                  {copy.dataDirItems.map((item) => (
                    <li key={item.path}>
                      <div className="font-semibold text-[#1c1c21] dark:text-[#ededf1]">
                        {item.path}
                      </div>
                      <div className="mt-0.5 font-sans text-xs leading-relaxed text-[#4b4b53] dark:text-[#a6a6b0]">
                        {item.role}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
