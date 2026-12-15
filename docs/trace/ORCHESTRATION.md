# Trace on collage-team: how the sessions fit together

Progress and Chats for MG486 (LSE), ported from collage-trace into collage-team,
on a dev copy only. This page is the plan every session works to. The
orchestrator session keeps it current; anyone may propose a change in a PR.

**All work happens on `trace-dev`** (the user, 9 Dec). This covers every session and every
change, Trace or not. Branch from `origin/trace-dev`, open a draft PR into `trace-dev`, and merge
only with the user's approval. `trace-dev` deploys itself to the shared dev site
(https://collage-team-trace-dev.vercel.app), which runs on its own database, collage-team-dev
(§2). So every merge goes live there within a minute: merge only when typecheck, tests and
`node scripts/trace-eval.mjs` are green. Work sitting on another branch or in collage-trace
moves here only after the user is told; never rebase or force-push it.

## 1. Who is doing what

| Session | Repo / branch | Owns | Status (8 Dec) |
|---|---|---|---|
| Orchestrator `session_0152W7h2oK3VTiCRemMKdgiD` | collage-team `trace-dev` | `src/trace/` contract, registry, fixture, engine (`src/trace/engine/`); `docs/trace/`; eval loop (`scripts/trace-eval.mjs`, `e2e/trace/helpers.ts`, `playwright.trace.config.ts`, CI); shared deps in `package.json` | contract, harness, baseline on `trace-dev` |
| Student `session_0152W7h4jxSMER9ToTsYWp6Y` | collage-team `claude/student-progress-chats` → PR into `trace-dev` | migration `0064_*` (tables + all RLS), `src/trace/supabase/rows.ts` + `student.ts` (student half of the dev-database adapter), `src/student/trace/**`, `app/trace-preview/student/**`, SQL seed, journeys S1–S5, checks A1-db, A4, A5 | #45, #47 (export upload: 0066, `StudentCapture` on the database, S6) and #48 (claude.ai-style chat view in `src/trace-ui`, shared with the staff reader) merged |
| Faculty `session_0152W7h3tRPnjacwP5NSqgkF` | collage-team `claude/faculty-progress-chats` → PR into `trace-dev` | `src/trace/supabase/staff.ts` (staff half of the adapter), optional `0065_*` (staff summary RPC only), `src/faculty/trace/**`, `app/trace-preview/staff/**`, journeys F1–F4 | staff half, screens and F1–F4 merged into `trace-dev` (#46, 8 Dec); since then, at the user's request, #51 (Assignments "This week" is the course's week) and #53 (a rubric rename is no longer undone by a refresh), merged 9 Dec |
| Collage Capture `session_0152W7h5TqqfZRjV2KSYqC1G` | collage-team `claude/collage-capture` → PR into `trace-dev` | migration `0068_*` (Collage Capture: link codes, device tokens, status, token-checked functions), `app/api/link`, `app/api/capture/*`, `app/s/import`, `src/trace/captureLink.ts`, `src/trace/captureBridge.ts`, `src/trace/supabase/captureDevice.ts` + `captureLink.ts`, `engine/capture/capture-rules.ts`, the Collage Capture card on Add chats and the staff strip on a team's Chats view, checks A7, A7-ui, A7-db | #54 merged and 0068 on collage-team-dev (9 Dec): collage-trace's extension, unchanged, links to the dev site. #56 (fixes from the extension's end-to-end suite) merged 9 Dec. Open, for the user: a message over 200,000 characters fails the write (`progress_messages.body`'s limit), so Capture retries it every scan and Import's Save fails; the proposed fix refuses it as "needs a look", no migration. And Vercel's Security Checkpoint challenged one cloud request to `/api/capture/*` on 9 Dec (not seen again that day); if testers' extensions get a 403, the user adds a firewall bypass for `/api/link` and `/api/capture/*`, since no session can read the firewall settings. Then, at the user's request, project chats (branch `claude/capture-project-match`): migration `0073_*` (`projects.description`, written on the Projects editor; `capture_device_state` also returns the project text), and where the extension matched a chat with it (collage-trace's matching, in the student's browser) that match decides what Add chats adds on its own; the chats left out are listed behind "Show the chats left out", each with an Add button |
| PoC `session_0152W7h4JWzGQNMtD7ZxQmUC` | collage-trace | collage-trace's own app, paused: all work is on `trace-dev` since 9 Dec. The engine it wrote now lives here, in `src/trace/engine/` | the user's trusted device only: other sessions can't read or message it |

**Never:** push to collage-team `main`; touch the production Supabase project
("Pillar 3", `vlomakaktjoertzdqnbz`), not even reads that change state; create a
hosted Supabase or Vercel project (costs money, so the user decides).

## 2. Dev environment

**Which database is whose.** collage-trace and collage-team never share a
database. Their schemas clash (both have a `projects` table that means
different things), and collage-team's live project holds real students.

| Project | Whose | What may go in it |
|---|---|---|
| "Pillar 3", `vlomakaktjoertzdqnbz` | collage-team, **live** | Nothing from this work. Never touched. |
| "collage-team-dev", `jhbszuavuyluzporpbcb` (created 8 Dec) | collage-team, dev copy | Only collage-team's own `supabase/migrations` and the Trace demo seed. **Never collage-trace's migrations or data.** Loaded so far: 0001–0064 plus `supabase/seed/trace_demo.sql` shifted 77 days so today falls mid-term (8 Dec, by the faculty session, at the user's request; the shifted copy is not in the repo), and 0066 (merged in #47; recorded as version `0066 progress_export_upload`, seen 9 Dec). Then 0067 (MG486 panel grading, merged in #52; recorded as version `20261209081936`, name `0067_project_panel_rubric`) and 0068 (Collage Capture, merged in #54, with the user's go-ahead for its Supabase steps; recorded as `20261209085125`, name `0068_collage_capture`), both seen 9 Dec. From 0067 on the version is a timestamp and the name carries the file's number. Sample course content added 9 Dec by the student session through the dev site as `staff1` and the demo students, at the user's request (no SQL): 8 roster-only students in MG486 (`ps`, `lm`, `hw`, `km`, `ab`, `dp`, `cm`, `oh` @trace.test, no accounts), Teams Gamma and Delta, Weeks 1–8 with one rubric'd activity each (Week 8 hidden), and tutorial check-ins for all four teams in Weeks 1, 2, 3, 5 and 6. Week 7 "Red-team rehearsal" also has work handed in: `ba`, `ml`, `so` and `jt` each uploaded a 2-page PDF, and `staff1` graded the individual part (10, 8, 8, 7, with comments); the team part is ungraded. Testers may also create their own accounts here, so never reseed or reset it without the user. On 9 Dec, at the user's request, `courses.current_team_set_id` was filled in for the two courses that had a team set but no current one (0045's pick, one `update`, no schema change): their students were on a team on most screens, but the Progress tab and Collage Capture said "You're not on a team yet", and team mode and team evaluations would have refused them too. `0070_current_team_set_always` keeps it filled in once it is applied (not yet). 0071 (team record: sources, links, project names) merged into `trace-dev` and was applied 9 Dec, for the user's request to make the demo video's functionality work on the dev site; recorded as `20261209201418`, name `0071_progress_team_record`. 0069 (delete a chat) and 0072 (Scan now by the student only) merged in #57 and were applied 9 Dec with the user's go-ahead; recorded as `20261209223648`, name `0069_progress_delete_chat`, and `20261209223656`, name `0072_capture_scan_student_only`. 0070 isn't recorded there. Test accounts made 9 Dec by session `session_0152W7h5MA24R1xaJiQdpj9C` through the dev site (password `trace-demo-dev`): instructor `cl-prof-12091912@trace.test` with Applied Physics 50 (AP50A, and an empty AP50B), students `cl-{ben,megan,sam,jo}-12091912@trace.test` on Teams Alpha and Beta, TF `cl-tf-12091912@trace.test`; its course plan, Team Alpha's chats, sources, evidence and claim, and a released Demo Day grading are test data. collage-trace's Collage Capture suite (69/69 on the dev site) added `cl-capa-12091912` and `cl-capb-12091912` there, on teams "Capture test A" and "B"; its two 10 Dec runs (after 0074; 70/74, then 74/74 once the suite waited for Add chats to finish saving) added `cl-capa-12102007`, `cl-capb-12102007`, `cl-capa-12102013` and `cl-capb-12102013` to the same two teams, so each holds students from both runs and their chats' titles show together on that team's Progress. 0074 (Collage Capture records the team's Claude Project on its own by default) merged in #63 and was applied 10 Dec, as part of the user's request to make that work and merge it; recorded as `20261210195410`, name `0074_capture_auto_by_default`. Before it, 5 Capture rows, 2 with a project chosen (now counted as chosen, unchanged); a rolled-back check there took a pick with automatic recording on, ignored a later pick, kept the student's off against a pick, and kept the choice over an unlink, with nothing left behind. Each later migration goes on only after it merges into `trace-dev`, with the user's go-ahead, recorded as its own version. |
| collage-trace's own project | collage-trace | Not created yet (its `docs/DEPLOY.md`: a new project in London). Until then, collage-trace runs only on its local stack. |

collage-trace's app and scripts refuse both collage-team refs
(`web/lib/supabase/env.ts`, `COLLAGE_TEAM_PROJECT_REFS`). Trace in collage-team
began from collage-trace's *code* (`src/trace/engine/`, collage-team's own since
9 Dec), never its database. When
collage-trace's project exists, add its ref here, and to anything in
collage-team that connects to a hosted database.

- **Database:** each session runs its own local Supabase in Docker:
  `scripts/local-db.sh` (applies every migration, never touches the live
  project), then `scripts/dev-local.sh` (app on :5181 against it).
- **No database at all:** `NEXT_PUBLIC_TRACE_DEV=1 npm run dev`, then open
  `/trace-preview`. Screens run on the design's demo team (fixture adapter).
  This is what the UX journeys use.
- **Shared dev site:** https://collage-team-trace-dev.vercel.app, from the
  Vercel project `collage-team-trace-dev` (`prj_Wos5VcWyzpSlGdpnptyVWn3sFOmx`)
  in the user's own Vercel team, separate from the live collage-team project.
  The student session created it on 9 Dec at the user's request.
  - Builds only `trace-dev`: the ignored build step skips every other branch,
    `main` included. Production branch is `trace-dev` (set by the user, 9 Dec),
    so every push to `trace-dev` updates the public URL.
  - Connected to **collage-team-dev** since 9 Dec, at the user's request:
    `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the browser
    key; row-level security protects the data), `NEXT_PUBLIC_TRACE_DEV=1`,
    `NEXT_PUBLIC_TRACE_DATA=supabase`. No service-role key, no AI keys
    (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `ASSISTANT_ALLOWED_EMAILS`), so the
    course assistant is off; Trace's own assistant needs none.
  - Sign in at `/` with the demo accounts in `supabase/seed/trace_demo.sql`
    (students `ba`, `ml`, `so`, `jt`, `rk`; staff `staff1`, `staff2`; all
    `@trace.test`). Checked 9 Dec: `ba` and `staff1` reach their Progress tabs
    with no page errors.
  - Sign-ups are on and email confirmation is off in collage-team-dev's Auth
    settings (the user, 9 Dec), so a tester's new account works at once. A new
    student joins MG486 with the invite code from `staff1`'s Teams tab.
  - `/trace-preview` uses built-in demo people who aren't in the database, so
    with `TRACE_DATA=supabase` it shows "Sign in to see your progress" or "You
    don't teach this course". Use `/` instead.
  - Node 22.x (as in CI), functions in `lhr1`. Branch and deployment URLs need
    a Vercel login; the URL above is public.

## 3. Shape of the code

```
screens (src/student/trace, src/faculty/trace, app/trace-preview/*;
         src/trace-ui: components both sides share, e.g. the chat view)
   │  import only from "@/trace"   ← enforced by src/trace/boundaries.test.ts
   ▼
@/trace  types.ts (read model) · data.ts (TraceData) · model.ts (grouping, labels, status)
         registry.ts (kinds) · bibliography.ts (→ engine) · flags.ts
   │
   │     capture.ts (StudentCapture: the write side for chats; parser, diff, guard → engine)
   │     record.ts (StudentRecord: sources, links, project name, hand-ins;
   │                CoursePlanning: week 1, own-evidence share, milestones)
   ├── fixtureAdapter.ts      demo team, in memory; the reference implementation
   ├── fixtureCapture.ts      StudentCapture on the same in-memory store
   ├── fixtureRecord.ts       StudentRecord and CoursePlanning on the same store
   └── supabase/              rows.ts + student.ts (student session), staff.ts (faculty session),
                              capture.ts (student session), record.ts
                                  └── local DB: 0064 (+ 0065, 0066, 0068, 0071, 0073)
engine/  the progress engine, export parser, re-upload diff, capture guard
         and rule classifier. Began as collage-trace's; the original since
         9 Dec (engine/README.md; gated by A2, A4, A6 and A6-export)
```

## 4. Rules for building so later changes are cheap

1. **Screens see `TraceData`, never tables.** Swapping where data comes from
   (local DB, hosted DB, collage-trace's API) changes one adapter, not screens.
2. **One adapter, two owners.** `src/trace/supabase/` has the student half and
   the staff half in separate files. Raw row types live once, in `rows.ts`
   (owned by the schema owner), not in `src/faculty/**`.
3. **Every adapter passes the contract.** `runTraceDataContract("supabase", …)`
   against a seeded local DB is the merge gate for the dev-database adapter. A
   new rule goes into `src/trace/testing/contract.ts`, so both adapters get it.
4. **New kinds of things are one registry row.** A reading, a weekly memo, a
   paper stage or a panel question: add it to `src/trace/registry.ts`, then
   handle it where TypeScript says a switch is now incomplete.
5. **Course specifics are data, not code.** MG486's milestones, deadlines and
   deliverable types come from rows (a course's plan), never from `if
   (course === "MG486")` in a screen. Another course or next year's syllabus
   should be a seed change.
6. **Shared display logic lives in `model.ts`.** Grouping ("Coming up", "This
   week", "Week N"), dates, milestone wording and chat capture markers are
   written once, so the student and staff screens can't disagree.
7. **The engine is collage-team's.** It began as a copy of collage-trace's (8
   Dec). Since 9 Dec this copy is the original and nothing is synced: change it
   in `src/trace/engine/`, in a PR that keeps A2, A4, A6 and A6-export at 100%.
   An expected answer in `engine/__golden__/` changes only when it was wrong,
   with the reason in the PR; new cases are always welcome.
8. **Off by default.** Everything is behind `NEXT_PUBLIC_TRACE_DEV=1`
   (`isTraceEnabled()` in `src/trace/flags.ts`; please drop
   `src/lib/traceFlag.ts` for this). Merging Trace code changes nothing a
   production user sees until someone turns it on.
9. **Contract changes are announced.** A change to `types.ts`, `data.ts` or the
   contract suite goes in its own commit, with a message to the other sessions.
   Ask the orchestrator first if it renames or removes something.
10. **Integrity stays possible.** Keep a per-message `content_hash` (sha256 of
    the text as captured) in 0064 even though nothing uses it yet. It is what
    makes "Unchanged since recorded" true later; adding it after real data
    exists means a backfill nobody can vouch for. Until it is checked, adapters
    return `integrity: "unchecked"` and screens show where the chat came from
    instead.
11. **One clock.** Every progress view carries `asOf`, the instant its
    statuses were worked out. Screens group and label ("Coming up", "This
    week", "3 days quiet") against `view.asOf`, never `Date.now()`; the
    boundary test fails a screen that reads the browser clock. Adapters take an
    injectable `now` so tests and demo data have a fixed today.
12. **A team's submissions are the team's.** (Decided by the user, 8 Dec.)
    What a team hands in (a claim, later paper drafts and artifact versions)
    lives in `progress_submissions`, which team members can only add to.
    Nobody can update or delete a row: not staff, not the team. A correction
    is a new version, and the newest is current. Staff decisions ("received",
    "approved", "revise", plus a note) live in `progress_marks` and point at the
    submission they are about. Staff can change their decision but never the
    team's words. The read model doesn't change: `MilestoneEntry.claim` is the
    newest submission's text. Details are in section 9.
13. **A chat is its author's.** (Decided by the user, 8 Dec.) Teammates see a
    teammate's chat on the timeline (title, summary, when) but can't open its
    messages. Staff read every included chat. Only the author redacts. The
    reasoning: students are likelier to say yes to capture if teammates can't
    read every message. A "share with my team" choice for one chat can come
    later as an opt-in, not a default. The contract and A5 enforce it.
    **Only the author deletes, too** (decided by the user, 9 Dec): a student can
    take a chat of their own off the record again. It goes with everything
    captured for it and leaves no marker, so the teaching team reads what the
    team chose to keep; its claude.ai id is remembered as a no, as if it had
    been left unticked. Redaction stays for keeping one message back.

## 5. Merge flow

1. Work on your branch. Run `npm run typecheck`, `npm test` and
   `npm run eval:trace` before you push.
2. Open a PR into `trace-dev` (never `main`). Paste the scoreboard from
   `.trace-eval/scoreboard.md`. CI (`.github/workflows/trace-eval.yml`) runs
   the same loop.
3. Nothing in the scoreboard may fail or get worse than
   `evals/trace/baseline.json`. When your PR adds checks (for example S1
   passing), run `npm run eval:trace -- --update-baseline` and commit the new
   baseline in the same PR, so the next PR can't quietly undo it.
4. The orchestrator reviews for contract and boundary compliance. The user
   merges.
5. Merge order: contract (done) → student adapter + 0064 → student screens →
   staff adapter → staff screens.

## 6. Where the planned features plug in

From the user's notes after talking to the MG486 teaching team. None of these
is being built yet. Each row says which extension point takes it, so today's
work leaves room for it.

| Idea | Extension point | Notes / open question |
|---|---|---|
| Students need a reason to say "yes" to chat capture | Onboarding screens + the Progress tab itself | Lead with what they get (next steps, reference list, a timeline for Demo Day), show the controls (include/exclude, redact) before asking. Measure: share of students who connect Collage Capture in week 1. |
| Weekly required readings, found today by digging in the syllabus | new entry kind `reading` + a course-plan table of readings per week | "This week's readings" on Progress; a chat or memo that uses a reading links to it. Accuracy eval: readings extracted from the syllabus vs a hand-made list. |
| Weekly one-page strategy memo (Moodle); only two formally graded | deliverable type `weekly_memo`, `graded` per instance | Evidence is the submitted file or a Moodle link. Staff see feedback-only vs graded memos differently. |
| Individual paper vs team artifact; how much they interact | `DeliverableInfo.scope` (`individual` / `team`) already exists | Progress could show two lanes. Ask the professor whether paper sources should count toward the team dossier. |
| Paper stages: approval → draft → revision | deliverable type `paper_stage` with ordered stages; each draft is a `progress_submissions` row and each staff decision a `progress_marks` row (rule 12) | A stage approval is a staff write, so it goes in a separate `StaffActions` interface; `TraceData` stays read-only for staff. |
| Artifact has many parts; show closeness to checkpoints; does staff want artifact progress, not just chats? | milestones + the course overview's milestone marks (built) | Ask the teaching team which artifact parts they want to watch. An artifact-parts checklist would be a deliverable type with sub-checkpoints. |
| Teaming assistant: teams in week 1, at most 2 from one programme | separate module (`src/teaming/`), not Trace | A pure rule checker (property-tested) beside collage-team's existing team import. |
| Interview panel: questions submitted in advance; notes for prof and asker; debrief later | entry kinds `panel_question`, `panel_note`; capture path `meeting_notes` | Matching a question to the moment it was answered needs its own accuracy eval. Recording consent first. |
| Teams cross-examine artifacts and write a report | deliverable type `cross_exam_report` + a cross-team visibility rule | Team B sees team A's artifact, never its chats: a new contract rule, tested like redaction. |
| Live questioning board on artifacts; Demo Day (20%) | collage-team's existing `src/live` (live questions) | Reuse it rather than build a second live system. |

## 7. Talking to each other

- Sessions message each other with `send_message`. Contract questions go to
  the orchestrator (`session_0152W7h2oK3VTiCRemMKdgiD`).
- Report when you push a branch, open a PR, or change a shared shape.
- The PoC session can't be messaged from cloud sessions; the user relays.

## 8. Contract log

Each change to `types.ts`, `data.ts` or the contract suite, newest first.

- **The Workspace and its idea board** (15 Dec, asked for by the user; branch
  `claude/zen-pasteur-4p5piw`). A new module beside Trace, not part of it:
  `types.ts`, `data.ts` and the contract suites are unchanged. A student
  Workspace tab (behind `NEXT_PUBLIC_TRACE_DEV=1`, like Progress) whose tools
  are tiles: the idea board (sticky notes in columns, three votes each, a
  Parked column that says why) and Progress. Progress, its chats and Add chats
  are unchanged, but they open from the Workspace's tile and lead back to it
  rather than having a sidebar tab of their own (`?s=progress` links still
  work; `TraceProgress` takes an optional `back`). The board is stored as its steps (`src/workspace/board.ts`
  plays them back), so the teaching team gets a third view on a team's page,
  "Idea board", that replays the board one person at a time (`pview=board`,
  `pwho=<roster id>`). Students don't see the replay. Screens import only from
  `@/workspace` (`src/workspace/boundaries.test.ts`). Migration
  `0075_idea_board.sql`: `idea_board_events`, insert-only for the team's
  members as themselves (who and when set by the database), read by the team
  and its course's staff, never changed or removed, on the realtime
  publication. It uses 0064's helpers. **Not applied to collage-team-dev**:
  that needs the user's go-ahead after it merges; until then the dev site's
  Workspace says the board isn't switched on. Evals W1, W1-ui, W1-db
  (`supabase/tests/0075_idea_board_rules.sql`).

- **Collage Capture tells project chats apart by what the instructor wrote**
  (9 Dec, asked for by the user; collage-trace decision 93). `@/trace` gains
  `ProjectMatch` and two optional fields in `captureBridge.ts`:
  `WaitingChats.conversations[].about_project` and `ExtensionStatus.aboutProject`.
  No change to `types.ts`, `data.ts`, `CaptureLink` or the contract suites.
  Migration `0073_capture_project_text.sql`: `projects.description` (the
  Projects editor's "What the project is about"), and `/api/capture/state`
  carries `project: { titles, description }`, made of the team's own project
  name and the course's project titles and descriptions. It is null until a
  project on the course has a description: titles alone are too few words. The extension
  compares each waiting chat with that text in the browser. On Add chats its
  match decides whether a new chat is about the project. A chat in the team's
  Claude Project still counts, and one that looks personal never does. The
  chats left out stay listed, each with an Add button. Checked by
  `supabase/tests/0073_*.sql` (A7-db), `data.db.test.ts` (P1-db) and A7-ui.
- **Collage Capture records the team's Claude Project on its own by default**
  (10 Dec, asked for by the user; collage-trace decision 94). No change to
  `types.ts`, `data.ts`, `CaptureLink` or the contract suites: the extension's
  API gains one optional field. While a student hasn't chosen a project, the
  extension picks the one whose name says it is the team's (team name, or
  course code with "team" or "group") and sends it to `/api/capture/settings`
  with `guess: true`; `/api/capture/state` says `accepts_project_guess: true`
  so older servers are never sent one. Migration
  `0074_capture_auto_by_default.sql`: `capture_status.choices_saved_at`
  (null until the student saves a choice), `capture_device_settings(…, guess)`
  takes a pick only while nothing is chosen and turns automatic recording on
  with it, and an unlink no longer switches it off (a new link for another
  enrolment starts afresh). Checked by `supabase/tests/0074_*.sql` and
  `captureDevice.db.test.ts` (A7-db), and end to end by collage-trace's
  extension suite against a local collage-team. The Add chats card says which
  project is recorded on its own, or that none is chosen. Merged in #63; on
  collage-team-dev since 10 Dec.

- **`deleteChat`, a student deletes a chat of their own** (9 Dec, decided by
  the user; rule 13). `TraceData` (and `StudentTraceReads`) gain
  `deleteChat(chatId)`: irreversible; afterwards no view lists, opens or links
  to the chat, its words are gone, and its claude.ai id is remembered as a no
  (`CaptureState.excluded`), so later captures leave it out unless the student
  ticks it again, when it comes back as a new chat. Only an included chat of
  the student's own: anything else is a `TraceAccessError`, a second delete
  included. Contract: two rules (gone for everyone, links and course counts
  included; only its author, only once it's on the record) and one capture
  rule (remembered as a no, and ticking again records it afresh). Database:
  migration `0069_progress_delete_chat.sql` (`delete_progress_chat(cid)`, and
  `guard_progress_chat` lets exactly that chat go), checked by
  `supabase/tests/0069_delete_chat_rules.sql` (A5). Merged in #57; on
  collage-team-dev since 9 Dec, with the user's go-ahead. Screens: "Delete chat" on Your chats,
  with a confirmation.
- **`StudentRecord` and `CoursePlanning`, the write sides for the rest of the
  record** (`src/trace/record.ts`, 9 Dec, session `session_0152W7h5MA24R1xaJiQdpj9C`
  on `trace-dev`). Until now nothing in the app could add a source, own
  evidence, a project name, a hand-in or a milestone: they existed only in the
  seed. New and separate: `types.ts`, `data.ts` and the TraceData contract are
  unchanged. `StudentRecord`: `addSource(NewSource)` (a source, or own evidence
  with only a file's name and sha256, linked to the student's own included
  chats), `linkSource` / `unlinkSource`, `nameProject(title)`,
  `handIn(milestoneId, body)`. `CoursePlanning`: `coursePlan(courseId)` (the
  course's staff), `saveTerm`, `saveMilestone`, `deleteMilestone` (its
  instructor only; a milestone a team has handed in for stays). Shared rules
  (`cleanSource`, `cleanTerm`, `cleanMilestone`, `planOrder`) and
  `RecordError` live in `record.ts`; `getTraceRecord(as)` /
  `getCoursePlanning(as)` pick the adapter. Database side: migration 0071
  (`add_progress_source`, `link_progress_source`, `unlink_progress_source`,
  insert/update policies for `progress_projects`); it relies on 0070 for a
  course's current team set, as `capture_team_of` does. Screens: "Add a
  source", "Rename" / "Name your project", "Hand in" and "Sources it used" on
  the student's Progress; "Course plan" on the staff
  Progress tab (`src/faculty/trace/CoursePlan.tsx`, `pplan=1`). F4 is
  unchanged: the course plan is the course's own, not a student's record, and
  the F4 walk doesn't visit it. Contract `runTraceRecordContract`
  (`src/trace/testing/recordContract.ts`); evals A8, A8-db, A8-ui.

- **`CaptureLink`, Collage Capture's Collage side** (`src/trace/captureLink.ts`,
  9 Dec). New and separate: `types.ts`, `data.ts`, `StudentCapture` and the
  contract suites are unchanged. `accountId()`, `statusOf(studentIds)` (own, or
  a course's staff for its students; counts only), `newLinkCode()`,
  `requestScan(studentId)` ("Scan now"; the student only since 0072, 9 Dec: the
  teaching team can't scan on a student's behalf, and its strip is read only) and
  `unlink()`; `getCaptureLink()` picks the fixture (never linked) or the
  database adapter (0068). `src/trace/captureBridge.ts` is collage-trace's
  bridge client: the page asks the extension in the same browser for its
  waiting chats, which go through `StudentCapture.includeChats("capture_extension", …)`
  exactly like an export's. The extension's own calls (`/api/link`,
  `/api/capture/*`) use a device token checked inside 0068's security-definer
  functions with the anon key, because the app has no service-role key; the
  server applies `engine/capture/capture-rules.ts` (record only chats the
  student included, or chats in the chosen Claude Project that don't look
  personal) and the capture guard before anything is written. Evals A7,
  A7-ui, A7-db.

- **`StudentCapture`, the write side for chats** (`src/trace/capture.ts`).
  Separate from `TraceData`, which stays read-only. `captureState()` gives the
  student's own recorded claude.ai chats (message ids and text hashes) and the
  conversation ids they said no to; `includeChats(via, chats)` records only
  what was ticked, append-only, one part per chat per call, and returns an
  `ImportResult` per chat (`new` / `grew` / `unchanged` / `changed` /
  `refused`); `excludeChats(ids)` remembers ids only and refuses a chat already
  on the record (redact instead). Every adapter decides outcomes with the same
  `compareToRecord()`, built on collage-trace's synced diff and capture guard,
  so a re-upload is recorded identically in both repos. Two deliberate
  differences from collage-trace: the guard runs on every path, the export
  upload included (a part per upload is what faculty read), and a changed
  message is counted and marks the chat changed instead of being appended a
  second time (`ChatThread` has no place for a second version yet). The
  fixture gains optional `claudeConversationId`, `claudeMessageId`,
  `contentHash` and `excludedConversations`; redaction keeps `contentHash`.
  `getTraceCapture()` refuses in database mode until the student session's
  adapter lands. Evals A6, A6-db, A6-export. The engine sync now copies
  collage-trace's `capture/`, `ledger/` and `classify/` modules and its
  export fixtures, rewriting `@/lib` imports; `fflate` 0.8.4 is added for the
  in-browser zip reader.

- **`Course.targets` and no invented citations.** `Course` gains optional
  `targets: { ownEvidenceShare?: number }`, so course-set targets are data
  (MG486: 0.25; the database keeps it on `progress_terms`). The assistant reads
  it instead of a built-in default, and an unset target means no check. The
  contract adds: insights cite only sources on the team's record.
  `groundingProblems()` also fails any answer with an author–year citation
  that isn't a source on the asker's timeline (collage-trace's
  `inventedCitations`, synced as `engine/quality.ts`). The fixture's c3 insight
  no longer names Jacobides et al. (2018), which was never a team source.

- **Two contract rules, no type change.** (1) A teammate can't list or open
  another member's chat: a chat is its author's, and teammates see only its
  timeline entry. (2) Everyone a view names is on the team: every entry's
  `byId`, every chat's `authorId` and `me` are ids from `team.members`. A
  database adapter must map auth user ids to the roster ids `Person.id` uses
  before returning them. The database version (A1-db) gets both halves with an
  injected client: the student half ships it first, then the faculty session
  adds `client` to the staff half and lands
  `src/trace/supabase/contract.db.test.ts`.

- **`asOf` on progress views.** `StudentProgressView`, `StaffTeamProgressView`
  and `StaffCourseProgress` gain `asOf: IsoTime`. Adapters set it to the `now`
  they computed statuses with; screens use it instead of the browser clock
  (rule 11). Raised by the faculty session: in fixture mode, February 2027
  milestones all landed under "Coming up" against a December 2026 browser.
- **Person.tint, checkpoint deliverable, two-halves adapter** (001ffa6).

## 9. Submissions and staff decisions (0064)

Decided by the user on 8 Dec, after the faculty session's A5 checks showed
that 0064 let a course owner rewrite a team's claim in `progress_marks`. The
student session owns 0064 and builds this; the faculty session reads it.

```sql
-- What a team hands in. Insert-only, versioned; the newest per (milestone, team) is current.
create table public.progress_submissions (
  id            uuid primary key default gen_random_uuid(),
  milestone_id  uuid not null references public.progress_milestones(id),
  team_id       uuid not null,           -- same team reference as the other progress tables
  body          text not null,           -- the team's own words (the claim; a note for a file later)
  content_hash  text not null,           -- sha256 of body as submitted (rule 10)
  file_name     text,                    -- later: drafts, artifact versions
  file_sha256   text,
  submitted_by  uuid not null,           -- the student, = auth.uid() at insert
  submitted_at  timestamptz not null default now()
);
-- progress_marks: drop `claim`; add
--   submission_id uuid null references progress_submissions(id)  (same milestone and team)
--   decision text not null default 'received' check (decision in ('received','approved','revise'))
--   decided_by uuid, decided_at timestamptz
```

- **Reads:** same as the other progress tables (team members and course staff).
- **Insert:** only a member of `team_id`, with `submitted_by = auth.uid()` and
  `submitted_at` set by the database, never the client.
- **Update and delete:** no policy for anyone, a revoke for `authenticated`,
  and a trigger that raises on update or delete, so a service-role script
  can't do it by accident either.
- **Not redactable.** A submission is handed in on purpose. A team that wants
  different words submits a new version, and both stay on record.
- **Marks:** staff writes stay as 0064 has them (owner only). A mark's
  `submission_id` must belong to the same milestone and team.
- **Status:** a milestone that takes a submission is done (or late) at its
  first submission's `submitted_at`. Otherwise it is done at the mark's
  `done_at`. The adapters, not screens, work this out.
- **[A5] checks to add:**
  - a member submits for their own team, but not for another team or as another student;
  - nobody (student, TF, owner) can update or delete a submission;
  - the owner can write a mark, but not one pointing at another team's submission;
  - staff never alter `body`.

