---
name: verify-collage-team
description: Drive the real Collage-Team web app (Next.js on a local Supabase) in a browser the way an instructor and a student do, and capture proof — screenshots, ARIA snapshots, database rows. Use to prove a UI or data change works end to end, to reproduce a bug a user reported, or before saying a feature "works"; not a substitute for the Vitest suite.
---

# Verify Collage-Team

Collage-Team is one web app at `/ck` (Next.js App Router, client-rendered) on Supabase: auth, Postgres with row-level security, storage, realtime. One sign-in wall; the account decides which app you get — the **faculty app** (course owner or TF) or the **student app**. There is no CLI or public API to drive; the browser is the surface. `app/api/*` routes exist only for the faculty Assistant and live imports.

Everything here runs against a **local** Supabase in Docker, never the live project. `npm run dev` (port 5180) reads `.env.local`, which points at the live project with real student rosters and grades: **never drive :5180, and never verify with `npm run dev`.** `ck` starts the app on **:5181** against the local stack instead (`scripts/dev-local.sh`).

All commands run from the repo root. `ck` is `.claude/skills/verify-collage-team/scripts/ck`:

```bash
alias ck=.claude/skills/verify-collage-team/scripts/ck
```

## Launch

```bash
ck up
```

What it does, in order (each step is a no-op when already done):

1. Starts `dockerd` if Docker isn't running and it can (root, binary present — the Claude Code cloud container case). On a laptop, start Docker Desktop yourself.
2. Creates `.localdev/supabase/config.toml` (gitignored) with `supabase init` if missing. `scripts/local-db.sh` needs it and does not create it.
3. Runs `scripts/local-db.sh`: starts Supabase (db, auth, rest, kong, realtime, storage; studio and friends excluded) and applies every `supabase/migrations/*.sql` in order, recording them in `public.local_applied_migrations`. First run pulls ~8 images: a few minutes. A pull can log `error from registry: Data limit exceeded`; the CLI retries on another registry, so judge by the exit code and `ck doctor`, not the log.
4. Starts `scripts/dev-local.sh` (Next dev on :5181, `NEXT_DIST_DIR=.next-local`, local URL and anon key exported over `.env.local`) in its own process group; pid in `.verify/run/app.pgid`, log in `.verify/run/app.log`.
5. Ready = `GET /ck` returns 200 **and** `GET /auth/v1/health` answers, then runs `ck doctor`. The first `/ck` compile takes ~10 s.

Email confirmation is off locally (`enable_confirmations = false` in `.localdev/supabase/config.toml`), so sign-up returns a session at once and any address works. There is **no seed data**: every journey makes its own accounts. A new teaching account owns **no course**: **Set up my course** opens the Courses page, where it names one and opens its card — `setUpCourse()` in `lib.mjs` does that.

A fresh database: `ck down --wipe && ck up` (deletes all local accounts and rows; local only).

## Doctor

```bash
ck doctor
```

Read-only. Run it first, and again whenever anything looks off. It checks: Docker up; the six `supabase_*_localdev` containers running; migrations applied = files in `supabase/migrations`; auth healthy; something listening on :5181 **and in the process group `ck up` recorded**; the app log says it was started against the local Supabase; `/ck` returns 200; `/api/version` answers (`{"build":"dev"}` locally). It prints the git commit. Any `FAIL` → fix or `ck down && ck up`; do not drive.

## Drive

The harness is Playwright (the repo's own `playwright` dependency) through `scripts/lib.mjs`. Ready-made journeys:

```bash
ck journeys                  # list
ck drive join-with-code      # run one; prints PASS/FAIL and the evidence folder
```

For anything else, write a short script **inside the repo** (so `playwright` resolves from `node_modules`), e.g. `.verify/scratch/my-check.mjs`, and run it with `ck run .verify/scratch/my-check.mjs`. `ck run`/`ck drive` refuse to run unless the app on :5181 is the one `ck up` started.

```js
import { launch, open, signUp, setUpCourse, signIn, email, proof, expectVisible, step } from "../../.claude/skills/verify-collage-team/scripts/lib.mjs";
const b = await launch();                       // falls back to /opt/pw-browsers/chromium or $PW_CHROMIUM
const f = await open(b, "faculty");             // one browser context per person
await signUp(f, { side: "teach", name: "Verify Faculty", address: email("faculty") });
await setUpCourse(f, { name: "Verify Course", code: "VC-A" });   // Set up my course → name it → open it
await expectVisible(f, f.getByRole("heading", { name: "Activities", level: 1 }), "faculty Activities");
await proof(f, "01-activities");                // screenshot + ARIA snapshot into the evidence folder
await b.close();
```

`lib.mjs` exports: `launch({share?})` (`share`: a browser with a window that picks that tab when a page asks to share one; run it under `xvfb-run`), `open(browser, who)` (new context; logs page errors and console errors to `steps.log`), `email(role)` (unique per run), `PASSWORD`, `signUp(page, {side: "teach"|"join", name, address, code?})`, `setUpCourse(page, {name?, code?, term?, ap50?})` (a just-signed-up teaching account names a course, ticks `AP 50 course` when `ap50`, and opens it), `signIn(page, address)`, `proof(page, name)`, `expectVisible(page, locator, what)` (on failure saves a `FAILED-*` proof and throws), `step(msg)`, `BASE`, `EVIDENCE`.

Handles that hold in this app (verified against the running app):

- Prefer `getByRole` + accessible name. Classes (`fv-*`, `sv-*`, `t-*`) are styling, not handles.
- Text boxes: `Email` needs `{ exact: true }` (the class-code hint mentions email). The password box's name is `Password Show password` — use `{ name: /^Password/ }`.
- Faculty home: the `Courses` page (heading level 1). Each course is a card button whose name starts with the course name; `New course` opens the form (`Course name`, `Section or code`, `Term`, `Create course`). Inside a course, `All courses` at the top of the sidebar goes back.
- Faculty nav, inside a course: buttons `Activities`, `Projects`, `Check-in`, `Review` (owner only; on a new course, where TFs may release, it appears only once a result is waiting for review), `Teams`, `TFs`. Use `{ exact: true }` for `Teams` and `Activity` (other buttons contain those words).
- Roster names and emails are **editable text boxes** (`Name for <name>`, `Email for <name>`), not text: assert with `inputValue()`, not `getByText`.
- Student nav: `Assignments`, `Team files`, `Projects`, and `All courses` above them for a student on more than one class (whose home is `Your courses`); assignments are buttons named `<Type> <title> <scope> <due> <status>`, e.g. `Combo Verify Combo 1 Individual No due date set Not started —`.
- The URL carries `?c=<course id>&s=<screen>`; a reload lands on the same screen. A bare `/ck` is the Courses page (for a student on one class, their assignment list).

Feature recipes live in [`features/`](features/README.md). Read the index before driving, then the matching file.

## Evidence

Each `ck drive`/`ck run` writes to `.verify/evidence/<UTC time>-<name>/` (gitignored):

- `NN-<moment>.png` and `NN-<moment>.aria.txt` (URL + ARIA snapshot) for every `proof()` call; `FAILED-*.png` where a check failed
- `steps.log` (each action and check, page errors, console errors), `output.log`, `exit-code.txt`, `commit.txt`
- anything the journey reads back, e.g. `05-db-roster-row.txt`

Proof standards:

- Drive the real user path: the buttons a person presses, from the sign-in screen. Never call Supabase RPCs, insert rows, or set React state to get past a step.
- Capture the action and the resulting state: a proof before and after each step that matters, not only the last screen.
- Check side effects, not only what's on screen: read the row back with `psql "$CK_DB_URL"` (the local DB, as the `postgres` superuser, which bypasses RLS — use it only to *read* proof). To prove what a user may or may not see, prove it in that user's browser, because RLS decides it, not the UI.
- Re-read after a reload or from the other account's browser before calling a write persisted; a status line alone is not proof.
- No mocks. The only external systems are the Assistant's model APIs (off unless `GEMINI_API_KEY`/`ANTHROPIC_API_KEY` are set) and email (password reset, which goes to the local stack and is not delivered — see `features/accounts.md`).

## Cleanup

```bash
ck down            # stop the app ck started; stop Supabase only if ck started it; stop dockerd only if ck started it
ck down --wipe     # also delete the local database (all local accounts and rows)
```

`ck down` kills only the process group recorded in `.verify/run/app.pgid` — never by name, never a server it did not start. It never touches `.verify/evidence/`. Accounts a journey made stay in the local database until `--wipe`; they are isolated from each other by RLS (each account sees only its own courses), so leftovers do not affect later runs.

Isolation: one instance per machine. The app port (5181) and the Supabase ports (54321-54329) are fixed by `scripts/dev-local.sh` and `.localdev/supabase/config.toml`, so a second `ck up` reuses the running instance rather than starting another. Several journeys may run against one instance at once, because every journey creates its own accounts.

## Helpers

- `scripts/ck` — the commands above. Executable; `ck` with no arguments prints usage.
- `scripts/lib.mjs` — the Playwright helpers listed under Drive.
- `scripts/journeys/*.mjs` — ready-made journeys, one per feature file that has one. `join-with-code` is the end-to-end smoke test: two accounts, a code, a roster row. `courses` covers the Courses page and a student in two classes.
