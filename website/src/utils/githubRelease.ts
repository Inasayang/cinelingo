import {
  GITHUB_API_RELEASES_URL,
  GITHUB_RELEASES_URL,
  type InstallerPackage,
} from "../data/catalog";
import type { UnifiedReleasePackages } from "./releaseHelpers";

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
  digest?: string | null;
}

export interface GitHubReleasePayload {
  tag_name: string;
  name?: string | null;
  html_url?: string;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string | null;
  assets?: GitHubReleaseAsset[];
}

export interface ResolvedReleaseData {
  source: "github" | "fallback";
  version: string;
  tagName: string;
  releaseUrl: string;
  publishedAt: string | null;
  primaryExe: InstallerPackage;
  secondaryMsi: InstallerPackage;
  androidApk: InstallerPackage | null;
}

const SESSION_CACHE_KEY = "cinelingo_gh_release_v1";
const SESSION_CACHE_TTL_MS = 10 * 60 * 1000;

interface CachedReleasePayload {
  cachedAt: number;
  payload: GitHubReleasePayload;
}

const SHA256_REGEX = /^[a-f0-9]{64}$/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function extractSha256FromDigest(digest?: string | null): string {
  if (!digest) return "";
  const cleaned = digest.trim().replace(/^sha256:/i, "").trim().toLowerCase();
  return SHA256_REGEX.test(cleaned) ? cleaned : "";
}

export function extractSha256FromBody(
  body: string | null | undefined,
  filename: string
): string {
  if (!body || !filename) return "";
  const escaped = escapeRegExp(filename);

  // Format 1: "<64-hex>  <filename>" or "<64-hex> *<filename>" (standard sha256sum)
  const sumLine = new RegExp(
    `([a-fA-F0-9]{64})\\s+\\*?${escaped}(?:\\s|$|\`)`,
    "i"
  ).exec(body);
  if (sumLine?.[1]) {
    return sumLine[1].toLowerCase();
  }

  // Format 2: "<filename> ... sha256:<64-hex>" or "<filename>: <64-hex>" on the same line
  const reversedLine = new RegExp(
    `${escaped}[^\\r\\n]{0,80}?(?:sha256:)?([a-fA-F0-9]{64})`,
    "i"
  ).exec(body);
  if (reversedLine?.[1]) {
    return reversedLine[1].toLowerCase();
  }

  return "";
}

export function formatAssetSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;

  if (bytes >= gb) {
    return `${(bytes / gb).toFixed(2)} GB`;
  }
  if (bytes >= mb) {
    return `${(bytes / mb).toFixed(1)} MB`;
  }
  if (bytes >= kb) {
    return `${(bytes / kb).toFixed(1)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

export function normalizeVersionFromTag(
  tagName: string | null | undefined,
  fallbackVersion: string
): string {
  if (!tagName) return fallbackVersion;
  const cleaned = tagName.trim().replace(/^v/i, "");
  return cleaned || fallbackVersion;
}

function hasInstallerAsset(release: GitHubReleasePayload): boolean {
  return (release.assets ?? []).some((asset) => {
    const lower = asset.name.toLowerCase();
    return (
      lower.endsWith(".exe") ||
      lower.endsWith(".msi") ||
      lower.endsWith(".apk")
    );
  });
}

export function selectBestRelease(
  releases: GitHubReleasePayload[]
): GitHubReleasePayload | null {
  const published = releases.filter((item) => !item.draft);
  if (published.length === 0) return null;

  const stableWithAssets = published.find(
    (item) => !item.prerelease && hasInstallerAsset(item)
  );
  if (stableWithAssets) return stableWithAssets;

  const anyWithAssets = published.find((item) => hasInstallerAsset(item));
  if (anyWithAssets) return anyWithAssets;

  const stable = published.find((item) => !item.prerelease);
  return stable ?? published[0];
}

function findExeAsset(assets: GitHubReleaseAsset[]): GitHubReleaseAsset | undefined {
  const exeAssets = assets.filter((asset) =>
    asset.name.toLowerCase().endsWith(".exe")
  );
  return (
    exeAssets.find((asset) => asset.name.toLowerCase().includes("setup")) ??
    exeAssets[0]
  );
}

function findMsiAsset(assets: GitHubReleaseAsset[]): GitHubReleaseAsset | undefined {
  return assets.find((asset) => asset.name.toLowerCase().endsWith(".msi"));
}

function findApkAsset(assets: GitHubReleaseAsset[]): GitHubReleaseAsset | undefined {
  return assets.find((asset) => asset.name.toLowerCase().endsWith(".apk"));
}

function resolveAssetSha(
  asset: GitHubReleaseAsset,
  releaseBody?: string | null
): string {
  return (
    extractSha256FromDigest(asset.digest) ||
    extractSha256FromBody(releaseBody, asset.name)
  );
}

export function createFallbackReleaseData(
  fallback: UnifiedReleasePackages
): ResolvedReleaseData {
  return {
    source: "fallback",
    version: fallback.primaryExe.version,
    tagName: `v${fallback.primaryExe.version}`,
    releaseUrl: GITHUB_RELEASES_URL,
    publishedAt: null,
    primaryExe: fallback.primaryExe,
    secondaryMsi: fallback.secondaryMsi,
    androidApk: null,
  };
}

export function resolveGitHubRelease(
  payload: GitHubReleasePayload,
  fallback: UnifiedReleasePackages
): ResolvedReleaseData {
  const version = normalizeVersionFromTag(
    payload.tag_name,
    fallback.primaryExe.version
  );
  const tagName = payload.tag_name?.trim() || `v${version}`;
  const releaseUrl = payload.html_url || GITHUB_RELEASES_URL;
  const assets = payload.assets ?? [];

  const exeAsset = findExeAsset(assets);
  const msiAsset = findMsiAsset(assets);
  const apkAsset = findApkAsset(assets);

  const primaryExe: InstallerPackage = exeAsset
    ? {
        ...fallback.primaryExe,
        filename: exeAsset.name,
        version,
        sizeLabel: formatAssetSize(exeAsset.size) || fallback.primaryExe.sizeLabel,
        sha256: resolveAssetSha(exeAsset, payload.body),
        downloadUrl: exeAsset.browser_download_url,
        isLive: true,
      }
    : {
        ...fallback.primaryExe,
        version,
      };

  const secondaryMsi: InstallerPackage = msiAsset
    ? {
        ...fallback.secondaryMsi,
        filename: msiAsset.name,
        version,
        sizeLabel:
          formatAssetSize(msiAsset.size) || fallback.secondaryMsi.sizeLabel,
        sha256: resolveAssetSha(msiAsset, payload.body),
        downloadUrl: msiAsset.browser_download_url,
        isLive: true,
      }
    : {
        ...fallback.secondaryMsi,
        version,
      };

  const androidApk: InstallerPackage | null = apkAsset
    ? {
        id: "android-apk",
        format: "Android (.apk)",
        filename: apkAsset.name,
        version,
        sizeLabel: formatAssetSize(apkAsset.size) || "APK",
        sha256: resolveAssetSha(apkAsset, payload.body),
        downloadUrl: apkAsset.browser_download_url,
        isLive: true,
        variantId: "directml-cpu",
        title: {
          zh: "Android 安装包 (.apk)",
          en: "Android Package (.apk)",
          ja: "Android パッケージ (.apk)",
        },
        subtitle: {
          zh: "Android 手机 / 平板离线精听",
          en: "Offline video listening for Android",
          ja: "Android 端末向けオフライン精聴版",
        },
        notes: {
          zh: "适用于 Android 手机和平板设备的离线视频精听与交互式字幕学习安装包。",
          en: "Android package for offline local video listening and interactive subtitle study.",
          ja: "Android スマートフォン・タブレット向けのオフライン動画精聴パッケージです。",
        },
      }
    : null;

  return {
    source: "github",
    version,
    tagName,
    releaseUrl,
    publishedAt: payload.published_at ?? null,
    primaryExe,
    secondaryMsi,
    androidApk,
  };
}

function readCachedRelease(): GitHubReleasePayload | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedReleasePayload;
    if (
      !parsed ||
      typeof parsed.cachedAt !== "number" ||
      Date.now() - parsed.cachedAt > SESSION_CACHE_TTL_MS ||
      !parsed.payload
    ) {
      return null;
    }
    return parsed.payload;
  } catch {
    return null;
  }
}

function writeCachedRelease(payload: GitHubReleasePayload): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    const entry: CachedReleasePayload = {
      cachedAt: Date.now(),
      payload,
    };
    sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export async function fetchLatestGitHubRelease(
  fallback: UnifiedReleasePackages,
  options?: { fetchImpl?: typeof fetch; bypassCache?: boolean }
): Promise<ResolvedReleaseData> {
  if (!options?.bypassCache) {
    const cached = readCachedRelease();
    if (cached) {
      return resolveGitHubRelease(cached, fallback);
    }
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return createFallbackReleaseData(fallback);
  }

  try {
    const response = await fetchFn(GITHUB_API_RELEASES_URL, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });

    if (!response.ok) {
      return createFallbackReleaseData(fallback);
    }

    const raw = (await response.json()) as unknown;
    const releases = Array.isArray(raw)
      ? (raw as GitHubReleasePayload[])
      : raw && typeof raw === "object"
        ? [raw as GitHubReleasePayload]
        : [];

    const best = selectBestRelease(releases);
    if (!best) {
      return createFallbackReleaseData(fallback);
    }

    writeCachedRelease(best);
    return resolveGitHubRelease(best, fallback);
  } catch {
    return createFallbackReleaseData(fallback);
  }
}
