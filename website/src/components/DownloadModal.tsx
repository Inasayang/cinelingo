import React, { useEffect, useState } from "react";
import { Check, Copy, Download, ExternalLink, FileText, X } from "lucide-react";
import type { InstallerPackage, Locale } from "../data/catalog";
import type { SiteCopy } from "../data/i18n";
import type { ResolvedReleaseData } from "../utils/githubRelease";
import {
  buildChecksumsManifest,
  buildPowerShellHelperScript,
  formatChecksumCommand,
} from "../utils/releaseHelpers";

interface DownloadModalProps {
  pkg: InstallerPackage | null;
  releaseData: ResolvedReleaseData;
  copy: SiteCopy["modal"];
  downloadCopy: SiteCopy["download"];
  locale: Locale;
  onClose: () => void;
}

function triggerClientDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const DownloadModal: React.FC<DownloadModalProps> = ({
  pkg,
  releaseData,
  copy,
  downloadCopy,
  locale,
  onClose,
}) => {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [downloadedFile, setDownloadedFile] = useState<string | null>(null);

  useEffect(() => {
    if (!pkg) return;
    setCopiedField(null);
    setDownloadedFile(null);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pkg, onClose]);

  if (!pkg) return null;

  const verifyCmd = formatChecksumCommand(pkg.filename);
  const livePackages: InstallerPackage[] = [
    releaseData.primaryExe,
    releaseData.secondaryMsi,
    ...(releaseData.androidApk ? [releaseData.androidApk] : []),
  ];
  const hasAnySha = livePackages.some((item) => Boolean(item.sha256));
  const hasLiveDownload = Boolean(pkg.downloadUrl);

  const handleCopy = async (field: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    setCopiedField(field);
    window.setTimeout(() => {
      setCopiedField((cur) => (cur === field ? null : cur));
    }, 1800);
  };

  const handleDownloadScript = () => {
    const filename = `install-cinelingo-${pkg.id}.ps1`;
    const script = buildPowerShellHelperScript(pkg);
    triggerClientDownload(filename, script, "text/plain;charset=utf-8");
    setDownloadedFile(filename);
  };

  const handleDownloadChecksums = () => {
    const filename = `CineLingo-v${pkg.version}-SHA256SUMS.txt`;
    const manifest = buildChecksumsManifest(livePackages);
    triggerClientDownload(filename, manifest, "text/plain;charset=utf-8");
    setDownloadedFile(filename);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="download-modal-title"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[14px] border border-[#e3e3e8] bg-white p-6 shadow-xl dark:border-[#2e2e36] dark:bg-[#222227]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#ececf0] pb-4 dark:border-[#2e2e36]">
          <div>
            <h2
              id="download-modal-title"
              className="font-serif text-2xl font-normal tracking-tight text-[#1c1c21] dark:text-[#ededf1]"
            >
              {copy.title}
            </h2>
            <p className="mt-1 text-sm text-[#4b4b53] dark:text-[#a6a6b0]">
              {pkg.title[locale]}
            </p>
          </div>
          <button
            type="button"
            aria-label={copy.closeBtn}
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] text-[#85858d] transition-colors hover:bg-[#f1f1f4] hover:text-[#1c1c21] dark:hover:bg-[#2e2e36] dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Package metadata */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <div className="text-xs text-[#85858d] dark:text-[#8b8b94]">
              {copy.filenameLabel}
            </div>
            <div className="mt-1 break-all font-mono text-sm font-medium text-[#1c1c21] dark:text-[#ededf1]">
              {pkg.filename}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#85858d] dark:text-[#8b8b94]">
              {copy.sizeLabel}
            </div>
            <div className="mt-1 font-mono text-sm font-medium tabular-nums text-[#1c1c21] dark:text-[#ededf1]">
              {pkg.sizeLabel} · v{pkg.version}
            </div>
          </div>
        </div>

        {/* SHA-256 & PowerShell Verification */}
        <div className="mt-5 space-y-3">
          <div>
            <div className="flex items-center justify-between text-xs text-[#85858d] dark:text-[#8b8b94]">
              <span>{copy.shaLabel}</span>
              {pkg.sha256 && (
                <button
                  type="button"
                  onClick={() => handleCopy("sha", pkg.sha256)}
                  className="inline-flex items-center gap-1 font-medium text-[#1c1c21] hover:underline dark:text-[#ededf1]"
                >
                  {copiedField === "sha" ? (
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
                    {copiedField === "sha"
                      ? downloadCopy.copied
                      : downloadCopy.copyCommand}
                  </span>
                </button>
              )}
            </div>
            {pkg.sha256 ? (
              <div className="mt-1.5 break-all rounded-[10px] border border-[#ececf0] bg-[#f9f9fb] px-3.5 py-2.5 font-mono text-xs text-[#1c1c21] dark:border-[#2e2e36] dark:bg-[#1a1a1e] dark:text-[#ededf1]">
                {pkg.sha256}
              </div>
            ) : (
              <div className="mt-1.5 rounded-[10px] border border-[#ececf0] bg-[#f9f9fb] px-3.5 py-2.5 text-xs leading-relaxed text-[#85858d] dark:border-[#2e2e36] dark:bg-[#1a1a1e] dark:text-[#8b8b94]">
                {copy.shaPendingNotice}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between text-xs text-[#85858d] dark:text-[#8b8b94]">
              <span>{copy.verifyLabel}</span>
              <button
                type="button"
                onClick={() => handleCopy("verify", verifyCmd)}
                className="inline-flex items-center gap-1 font-medium text-[#1c1c21] hover:underline dark:text-[#ededf1]"
              >
                {copiedField === "verify" ? (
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
                  {copiedField === "verify"
                    ? downloadCopy.copied
                    : downloadCopy.copyCommand}
                </span>
              </button>
            </div>
            <pre className="mt-1.5 overflow-x-auto rounded-[10px] border border-[#ececf0] bg-[#f9f9fb] px-3.5 py-2.5 font-mono text-xs text-[#1c1c21] dark:border-[#2e2e36] dark:bg-[#1a1a1e] dark:text-[#ededf1]">
              <code>{verifyCmd}</code>
            </pre>
          </div>
        </div>

        {/* Real downloadable actions */}
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
          {hasLiveDownload ? (
            <>
              <a
                href={pkg.downloadUrl}
                rel="noopener noreferrer"
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[10px] bg-[#45474e] px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#383a40] dark:bg-[#e4e4e8] dark:text-[#1a1a1e] dark:hover:bg-white"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{copy.directDownloadBtn}</span>
              </a>

              <a
                href={releaseData.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-[#e3e3e8] bg-white px-4 py-2.5 text-sm font-medium text-[#1c1c21] whitespace-nowrap transition-colors hover:bg-[#f9f9fb] dark:border-[#32323b] dark:bg-[#27272d] dark:text-[#ededf1] dark:hover:bg-[#303038]"
              >
                <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{copy.openReleasesBtn}</span>
              </a>
            </>
          ) : (
            <a
              href={releaseData.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[10px] bg-[#45474e] px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#383a40] dark:bg-[#e4e4e8] dark:text-[#1a1a1e] dark:hover:bg-white"
            >
              <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{copy.openReleasesBtn}</span>
            </a>
          )}

          <button
            type="button"
            onClick={handleDownloadScript}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-[#e3e3e8] bg-white px-4 py-2.5 text-sm font-medium text-[#1c1c21] whitespace-nowrap transition-colors hover:bg-[#f9f9fb] dark:border-[#32323b] dark:bg-[#27272d] dark:text-[#ededf1] dark:hover:bg-[#303038]"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{copy.downloadScriptBtn}</span>
          </button>

          {hasAnySha && (
            <button
              type="button"
              onClick={handleDownloadChecksums}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-[#e3e3e8] bg-white px-4 py-2.5 text-sm font-medium text-[#1c1c21] whitespace-nowrap transition-colors hover:bg-[#f9f9fb] dark:border-[#32323b] dark:bg-[#27272d] dark:text-[#ededf1] dark:hover:bg-[#303038]"
            >
              <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{copy.downloadChecksumsBtn}</span>
            </button>
          )}
        </div>

        {downloadedFile && (
          <p
            role="status"
            className="mt-3 text-xs font-medium text-[#2f9e5b] dark:text-[#78d59b]"
          >
            {copy.downloadedFeedback}: {downloadedFile}
          </p>
        )}

        {/* Quick setup checklist */}
        <div className="mt-6 border-t border-[#ececf0] pt-5 dark:border-[#2e2e36]">
          <h3 className="text-sm font-semibold text-[#1c1c21] dark:text-[#ededf1]">
            {copy.stepsTitle}
          </h3>
          <ol className="mt-3 space-y-2 text-xs leading-relaxed text-[#4b4b53] dark:text-[#a6a6b0]">
            {copy.steps.map((step, idx) => (
              <li key={idx} className="flex gap-2.5">
                <span className="font-mono font-semibold text-[#85858d] tabular-nums dark:text-[#8b8b94]">
                  0{idx + 1}.
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          <p className="mt-4 text-xs leading-relaxed text-[#85858d] dark:text-[#8b8b94]">
            {hasLiveDownload ? copy.releaseLiveNote : copy.releaseNote}
          </p>
        </div>
      </div>
    </div>
  );
};
