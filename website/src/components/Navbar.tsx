import React, { useState } from "react";
import { Github, Menu, X } from "lucide-react";
import { GITHUB_REPO_URL } from "../data/catalog";
import type { SiteCopy } from "../data/i18n";

interface NavbarProps {
  copy: SiteCopy["nav"];
  onPrimaryDownloadClick: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  copy,
  onPrimaryDownloadClick,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = [
    { href: "#preview", label: copy.preview },
    { href: "#features", label: copy.features },
    { href: "#engines", label: copy.engines },
    { href: "#faq", label: copy.faq },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[#e3e3e8]/80 bg-[#f4f4f6]/85 backdrop-blur-md dark:border-[#2e2e36]/80 dark:bg-[#1a1a1e]/85">
      <div className="mx-auto flex h-14 max-w-[1060px] items-center justify-between gap-8 px-4 sm:h-16 sm:px-6">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="#top"
          className="text-[15px] font-semibold tracking-tight text-[#1c1c21] whitespace-nowrap shrink-0 transition-opacity hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#45474e] dark:text-[#ededf1] dark:focus-visible:outline-[#ededf1]"
        >
          CineLingo
        </a>

        {/* Zone 2: 4 concise single-line text links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-7 text-sm font-normal text-[#4b4b53] dark:text-[#a6a6b0]"
        >
          {navItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="whitespace-nowrap shrink-0 py-1 transition-colors hover:text-[#1c1c21] hover:underline hover:underline-offset-4 dark:hover:text-[#ededf1]"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Quiet GitHub repo link + monochrome primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#e3e3e8] bg-white px-3 py-2 text-[13px] font-medium text-[#1c1c21] whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-[#f9f9fb] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#45474e] dark:border-[#2e2e36] dark:bg-[#222227] dark:text-[#ededf1] dark:hover:bg-[#2a2a31]"
          >
            <Github className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">GitHub</span>
          </a>

          <button
            type="button"
            onClick={onPrimaryDownloadClick}
            className="inline-flex min-h-9 items-center justify-center rounded-[8px] bg-[#45474e] px-4 py-2 text-[13px] font-medium text-white whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-[#383a40] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#45474e] dark:bg-[#e4e4e8] dark:text-[#1a1a1e] dark:hover:bg-white dark:focus-visible:outline-white"
          >
            {copy.download}
          </button>

          <button
            type="button"
            aria-label={mobileMenuOpen ? copy.closeMenu : copy.openMenu}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#e3e3e8] bg-white text-[#1c1c21] md:hidden dark:border-[#2e2e36] dark:bg-[#222227] dark:text-[#ededf1]"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile"
          className="border-t border-[#e3e3e8] bg-[#f4f4f6] px-4 py-3 md:hidden dark:border-[#2e2e36] dark:bg-[#1a1a1e]"
        >
          <div className="flex flex-col gap-1">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-11 items-center rounded-[8px] px-2.5 text-sm font-medium text-[#1c1c21] transition-colors hover:bg-black/5 dark:text-[#ededf1] dark:hover:bg-white/5"
              >
                {item.label}
              </a>
            ))}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-11 items-center gap-2 rounded-[8px] px-2.5 text-sm font-medium text-[#1c1c21] transition-colors hover:bg-black/5 dark:text-[#ededf1] dark:hover:bg-white/5"
            >
              <Github className="h-4 w-4" aria-hidden="true" />
              <span>GitHub</span>
            </a>
          </div>
        </nav>
      )}
    </header>
  );
};
