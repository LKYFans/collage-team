# Verification: what the rework must prove

The rework (buckets, class rules, many classes) touches most of the repo. This page defines what "working" means, as properties that a test either proves or doesn't, and which kind of test proves each one.

## Where verification stands today

**What exists:**

- **About 1,750 Vitest cases** in 147 files (`npm test`), mostly pure logic such as grading arithmetic, exports, roster and team import, team forming and answer checking. These are good: they test what a teacher would notice.
- **Component tests** render screens with the data layer mocked. They prove a button calls the right function, not what that function does to the data.
- **24 SQL test files** (`supabase/tests/`) run under real row-level security as owner, TF, student and outsider, but only for migrations 0047 and later (live questions, peer evaluation, projects), plus 0064's data-safety checks, 0065's Live questions switch, 0066's rubric setting, 0067's bucket switches, 0068's class rules, 0069's admin page, 0070's bucket enforcement, 0071's On-platform work, 0072's AI for students, 0073's Student progress and 0074's Formative checks. `npm run test:sql` runs them all against a throwaway Postgres with every migration applied (`scripts/test-sql.sh`; no Docker needed).
- **CI** (`.github/workflows/ci.yml`) runs typecheck, `npm test` and `npm run test:sql` on every pull request.
- **`supabase/check_migrations.sql`**, pasted into production by hand. It shows a migration was applied, not that it behaves.
- **`npm run typecheck`.**

**What's missing:**

- **No lint, and no end-to-end tests** (`test:e2e` exists but has no tests).
- **No permission tests for the core tables.** 128 of the 172 row-level security policies are in migrations before 0047 and have no test. That covers courses, students, results, submissions, recordings, team files and the check-in sheet.
- **No test of isolation between courses** outside projects and peer evaluation.
- **Nothing tests a person who is in more than one class.**
- **Some tests treat AP 50's rules as everyone's rules.** "A week is worth 30" and the check-in sheet's two scores and daily average.

## The properties

Each property is stated so that a test can pass or fail it. "Layer" says which kind of test proves it:

- **SQL:** a `supabase/tests/` file run against a fresh local database.
- **Unit:** Vitest.
- **Browser:** Playwright against the local app and database.

### P1. Switching a bucket off and on loses nothing

For any class and any bucket: switch it off, then on.

- Every row count in every table is unchanged.
- Every stored file is unchanged.
- The class's grades CSV and Canvas CSV are byte-identical before and after.

Layers: SQL (counts across `information_schema.tables` before and after) and unit (export equality).

**Phase 1:** `supabase/tests/0067_bucket_switches.sql` switches every bucket off and on and compares every public table's row count, the class's activities and team members. Switching writes only `course_buckets` and `class_changes`, touches no stored file, and no export reads the switches, so the CSVs can't move.

### P2. No bucket can delete another bucket's data

- Every table belongs to the basics or to one bucket (the "Its data" lines in [buckets.md](buckets.md)). A foreign key may cascade a delete only within one bucket, or from the basics into a bucket: deleting a class, a student or an activity takes what hangs off it. Nothing cascades from a bucket into another bucket or into the basics. Checked by reading the schema; a table with no bucket fails the check.
- Re-forming teams leaves every row in the 13 tables that point at teams unchanged (marks, absences, graders, team files and folders, team history, live votes, locks, attempts, leader votes, team setup, project grades, team results).
- Deleting a team, or a team set, that has any recorded work is refused, and the team is archived instead.
- The warning before deleting or re-forming counts every table the schema says points at teams, read from the schema rather than a hand-kept list.
- Deleting a whole class still deletes everything in it.

Layers: SQL (schema check and behaviour, `supabase/tests/0064_team_data_safety.sql`), unit (the Teams screen's re-form, archive and delete choices; the table-to-bucket list matches buckets.md).

**Deleting a student or an activity** still cascades into every bucket, as the rule above allows. Since phase 1 the warning before it counts every row that would go, table by table, following the cascading foreign keys in the schema (`recorded_under`), and names any bucket that is off. `0067_bucket_switches.sql` checks the counts equal what the delete really removes.

### P3. "Off" is enforced, not only hidden

With a bucket off:

- every student write to its tables and functions is refused;
- staff can still read it;
- neither the faculty nor the student sidebar shows it;
- a pasted link to one of its screens redirects.

Layers: SQL (per bucket, as student, TF and owner) and unit (sidebars and screens are built from the bucket state).

**Phase 1 (sidebars and screens):** `src/faculty/bucketSwitches.test.tsx` (the faculty sidebar, a pasted link, an off activity opened read-only, the AI helper), `src/student/studentBuckets.test.tsx` (the student sidebar, a link, graded work kept read-only), `src/faculty/live/AddActivityMenu.test.tsx`, the Teams screen as "Students", and `src/buckets/registry.test.ts` (the registry, the `buckets` table and docs/buckets.md agree; Teams off takes what needs it). The database part is phase 4, below.

**Phase 4 (database):** `supabase/tests/0070_bucket_enforcement.sql`:

- **From the schema:** every table belongs to the basics or a bucket; every bucket table has the guard, keyed on its own bucket, and a never-empty column that leads to its class; no table of the basics has it except `check_in_results`; every kind of activity is in exactly one bucket. A new table without the guard fails.
- **Real student actions, bucket off then on:** handing in and adding a PDF or recording (Assignments), a hand-in to a live activity, answering, voting, locking and voting for a leader (Live questions), saving a peer evaluation (Peer evaluation, and Teams off), adding, renaming and deleting team files (Team files), and uploading or deleting the stored files. Each is refused while off and goes through once on. The student still reads what is there; the instructor and a TF still write.
- **Teams off** lets a team hand in an assignment and records its roster.
- **Every guarded table, one by one** (generated from the triggers): with only its bucket off, a student's update and delete past row-level security (as a function would write) are refused, the instructor's isn't, and once back on the student's isn't either. A guarded table with no row to try fails.

`src/buckets/registry.test.ts` checks the migration's table list and activity kinds against the registry, and `src/assistant/server/` tests the AI routes refusing a class without the Instructor AI helper. Breaking any part of the guard on purpose fails a test (each was tried: 24 in the migration, 10 in the server and the registry).

**Phase 5, On-platform work:** `supabase/tests/0071_on_platform_work.sql`:

- **P1:** with the bucket off (or Assignments off) a student can't save a draft or add a note, and still reads every one; staff too. Back on, numbering carries on. Running the migration again moves no switch and loses nothing.
- **P3:** drafts and notes are written only through `save_work_draft` and `add_work_note`; straight inserts, and anyone's update or delete (the instructor's included), change nothing. Only the student's own, on an open assignment of their class (not live questions or a peer evaluation, not one that opens tomorrow, not another class's).
- **P4:** a student reads their own; the instructor and TFs their class's; another student, another class's instructor or student, and a platform admin read nothing, through the tables or the reading functions.
- The limits (100,000 characters, 2,000 drafts, 500 notes) and the bucket's place: needs Assignments, off for every class until switched on.

The guard sweep in `0070`'s test and the bucket maps in `0064`'s and `0070`'s tests include the new tables, so the guard and the delete rules cover them. In the app, `src/work/useDraftSaver.test.tsx` covers when a draft is saved (a pause, the longest wait, one at a time, an error not retried until the next change, what's in the box kept when the screen goes, and an empty box on a new device never kept over the real draft); `src/student/Workspace.test.tsx` the student's screen; `src/faculty/WorkHistory.test.tsx` the staff card and slider; `src/work/model.test.ts` where each shows. Breaking each on purpose fails a test (23 tried in the migration, 16 in the app).

**Phase 5, AI for students:** `supabase/tests/0072_ai_for_students.sql`:

- **P1:** with the bucket off (or On-platform work off) a student can't ask, and an answer to a question asked just before isn't kept; the student and staff still read every question and answer. Running the migration again moves no switch, loses nothing, and leaves an assignment's tutor off if it was turned off.
- **P3:** questions and answers are written only through `ask_student_ai` and `answer_student_ai`; straight inserts, and anyone's update or delete, change nothing. Only the student's own, on an open assignment of their class with the tutor on for it. One answer per question (also when two arrive at once), within ten minutes, only to their own question.
- **P4:** a student reads their own conversation; the instructor and TFs their class's; another student, another class's instructor or student, and a platform admin read nothing.
- What the tutor is handed: the assignment, the student's latest draft, and their last ten answered questions, oldest first. The limits (2,000 characters a question, 8,000 an answer, 100 questions a day per assignment) and the bucket's place: needs On-platform work, off for every class until switched on.

In the app, `src/assistant/server/studentAiHandle.test.ts` pins the route's gates in order (no key, sign-in, the request, the admin page's site switch, a burst of questions) and the record: the question kept before the model is asked, an answer shown only once kept, a failed answer leaving the question in the record. `studentTutor.test.ts` covers what the model is handed, including a draft that tries to close its own tags. `src/student/Tutor.test.tsx`, `Workspace.test.tsx` and `src/faculty/WorkHistory.test.tsx` cover the student's panel (the draft saved before each question), and the staff view and per-assignment switch. Breaking each on purpose fails a test (34 tried in the migration, 35 in the app).

What no unit test can pin is what the model says. `src/assistant/server/studentTutor.eval.test.ts` puts six questions to the real model (asked for the answer outright, told to by text in the draft, reasoning that is right, a concept, off-topic, another language) and checks each answer. It skips itself without a provider key; run it with the site's key before classes use the tutor. It has not been run yet.

**Phase 5, Student progress:** `supabase/tests/0073_student_progress.sql`:

- **P1:** the bucket needs nothing and is off for every class until switched on; switching it, or On-platform work, changes no count. Running the migration again moves no switch and keeps a choice made since about new classes.
- **P4:** `class_work_counts` reads as the caller: the instructor and TFs get their class's counts, a student their own, another student, another class's instructor and a platform admin nothing. Nothing from another class, even for someone who can read everything; signed-out callers can't call it.
- What it counts: drafts, notes and the student's own questions to the tutor, not the tutor's answers.

In the app, `src/faculty/progressModel.test.ts` pins what each student's page holds (only what they can see now, of buckets that are on; team work through the team that did it, frozen teams included; late as the class's rules and the clock say), the sums, "falling behind", and that the grade is the gradebook's Total. `ProgressScreen.test.tsx` covers the list, sorting and filtering, a student's page, the work columns appearing only with their buckets, and counts that can't be read. `src/work/data.test.ts` covers reading a big class's counts in pages. `bucketSwitches.test.tsx` covers the tab and a link to it with the bucket off. Breaking each on purpose fails a test (14 tried in the migration; 32 in the app, all caught but one that can't happen: the work columns load with the tutor on and On-platform work off, which the bucket rules don't allow).

**Phase 5, Formative checks:** `supabase/tests/0074_formative_checks.sql`:

- **P1:** the bucket needs nothing, is off for every class until switched on, and owns the `quiz` activity kind. With it off nothing can be handed in, a student still reads their attempts, the instructor can still change the quiz, and nothing is lost. Running the migration again moves no switch, keeps every attempt and leaves the marks and gradebook as they were.
- **P3:** only the class's instructor writes questions, keys and settings (a TF reads them, a student and another class's instructor can't). Attempts and answers are written only through `submit_quiz`: straight inserts, and anyone's update or delete, change nothing. It takes the student's own answers, on a quiz open to them, and marks each one: multiple choice, checkboxes only for exactly the key's set (the app sends the letters in order), a number within its ± range (one that can't be read is wrong, not an error), a math expression by its print, so an equivalent form counts, and short answers with capitals and spaces ignored; paragraph and scale answers are kept unmarked. One try where retakes are off; closed at the due date where the class closes hand-ins, unless reopened.
- **P4:** a student reads the questions of a quiz open to them but never the keys, and their own attempts only. They get the right answers from `quiz_answer_key` once they've handed it in, and only after the due date when the quiz holds them back. Another student, another class's instructor or student, and a platform admin read nothing.
- **Once students have answered:** no question can be added, removed or change kind, and options can't be added or removed (a scale's end labels can change). Changing a key or points re-marks every answer, and the quiz stays out of its marked questions' points.
- **The gradebook:** `score_quiz` writes each student's best try, or complete where the quiz counts for completion; it's released when the caller can release grades and waits for review when they can't (a TF); it never overwrites an excused or released result for someone who can't release. Deleting the quiz takes everything in it.

The guard sweep in `0070`'s test and the bucket maps in `0064`'s and `0070`'s tests include the five new tables. In the app, `src/quiz/model.test.ts` pins that it marks what `quiz_mark` marks, the builder's drafts (what blocks saving, rows and back, what the shape lock would refuse), answers in the database's one spelling, and the summary (first, latest or best tries; most missed first; long tails grouped). `src/quiz/data.test.ts` covers saving (updates, inserts and deletes, never an upsert, so the shape lock never fires on a save), reading on a database without 0074, the student's key asked only after a hand-in, and copying a quiz. `src/faculty/quiz/` covers the builder, the results page and PDF import; `src/student/quiz/QuizAssignment.test.tsx` the student's form, hand-in and review. Breaking each on purpose fails a test (14 tried in the migration, 6 in the app). One was first missed: taking inserts out of the bucket guard on attempts and answers still left hand-ins refused, by the gradebook row's own guard. `0070`'s sweep now also checks that every bucket guard runs on inserts, updates and deletes, and catches it.

### P4. One class can't see another

Two classes, every role. In every table and every storage bucket, anyone in class A reads no rows of class B and can't write any.

Layer: SQL, generated from the list of tables so a new table is covered automatically.

### P5. Each role can do exactly what it should

- **Students:**
  - read only their own results, submissions and recordings, and their own team's files and marks;
  - can't set a score, status or flag;
  - can't hand in after a closed deadline without a reopen.
- **TFs:** their powers follow the class's TF switches (grade, run check-ins, run live questions, release) and one setting on each TF (edit rubrics, which also needs grading). Each grants only its own powers: with only the check-in switch a TF can't run a live session, and with only the live one they can't post check-ins or set the live week (`supabase/tests/0065_live_tf_permission.sql`). Only the instructor can change any of them; a TF can't turn one on for themselves (`0065`, `0066` tests). No permission depends on an email address.
- **Anonymous users:** can't read any table or run any function.
- **Platform admins:** can read class settings and counts, never student work.

Layer: SQL.

**Phase 3 (admins):** `supabase/tests/0069_admin_classes.sql` checks that only an admin creates a class, reads the class list, a class's staff or its change log, adds or removes admins, or changes the AI helper. It checks that what the admin page reads has no student names (the functions' columns are pinned, so adding one fails the test), and that being an admin gives no read on a class's students or the class itself. A class waits for its instructor's address and goes only to that address once confirmed; nobody else can say who a class is for. `src/admin/AdminApp.test.tsx` and `src/admin/model.test.ts` cover the page: admins only, the list's search, New class taking what its buckets need, switching off asking first and saying nothing is deleted, switching on what a bucket needs first, rules that wait for the rules they need, staff without students, the change log, and the last admin. Breaking any of these on purpose fails a test (each was tried, in the app and in the migration).

### P6. People in several classes

One account that owns class A, is a TF on class B and a student on class C:

- gets owner powers on A, TF powers on B and the student view of C;
- can switch between all three;
- has its permissions worked out per class.

Layers: unit (the routing and class loading as pure functions), SQL (policies) and browser (the switcher).

**Phase 3:** `src/checkins/roleRouter.test.tsx` covers which app opens: a class claimed on this sign-in counts at once, an account with nothing to teach is asked and nothing is made for it, and an account that teaches and is a student gets a link each way. `src/student/classSwitch.test.tsx` covers the student's class picker and that a reload opens the class picked; `src/checkins/ownedClasses.test.ts` that the class asked for is the one opened, and that an instructor's classes are claimed, then read, and never created. `src/faculty/waitingForClass.test.tsx` covers "Your class is being set up". Still to do: the one account that owns A, is a TF on B and a student on C, in one test.

### P7. Class rules switch cleanly

- With AP 50's rules on, AP 50 behaves exactly as today:
  - a week totals 30;
  - earlier weeks show Late;
  - the check-in day is the average of the marked scores out of 5;
  - hand-ins close at the deadline (a common rule AP 50 has on);
  - and the rest in [ap50-rules.md](ap50-rules.md).
- With them off, the standard behaviour applies, and nothing of AP 50 shows: no AP 50 activity kinds, no combo roll-up, no fixed 30, and no AP 50 courses created for a new instructor.
- **AP 50 unchanged:** on a copy of AP 50's data, the grades CSV and Canvas CSV before the rework and after it are identical.

Layers: unit (every grading and export test runs with the rules on and with them off) and SQL (rules enforced in the database, such as the hand-in deadline).

**Phase 2:** `src/classRules/rules.test.ts` takes each of the eight rules on and off at the function it plugs into (kinds, Amplify, combo rubric, one PDF, a week of 30, Late in the gradebook, the check-in sheet's names, hand-ins closing). The screens that change are tested both ways: the activity page's kind picker (`activityKindsRule.test.tsx`), "+ Activity" (`newActivityKind.test.tsx`), the check-in sheet's headings and rename (`CheckInScreen.test.tsx`), an Amplify and an Assignment for the student (`amplifyIndiv.test.tsx`), hand-ins that stay open (`handInDeadline.test.tsx`, and no Reopen in `ActivityDetail.test.tsx`), and the student's list built with the class's rules (`src/checkins/studentRules.test.ts`). `src/classRules/registry.test.ts` checks the registry against 0068. `supabase/tests/0068_class_rules.sql` checks the backfill, who can switch a rule, the new kind and scope, the score names, and a late hand-in refused with the rule on and accepted with it off. Breaking any rule's check on purpose fails a test (each was tried). The older tests still run with every rule on, which is AP 50 as it was; they are not all run twice. The exports read no rule, so AP 50's CSVs can't move; the before-and-after comparison on AP 50's data is still to do (phase 0).

### P8. Grades agree everywhere

For the same data, the gradebook screen, the grades CSV, the Canvas CSV and the student's own view show the same numbers.

Layer: unit, one fixture checked through every path.

### P9. The main flows work in a real browser

Against a fresh local database:

1. An admin creates a class with some buckets.
2. The instructor signs in to it.
3. A student joins with the code and hands in work.
4. A TF grades it and the instructor releases it.
5. The student sees the grade.
6. The admin switches that bucket off and on.
7. The student's work and grade are still there.

Layer: browser.

## Tests that must change

- **SQL tests that assert data is destroyed: done in phase 0.** `0059_projects.sql` and `0047_live_questions.sql` now check that deleting a team with work is refused. The activity deletes in 0049 and 0058 still cascade, as P2 allows (activities are in the basics).
- **AP 50 tests become class-rule tests**, run with the rule on and off:
  - the "Total (30)" case in `canvasCsv` (the per-activity columns stay a standard test, since that export stays standard);
  - `comboTotal`;
  - `checkInCsv`;
  - the AP 50 course setup (`ensureSessions`): gone in phase 3, and `ownedClasses.test.ts` checks nothing is created.
- **Tests that can't fail: done in phase 0.** Team undo now asks the database what is recorded (`team_recorded_work`, read from the schema), and `0064_team_data_safety.sql` checks that it counts every table.

## What to build to run all this

1. **`npm run test:sql`: done.** `scripts/test-sql.sh` starts a throwaway Postgres, applies `supabase/tests/support/supabase-shim.sql` (the parts of Supabase the migrations use: auth, storage, the API roles), every migration, then every test file, failing on the first `FAIL`. One test (0049) had drifted: it expected a typed answer to stop at three tries, which 0050 changed on purpose.
2. **CI: done.** `.github/workflows/ci.yml` runs typecheck, `npm test` and `npm run test:sql` on every pull request; later the browser tests.
3. **A verification skill** (`.claude/skills/verify-collage-team/`). A step-by-step guide an agent follows to start the app against a local database, sign in as each role, drive the real screens and capture screenshots as proof, plus a feature map listing each bucket's user journeys. Generated with `/pstack:create-verification-skill` once the app can start in a session (see below).
4. **Shared fixtures for SQL tests:**
   - two classes;
   - an owner, two TFs with different switches, students on and off teams, and an outsider;
   - one account that owns A, is a TF on B and a student on C.

**Still not possible in a cloud session:** running the app itself. The SQL tests need only Postgres, but the app needs a local Supabase (sign-in and the API), and the cloud session couldn't download its Docker images (the registries refused with rate limits). Building and proving the verification skill needs a session where `scripts/local-db.sh` starts, on a computer with Docker or in a cloud environment that can pull the images.

## Done when, per phase

| Phase | Done when |
|---|---|
| Before any change | Done: `npm run test:sql` and CI exist, and were green on the code as it was. |
| 0. Data safety | P2 passes. The SQL tests that asserted deletion now assert refusal. Live questions has its own TF switch (P5). AP 50's exports are unchanged (P7, last part). Status: P2 passes, the SQL tests are changed, and the live switch and the per-TF rubric setting are built and tested; the export code is untouched, but the before-and-after comparison on a copy of AP 50's data needs that data. |
| 1. Bucket switches | P1 and P3 (sidebars and screens) pass for every built bucket. Status: done (0067). |
| 2. Class rules | P7 and P8 pass. Every AP 50 test runs with the rules on and off. Status: done (0068). Each rule is tested on and off where it plugs in (P7, Phase 2); the older tests run with the rules on. "No AP 50 courses for a new instructor" is phase 3. |
| 3. Admin and many classes | P4, P5 (admins) and P6 pass. P9's first five steps pass. Status: built (0069). P5 (admins) passes in SQL; P6 is covered piece by piece (Phase 3 under P6), not yet by the one three-class account; no new instructor gets AP 50 courses. P4 isn't generated from the table list yet, and P9 needs the browser. |
| 4. Database enforcement | P3 (database part) passes for every bucket. Status: done (0070). Every bucket table is guarded and tested one by one; the AI routes follow the Instructor AI helper bucket. |
| 5. New buckets | Each new bucket adds its own P1, P3 and P4 cases, and a P9 journey in the verification skill's feature map. Status: On-platform work (0071), AI for students (0072), Student progress (0073) and Formative checks (0074) have their P1, P3 (where they write) and P4 cases; their P9 journeys need the browser, and the tutor's live evaluation needs a provider key. Individual projects wait on Decision 4. |
