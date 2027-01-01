import React from "react";
import { GITHUB_REPO_URL, type Locale } from "../data/catalog";
import type { SiteCopy } from "../data/i18n";

interface FooterProps {
  copy: SiteCopy["footer"];
  navCopy: SiteCopy["nav"];
  version: string;
  locale: Locale;
  onLocaleChange: (next: Locale) => void;
}

export const Footer: React.FC<FooterProps> = ({
  copy,
  navCopy,
  version,
  locale,
  onLocaleChange,
}) => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-[#e3e3e8] py-10 dark:border-[#2e2e36]">
      <div className="mx-auto max-w-[1060px] px-4 sm:px-6">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
          <div className="flex flex-col gap-1">
            <a
              href="#top"
              className="text-sm font-semibold tracking-tight text-[#1c1c21] dark:text-[#ededf1]"
            >
              CineLingo
            </a>
            <p className="text-xs text-[#85858d] dark:text-[#8b8b94]">
              {copy.tagline}
            </p>
          </div>

          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center gap-5 text-xs text-[#4b4b53] dark:text-[#a6a6b0]"
          >
            <a
              href="#preview"
              className="transition-colors hover:text-[#1c1c21] dark:hover:text-[#ededf1]"
            >
              {navCopy.preview}
            </a>
            <a
              href="#features"
              className="transition-colors hover:text-[#1c1c21] dark:hover:text-[#ededf1]"
            >
              {navCopy.features}
            </a>
            <a
              href="#engines"
              className="transition-colors hover:text-[#1c1c21] dark:hover:text-[#ededf1]"
            >
              {navCopy.engines}
            </a>
            <a
              href="#faq"
              className="transition-colors hover:text-[#1c1c21] dark:hover:text-[#ededf1]"
            >
              {navCopy.faq}
            </a>
            <a
              href="#download"
              className="transition-colors hover:text-[#1c1c21] dark:hover:text-[#ededf1]"
            >
              {navCopy.download}
            </a>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-[#1c1c21] dark:hover:text-[#ededf1]"
            >
              GitHub
            </a>
          </nav>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#85858d] dark:text-[#8b8b94]">
            {(["zh", "en", "ja"] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => onLocaleChange(code)}
                className={`transition-colors ${
                  locale === code
                    ? "font-medium text-[#1c1c21] dark:text-[#ededf1]"
                    : "hover:text-[#1c1c21] dark:hover:text-[#ededf1]"
                }`}
              >
                {code === "zh" ? "中文" : code === "en" ? "English" : "日本語"}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#ececf0] pt-6 font-mono text-[11px] tabular-nums text-[#85858d] dark:border-[#2a2a31] dark:text-[#8b8b94]">
          <p>
            © {currentYear} {copy.copyright} · v{version} · {copy.platform} ·{" "}
            {copy.license}
          </p>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="transition-colors hover:text-[#1c1c21] hover:underline dark:hover:text-[#ededf1]"
          >
            github.com/Inasayang/cinelingo
          </a>
        </div>
      </div>
    </footer>
  );
};
