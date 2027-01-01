import {
  INSTALLER_PACKAGES,
  SOURCE_BUILD_PRESETS,
  type AsrModelEntry,
  type InstallerPackage,
  type Locale,
  type ModelCategory,
  type ModelFileEntry,
} from "../data/catalog";

export type ModelFilterCategory = "all" | ModelCategory;

export function filterModels(
  models: AsrModelEntry[],
  category: ModelFilterCategory,
  query: string,
  locale: Locale
): AsrModelEntry[] {
  const normalizedQuery = query.trim().toLowerCase();

  return models.filter((model) => {
    if (category !== "all" && model.category !== category) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    const haystack = [
      model.name,
      model.engine,
      model.precision,
      model.backend,
      model.repo,
      model.languages[locale],
      model.recommendedFor[locale],
      model.description[locale],
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });
}

export function buildModelFileUrl(file: ModelFileEntry): string {
  if (file.hfPath.startsWith("https://") || file.hfPath.startsWith("http://")) {
    return file.hfPath;
  }
  return `https://huggingface.co/${file.hfRepo}/resolve/main/${file.hfPath}?download=true`;
}

export function buildModelRepoUrl(model: AsrModelEntry): string {
  if (model.sourceType === "github") {
    return `https://github.com/${model.repo}/releases`;
  }
  return `https://huggingface.co/${model.repo}`;
}

export function buildModelPowerShellDownloadCmd(model: AsrModelEntry): string {
  const targetDir = `$env:APPDATA\\com.cinelingo.app\\models\\${model.id}`;
  const lines = [
    `$dir = "${targetDir}"`,
    `New-Item -ItemType Directory -Force -Path $dir | Out-Null`,
  ];

  const subdirs = new Set<string>();
  for (const file of model.files) {
    if (file.filename.includes("/")) {
      const sub = file.filename.split("/").slice(0, -1).join("\\");
      subdirs.add(sub);
    }
  }
  for (const sub of subdirs) {
    lines.push(
      `New-Item -ItemType Directory -Force -Path "$dir\\${sub}" | Out-Null`
    );
  }

  for (const file of model.files) {
    const url = buildModelFileUrl(file);
    const outPath = file.filename.replaceAll("/", "\\");
    lines.push(`curl.exe -L -C - "${url}" -o "$dir\\${outPath}"`);
  }

  return lines.join("\n");
}

export interface UnifiedReleasePackages {
  primaryExe: InstallerPackage;
  secondaryMsi: InstallerPackage;
}

export function getUnifiedInstallers(): UnifiedReleasePackages {
  const primaryExe =
    INSTALLER_PACKAGES.find((pkg) => pkg.id === "win-nsis") ??
    INSTALLER_PACKAGES[0];
  const secondaryMsi =
    INSTALLER_PACKAGES.find((pkg) => pkg.id === "win-msi") ??
    INSTALLER_PACKAGES[INSTALLER_PACKAGES.length - 1];

  return { primaryExe, secondaryMsi };
}

export function formatChecksumCommand(filename: string): string {
  return `Get-FileHash .\\${filename} -Algorithm SHA256`;
}

export function buildPowerShellHelperScript(pkg: InstallerPackage): string {
  const preset =
    SOURCE_BUILD_PRESETS.find((p) => p.id === pkg.variantId) ??
    SOURCE_BUILD_PRESETS[0];
  const hasHash = Boolean(pkg.sha256);
  const hasUrl = Boolean(pkg.downloadUrl);

  const lines: string[] = [
    `# CineLingo v${pkg.version} Windows Installer Verification & Download Helper`,
    `# Target package: ${pkg.filename} (${pkg.format})`,
    hasHash
      ? `# Official SHA-256: ${pkg.sha256}`
      : `# Official SHA-256: Pending GitHub Release publication`,
    "",
    `$InstallerPath = ".\\${pkg.filename}"`,
  ];

  if (hasUrl) {
    lines.push(`$DownloadUrl = "${pkg.downloadUrl}"`);
  }
  if (hasHash) {
    lines.push(`$ExpectedHash = "${pkg.sha256}"`);
  }

  lines.push("");

  if (hasUrl) {
    lines.push(
      `if (-not (Test-Path $InstallerPath)) {`,
      `  Write-Host "Downloading ${pkg.filename} from GitHub Releases..." -ForegroundColor Cyan`,
      `  curl.exe -L "$DownloadUrl" -o $InstallerPath`,
      `}`,
      ""
    );
  }

  lines.push(`if (Test-Path $InstallerPath) {`);
  lines.push(
    `  $ActualHash = (Get-FileHash $InstallerPath -Algorithm SHA256).Hash.ToLower()`
  );

  if (hasHash) {
    lines.push(
      `  if ($ActualHash -eq $ExpectedHash) {`,
      `    Write-Host "SHA-256 verified OK. Launching installer..." -ForegroundColor Green`,
      `    Start-Process $InstallerPath`,
      `  } else {`,
      `    Write-Error "SHA-256 mismatch! Expected $ExpectedHash, got $ActualHash"`,
      `    exit 1`,
      `  }`
    );
  } else {
    lines.push(
      `  Write-Host "Computed SHA-256: $ActualHash" -ForegroundColor Cyan`,
      `  Write-Host "Launching installer..." -ForegroundColor Green`,
      `  Start-Process $InstallerPath`
    );
  }

  lines.push(
    `} else {`,
    `  Write-Host "Installer binary not found in current folder." -ForegroundColor Yellow`,
    `  Write-Host "To build ${pkg.filename} from this repository, run:"`,
    `  Write-Host "  bun install"`,
    `  Write-Host "  ${preset.buildCommand}"`,
    `}`,
    ""
  );

  return lines.join("\n");
}

export function buildChecksumsManifest(
  packages: InstallerPackage[] = INSTALLER_PACKAGES
): string {
  const withHashes = packages.filter((pkg) => Boolean(pkg.sha256));
  if (withHashes.length === 0) {
    return (
      `# CineLingo SHA-256 checksums will populate automatically once the GitHub Release is published.\n` +
      packages.map((pkg) => `# pending  ${pkg.filename}`).join("\n") +
      "\n"
    );
  }
  return (
    withHashes.map((pkg) => `${pkg.sha256}  ${pkg.filename}`).join("\n") + "\n"
  );
}
