import test from "node:test";
import assert from "node:assert/strict";
import {
  extractSha256FromBody,
  extractSha256FromDigest,
  fetchLatestGitHubRelease,
  formatAssetSize,
  normalizeVersionFromTag,
  resolveGitHubRelease,
  selectBestRelease,
  type GitHubReleasePayload,
} from "./githubRelease";
import { getUnifiedInstallers } from "./releaseHelpers";

const EXE_HASH =
  "859b0872c8ef19705ec08fd860c534a91b2c3d4e5f60718293a4b5c6d7e8f901";
const MSI_HASH =
  "1cdd0928e8a2af73e6f81c4208fb12a3b4c5d6e7f8091a2b3c4d5e6f708192a3";
const APK_HASH =
  "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899";

test("extractSha256FromDigest parses GitHub native digest format and rejects invalid values", () => {
  assert.equal(extractSha256FromDigest(`sha256:${EXE_HASH}`), EXE_HASH);
  assert.equal(
    extractSha256FromDigest(`SHA256:${EXE_HASH.toUpperCase()}`),
    EXE_HASH
  );
  assert.equal(extractSha256FromDigest(null), "");
  assert.equal(extractSha256FromDigest("sha256:tooshort"), "");
  assert.equal(extractSha256FromDigest("md5:1234"), "");
});

test("extractSha256FromBody falls back to parsing checksums written in release notes", () => {
  const body = [
    "Checksums:",
    `${EXE_HASH}  CineLingo_0.2.0_x64-setup.exe`,
    `CineLingo_0.2.0_x64_en-US.msi: sha256:${MSI_HASH}`,
  ].join("\n");

  assert.equal(
    extractSha256FromBody(body, "CineLingo_0.2.0_x64-setup.exe"),
    EXE_HASH
  );
  assert.equal(
    extractSha256FromBody(body, "CineLingo_0.2.0_x64_en-US.msi"),
    MSI_HASH
  );
  assert.equal(extractSha256FromBody(body, "missing.exe"), "");
});

test("formatAssetSize formats GitHub byte sizes cleanly", () => {
  assert.equal(formatAssetSize(Math.round(25.8 * 1024 * 1024)), "25.8 MB");
  assert.equal(formatAssetSize(Math.round(56.6 * 1024 * 1024)), "56.6 MB");
  assert.equal(formatAssetSize(1536), "1.5 KB");
  assert.equal(formatAssetSize(Math.round(1.25 * 1024 ** 3)), "1.25 GB");
  assert.equal(formatAssetSize(0), "");
});

test("normalizeVersionFromTag strips leading v cleanly", () => {
  assert.equal(normalizeVersionFromTag("v0.2.0", "0.2.0"), "0.2.0");
  assert.equal(normalizeVersionFromTag("V0.3.1-beta.1", "0.2.0"), "0.3.1-beta.1");
  assert.equal(normalizeVersionFromTag("", "0.2.0"), "0.2.0");
});

test("selectBestRelease skips drafts and prefers stable releases with installer assets", () => {
  const draftRelease: GitHubReleasePayload = {
    tag_name: "v0.3.0",
    draft: true,
    assets: [
      {
        name: "CineLingo_0.3.0_x64-setup.exe",
        size: 26_000_000,
        browser_download_url: "https://example.com/0.3.0.exe",
      },
    ],
  };
  const preRelease: GitHubReleasePayload = {
    tag_name: "v0.2.1-rc1",
    draft: false,
    prerelease: true,
    assets: [
      {
        name: "CineLingo_0.2.1_x64-setup.exe",
        size: 26_000_000,
        browser_download_url: "https://example.com/0.2.1.exe",
      },
    ],
  };
  const stableRelease: GitHubReleasePayload = {
    tag_name: "v0.2.0",
    draft: false,
    prerelease: false,
    assets: [
      {
        name: "CineLingo_0.2.0_x64-setup.exe",
        size: 27_053_260,
        browser_download_url: "https://example.com/0.2.0.exe",
      },
    ],
  };

  assert.equal(selectBestRelease([draftRelease]), null);
  assert.equal(
    selectBestRelease([draftRelease, preRelease, stableRelease])?.tag_name,
    "v0.2.0"
  );
  assert.equal(
    selectBestRelease([draftRelease, preRelease])?.tag_name,
    "v0.2.1-rc1"
  );
});

test("resolveGitHubRelease maps exe, msi, and optional apk with live URLs and native SHA-256 digests", () => {
  const fallback = getUnifiedInstallers();
  const payload: GitHubReleasePayload = {
    tag_name: "v0.2.0",
    html_url: "https://github.com/Inasayang/cinelingo/releases/tag/v0.2.0",
    published_at: "2026-12-30T06:00:00Z",
    assets: [
      {
        name: "CineLingo_0.2.0_x64-setup.exe",
        size: Math.round(25.8 * 1024 * 1024),
        browser_download_url:
          "https://github.com/Inasayang/cinelingo/releases/download/v0.2.0/CineLingo_0.2.0_x64-setup.exe",
        digest: `sha256:${EXE_HASH}`,
      },
      {
        name: "CineLingo_0.2.0_x64_en-US.msi",
        size: Math.round(56.6 * 1024 * 1024),
        browser_download_url:
          "https://github.com/Inasayang/cinelingo/releases/download/v0.2.0/CineLingo_0.2.0_x64_en-US.msi",
        digest: `sha256:${MSI_HASH}`,
      },
      {
        name: "CineLingo_0.2.0_arm64.apk",
        size: Math.round(32.4 * 1024 * 1024),
        browser_download_url:
          "https://github.com/Inasayang/cinelingo/releases/download/v0.2.0/CineLingo_0.2.0_arm64.apk",
        digest: `sha256:${APK_HASH}`,
      },
    ],
  };

  const resolved = resolveGitHubRelease(payload, fallback);
  assert.equal(resolved.source, "github");
  assert.equal(resolved.version, "0.2.0");
  assert.equal(
    resolved.releaseUrl,
    "https://github.com/Inasayang/cinelingo/releases/tag/v0.2.0"
  );

  assert.equal(resolved.primaryExe.filename, "CineLingo_0.2.0_x64-setup.exe");
  assert.equal(resolved.primaryExe.sizeLabel, "25.8 MB");
  assert.equal(resolved.primaryExe.sha256, EXE_HASH);
  assert.equal(resolved.primaryExe.isLive, true);
  assert.ok(resolved.primaryExe.downloadUrl?.endsWith("CineLingo_0.2.0_x64-setup.exe"));

  assert.equal(resolved.secondaryMsi.filename, "CineLingo_0.2.0_x64_en-US.msi");
  assert.equal(resolved.secondaryMsi.sizeLabel, "56.6 MB");
  assert.equal(resolved.secondaryMsi.sha256, MSI_HASH);
  assert.equal(resolved.secondaryMsi.isLive, true);

  assert.ok(resolved.androidApk);
  assert.equal(resolved.androidApk?.filename, "CineLingo_0.2.0_arm64.apk");
  assert.equal(resolved.androidApk?.sha256, APK_HASH);
});

test("fetchLatestGitHubRelease resolves live releases and gracefully falls back on empty or failed responses", async () => {
  const fallback = getUnifiedInstallers();

  // Case 1: Draft-only repo returns [] -> clean fallback
  const emptyResult = await fetchLatestGitHubRelease(fallback, {
    bypassCache: true,
    fetchImpl: (async () =>
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch,
  });
  assert.equal(emptyResult.source, "fallback");
  assert.equal(emptyResult.primaryExe.sha256, "");
  assert.equal(emptyResult.primaryExe.downloadUrl, undefined);

  // Case 2: Published release returns real assets + digests
  const livePayload: GitHubReleasePayload[] = [
    {
      tag_name: "v0.2.0",
      html_url: "https://github.com/Inasayang/cinelingo/releases/tag/v0.2.0",
      draft: false,
      prerelease: false,
      assets: [
        {
          name: "CineLingo_0.2.0_x64-setup.exe",
          size: Math.round(25.8 * 1024 * 1024),
          browser_download_url:
            "https://github.com/Inasayang/cinelingo/releases/download/v0.2.0/CineLingo_0.2.0_x64-setup.exe",
          digest: `sha256:${EXE_HASH}`,
        },
      ],
    },
  ];
  const liveResult = await fetchLatestGitHubRelease(fallback, {
    bypassCache: true,
    fetchImpl: (async () =>
      new Response(JSON.stringify(livePayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch,
  });
  assert.equal(liveResult.source, "github");
  assert.equal(liveResult.primaryExe.sha256, EXE_HASH);
  assert.ok(liveResult.primaryExe.downloadUrl?.includes("v0.2.0"));

  // Case 3: Network error -> clean fallback without throwing
  const errorResult = await fetchLatestGitHubRelease(fallback, {
    bypassCache: true,
    fetchImpl: (async () => {
      throw new Error("offline");
    }) as typeof fetch,
  });
  assert.equal(errorResult.source, "fallback");
});
