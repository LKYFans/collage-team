// Counts small print: text set small and gray, or set in orange.
//
// The screens are meant to be understood without a caption explaining them.
// Small gray helper text has been cut from this app once already and then
// written straight back by the next change, so the count per file is pinned in
// src/smallPrint.baseline.json and src/smallPrint.test.ts fails when any file
// goes over its number. The count can only come down:
//
//   node scripts/small-print.mjs --lower   rewrite the baseline, never upward
//   node scripts/small-print.mjs           print the current counts
//
// What is counted:
//   - a CSS rule that sets a small font size together with a muted colour, or
//     sets an amber text colour at any size;
//   - an inline style={{ … }} in a .tsx file that does the same;
//   - every use in a .tsx file of a class one of those CSS rules defines
//     (fv-sub, fv-eyebrow, …), which is how small print is usually added.

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src");
export const BASELINE = join(SRC, "smallPrint.baseline.json");

/** 12px and under, or one of the two smallest size tokens. */
const SMALL = /font-?size["']?\s*:\s*["']?(?:var\(--[\w-]*-(?:2xs|xs)\)|(\d+(?:\.\d+)?)px)/gi;
const COLOR = /(?:^|[^\w-])color["']?\s*:\s*["']?([^;,}\n]*)/gi;

function isSmall(body) {
  for (const m of body.matchAll(SMALL)) {
    if (m[1] === undefined || Number(m[1]) <= 12) return true;
  }
  return false;
}

function isSmallPrint(body) {
  const colors = [...body.matchAll(COLOR)].map((m) => m[1]);
  if (colors.some((c) => /amber/.test(c))) return true;
  return isSmall(body) && colors.some((c) => /muted/.test(c));
}

function files(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(css|tsx)$/.test(e.name) && !/\.test\.tsx$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Per-file counts, keyed by repo-relative path. Files at zero are left out. */
export function scan() {
  const all = files(SRC).sort();
  const counts = {};
  const classes = new Set();
  const bump = (p, n) => {
    if (n) counts[relative(ROOT, p)] = (counts[relative(ROOT, p)] ?? 0) + n;
  };

  for (const p of all.filter((f) => f.endsWith(".css"))) {
    const css = readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    let n = 0;
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!isSmallPrint(m[2])) continue;
      n += 1;
      for (const sel of m[1].split(",")) {
        const own = sel.trim().split(/[\s>+~]+/).pop() ?? "";
        const cls = own.match(/^\.([\w-]+)/);
        if (cls) classes.add(cls[1]);
      }
    }
    bump(p, n);
  }

  const uses = classes.size
    ? new RegExp(`(?<![\\w-])(?:${[...classes].join("|")})(?![\\w-])`, "g")
    : null;
  for (const p of all.filter((f) => f.endsWith(".tsx"))) {
    const src = readFileSync(p, "utf8");
    let n = 0;
    for (const m of src.matchAll(/style=\{\{([\s\S]*?)\}\}/g)) if (isSmallPrint(m[1])) n += 1;
    if (uses) n += [...src.matchAll(uses)].length;
    bump(p, n);
  }
  return counts;
}

export function readBaseline() {
  return JSON.parse(readFileSync(BASELINE, "utf8"));
}

/** Files that now hold more small print than the baseline allows. */
export function over(counts = scan(), baseline = readBaseline()) {
  return Object.entries(counts)
    .filter(([file, n]) => n > (baseline[file] ?? 0))
    .map(([file, n]) => ({ file, now: n, allowed: baseline[file] ?? 0 }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const counts = scan();
  if (process.argv.includes("--lower") || process.argv.includes("--init")) {
    const init = process.argv.includes("--init");
    const old = init ? {} : readBaseline();
    const next = {};
    for (const [file, n] of Object.entries(counts)) {
      const kept = init ? n : Math.min(n, old[file] ?? 0);
      if (kept) next[file] = kept;
    }
    writeFileSync(BASELINE, JSON.stringify(next, null, 2) + "\n");
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(`${total} pieces of small print in ${Object.keys(counts).length} files`);
  for (const o of over(counts)) console.log(`OVER ${o.file}: ${o.now} (allowed ${o.allowed})`);
}
