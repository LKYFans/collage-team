# Trace evals: accuracy and user experience

The two priorities. Every check below has an owner, a threshold and a place in
the scoreboard that `npm run eval:trace` prints (and CI runs on every PR into
`trace-dev`). A check that exists may never fail or get worse than
`evals/trace/baseline.json`.

## The loop

```
change → npm run eval:trace → scoreboard (paste into PR) → CI runs it again
       → fail / worse than baseline? fix before merge
       → new check passing? --update-baseline in the same PR (it's now the floor)
```

- `npm run eval:trace` runs the Trace unit and contract tests (Vitest), then
  the UX journeys (Playwright on `/trace-preview`, demo data, desktop 1280×800
  and a phone).
- `-- --no-e2e` skips journeys (fast loop while coding).
- `-- --strict` turns "not yet" into a failure. Use it before `trace-dev` is
  ever proposed for `main`.
- In a cloud session, set `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`.
- `-- --no-db` skips the database checks.

### Database checks (A1-db, A5)

They run only against a **local** Supabase (`scripts/local-db.sh`, then the
seed). The eval finds it on `127.0.0.1:54322` (override with `TRACE_DB_URL`,
which must still be local; a hosted URL is refused) and then:

- runs every `supabase/tests/0064_*.sql` file with psql. Each
  `raise notice 'ok    …'` counts as an A5 test, and a `FAIL` aborts that file
  as a failure. This is the repo's existing SQL test style; add a prefix to the
  check's `sql` list in `scripts/trace-eval.mjs` when a later migration adds
  Trace tables.
- runs Vitest's test files one at a time (each database suite reseeds the
  same database), and passes it the local API URL and keys. Database suites guard
  themselves with `describe.skipIf(!localTraceDb())` from
  `src/trace/testing/localDb.ts`, which also refuses anything not on
  127.0.0.1/localhost.

With no local database (CI, a fresh session) these checks show as "skipped"
and are never counted as worse than the baseline. So record them in the
baseline from a local run (`--update-baseline` keeps the recorded result when a
later run skips them), and paste the local scoreboard into the PR: CI can't
vouch for them.

## Accuracy: is what we show true and allowed?

| ID | Check | Threshold | Owner |
|---|---|---|---|
| A1 | Contract suite on the fixture adapter: excluded and undecided chats never appear; redacted text never appears in any view; every link resolves; weeks and milestone status are right; counts in the overview match the team's views; students can't redact others' messages; staff see only courses they teach; roles stay separate | 100% | orchestrator (done) |
| A1-db | The same suite on the dev-database adapter (both halves composed), against a seeded local Supabase. Suite named `TraceData contract: supabase`, guarded by `localTraceDb()`. | 100% before the adapter merges | student session (staff methods: faculty) |
| A2 | Reference list vs the 17 hand-checked APA 7 / Harvard references in `src/trace/engine/__golden__/` (from collage-trace): reference text, in-text citation, and the gaps it flags (it must never invent a missing part) | 100% | anyone changing `src/trace/engine/` |
| A3 | Weeks, checkpoint status, grouping, labels, capture markers | 100% | anyone touching `model.ts` |
| A4 | Assistant: on the case set in `src/trace/engine/__golden__/assistant.cases.jsonl` (from collage-trace), every answer passes `groundingProblems()`: every ref is a visible, unredacted entry, no forbidden text, and no author–year citation that isn't a source on the asker's timeline. Soft checks (actionable, admits a gap, length) use `src/trace/testing/grading.ts`, which wraps the engine's `quality.ts`. This applies to the offline fallback and to the model; with a key, also collage-trace's LLM judge. Tag tests `[A4]`. | 100% grounded | student session |
| A5 | Database rules on the local DB, as real signed-in users: a student on team B reads zero rows of team A; redacted message bodies are NULL in the table; an excluded chat has no rows at all; staff of another course read nothing. SQL tests in `supabase/tests/0064_*.sql`, or Vitest tests tagged `[A5]`. | 100% | student session (staff rules: faculty) |
| A6 | Capture contract on the fixture (`runStudentCaptureContract`, `src/trace/testing/captureContract.ts`): a ticked chat is recorded as one part in claude.ai's order and its author and staff can read it (teammates see only the entry); each message keeps its claude.ai id and the sha256 of its text; an excluded chat is remembered by id only; an identical re-upload adds nothing; a grown chat adds only new messages as a new part; changed or missing text is counted and the chat shows as changed, never overwritten, and uploading the same changed chat again writes nothing more; a re-keyed, mass-changed, empty or unreadable chat is refused and writes nothing; a recorded chat can't be excluded; a redacted message stays redacted through re-uploads; capture state is the student's own; staff can't capture. | 100% | orchestrator (done) |
| A6-db | The same suite on the dev-database `StudentCapture`, against a local Supabase. Suite named `StudentCapture contract: supabase`, guarded by `localTraceDb()`. | 100% before the adapter merges | student session |
| A6-export | The hand-checked fixture account in `src/trace/engine/__golden__/claude-export/` (from collage-trace), two exports a week apart, through parse → suggest → tick → re-upload: every chat parsed with its messages; the rule classifier's suggestion matches the hand label for all 8 chats; week 2 gives exactly `grew` / `unchanged` / `new` per the manifest with the right counts; staff read each on-task chat once, in order, and nothing else. `src/trace/capture.golden.test.ts`. | 100% | orchestrator; fixtures synced from collage-trace |
| A7 | Collage Capture's API (`src/trace/supabase/captureDevice.ts`, the routes under `app/api/link` and `app/api/capture`), on a stand-in database: only a well-formed device token is passed on, link codes are checked, report counts are numbers only; a scan records a chat only if the student included it, or it is in the Claude Project they chose for automatic recording and doesn't look personal (`engine/capture/capture-rules.ts`); everything else answers 409 with why (wait, held as personal, left out); the capture guard refuses a re-keyed chat. | 100% | Collage Capture session |
| A7-ui | Collage Capture on Add chats, with a stand-in extension on the page's message channel: a one-time link code with this Collage's address; the chats it found are added on their own like an export's, with nothing to tick: only the ones about the group project are recorded (`via` `capture_extension`), and where the extension matched the chats with the project text (0073) that match decides, with the team's Claude Project still counting; the rest are remembered by id only, and "Show the chats left out" lists them, each with an Add button that puts it on the record; the extension is told which are decided, except a chat that needs a look, which stays waiting; Unlink shows at once; linked in another browser, the student can link this one instead; an extension linked to another account gets nothing; linked in another browser, Scan now asks through Collage; the teaching team sees each member's last scan and has no way to ask for one. | 100% | Collage Capture session |
| A7-db | 0068 on a local Supabase (`supabase/tests/0068_*.sql` and `captureDevice.db.test.ts`), 0070 (`supabase/tests/0070_*.sql`) and 0073 (`supabase/tests/0073_*.sql`: the extension's state carries the team's own project name and the course's project titles and descriptions once one has a description (none before), never another team's or course's; only the instructor writes a description, and a blank one is none): a student on a team in a course's only team set is on a team for Capture, because a course with team sets always has a current one; nobody reads the Capture tables directly; codes are the student's own, expire and work once; tokens are stored hashed and retired by a new link or an unlink; a new link starts with no old scan request; the API end to end with the anon key; Scan now only by the student, never the course's staff (0072); automatic recording of the team's Claude Project on by default (0074, `supabase/tests/0074_*.sql`): the extension's pick by name is taken only while the student hasn't chosen, never over their own off or "Not chosen", and an unlink keeps their choice; status visible to the student and the course's staff only. | 100% | Collage Capture session |
| A8 | Team record contract on the fixture (`runTraceRecordContract`, `src/trace/testing/recordContract.ts`, run by `src/trace/record.test.ts`): a student adds a source, or own evidence with only a file's name and fingerprint, to their own team's record, linked only to their own included chats; the citation is required, a file needs both name and fingerprint, only evidence carries a file; links and unlinks are the student's own chats and their team's unredacted sources; any member names or renames the project; a member hands in for a milestone of their course, and a new version adds, never overwrites; staff add nothing to a team's record; the course plan (week 1, the own-evidence share, milestones and deadlines) is read by the course's staff and changed only by its instructor; a milestone a team has handed in for, or claimed, can't be deleted; what the plan changes shows on every team's timeline. | 100% | anyone touching `src/trace/record.ts` or `fixtureRecord.ts` |
| A8-db | The same contract on the dev-database `StudentRecord` and `CoursePlanning` (`src/trace/supabase/record.ts`), against a seeded local Supabase, plus 0071 in SQL (`supabase/tests/0071_*.sql`): sources only through `add_progress_source`, links only through `link_progress_source` / `unlink_progress_source`, all refusing in plain words; a team names only its own project. `src/trace/supabase/record.db.test.ts`, guarded by `localTraceDb()`. | 100% | anyone touching 0071 or `supabase/record.ts` |
| A8-ui | The screens on the fixture, tagged `[A8-ui]`: Progress has "Add a source", "Rename" / "Name your project", "Hand in" on a milestone and "Sources it used" on the student's own chats only, and none of them without a record to write to; a refusal stays in the dialog in the record's own words; a file is fingerprinted on the student's computer; the course plan saves the term, adds, changes and (after asking) deletes milestones, keeps a milestone teams have handed in for, and a TF sees it with nothing to press. | 100% | student and faculty sessions |
| P1-db | Projects on a local Supabase (`supabase/tests/0059_*`, `0062_*`, `0063_*`, `0067_*.sql` and `src/projects/data.db.test.ts`, which calls `@/projects/data` signed in as each person): the instructor makes Demo Day from the MG486 panel template and it reads back as saved; only the instructor writes what the project is about (0073), and a blank one clears it; staff of another course see nothing, a student sees no rubric before release; only the instructor edits the rubric or releases, students and outsiders can't grade, a TF grades only while TF grading is on; a grading is done only when every criterion and requirement is answered; a requirement not met caps its criterion in the database, before and after done; the team score counts done gradings only; a done grading can't be cleared, an untouched slot is given back only under its own name; once released each student reads their own team's done gradings, graders numbered not named, never a judges-only note; a grader's open copy hears another grader's writes. | 100% | anyone touching `src/projects/` or a project migration |

Planned, as features arrive: readings extracted from the syllabus vs a hand
list (precision and recall ≥ 0.95); panel question ↔ answer matching; capture
parity (the same chats through export upload and Collage Capture produce the
same views: run A6-export's exports through each `via`).

## User experience: can a student or a professor do it, quickly and plainly?

| ID | Check | Threshold | Owner |
|---|---|---|---|
| U1 | No system jargon on any Trace screen or registry label (`src/trace/testing/copy.ts`: ledger, hash, payload, snapshot, null…) | 0 hits | everyone; add words as reviews find them |
| U1-mod | Screens import only from `@/trace` | 0 hits | everyone |
| H1 | Preview harness loads demo data; accessible | pass | orchestrator (done) |
| S1 | Student, on Progress: find what to do next and why | ≤ 2 actions | student session |
| S2 | Student: open a chat from the timeline and read it | ≤ 2 actions | student session |
| S3 | Student: redact a message. The warning says it can't be undone and that the teaching team will see that a message was there, not what it said | ≤ 3 actions | student session |
| S4 | Student: copy the reference list in Harvard | ≤ 3 actions | student session |
| S5 | Student: ask the assistant what's weak, then open an entry it cites | ≤ 3 actions | student session |
| S6 | Student: upload a claude.ai export; Collage adds the chats about the group project on its own (nothing to tick; personal and off-project chats, and past "no"s, left out) | ≤ 1 action | student session |
| F1 | Staff, course overview: spot the team that needs attention (quiet, or a missed milestone) | ≤ 1 action | faculty session |
| F2 | Staff: open a team's timeline from the overview | ≤ 1 action | faculty session |
| F3 | Staff: read a team chat; a redacted message shows "Redacted by student" and no text | ≤ 2 actions | faculty session |
| F4 | Staff: no control on any staff Trace screen can change a student's record | 0 found | faculty session |
| U2 | Every journey's screens: WCAG 2.1 AA, no serious or critical axe violations (`expectAccessible`) | 0 | each journey's owner |

Every screen also needs its empty, loading and error states. Give the fixture
adapter a variant (no chats yet, a failed load) and screenshot each state at
desktop and phone width in the PR. A human compares them with the design boards
(Main, Chat, ChatStaff in the design artifact). Tracked, not yet gating: a
"professor reading this for the first time" review of each screen (clear
labels, nothing to decode), done by the user or an LLM judge on screenshots.

## Writing a journey

One file per screen area in `e2e/trace/`, titles tagged with the check ID:

```ts
import { expect, test } from "@playwright/test";
import { expectAccessible, journey } from "./helpers";

test("[S1] student sees what to do next", async ({ page }) => {
  await page.goto("/trace-preview/student");
  const j = journey(page, "S1 next step", 2);
  await j.act("open the next milestone", () => page.getByRole("button", { name: /Red-team findings/ }).click());
  await expect(page.getByText("Pick a resolution definition")).toBeVisible();
  await j.done();
  await expectAccessible(page, "student progress");
});
```

Find elements by role and visible name, as a person would. If a test needs a
`data-testid`, the screen is probably missing a label. Count only actions a
person takes (click, type, key). Navigating to the start page is free.
