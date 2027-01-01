import test from "node:test";
import assert from "node:assert/strict";
import { ASR_MODELS, INSTALLER_PACKAGES } from "../data/catalog";
import {
  buildChecksumsManifest,
  buildModelFileUrl,
  buildModelPowerShellDownloadCmd,
  buildModelRepoUrl,
  buildPowerShellHelperScript,
  filterModels,
  formatChecksumCommand,
  getUnifiedInstallers,
} from "./releaseHelpers";

test("filterModels returns all 14 components when category is all and query is empty", () => {
  const result = filterModels(ASR_MODELS, "all", "", "zh");
  assert.equal(result.length, 14);
});

test("filterModels filters by category accurately", () => {
  const small = filterModels(ASR_MODELS, "small", "", "zh");
  const addons = filterModels(ASR_MODELS, "addon", "", "zh");
  assert.equal(small.length, 5);
  assert.equal(addons.length, 3);
  assert.ok(addons.every((m) => m.category === "addon"));
});

test("filterModels matches case-insensitive search queries across model metadata", () => {
  const kotoba = filterModels(ASR_MODELS, "all", "kotoba", "zh");
  assert.equal(kotoba.length, 1);
  assert.equal(kotoba[0].id, "kotoba-whisper-v2.0-q5_0");

  const directml = filterModels(ASR_MODELS, "all", "DirectML", "en");
  assert.equal(directml.length, 2);

  const none = filterModels(ASR_MODELS, "large", "nonexistent-xyz", "zh");
  assert.equal(none.length, 0);
});

test("buildModelFileUrl and buildModelRepoUrl point directly to official Hugging Face and GitHub releases", () => {
  const kotoba = ASR_MODELS.find((m) => m.id === "kotoba-whisper-v2.0-q5_0")!;
  assert.equal(
    buildModelFileUrl(kotoba.files[0]),
    "https://huggingface.co/kotoba-tech/kotoba-whisper-v2.0-ggml/resolve/main/ggml-kotoba-whisper-v2.0-q5_0.bin?download=true"
  );
  assert.equal(
    buildModelRepoUrl(kotoba),
    "https://huggingface.co/kotoba-tech/kotoba-whisper-v2.0-ggml"
  );

  const unidic = ASR_MODELS.find((m) => m.id === "vibrato-unidic")!;
  assert.ok(
    buildModelFileUrl(unidic.files[0]).startsWith(
      "https://github.com/daac-tools/vibrato/releases/"
    )
  );
  assert.equal(
    buildModelRepoUrl(unidic),
    "https://github.com/daac-tools/vibrato/releases"
  );
});

test("buildModelPowerShellDownloadCmd creates nested directories for multi-file models using huggingface.co", () => {
  const qwen = ASR_MODELS.find((m) => m.id === "qwen3-asr-0.6b-int8")!;
  const cmd = buildModelPowerShellDownloadCmd(qwen);
  assert.ok(cmd.includes("models\\qwen3-asr-0.6b-int8"));
  assert.ok(cmd.includes('"$dir\\tokenizer"'));
  assert.ok(cmd.includes('"$dir\\tokenizer\\vocab.json"'));
  assert.ok(
    cmd.includes(
      "https://huggingface.co/csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25/resolve/main/encoder.int8.onnx?download=true"
    )
  );
  assert.ok(!cmd.includes("hf-mirror"));
});

test("getUnifiedInstallers returns primary NSIS .exe and secondary .msi packages", () => {
  const { primaryExe, secondaryMsi } = getUnifiedInstallers();
  assert.equal(primaryExe.id, "win-nsis");
  assert.equal(primaryExe.format, "NSIS (.exe)");
  assert.equal(secondaryMsi.id, "win-msi");
  assert.equal(secondaryMsi.format, "MSI (.msi)");
});

test("checksum command and helper scripts embed exact package metadata for both fallback and live releases", () => {
  const fallbackPkg = INSTALLER_PACKAGES[0];
  assert.equal(
    formatChecksumCommand(fallbackPkg.filename),
    `Get-FileHash .\\${fallbackPkg.filename} -Algorithm SHA256`
  );

  // Fallback package has no fake SHA-256 hash
  assert.equal(fallbackPkg.sha256, "");
  const fallbackScript = buildPowerShellHelperScript(fallbackPkg);
  assert.ok(fallbackScript.includes(fallbackPkg.filename));
  assert.ok(fallbackScript.includes("Pending GitHub Release publication"));
  assert.ok(fallbackScript.includes("bun run tauri build"));

  const fallbackManifest = buildChecksumsManifest();
  assert.ok(fallbackManifest.includes(`# pending  ${fallbackPkg.filename}`));

  // Live package with GitHub download URL and real SHA-256
  const realHash =
    "859b0872c8ef19705ec08fd860c530123456789abcdef0123456789abcdef012";
  const livePkg = {
    ...fallbackPkg,
    sha256: realHash,
    downloadUrl:
      "https://github.com/Inasayang/cinelingo/releases/download/v0.2.0/CineLingo_0.2.0_x64-setup.exe",
    isLive: true,
  };
  const liveScript = buildPowerShellHelperScript(livePkg);
  assert.ok(liveScript.includes(`$DownloadUrl = "${livePkg.downloadUrl}"`));
  assert.ok(liveScript.includes(`$ExpectedHash = "${realHash}"`));
  assert.ok(liveScript.includes('curl.exe -L "$DownloadUrl"'));

  const liveManifest = buildChecksumsManifest([livePkg]);
  assert.equal(liveManifest, `${realHash}  ${livePkg.filename}\n`);
});
