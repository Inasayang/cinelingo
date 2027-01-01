import React, { useEffect, useState } from "react";
import { DownloadModal } from "./components/DownloadModal";
import { DownloadSection } from "./components/DownloadSection";
import { EngineMatrix } from "./components/EngineMatrix";
import { FaqSection } from "./components/FaqSection";
import { FeatureBento } from "./components/FeatureBento";
import { Footer } from "./components/Footer";
import { HeroSection } from "./components/HeroSection";
import {
  ImageLightbox,
  type LightboxImageItem,
} from "./components/ImageLightbox";
import { InteractiveWorkbenchPreview } from "./components/InteractiveWorkbenchPreview";
import { Navbar } from "./components/Navbar";
import cinelingo0Img from "./assets/cinelingo_0.png";
import cinelingo1Img from "./assets/cinelingo_1.png";
import type { InstallerPackage, Locale } from "./data/catalog";
import { SITE_COPY } from "./data/i18n";
import {
  createFallbackReleaseData,
  fetchLatestGitHubRelease,
  type ResolvedReleaseData,
} from "./utils/githubRelease";
import { getUnifiedInstallers } from "./utils/releaseHelpers";

function readInitialTheme(): "dark" | "light" {
  try {
    const saved = localStorage.getItem("cinelingo_site_theme");
    return saved === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function readInitialLocale(): Locale {
  try {
    const saved = localStorage.getItem("cinelingo_site_locale");
    if (saved === "en" || saved === "ja" || saved === "zh") {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return "zh";
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<"dark" | "light">(readInitialTheme);
  const [locale, setLocale] = useState<Locale>(readInitialLocale);
  const [releaseData, setReleaseData] = useState<ResolvedReleaseData>(() =>
    createFallbackReleaseData(getUnifiedInstallers())
  );
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(
    null
  );
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const fallback = getUnifiedInstallers();
    fetchLatestGitHubRelease(fallback).then((resolved) => {
      if (active) {
        setReleaseData(resolved);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const isDark = theme === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.style.colorScheme = isDark ? "dark" : "light";
    try {
      localStorage.setItem("cinelingo_site_theme", theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang =
      locale === "en" ? "en" : locale === "ja" ? "ja" : "zh-CN";
    try {
      localStorage.setItem("cinelingo_site_locale", locale);
    } catch {
      // Ignore storage write errors
    }
  }, [locale]);

  const copy = SITE_COPY[locale];

  const availablePackages: InstallerPackage[] = [
    releaseData.primaryExe,
    releaseData.secondaryMsi,
    ...(releaseData.androidApk ? [releaseData.androidApk] : []),
  ];

  const selectedPackage = selectedPackageId
    ? availablePackages.find((item) => item.id === selectedPackageId) ?? null
    : null;

  const lightboxItems: LightboxImageItem[] = [
    {
      src: cinelingo0Img,
      label: copy.hero.screenshotDarkLabel,
      caption: copy.hero.screenshotDarkCaption,
    },
    {
      src: cinelingo1Img,
      label: copy.hero.screenshotLightLabel,
      caption: copy.hero.screenshotLightCaption,
    },
  ];

  const scrollToDownload = () => {
    const target = document.getElementById("download");
    if (target) {
      target.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f4f6] text-[#1c1c21] transition-colors duration-150 dark:bg-[#1a1a1e] dark:text-[#ededf1]">
      <Navbar copy={copy.nav} onPrimaryDownloadClick={scrollToDownload} />

      <main>
        <HeroSection
          copy={copy.hero}
          version={releaseData.version}
          clickToZoomLabel={copy.lightbox.clickToZoom}
          locale={locale}
          onLocaleChange={setLocale}
          theme={theme}
          onThemeChange={setTheme}
          onPrimaryDownloadClick={scrollToDownload}
          onOpenLightbox={setLightboxIndex}
        />

        <InteractiveWorkbenchPreview
          copy={copy.preview}
          clickToZoomLabel={copy.lightbox.clickToZoom}
          locale={locale}
          onOpenLightbox={setLightboxIndex}
        />

        <FeatureBento copy={copy.features} />

        <EngineMatrix copy={copy.engines} locale={locale} />

        <FaqSection copy={copy.faq} />

        <DownloadSection
          copy={copy.download}
          locale={locale}
          releaseData={releaseData}
          onSelectPackage={(pkg) => setSelectedPackageId(pkg.id)}
        />
      </main>

      <Footer
        copy={copy.footer}
        navCopy={copy.nav}
        version={releaseData.version}
        locale={locale}
        onLocaleChange={setLocale}
      />

      <DownloadModal
        pkg={selectedPackage}
        releaseData={releaseData}
        copy={copy.modal}
        downloadCopy={copy.download}
        locale={locale}
        onClose={() => setSelectedPackageId(null)}
      />

      <ImageLightbox
        items={lightboxItems}
        activeIndex={lightboxIndex}
        copy={copy.lightbox}
        onChangeIndex={setLightboxIndex}
        onClose={() => setLightboxIndex(null)}
      />
    </div>
  );
};

export default App;
