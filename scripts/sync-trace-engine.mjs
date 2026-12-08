#!/usr/bin/env node
// Copy collage-trace's progress engine into src/trace/engine/, verbatim.
//
//   node scripts/sync-trace-engine.mjs /path/to/collage-trace
//
// The engine (bibliography, and later next steps and the assistant's graders)
// is written and evaluated in collage-trace, where its evals live
// (evals/student). Here it is a read-only copy: each file gets a header naming
// the commit it came from, and MANIFEST.json records every file's sha256 so
// src/trace/engine/manifest.test.ts fails on a hand edit. To change engine
// behaviour: change it in collage-trace, pass its evals there, then re-run this.
//
// Files that need collage-trace types this repo doesn't have import them from
// ./facts.ts, a local shim (not synced, not in the manifest).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** [path in collage-trace, path under src/trace/engine]. Add files here. */
const FILES = [
  ["web/lib/progress/bibliography.ts", "bibliography.ts"],
  ["evals/student/bibliography.golden.jsonl", "__golden__/bibliography.golden.jsonl"],
  // The assistant's answer checks and the case set they grade (A4): what is
  // measured here is what collage-trace measures.
  ["web/lib/progress/quality.ts", "quality.ts"],
  ["evals/student/cases.jsonl", "__golden__/assistant.cases.jsonl"],
];

const src = process.argv[2];
if (!src) {
  console.error("usage: node scripts/sync-trace-engine.mjs /path/to/collage-trace");
  process.exit(2);
}
const root = resolve(src);
const sha = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const dirty = execFileSync("git", ["-C", root, "status", "--porcelain", "--", ...FILES.map(([f]) => f)], { encoding: "utf8" }).trim();
if (dirty) {
  console.error(`collage-trace has uncommitted changes in engine files; commit them first:\n${dirty}`);
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "src", "trace", "engine");
const manifest = { source: "calebynhan/collage-trace", commit: sha, files: {} };
for (const [from, to] of FILES) {
  let text = readFileSync(join(root, from), "utf8");
  if (to.endsWith(".ts")) {
    text = `// SYNCED from calebynhan/collage-trace@${sha.slice(0, 12)}:${from}\n// Do not edit here. Change it in collage-trace, pass its evals, then run\n// scripts/sync-trace-engine.mjs. manifest.test.ts fails on a hand edit.\n${text}`;
  }
  const dest = join(out, to);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, text);
  manifest.files[to] = createHash("sha256").update(text).digest("hex");
  console.log(`synced ${from} -> src/trace/engine/${to}`);
}
writeFileSync(join(out, "MANIFEST.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`engine at collage-trace ${sha.slice(0, 12)}`);
