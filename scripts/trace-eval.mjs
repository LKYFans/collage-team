#!/usr/bin/env node
// The Trace eval loop: accuracy and user experience, against a baseline.
//
//   npm run eval:trace                      everything (unit + contract + journeys)
//   npm run eval:trace -- --no-e2e          skip the Playwright journeys
//   npm run eval:trace -- --no-db           skip the database checks (A1-db, A5, A6-db, A7-db, A8-db, P1-db)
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
//
// Database checks (db: true) run only against a LOCAL Supabase
// (scripts/local-db.sh): SQL tests in supabase/tests via psql, and Vitest
// suites that skip themselves unless src/trace/testing/localDb.ts finds one.
// With no local database (CI, a fresh session) they show as "skipped", never
// as a regression. A hosted database is refused, whatever the environment says.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, ".trace-eval");
const BASELINE = join(root, "evals/trace/baseline.json");
const args = new Set(process.argv.slice(2));

/**
 * Every check, in the order of docs/trace/EVALS.md. `file` matches a test file
 * path; `tag` matches "[ID]" in a test's or journey's title; `prefix` matches a
 * test's full name. `owner` is who writes it if it doesn't exist yet. `db`
 * marks a check that needs the local database; `sql` lists file-name prefixes
 * in supabase/tests whose psql "ok" notices count as that check's tests. SQL
 * results are titled "[ID] …", so a check with `sql` needs its own `tag` too.
 */
const CHECKS = [
  { id: "A1", area: "accuracy", label: "Contract: fixture adapter (visibility, redaction, links, roles)", prefix: "TraceData contract: fixture" },
  { id: "A1-db", area: "accuracy", label: "Contract: dev database adapter, on a seeded local database", prefix: "TraceData contract: supabase", owner: "student session", db: true },
  { id: "A2", area: "accuracy", label: "Reference list matches hand-checked APA 7 and Harvard", file: "engine/bibliography.golden.test.ts" },
  { id: "A3", area: "accuracy", label: "Weeks, checkpoint status, grouping, labels", file: "src/trace/model.test.ts" },
  { id: "A3-bib", area: "accuracy", label: "Reference list never shows a redacted source", file: "src/trace/bibliography.test.ts" },
  { id: "A4", area: "accuracy", label: "Assistant: every answer grounded in the asker's timeline", tag: "A4", owner: "student session" },
  { id: "A5", area: "accuracy", label: "Database rules: team isolation, redaction, exclusion, deletion (local DB)", tag: "A5", owner: "student session", db: true, sql: ["0064_", "0066_", "0069_"] },
  { id: "A6", area: "accuracy", label: "Capture: ticked only, append-only re-uploads, exclusions and redaction kept (fixture)", file: "src/trace/capture.test.ts" },
  { id: "A6-db", area: "accuracy", label: "Capture contract on the dev database, on a local database", prefix: "StudentCapture contract: supabase", owner: "student session", db: true },
  { id: "A6-export", area: "accuracy", label: "Claude export: parse, suggest, re-upload match the hand-checked exports", file: "src/trace/capture.golden.test.ts" },
  { id: "A7", area: "accuracy", label: "Collage Capture API: token, link codes, what a scan may record (included, or auto in the chosen project, never personal), capture guard", tag: "A7" },
  { id: "A7-ui", area: "accuracy", label: "Collage Capture on Add chats: link code, what it found added on its own (only chats about the project, matched with what the instructor wrote), a way back for chats left out, the extension told what's decided", tag: "A7-ui" },
  { id: "A7-db", area: "accuracy", label: "Collage Capture on a local database: token rules, Scan now (student only), unlink, and the API end to end", tag: "A7-db", db: true, sql: ["0068_", "0070_", "0073_", "0074_"] },
  { id: "A8", area: "accuracy", label: "Team record (fixture): add a source or own evidence, link chats, name the project, hand in; course plan: only the instructor changes it", prefix: "Team record contract: fixture" },
  { id: "A8-db", area: "accuracy", label: "Team record and course plan on a local database: the same contract, and the database's own refusals", file: "src/trace/supabase/record.db.test.ts", tag: "A8-db", db: true, sql: ["0071_"] },
  { id: "A8-ui", area: "accuracy", label: "Adding to the record on Progress, and the course plan: dialogs, refusals in the record's words, a TF reads only", tag: "A8-ui" },
  { id: "P1-db", area: "accuracy", label: "Projects on a local database: panel rubric, who may grade, done only when complete, caps, score from done gradings, release, what each student sees, live updates", file: "src/projects/data.db.test.ts", tag: "P1-db", db: true, sql: ["0059_", "0062_", "0063_", "0067_"] },
  { id: "W1", area: "accuracy", label: "Idea board: played from its steps (three votes, parking hands votes back, only the author rewords), the demo board, the in-memory boards, screens import only @/workspace", file: "src/workspace/board.test.ts", tag: "W1" },
  { id: "W1-db", area: "accuracy", label: "Idea board on a local database: a member adds as themselves, the team and its staff read, nobody changes or removes a step, live updates", file: "src/workspace/supabase.db.test.ts", tag: "W1-db", db: true, sql: ["0075_"] },
  { id: "W1-ui", area: "ux", label: "Workspace: tiles open the idea board and Progress, and Progress leads back; add a note and vote; the teaching team replays one person's steps and can change nothing", tag: "W1-ui" },
  { id: "U1", area: "ux", label: "Plain language on every Trace screen", file: "src/trace/copy.test.ts" },
  { id: "U1-mod", area: "ux", label: "Screens import only from @/trace", file: "src/trace/boundaries.test.ts" },
  { id: "H1", area: "ux", label: "Preview harness loads demo data, accessible", tag: "H1", e2e: true },
  { id: "S1", area: "ux", label: "Student: see what to do next (≤2 actions)", tag: "S1", e2e: true, owner: "student session" },
  { id: "S2", area: "ux", label: "Student: open a chat from the timeline and read it (≤2)", tag: "S2", e2e: true, owner: "student session" },
  { id: "S3", area: "ux", label: "Student: redact a message, with a clear warning (≤3)", tag: "S3", e2e: true, owner: "student session" },
  { id: "S4", area: "ux", label: "Student: copy the reference list in Harvard (≤3)", tag: "S4", e2e: true, owner: "student session" },
  { id: "S5", area: "ux", label: "Student: ask what's weak, open a cited entry (≤3)", tag: "S5", e2e: true, owner: "student session" },
  { id: "S6", area: "ux", label: "Student: upload a claude.ai export; chats about the project added on their own (≤1)", tag: "S6", e2e: true, owner: "student session" },
  { id: "S7", area: "ux", label: "Student: delete a chat from the record, with a clear warning (≤3)", tag: "S7", e2e: true },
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

// 0. Is there a local database? Only 127.0.0.1/localhost ever counts.
const isLocal = (url) => {
  try {
    return ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
};
const DB_URL = process.env.TRACE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
/** Env for Vitest's database suites (read by src/trace/testing/localDb.ts). */
let dbEnv = null;
let dbNote = "";
if (args.has("--no-db")) dbNote = "not run (--no-db)";
else if (!isLocal(DB_URL)) dbNote = "refused: TRACE_DB_URL is not a local database";
else if (spawnSync("psql", [DB_URL, "-tAc", "select 1"], { encoding: "utf8", timeout: 5000 }).stdout?.trim() !== "1")
  dbNote = "not run (no local database; scripts/local-db.sh starts one)";
else {
  const st = spawnSync("npx", ["--yes", "supabase@2", "--workdir", ".localdev", "status", "-o", "env"], { cwd: root, encoding: "utf8" });
  const val = (k) => st.stdout?.match(new RegExp(`^${k}="?([^"\\n]*)"?$`, "m"))?.[1] ?? "";
  if (st.status === 0 && isLocal(val("API_URL")))
    dbEnv = { TRACE_TEST_SUPABASE_URL: val("API_URL"), TRACE_TEST_ANON_KEY: val("ANON_KEY"), TRACE_TEST_SERVICE_KEY: val("SERVICE_ROLE_KEY"), TRACE_TEST_DB_URL: DB_URL };
  dbNote = dbEnv ? `run on the local database (${DB_URL.replace(/\/\/[^@]*@/, "//")})` : "SQL only (local Supabase API not found)";
}
/** SQL tests can run. */
const dbRan = !dbNote.startsWith("not run") && !dbNote.startsWith("refused");
/** Vitest database suites can run too. A db check is only judged against the baseline when both can. */
const dbFull = dbRan && dbEnv !== null;

// 1. Unit + contract tests.
// Database suites each reseed the one local database, so with one present the
// test files run one at a time; without one they stay parallel.
run(
  "npx",
  ["vitest", "run", "src/trace", "src/student/trace", "src/faculty/trace", "src/workspace", "src/projects/data.db.test.ts", "--reporter=json", `--outputFile=${join(OUT, "vitest.json")}`, ...(dbEnv ? ["--no-file-parallelism"] : [])],
  dbEnv ?? {},
);
/** @type {{file: string, title: string, ok: boolean}[]} */
const results = [];
if (existsSync(join(OUT, "vitest.json"))) {
  const v = JSON.parse(readFileSync(join(OUT, "vitest.json"), "utf8"));
  for (const f of v.testResults ?? []) {
    for (const a of f.assertionResults ?? []) results.push({ file: f.name, title: a.fullName ?? a.title, ok: a.status === "passed", skipped: a.status === "skipped" || a.status === "pending" });
  }
}

// 1b. SQL tests for database rules (psql "ok    label" notices; a failure aborts the file).
const sqlFiles = (c) =>
  (c.sql ?? []).flatMap((pre) => (existsSync(join(root, "supabase/tests")) ? readdirSync(join(root, "supabase/tests")).filter((n) => n.startsWith(pre) && n.endsWith(".sql")) : []));
if (dbRan) {
  for (const c of CHECKS) {
    for (const name of sqlFiles(c)) {
      const r = spawnSync("psql", [DB_URL, "-v", "ON_ERROR_STOP=1", "-f", join("supabase/tests", name)], { cwd: root, encoding: "utf8" });
      const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
      for (const m of out.matchAll(/NOTICE:\s+ok\s+(.+)$/gm)) results.push({ file: name, title: `[${c.id}] ${m[1].trim()}`, ok: true, skipped: false });
      if (r.status !== 0) results.push({ file: name, title: `[${c.id}] ${out.match(/FAIL\s+.+$/m)?.[0] ?? `psql exited ${r.status}`}`, ok: false, skipped: false });
    }
  }
}

// 2. UX journeys.
let e2eRan = false;
if (!args.has("--no-e2e")) {
  // The journeys' dev server writes route types into .next-trace and may
  // rewrite next-env.d.ts and tsconfig.json. None of it is ours to keep: put it
  // back afterwards so a later `tsc` checks the code, not a stale dev build.
  const keep = ["next-env.d.ts", "tsconfig.json"].map((f) => [f, readFileSync(join(root, f), "utf8")]);
  run("npx", ["playwright", "test", "-c", "playwright.trace.config.ts"]);
  for (const [f, text] of keep) if (readFileSync(join(root, f), "utf8") !== text) writeFileSync(join(root, f), text);
  for (const d of [".next-trace/types", ".next-trace/dev/types"]) rmSync(join(root, d), { recursive: true, force: true });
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
  // Written but waiting on a local database: a skipped Vitest suite, or SQL test files.
  const dbWaiting = c.db && !dbFull && !rs.length && (results.some((r) => matches(c, r)) || sqlFiles(c).length > 0);
  const status = (c.e2e && !e2eRan && !rs.length) || dbWaiting ? "skipped" : !rs.length ? "missing" : rs.every((r) => r.ok) ? "pass" : "fail";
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
  if (CHECKS.find((x) => x.id === c.id)?.db && !dbFull && c.status !== "fail") continue;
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
  `Database checks: ${dbNote}.`,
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
