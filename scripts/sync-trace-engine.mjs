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
//
// collage-trace imports across folders with its "@/lib/..." alias, which here
// would resolve into collage-team's own src/lib. Each such import is rewritten
// to a relative path to the synced copy of that file; an "@/" import of a file
// this script doesn't sync stops the sync, so nothing silently points at the
// wrong module. The rewrite is the only change made to a synced file besides
// its header, and the manifest hashes the result.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** [path in collage-trace, path under src/trace/engine]. Add files here. */
const FILES = [
  ["web/lib/progress/bibliography.ts", "bibliography.ts"],
  ["evals/student/bibliography.golden.jsonl", "__golden__/bibliography.golden.jsonl"],
  // The assistant's answer checks and the case set they grade (A4): what is
  // measured here is what collage-trace measures.
  ["web/lib/progress/quality.ts", "quality.ts"],
  ["evals/student/cases.jsonl", "__golden__/assistant.cases.jsonl"],
  // Capture from a claude.ai export: the parser (browser-safe; zip via fflate),
  // the exact re-upload diff, the guard that refuses suspicious changes, and the
  // keyword classifier that suggests (never decides) which chats are personal.
  ["web/lib/capture/claude-export.ts", "capture/claude-export.ts"],
  ["web/lib/capture/normalize.ts", "capture/normalize.ts"],
  ["web/lib/capture/diff.ts", "capture/diff.ts"],
  ["web/lib/capture/capture-guard.ts", "capture/capture-guard.ts"],
  ["web/lib/ledger/canonical.ts", "ledger/canonical.ts"],
  ["web/lib/ledger/sanitize.ts", "ledger/sanitize.ts"],
  ["web/lib/classify/rules.ts", "classify/rules.ts"],
  ["web/lib/classify/types.ts", "classify/types.ts"],
  // collage-trace's sanitized export fixture (v1, then v2 with grown and
  // changed chats) and what each chat is expected to be.
  ["fixtures/claude-export/SCHEMA.md", "__golden__/claude-export/SCHEMA.md"],
  ["fixtures/claude-export/manifest.json", "__golden__/claude-export/manifest.json"],
  ...["export-v1", "export-v2"].flatMap((v) =>
    ["conversations.json", "projects.json", "users.json"].map((f) => [`fixtures/claude-export/${v}/${f}`, `__golden__/claude-export/${v}/${f}`]),
  ),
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
/** "web/lib/ledger/canonical" (no extension) -> its path under engine/, for files this script syncs. */
const synced = new Map(FILES.filter(([f]) => f.endsWith(".ts")).map(([f, t]) => [f.replace(/\.ts$/, ""), t.replace(/\.ts$/, "")]));
function rewriteImports(text, to) {
  return text.replace(/(from\s+['"])@\/lib\/([^'"]+)(['"])/g, (_, pre, path, post) => {
    const target = synced.get(`web/lib/${path}`);
    if (!target) {
      console.error(`${to} imports @/lib/${path}, which this script doesn't sync. Add it to FILES (or a shim) first.`);
      process.exit(1);
    }
    let rel = relative(dirname(to), target).replaceAll("\\", "/");
    if (!rel.startsWith(".")) rel = `./${rel}`;
    return `${pre}${rel}${post}`;
  });
}

for (const [from, to] of FILES) {
  let text = readFileSync(join(root, from), "utf8");
  if (to.endsWith(".ts")) text = rewriteImports(text, to);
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
