#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { evaluateTranscript, parseSubtitleText } from "../src/utils/evalMetrics";

interface ManifestCase { name: string; scenario?: string; lang?: string; ref: string; hyp: string; }

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const filtered = args.filter((a) => a !== "--json");
const readOpt = (flag: string) => { const i = filtered.indexOf(flag); return i >= 0 && i + 1 < filtered.length ? filtered[i + 1] : undefined; };
const loadSub = (p: string) => parseSubtitleText(readFileSync(p, "utf8"), extname(p));
const fmtPct = (v: number) => `${(v * 100).toFixed(2)}%`;

const manifestPath = readOpt("--manifest");
if (manifestPath) {
  const abs = resolve(manifestPath);
  const base = dirname(abs);
  const cases = JSON.parse(readFileSync(abs, "utf8")) as ManifestCase[];
  const rows = cases.map((c) => {
    const res = evaluateTranscript(loadSub(resolve(base, c.ref)), loadSub(resolve(base, c.hyp)), c.lang ?? "auto");
    return { name: c.name, scenario: c.scenario ?? "default", metric: res.metric.toUpperCase(), rate: res.primary.rate, accuracy: res.primary.accuracy, distance: res.primary.distance, refLength: res.primary.refLength, substitutions: res.primary.substitutions, deletions: res.primary.deletions, insertions: res.primary.insertions };
  });
  if (asJson) { console.log(JSON.stringify(rows, null, 2)); } else {
    console.log("Case | Scenario | Metric | Error Rate | Accuracy | S/D/I (dist/ref)");
    console.log("-----|----------|--------|------------|----------|-----------------");
    for (const r of rows) console.log(`${r.name} | ${r.scenario} | ${r.metric} | ${fmtPct(r.rate)} | ${fmtPct(r.accuracy)} | ${r.substitutions}/${r.deletions}/${r.insertions} (${r.distance}/${r.refLength})`);
  }
  process.exit(0);
}

const lang = readOpt("--lang") ?? "auto";
const positional = filtered.filter((a, i) => a !== "--lang" && (i === 0 || filtered[i - 1] !== "--lang"));
if (positional.length < 2) {
  console.error("Usage: bun run scripts/eval-asr.ts <ref.srt|vtt|txt> <hyp.srt|vtt|txt> [--lang auto|en|zh|ja] [--json]");
  console.error("   or: bun run scripts/eval-asr.ts --manifest <cases.json> [--json]");
  process.exit(1);
}
const res = evaluateTranscript(loadSub(resolve(positional[0])), loadSub(resolve(positional[1])), lang);
if (asJson) { console.log(JSON.stringify(res, null, 2)); } else {
  console.log(`Primary metric : ${res.metric.toUpperCase()}`);
  console.log(`WER            : ${fmtPct(res.wer.rate)} (S=${res.wer.substitutions}, D=${res.wer.deletions}, I=${res.wer.insertions}, ref=${res.wer.refLength})`);
  console.log(`CER            : ${fmtPct(res.cer.rate)} (S=${res.cer.substitutions}, D=${res.cer.deletions}, I=${res.cer.insertions}, ref=${res.cer.refLength})`);
  console.log(`Accuracy       : ${fmtPct(res.primary.accuracy)}`);
}
