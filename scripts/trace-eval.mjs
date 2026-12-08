#!/usr/bin/env node
// The Trace eval loop: accuracy and user experience, against a baseline.
//
//   npm run eval:trace                      everything (unit + contract + journeys)
//   npm run eval:trace -- --no-e2e          skip the Playwright journeys
//   npm run eval:trace -- --strict          a required check that doesn't exist yet fails
//   npm run eval:trace -- --update-baseline accept today's results as the new floor
//
// It runs the Trace unit/contract tests (Vitest) and the UX journeys
// (Playwright on /trace-preview), maps every result onto the checks listed in
// docs/trace/EVALS.md, prints a scoreboard to paste into the PR, and exits 1 if
// any check fails or anything got worse than evals/trace/baseline.json:
//   - a check that passed in the baseline now fails or is gone,
//   - a check has fewer tests than the baseline (tests were deleted),
//   - more serious accessibility violations than the baseline,
//   - a journey takes more actions than in the baseline.
// A required check nobody has written yet shows as "not yet" (fails with --strict).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, ".trace-eval");
const BASELINE = join(root, "evals/trace/baseline.json");
const args = new Set(process.argv.slice(2));

/**
 * Every check, in the order of docs/trace/EVALS.md. `file` matches a test file
 * path; `tag` matches "[ID]" in a test's or journey's title; `prefix` matches a
 * test's full name. `owner` is who writes it if it doesn't exist yet.
 */
const CHECKS = [
  { id: "A1", area: "accuracy", label: "Contract: fixture adapter (visibility, redaction, links, roles)", prefix: "TraceData contract: fixture" },
  { id: "A1-db", area: "accuracy", label: "Contract: dev database adapter, on a seeded local database", prefix: "TraceData contract: supabase", owner: "student session" },
  { id: "A2", area: "accuracy", label: "Reference list matches hand-checked APA 7 and Harvard", file: "engine/bibliography.golden.test.ts" },
  { id: "A2-sync", area: "accuracy", label: "Engine is an unedited copy of collage-trace's", file: "engine/manifest.test.ts" },
  { id: "A3", area: "accuracy", label: "Weeks, checkpoint status, grouping, labels", file: "src/trace/model.test.ts" },
  { id: "A3-bib", area: "accuracy", label: "Reference list never shows a redacted source", file: "src/trace/bibliography.test.ts" },
  { id: "A4", area: "accuracy", label: "Assistant: every answer grounded in the asker's timeline", tag: "A4", owner: "student session" },
  { id: "A5", area: "accuracy", label: "Database rules: team isolation, redaction, exclusion (local DB)", tag: "A5", owner: "student session" },
  { id: "U1", area: "ux", label: "Plain language on every Trace screen", file: "src/trace/copy.test.ts" },
  { id: "U1-mod", area: "ux", label: "Screens import only from @/trace", file: "src/trace/boundaries.test.ts" },
  { id: "H1", area: "ux", label: "Preview harness loads demo data, accessible", tag: "H1", e2e: true },
  { id: "S1", area: "ux", label: "Student: see what to do next (≤2 actions)", tag: "S1", e2e: true, owner: "student session" },
  { id: "S2", area: "ux", label: "Student: open a chat from the timeline and read it (≤2)", tag: "S2", e2e: true, owner: "student session" },
  { id: "S3", area: "ux", label: "Student: redact a message, with a clear warning (≤3)", tag: "S3", e2e: true, owner: "student session" },
  { id: "S4", area: "ux", label: "Student: copy the reference list in Harvard (≤3)", tag: "S4", e2e: true, owner: "student session" },
  { id: "S5", area: "ux", label: "Student: ask what's weak, open a cited entry (≤3)", tag: "S5", e2e: true, owner: "student session" },
  { id: "F1", area: "ux", label: "Staff: spot the team that needs attention (≤1)", tag: "F1", e2e: true, owner: "faculty session" },
  { id: "F2", area: "ux", label: "Staff: open a team's timeline from the overview (≤1)", tag: "F2", e2e: true, owner: "faculty session" },
  { id: "F3", area: "ux", label: "Staff: read a team chat; redacted shows only that it was (≤2)", tag: "F3", e2e: true, owner: "faculty session" },
  { id: "F4", area: "ux", label: "Staff: nothing on screen can change a student's record", tag: "F4", e2e: true, owner: "faculty session" },
];

function run(cmd, argv, env = {}) {
  const r = spawnSync(cmd, argv, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  return r.status ?? 1;
}

function readJsonl(file) {
  const p = join(OUT, file);
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// 1. Unit + contract tests.
run("npx", ["vitest", "run", "src/trace", "src/student/trace", "src/faculty/trace", "--reporter=json", `--outputFile=${join(OUT, "vitest.json")}`]);
/** @type {{file: string, title: string, ok: boolean}[]} */
const results = [];
if (existsSync(join(OUT, "vitest.json"))) {
  const v = JSON.parse(readFileSync(join(OUT, "vitest.json"), "utf8"));
  for (const f of v.testResults ?? []) {
    for (const a of f.assertionResults ?? []) results.push({ file: f.name, title: a.fullName ?? a.title, ok: a.status === "passed", skipped: a.status === "skipped" || a.status === "pending" });
  }
}

// 2. UX journeys.
let e2eRan = false;
if (!args.has("--no-e2e")) {
  run("npx", ["playwright", "test", "-c", "playwright.trace.config.ts"]);
  const pj = join(OUT, "playwright.json");
  if (existsSync(pj)) {
    e2eRan = true;
    const walk = (suite, file) => {
      for (const s of suite.suites ?? []) walk(s, s.file ?? file);
      for (const spec of suite.specs ?? []) {
        for (const t of spec.tests ?? []) {
          const last = t.results?.at(-1);
          results.push({ file: spec.file ?? file, title: `${spec.title} (${t.projectName})`, ok: last?.status === "passed", skipped: last?.status === "skipped" });
        }
      }
    };
    walk(JSON.parse(readFileSync(pj, "utf8")), "");
  }
}

// 3. Map results onto checks.
const matches = (c, r) =>
  (c.file && r.file.replaceAll("\\", "/").endsWith(c.file)) || (c.tag && r.title.includes(`[${c.tag}]`)) || (c.prefix && r.title.startsWith(c.prefix));
const a11y = readJsonl("a11y.jsonl");
const journeys = readJsonl("journeys.jsonl");
const checks = CHECKS.map((c) => {
  const rs = results.filter((r) => matches(c, r) && !r.skipped);
  const status = c.e2e && !e2eRan && !rs.length ? "skipped" : !rs.length ? "missing" : rs.every((r) => r.ok) ? "pass" : "fail";
  const j = journeys.filter((x) => x.name.startsWith(`${c.id} `) || x.name === c.id);
  return { id: c.id, area: c.area, label: c.label, owner: c.owner ?? "", status, tests: rs.length, failed: rs.filter((r) => !r.ok).map((r) => r.title), actions: j.length ? Math.max(...j.map((x) => x.actions)) : null };
});
const unmatchedFailures = results.filter((r) => !r.ok && !r.skipped && !CHECKS.some((c) => matches(c, r)));
const metrics = { a11ySerious: a11y.reduce((n, x) => n + x.serious, 0), screensChecked: new Set(a11y.map((x) => x.screen)).size };

// 4. Compare with the baseline.
const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : { checks: {}, metrics: {} };
const regressions = [];
for (const c of checks) {
  const b = baseline.checks?.[c.id];
  if (!b || c.status === "skipped") continue;
  if (b.status === "pass" && c.status !== "pass") regressions.push(`${c.id} passed in the baseline, now ${c.status}`);
  if (c.tests < (b.tests ?? 0)) regressions.push(`${c.id} has ${c.tests} tests, baseline ${b.tests} (were tests deleted?)`);
  if (b.actions != null && c.actions != null && c.actions > b.actions) regressions.push(`${c.id} now takes ${c.actions} actions, baseline ${b.actions}`);
}
if (e2eRan && metrics.a11ySerious > (baseline.metrics?.a11ySerious ?? 0)) regressions.push(`${metrics.a11ySerious} serious accessibility problems, baseline ${baseline.metrics?.a11ySerious ?? 0}`);

// 5. Scoreboard.
const icon = { pass: "✅ pass", fail: "❌ FAIL", missing: "⬜ not yet", skipped: "➖ skipped" };
const lines = [
  "### Trace eval scoreboard",
  "",
  "| Check | | Status | Tests | Actions | Owner if missing |",
  "|---|---|---|---|---|---|",
  ...checks.map((c) => `| ${c.id} | ${c.label} | ${icon[c.status]} | ${c.tests} | ${c.actions ?? ""} | ${c.status === "missing" ? c.owner : ""} |`),
  "",
  `Accessibility: ${e2eRan ? `${metrics.a11ySerious} serious problems across ${metrics.screensChecked} screens` : "not run"}.`,
  regressions.length ? `\n**Worse than baseline:**\n${regressions.map((r) => `- ${r}`).join("\n")}` : "No regressions against evals/trace/baseline.json.",
];
for (const c of checks.filter((x) => x.failed.length)) lines.push(`\n**${c.id} failures:**\n${c.failed.map((t) => `- ${t}`).join("\n")}`);
if (unmatchedFailures.length) lines.push(`\n**Other failing tests:**\n${unmatchedFailures.map((r) => `- ${r.file}: ${r.title}`).join("\n")}`);
const board = lines.join("\n");
console.log(`\n${board}\n`);
writeFileSync(join(OUT, "scoreboard.md"), `${board}\n`);
writeFileSync(join(OUT, "results.json"), `${JSON.stringify({ at: new Date().toISOString(), checks, metrics, regressions }, null, 2)}\n`);

const failed = checks.some((c) => c.status === "fail") || unmatchedFailures.length > 0;
const missing = checks.filter((c) => c.status === "missing");
if (args.has("--update-baseline")) {
  if (failed) {
    console.error("Not updating the baseline while checks fail.");
    process.exit(1);
  }
  const next = { updatedAt: new Date().toISOString().slice(0, 10), checks: {}, metrics: e2eRan ? metrics : baseline.metrics ?? {} };
  for (const c of checks) {
    const prev = baseline.checks?.[c.id];
    next.checks[c.id] = c.status === "skipped" && prev ? prev : { status: c.status, tests: c.tests, ...(c.actions != null ? { actions: c.actions } : {}) };
  }
  writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Baseline updated: ${BASELINE}`);
}
if (failed || regressions.length || (args.has("--strict") && missing.length)) process.exit(1);
