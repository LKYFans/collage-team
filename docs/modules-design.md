# Modules and multi-class setup: design draft

Status: draft for discussion. Nothing here is built yet.

## Summary

Collage-Team today is one course's tool (AP 50) with every feature always on. This design turns each feature into a **module** that a **platform admin** switches on or off **per class**, and turns AP 50's way of teaching into a **template**, one of several starting points.

What an admin does to set up a new class:

1. Open `/admin`, click **New class**.
2. Type the class name, the term and the instructor's email.
3. Pick a template ("Team-based learning", "Studio with AI", "Studio, no AI", …). The modules it switches on are ticked; untick or tick any.
4. Click **Create**. The instructor signs in to a class that is ready, with a join code for students.

Three rules hold throughout:

- **Off never deletes.** Switching a module off changes one row. Its data, files and settings stay where they are, and switching it back on shows everything as it was.
- **No module can delete another module's data.** Today re-forming teams silently deletes project grades, check-in marks, live-question votes and team files. That is fixed first, before any switch exists.
- **AP 50 keeps working unchanged** at every step. Its courses start with every current module on.

## 1. Words used here

| Word | Meaning |
|---|---|
| **Module** | One bucket of functionality: its screens, the activity types it adds, the tables it owns, its settings. |
| **Core** | What every class has and can't switch off: the class itself, the roster and join codes, TFs, weeks, the activity list, the gradebook and export. |
| **On / off** | The switch an admin sets for one module in one class. |
| **Active** | On, and every module it needs is active too. Screens show only active modules. |
| **Template** | A named starting set of modules and settings for a kind of class. It is copied into the class when the class is created; changing a template later doesn't change existing classes. |
| **Platform admin** | A new role. Creates classes for instructors and switches modules. Can't read student work. |

## 2. The modules

Each fellow's bucket maps onto one module. "Exists", "Partial" and "Missing" describe the code today.

| Module | Fellows' bucket | Status | Needs | Adds |
|---|---|---|---|---|
| `assignments` | Post assignments (Kelly) | Exists | core | Hand-in activity kinds, rubrics, grading, TF review, PDF/typed/audio hand-in |
| `teams` | Form teams (Kelly) | Exists | core | Teams screen, team sets, team import, AI team forming, the student team chip |
| `checkin_sheet` | Live discussion grading (Kelly) | Exists, fixed shape | `teams`, `assignments` | Check-in screen; per-team marks during class |
| `live_questions` | Student live practice (Kelly) | Exists | core (team mode needs `teams`) | `live` activity type: answer alone, team vote, results, practice |
| `projects` | Live project grading, project grading (Kelly, Mark, Youngjin) | Exists | `teams` | Projects screens, multi-grader sheets, leaderboard |
| `team_eval` | (not requested; exists) | Exists | `teams` | `teameval` activity type: students rate teammates |
| `team_files` | (not requested; exists) | Exists | `teams` | Student "Team files" drive |
| `progress` | Student progress tracking (Kelly; Youngjin for AI use) | Partial | core | One page per student, built from whichever modules are active |
| `workspace` | On-platform work, with AI (Youngjin) and without (Mark) | Missing | core | A work surface that keeps the student's thinking: notes, a sticky-note board, every revision. Setting: AI off or on. |
| `assistant` | (not requested; exists) | Exists | core | The instructor's AI helper (team forming, question import, team-eval drafting) |

Not a module yet:

- **Formative assessment (Mark).** The code has no such idea, and the request doesn't say what it should do. Likely it becomes an option shared by several modules ("doesn't count toward the grade; feedback only") rather than its own screen. Needs Mark's definition first; see Decisions.

### Why `workspace` is one module with an AI setting

Mark's and Youngjin's requests share the hard part: a place to work on the platform that keeps how the student got there (each draft, each note, each moved sticky note). AI is a panel inside that surface, and recording AI use is more of the same history. So one module, with a class-wide setting `ai: "off" | "on"` that an assignment can override. Youngjin's "progress tracking (mainly AI use)" is then a section of `progress` that appears when `workspace` has AI on.

### Templates for the three fellows

| Template | Modules on | Notable settings |
|---|---|---|
| **Team-based learning** (AP 50, Kelly) | assignments, teams, checkin_sheet, live_questions, projects, team_eval, team_files, progress, assistant | AP 50 activity kinds, combo rubric, "a week is worth 30", hand-in closes at the deadline, Kelly's Canvas columns |
| **Studio with AI** (Youngjin) | assignments, workspace, progress, teams, projects | `workspace.ai = on`, AI-use section in progress |
| **Studio, no AI** (Mark) | assignments, workspace, teams, projects, live_questions | `workspace.ai = off`; live questions as quick checks |

The two studio templates include `teams` only because `projects` needs it: projects are graded team by team today. If Mark's or Youngjin's projects are individual, that's a gap, and `teams` could drop out of these templates once individual projects exist; see Decisions.

## 3. What on and off mean

A module is **active** when it is on and everything in its "Needs" column is active. Switching `teams` off makes `projects` inactive too; switching `teams` back on brings `projects` back. Nothing is forbidden and nothing cascades: the state is computed, not enforced by deleting or blocking.

| | Active | Not active |
|---|---|---|
| Faculty tabs and screens | Shown | Hidden. A pasted link lands on Activities with a short note. |
| Student tabs and screens | Shown | Hidden |
| "Add activity" offers its types | Yes | No |
| Its existing activities | Normal | Staff see them greyed, marked "module off", read-only. Students don't see them. |
| Grades already earned | Count | **Decision 1.** Recommended: keep them in the gradebook, the export and the student's grade list, read-only. |
| Student writes in the database | Allowed | Refused (from phase 4) |
| Staff reads in the database | Allowed | Allowed, so exports and the read-only view work |
| Rows, files, settings | Kept | Kept, untouched |
| Live updates | Subscribed | Not subscribed |

Switching back on flips the row. There is nothing to restore because nothing was removed.

## 4. Making "off" truly lossless (do this first)

### The problem

Fourteen tables reference `teams(id) ON DELETE CASCADE` (`0001`, `0016`, `0017`, `0035`, `0040`, `0045`, `0047`, `0049`, `0051`, `0059`). Re-forming teams calls `deleteTeamsOfSet` (`src/checkins/data.ts:608`, used by `autoFormTeams` at `:693`), which deletes the team rows. That deletes, through the cascade:

- gradebook rows for teams (`check_in_results`);
- check-in marks, absences and graders;
- team files and folders;
- saved team lists per activity (`activity_rosters`);
- live-question votes, locks, attempts, leader votes and team setup;
- project grades and their scores.

The warning before re-forming counts only gradebook rows, project grades and check-in marks (`data.ts:635-690`). Once modules can be hidden, an instructor could wipe a hidden module's data without ever seeing it.

### The fix

1. **Re-forming makes a new team set instead of deleting teams.** `team_sets` and `courses.current_team_set_id` already exist. "Form new teams" creates a set, fills it and makes it current. The old teams stay, so everything that points at them stays. `activity_rosters` already records who was on which team for past activities. A set with nothing attached can still be deleted.
2. **The database refuses cross-module deletes.** Change every foreign key from another module's table (or the gradebook) to `teams` from `ON DELETE CASCADE` to `ON DELETE RESTRICT`. `team_members` keeps its cascade: membership belongs to Teams. Deleting a single team that has data becomes "archive team" (`teams.archived_at`).
3. **Make it a rule a test enforces.** A module may cascade-delete only its own tables. An SQL test in `supabase/tests/` lists foreign keys between tables of different modules and fails on any `CASCADE`.
4. **Untangle Live questions from the check-in sheet.** Live questions borrows the check-in sheet's absence table for roll call (`0051`) and its permission (`can_run_checkins_course`). Make absences core ("attendance", written by either module) and give Live questions its own TF permission, so each can be off without breaking the other.
5. **Remove the one rule tied to a person.** `can_write_rubric` grants rubric edits to one TF by a hard-coded email (`0036`, `0037`). Replace it with a per-class switch, `tf_can_write_rubric`, next to the existing `tf_can_*` switches.

Deleting a whole class stays a full delete, admin only, after an export.

## 5. Database

New migration, following the existing conventions (safe to re-run, header saying why, prerequisite check, `security definer` helpers with `search_path = public`).

```sql
-- The module ids and what each needs. Seeded here; the TypeScript registry
-- must match it (a test checks).
create table if not exists modules (
  id       text primary key,
  requires text[] not null default '{}'
);

create table if not exists course_modules (
  course_id  uuid not null references courses(id) on delete cascade,
  module_id  text not null references modules(id),
  enabled    boolean not null default true,
  settings   jsonb   not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  primary key (course_id, module_id)
);

-- Who switched what, when. Answers "why did Projects disappear?"
create table if not exists module_changes (
  id         bigserial primary key,
  course_id  uuid not null references courses(id) on delete cascade,
  module_id  text not null,
  enabled    boolean not null,
  settings   jsonb,
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default now()
);

-- Active = on, and everything it needs is active. Missing row = off.
create or replace function module_on(cid uuid, mid text) returns boolean ...
```

- **Backfill:** every existing course gets a row for every module that exists today, `enabled = true`. AP 50 sees no change.
- **New modules default to off** for existing classes (missing row = off), so adding a module never changes a running class.
- **Who may write `course_modules`:** platform admins (and course owners, if Decision 2 says so), through an RPC `set_course_module(course, module, enabled, settings)` that also writes `module_changes`.
- **Who may read it:** course staff and enrolled students (the apps need it to draw their tabs).

### Platform admins

```sql
create table if not exists platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create or replace function is_platform_admin() returns boolean ...
```

Admins **do not** get a blanket bypass of the course rules. Student work is student records. The dashboard reads class metadata only, through `security definer` functions that return names, terms, the instructor's email, counts and module states, never submissions or grades.

### Creating a class for someone else

`admin_create_course(name, term, code, instructor_email, modules jsonb)`:

- If the instructor has an account, they become `owner_id`.
- If not, the class is created with `pending_owner_email` and claimed when that person signs up or signs in. This follows the existing TF-invitation-by-email pattern (`course_tfs`, `0007`).
- Writes the `course_modules` rows from the template in the same transaction, and creates the join codes (`course_invites`).

## 6. Code

### One registry

```
src/modules/
  types.ts       ModuleId, ModuleDef, per-module settings types
  registry.ts    MODULES: the only list of modules
  templates.ts   TEMPLATES: the starting points an admin picks from
  active.ts      isActive(), useModules(courseId)
  <module>/module.ts
```

```ts
type ModuleId =
  | "assignments" | "teams" | "checkin_sheet" | "live_questions" | "projects"
  | "team_eval" | "team_files" | "progress" | "workspace" | "assistant";

interface ModuleDef<S> {
  id: ModuleId;
  label: string;                 // shown on the admin dashboard
  blurb: string;                 // one line under the label
  requires: ModuleId[];
  activityTypes: ActivityType[]; // offered by "Add activity" when active
  facultyTabs: FacultyTab[];     // { screen, label, icon }
  studentTabs: StudentTab[];
  defaults: S;                   // settings when switched on the first time
}

interface ModuleSettings {
  checkin_sheet: { scaleLabels: [string, string] };
  workspace: { ai: "off" | "on" };
  assignments: AssignmentSettings; // section 7
  // ...one entry per module that has settings
}
```

Templates live in code too: typed, reviewed in pull requests, and applied once (copied) when a class is created.

### Where the switches go

Each place below already exists; the change is to read the registry instead of a hard-coded list.

| Today | Change |
|---|---|
| Faculty tabs, a literal list with capability filters (`src/faculty/FacultyApp.tsx:1207-1233`) | Build from `facultyTabs` of active modules, then apply the existing capability filters |
| Faculty screen switch (`FacultyApp.tsx:884`) and its "not allowed here" redirect (`:770`) | Look up the screen's module; inactive redirects the same way |
| Faculty activity-type screens (`FacultyApp.tsx:937`, `:954`) | Same check by type |
| Student tabs, three fixed buttons (`src/student/StudentApp.tsx:934-975`) | Build from `studentTabs` of active modules |
| Student activity-type screens (`StudentApp.tsx:1154`, `:1171`) | Same check by type |
| "Add activity" menu (`src/faculty/live/AddActivityMenu.tsx`) | Offer `activityTypes` of active modules |
| Kind dropdown (`src/faculty/ActivityDetail.tsx:1558`) | Offer the class's assignment kinds (section 7) |
| Faculty data load (`FacultyApp.tsx:564`) and the student's enrolment load | One more query: the class's `course_modules` |

Capabilities and modules stay separate questions, and a screen needs both: `capabilitiesFor` (`FacultyApp.tsx:113`) answers "may this person do it?"; modules answer "does this class have it?".

## 7. AP 50 becomes a template

Everything below is hard-coded today and becomes a setting, with AP 50's current behaviour as the value the Team-based learning template sets.

| Hard-coded today | Becomes |
|---|---|
| Every new faculty account gets two "Applied Physics 50" courses (`COURSE_NAME`, `SESSION_CODES`, `ensureSessions`; `src/checkins/data.ts:259-306`) | Removed. Admins create classes. An instructor with no class sees "Your class is being set up", or a template picker (Decision 3). |
| Activity kinds `challenge`, `combo`, `skills`, `amplify` (`src/checkins/types.ts:60`; database rule in `0058`) | Kept as built-in kinds for the AP 50 template. Add one generic kind, `assignment`, whose individual/team/both scope is chosen per activity. Each template picks which kinds "Add activity" offers. |
| The combo rubric filled in automatically (`src/faculty/comboRubric.ts`) | `assignments.autoRubric: "ap50_combo" \| null` |
| "A week is worth 30" (`src/faculty/model.ts:260-354`) | `assignments.grading: "ap50_week" \| "points"` |
| Kelly's Canvas columns (`src/faculty/exportTerm.ts:155-253`) | `export.canvasLayout: "ap50_weekly" \| "per_activity"` |
| Hand-in closes at the deadline for everyone (`0044`) | `assignments.lateWork: "closed" \| "allowed"`, read by the existing trigger |
| Check-in sheet: 2 slots, "accuracy" and "discussion" (`src/checkins/tutorial.ts:69-83`, `0016`) | Labels become settings; the two score columns stay as they are in the first version |
| "Physics" in the default project categories (`src/projects/defaults.ts`) | Per-template project defaults |
| "Week" as the only unit | Kept as the structure; the label becomes a setting ("Week", "Unit", "Session") |

### Students and instructors in several classes

- **Students** get a class switcher. Today the student app shows only the oldest class joined (`src/checkins/studentData.ts:104`), although "Join another class" exists.
- **Which app opens** is decided per class, not per account. Today one account gets one app (`app/ck/page.tsx:83-128`), so an instructor enrolled as a student somewhere is sent to the student app. The switcher lists every class with the person's role in it; picking one opens the right app.

## 8. Admin dashboard

A new page, `app/admin/page.tsx`, separate from `/ck`, open only to platform admins.

**Classes.** Every class: name, term, instructor, student count, the modules on (as chips), created date. Search by name or instructor.

**New class.** One screen: name, term, instructor email, template. Picking a template ticks its modules below; the admin can change any. Create.

**A class's modules.**

```
Applied Physics 50 · Fall 2026 · Kelly Miller

  [on ] Assignments        Hand-in work, rubrics, grading, TF review
  [on ] Teams              Form and import teams
  [on ] Check-in sheet     Mark each team's discussion in class
  [off] Projects           Off since 3 Mar · 4 projects, 61 grades kept
  [on ] Team files         Needs Teams
  [ - ] Workspace          Not built yet
```

Each row opens that module's settings. Switching off asks for confirmation and says what will be hidden and that nothing is deleted.

**Platform.** The list of admins; AI on or off for the platform; the AI allow-list, moved from the `ASSISTANT_ALLOWED_EMAILS` environment variable into the database so it can change without a redeploy.

After an admin creates a class, the instructor's only setup is sharing the join code, plus forming teams if the class uses them.

## 9. Order of work

Each phase ships on its own and leaves AP 50 working.

| Phase | What | Visible change | Proof it works |
|---|---|---|---|
| 0. Data safety | Re-forming makes a new team set; cross-module `RESTRICT`; foreign-key test; attendance as core; Live's own permission; rubric email rule replaced | None, except that re-forming keeps old teams | SQL tests: deleting a team with project grades fails; re-forming leaves every row count unchanged |
| 1. Module switches | `modules`, `course_modules`, `module_changes`, backfill; registry; every switch point in section 6 | None for AP 50 | For each module, in the local database: switch off, check tabs hide and row counts are unchanged; switch on, check everything is back |
| 2. Admin and many classes | `platform_admins`, `/admin`, create class from template, pending-owner claim; remove AP 50 auto-setup; student class switcher; per-class app choice | The dashboard; new instructors get no AP 50 courses | Create a class for a new email, sign up as that person, land in a ready class |
| 3. AP 50 as a template | The settings in section 7; the generic `assignment` kind | AP 50 unchanged; other templates usable | AP 50's grades CSV and Canvas export are byte-identical before and after |
| 4. Database enforcement | `module_on()` in student write rules and RPCs of each module | None in the app | SQL tests: a student write to a switched-off module is refused; staff reads still work |
| 5. New buckets | `progress` page; `workspace` without AI (history, sticky-note board); `workspace` AI plus AI-use log; formative assessment once defined; individual projects if needed | New features | Per feature |

Phase 0 comes first because without it "off" isn't lossless.

## 10. Decisions needed

1. **Grades from a module that's off.** Recommended: they stay in the gradebook, the export and the student's grade list, read-only. The alternative hides them, which changes students' totals when a module is switched off mid-term.
2. **Who switches modules.** Recommended for the first version: platform admins only. Instructors could get the switch later, perhaps limited to modules the admin allowed.
3. **Instructors creating their own class.** Should an instructor without an admin-made class be able to create one from a template, or only wait for an admin?
4. **Individual projects.** Projects are graded per team today. Do Mark's or Youngjin's classes grade projects per student?
5. **Formative assessment.** What should it do that live questions and completion-only assignments don't?
6. **Workspace.** One module with an AI setting (recommended), or two modules?
7. **Schools or departments.** Not in this design: one level of admins over all classes. Needed later if each school runs its own classes.
8. **Templates copied or linked.** Recommended: copied at creation, so changing a template never changes a running class.

## 11. Things to keep in mind

- Production migrations are pasted by hand and not recorded. Every new migration must be safe to re-run and gets a check in `supabase/check_migrations.sql`.
- The README and most of `docs/team-module/` describe an earlier prototype. Update the README when phase 1 lands, so the module registry is the documented way in.
- AP 50 runs on the live database throughout. Each phase's proof includes "AP 50 unchanged".
