import React, { useState } from "react";
import {
  Cpu,
  Download,
  FileText,
  Layers,
  Monitor,
  Moon,
  Sparkles,
  Sun,
  ZoomIn,
} from "lucide-react";
import type { Locale } from "../data/catalog";
import type { SiteCopy } from "../data/i18n";
import cinelingo0Img from "../assets/cinelingo_0.png";
import cinelingo1Img from "../assets/cinelingo_1.png";
import iconImg from "../assets/icon.png";

interface HeroSectionProps {
  copy: SiteCopy["hero"];
  version: string;
  clickToZoomLabel: string;
  locale: Locale;
  onLocaleChange: (next: Locale) => void;
  theme: "dark" | "light";
  onThemeChange: (next: "dark" | "light") => void;
  onPrimaryDownloadClick: () => void;
  onOpenLightbox: (index: number) => void;
}

const STAT_ICONS = [Cpu, Layers, Sparkles, FileText];

export const HeroSection: React.FC<HeroSectionProps> = ({
  copy,
  version,
  clickToZoomLabel,
  locale,
  onLocaleChange,
  theme,
  onThemeChange,
  onPrimaryDownloadClick,
  onOpenLightbox,
}) => {
  const [shotMode, setShotMode] = useState<"ja" | "en">("ja");
  const [imageError, setImageError] = useState<Record<string, boolean>>({});

  const activeSrc = shotMode === "ja" ? cinelingo0Img : cinelingo1Img;
  const activeCaption =
    shotMode === "ja"
      ? copy.screenshotDarkCaption
      : copy.screenshotLightCaption;

  const locales: Array<{ code: Locale; label: string }> = [
    { code: "zh", label: "中文" },
    { code: "en", label: "EN" },
    { code: "ja", label: "日本語" },
  ];

  return (
    <section id="top" className="pt-6 pb-20 sm:pt-10 sm:pb-28">
      <div className="mx-auto max-w-[1060px] px-4 sm:px-6">
        {/* Quiet top utility bar for language & theme preferences */}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <div
            role="group"
            aria-label="Language switcher"
            className="inline-flex items-center rounded-[8px] border border-[#e3e3e8] bg-white p-0.5 dark:border-[#2e2e36] dark:bg-[#222227]"
          >
            {locales.map((item) => {
              const active = locale === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onLocaleChange(item.code)}
                  className={`min-h-8 rounded-[6px] px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? "bg-[#f1f1f4] text-[#1c1c21] dark:bg-[#32323b] dark:text-[#ededf1]"
                      : "text-[#85858d] hover:text-[#1c1c21] dark:text-[#8b8b94] dark:hover:text-[#ededf1]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Theme switcher"
            className="inline-flex items-center rounded-[8px] border border-[#e3e3e8] bg-white p-0.5 dark:border-[#2e2e36] dark:bg-[#222227]"
          >
            <button
              type="button"
              aria-pressed={theme === "light"}
              onClick={() => onThemeChange("light")}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                theme === "light"
                  ? "bg-[#f1f1f4] text-[#1c1c21] dark:bg-[#32323b] dark:text-[#ededf1]"
                  : "text-[#85858d] hover:text-[#1c1c21] dark:text-[#8b8b94] dark:hover:text-[#ededf1]"
              }`}
            >
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{copy.themeLight}</span>
            </button>
            <button
              type="button"
              aria-pressed={theme === "dark"}
              onClick={() => onThemeChange("dark")}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                theme === "dark"
                  ? "bg-[#f1f1f4] text-[#1c1c21] dark:bg-[#32323b] dark:text-[#ededf1]"
                  : "text-[#85858d] hover:text-[#1c1c21] dark:text-[#8b8b94] dark:hover:text-[#ededf1]"
              }`}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{copy.themeDark}</span>
            </button>
          </div>
        </div>

        {/* Centered Editorial Hero matching Alma's calm visual hierarchy */}
        <div className="mx-auto mt-10 flex max-w-3xl flex-col items-center text-center sm:mt-14">
          {/* Centered App Icon Tile */}
          <div className="flex h-14 w-14 items-center justify-center rounded-[14px] border border-[#e3e3e8] bg-white p-2 shadow-[0_2px_10px_rgba(0,0,0,0.04)] dark:border-[#2e2e36] dark:bg-[#222227]">
            <img
              src={iconImg}
              alt="CineLingo"
              referrerPolicy="no-referrer"
              className="h-10 w-10 rounded-[8px] object-contain"
            />
          </div>

          {/* Iconic Two-Tone Editorial Serif Headline */}
          <h1 className="mt-7 font-serif text-[clamp(2.25rem,5vw,4.25rem)] font-normal leading-[1.12] tracking-[-0.02em] text-[#1c1c21] dark:text-[#ededf1]">
            <span className="block">{copy.headlinePrimary}</span>
            <span className="mt-1 block text-[#85858d] dark:text-[#8b8b94]">
              {copy.headlineMuted}
            </span>
          </h1>

          {/* Calm centered lead paragraph */}
          <p className="mt-6 max-w-[600px] text-[15px] leading-[1.7] text-[#4b4b53] sm:text-base dark:text-[#b4b4bd]">
            {copy.subheadline}
          </p>

          {/* Compact monochrome CTA button row */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onPrimaryDownloadClick}
              className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-[#45474e] px-5 py-2.5 text-sm font-medium text-white whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-[#383a40] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#45474e] dark:bg-[#e4e4e8] dark:text-[#1a1a1e] dark:hover:bg-white dark:focus-visible:outline-white"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{copy.primaryCta}</span>
            </button>

            <a
              href="#engines"
              className="inline-flex min-h-11 items-center justify-center rounded-[10px] border border-[#e3e3e8] bg-white px-5 py-2.5 text-sm font-medium text-[#1c1c21] whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-[#f9f9fb] dark:border-[#2e2e36] dark:bg-[#222227] dark:text-[#ededf1] dark:hover:bg-[#2a2a31]"
            >
              {copy.secondaryCta}
            </a>
          </div>

          {/* Quiet unboxed metadata line */}
          <p className="mt-5 text-xs text-[#85858d] tabular-nums dark:text-[#8b8b94]">
            {copy.meta.replace(/^v[\d.]+/, `v${version}`)}
          </p>
        </div>

        {/* Framed Real Desktop Application Showcase */}
        <div className="mt-14 sm:mt-16">
          <div className="overflow-hidden rounded-[14px] border border-[#e3e3e8] bg-white shadow-[0_2px_16px_rgba(0,0,0,0.04)] dark:border-[#2e2e36] dark:bg-[#222227] dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ececf0] bg-[#f9f9fb] px-4 py-2.5 text-xs text-[#85858d] dark:border-[#2e2e36] dark:bg-[#27272d] dark:text-[#8b8b94]">
              <span className="font-medium text-[#4b4b53] dark:text-[#b4b4bd]">
                {activeCaption}
              </span>

              <div
                role="group"
                aria-label="Desktop screenshot preview"
                className="inline-flex items-center rounded-[8px] border border-[#e3e3e8] bg-white p-0.5 dark:border-[#34343e] dark:bg-[#1e1e23]"
              >
                <button
                  type="button"
                  aria-pressed={shotMode === "ja"}
                  onClick={() => setShotMode("ja")}
                  className={`min-h-7 rounded-[6px] px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    shotMode === "ja"
                      ? "bg-[#45474e] text-white dark:bg-[#e4e4e8] dark:text-[#1a1a1e]"
                      : "text-[#85858d] hover:text-[#1c1c21] dark:text-[#8b8b94] dark:hover:text-[#ededf1]"
                  }`}
                >
                  {copy.screenshotDarkLabel}
                </button>
                <button
                  type="button"
                  aria-pressed={shotMode === "en"}
                  onClick={() => setShotMode("en")}
                  className={`min-h-7 rounded-[6px] px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    shotMode === "en"
                      ? "bg-[#45474e] text-white dark:bg-[#e4e4e8] dark:text-[#1a1a1e]"
                      : "text-[#85858d] hover:text-[#1c1c21] dark:text-[#8b8b94] dark:hover:text-[#ededf1]"
                  }`}
                >
                  {copy.screenshotLightLabel}
                </button>
              </div>
            </div>

            <div className="relative w-full bg-[#121216]">
              {!imageError[activeSrc] ? (
                <button
                  type="button"
                  onClick={() => onOpenLightbox(shotMode === "ja" ? 0 : 1)}
                  aria-label={`${clickToZoomLabel}: ${activeCaption}`}
                  className="group relative block w-full cursor-zoom-in overflow-hidden text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#45474e]"
                >
                  <img
                    src={activeSrc}
                    alt={activeCaption}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setImageError((prev) => ({ ...prev, [activeSrc]: true }))
                    }
                    className="block h-auto w-full transition-transform duration-300 ease-out group-hover:scale-[1.012]"
                  />
                  <span className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-[8px] border border-white/15 bg-[#1c1c21]/80 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-sm backdrop-blur-xs transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
                    <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{clickToZoomLabel}</span>
                  </span>
                </button>
              ) : (
                <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-3 bg-[#f9f9fb] p-8 text-center text-[#85858d] dark:bg-[#1e1e23]">
                  <Monitor className="h-9 w-9 text-[#4b4b53] dark:text-[#b4b4bd]" />
                  <p className="text-sm font-medium text-[#1c1c21] dark:text-[#ededf1]">
                    CineLingo Desktop Workspace
                  </p>
                  <p className="max-w-md text-xs">{activeCaption}</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Alma-style 2x2 Divided Capability Card directly below the desktop preview */}
        <div className="mt-6 overflow-hidden rounded-[14px] border border-[#e3e3e8] bg-white dark:border-[#2e2e36] dark:bg-[#222227]">
          <div className="grid grid-cols-1 divide-y divide-[#ececf0] sm:grid-cols-2 sm:divide-y-0 dark:divide-[#2e2e36]">
            {copy.stats.map((stat, idx) => {
              const Icon = STAT_ICONS[idx % STAT_ICONS.length];
              const borderClasses =
                idx === 0
                  ? "sm:border-r sm:border-b border-[#ececf0] dark:border-[#2e2e36]"
                  : idx === 1
                    ? "sm:border-b border-[#ececf0] dark:border-[#2e2e36]"
                    : idx === 2
                      ? "sm:border-r border-[#ececf0] dark:border-[#2e2e36]"
                      : "";

              return (
                <div
                  key={stat.label}
                  className={`flex items-start gap-4 p-6 sm:p-7 ${borderClasses}`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[#f1f1f4] text-[#4b4b53] dark:bg-[#2c2c34] dark:text-[#b4b4bd]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h3 className="text-[15px] font-semibold text-[#1c1c21] dark:text-[#ededf1]">
                        {stat.label}
                      </h3>
                      <span className="font-mono text-xs text-[#85858d] tabular-nums dark:text-[#8b8b94]">
                        {stat.value}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#4b4b53] dark:text-[#a6a6b0]">
                      {stat.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
