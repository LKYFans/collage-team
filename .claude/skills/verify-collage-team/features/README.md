# Collage-Team verification map

This directory is the maintained source for verifying what Collage-Team users can do. Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- `ck up` has run and `ck doctor` passes: the app is on `http://localhost:5181/ck`, started by `ck`, against the local Supabase at `http://127.0.0.1:54321`.
- Never drive `http://localhost:5180` (`npm run dev`): it points at the live project.
- There is no seed data. Each recipe creates its own accounts with `email(role)` from `scripts/lib.mjs`, password `PASSWORD`.
- An instructor is an account made with `side: "teach"` that then pressed `Set up my course` and named a course on the Courses page — `setUpCourse(page, { name, code, term })` in `scripts/lib.mjs` does both and opens it. A new account owns no course until it does (see [courses](./courses.md)).
- A student is an account made with `side: "join"` and a code from that course's student code card (see [join-with-code](./join-with-code.md)).

## Driving conventions

- One browser context per person (`open(browser, who)`); never sign two people into one context.
- Prefer roles and accessible names. Use `{ exact: true }` where the index or the feature file says so.
- Treat every quoted name as literal, including curly apostrophes (`I’m teaching a course`).
- Wait for an element, never a fixed sleep, except where a feature's Gotchas says otherwise.
- Run journeys with `ck drive <journey>`, ad-hoc scripts with `ck run <file>`.

## Proof and skip reporting

- Proof is `proof(page, name)` before and after the step that matters: a screenshot and an ARIA snapshot with the URL.
- A write is proven by a second read: after a reload, from the other person's browser, or a row read back with `psql "$CK_DB_URL"`.
- Record the feature ID and the entry point next to each artifact (the proof name or `step()` line).
- Report an entry point you could not reach with the command tried and the unmet precondition. Do not report a skipped entry point as verified through a different one.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behaviour, then exactly four H2 sections in this order:

1. `Sub-features`: short IDs, one line each.
2. `How to get to it (user POV)`: every user entry point.
3. `Driving it with ck`: starts with `Preconditions:`, then labelled bullets pairing each user action with exact code and the observable result.
4. `Gotchas`: traps that waste or invalidate a run.

Keep implementation details out unless they change what a driver must do.

## Features

- [Accounts](./accounts.md): sign up on either side, sign in, wrong password, sign out, the "which side" fork.
- [Courses](./courses.md): the faculty Courses page — name a course, enter it, leave by All courses — and a student's list of their classes. Journey: `ck drive courses`.
- [Join a course with a code](./join-with-code.md): instructor creates the student code, student signs up with it, both sides and the database agree. Journey: `ck drive join-with-code`.
- [Activities](./activities.md): instructor adds a week and a hand-in activity, makes it visible, and a student sees it under Assignments.
- [Roster and teams](./roster-and-teams.md): instructor pastes a class list with team numbers, previews, confirms, and can undo; forms teams for the class, or one set for any mix of activities and projects ticked together, each of which locks once a mark or a grade is recorded on it; or opens empty teams for students to choose. Journeys: `ck drive one-activity-teams`, `ck drive project-teams`, `ck drive student-picked-teams`.
- [Project workspaces and the ledger](./project-workspaces.md): a student accepts the recording notice, works on a canvas with docs, notes, links, Claude chats and shared browser tabs, and a teammate watches, or a classmate it is shared with, who can copy blocks from it; the instructor reads what each student and team did, replays a session, and still can once the student or the project is removed. Journeys: `ck drive project-workspace`, `ck drive workspace-sharing`, `ck drive session-replay`, `ck drive kept-ledger`, `ck drive shared-tab` under `xvfb-run` (start the app as its page says, or the chat part fails).
- [Team evaluation](./team-evaluation.md): an instructor makes one with the defaults, students rate their team on a grid, submit once, and see their own results when they are released. Journey: `ck drive team-evaluation`.

Not mapped yet (add a file when you first verify one): Check-in sheet, Review, TFs and the TF code, Projects (grading a fair), Live questions (team mode), Team files, grading and release, the Assistant.
