# Buckets, class rules and multi-class setup: design draft

Status: draft for discussion. Nothing here is built yet.

Related:
- [Bucket definitions](buckets.md): what each bucket is, what exists, what to build. Defining these is step one.
- [AP 50 rules](ap50-rules.md): every rule in the code that is specific to AP 50.
- [Verification](verification.md): what the rework must prove, and how.
- Admin page mockups: `docs/mockups/admin/` (open `admin.html`, or the PNGs).
- Instructor view mockups: `docs/mockups/instructor/` (open `instructor.html`, or the PNGs).
- Student view mockups: `docs/mockups/student/` (open `student.html`, or the PNGs).
- Walkthrough video of all three: `docs/mockups/walkthrough.mp4` (about 2 minutes). `docs/mockups/record-walkthrough.js` records it again after the mockups change.

## Summary

Collage-Team today is one course's tool (AP 50) with every feature always on. This design:

1. splits the product into **buckets**, which a **platform admin** switches on or off **per class**;
2. makes the product's standard behaviour general, for any kind of class;
3. moves everything specific to AP 50 into **class rules**: kept in their own place in the code, and switched on per class from the admin page. AP 50's classes switch them on; no other class sees them.

There are **no templates**. A new class doesn't start from AP 50 or from any other class. The admin ticks the buckets the class needs, and the buckets work the standard way until a class rule says otherwise.

What an admin does to set up a new class:

1. Open `/admin`, click **New class**.
2. Type the class name, the term and the instructor's email.
3. Tick the buckets the class needs. Ticking one also ticks what it needs (Project grading ticks Teams).
4. Click **Create**. The instructor signs in to a class that is ready, with a join code for students.
5. Only if the class needs special behaviour: open the class's **Class rules** tab and switch on the rules it needs.

Three rules hold throughout:

- **Off never deletes.** Switching a bucket off changes one row. Its data, files and settings stay where they are, and switching it back on shows everything as it was.
- **No bucket can delete another bucket's data.** Today re-forming teams silently deletes project grades, check-in marks, live-question votes and team files. That is fixed first, before any switch exists.
- **AP 50 keeps working unchanged** at every step: its classes start with every current bucket and every AP 50 rule on.

## 1. Words used here

| Word | Meaning |
|---|---|
| **Bucket** | One piece of functionality: its screens, the activity types it adds, the tables it owns. Defined in [buckets.md](buckets.md). |
| **The basics** | What every class has and can't switch off: the class itself, the roster and join code, TFs, weeks, the activity list, the gradebook and export. |
| **On / off** | The switch an admin sets for one bucket in one class. |
| **Active** | On, and every bucket it needs is active too. Screens show only active buckets. |
| **Standard behaviour** | How a bucket works in any class with no class rules on. General, not AP 50's. |
| **Class rule** | A named change to how a bucket works, written once in code and switched on per class. Every rule is off unless switched on. AP 50's rules are the first set. |
| **Platform admin** | A new role. Creates classes, switches buckets and class rules. Can't read student work. |

## 2. Buckets

The full definitions, with what exists and what to build, are in [buckets.md](buckets.md). In short:

| Bucket | Status | Needs |
|---|---|---|
| Assignments | Built | – |
| Teams | Built | – |
| Live discussion grading | Built | Teams, Assignments |
| Live questions | Built | – (team mode needs Teams) |
| Project grading | Built | Teams |
| Peer evaluation | Built | Teams |
| Team files | Built | Teams |
| Instructor AI helper | Built | – |
| Student progress | Built (0073) | – |
| On-platform work | Built (0071) | Assignments |
| AI for students | Built (0072) | On-platform work |
| Formative checks | Built (0074) | – |

**AI for students is its own bucket**, not a setting of On-platform work, because an admin should be able to see and flip it on its own: Mark's class has On-platform work without it, Youngjin's has both. Recording AI use is part of the AI bucket, and shows up in Student progress when both are on.

## 3. What on and off mean

A bucket is **active** when it is on and everything it needs is active. Switching Teams off makes Project grading inactive too; switching Teams back on brings Project grading back. Nothing is forbidden and nothing cascades: the state is worked out, never enforced by deleting or blocking.

| | Active | Not active |
|---|---|---|
| Faculty tabs and screens | Shown | Hidden. A pasted link lands on Activities with a short note. |
| Student tabs and screens | Shown | Hidden |
| "Add activity" offers its types | Yes | No |
| Its existing activities | Normal | Staff see them greyed, marked "bucket off", read-only. Students don't see them. |
| Grades already earned | Count | **Decision 1.** Recommended: keep them in the gradebook, the export and the student's grade list, read-only. |
| Student writes in the database | Allowed | Refused (since phase 4, `0070`) |
| Staff reads in the database | Allowed | Allowed, so exports and the read-only view work |
| Rows, files, settings | Kept | Kept, untouched |
| Live updates | Subscribed | Not subscribed |

Switching back on flips the row. There is nothing to restore because nothing was removed.

## 4. Making "off" truly lossless (do this first)

### The problem

Fourteen tables reference `teams(id) ON DELETE CASCADE` (`0001`, `0016`, `0017`, `0035`, `0040`, `0045`, `0047`, `0049`, `0051`, `0059`). Re-forming teams calls `deleteTeamsOfSet` (`src/checkins/data.ts:608`, used by `autoFormTeams` at `:693`), which deletes the team rows. Through the cascade that deletes:

- gradebook rows for teams (`check_in_results`);
- check-in marks, absences and graders;
- team files and folders;
- saved team lists per activity (`activity_rosters`);
- live-question votes, locks, attempts, leader votes and team setup;
- project grades and their scores.

The warning before re-forming counts only gradebook rows, project grades and check-in marks (`data.ts:635-690`). Once buckets can be hidden, an instructor could wipe a hidden bucket's data without ever seeing it.

### The fix

1. **Re-forming makes a new team set instead of deleting teams.** *Built (phase 0).* `team_sets` and `courses.current_team_set_id` already exist. When anything is recorded against the set's teams, re-forming creates a new set, fills it and makes it current if the old one was. The old teams stay, so everything that points at them stays. `activity_rosters` already records who was on which team for past activities. A set with nothing recorded is still re-formed in place, and can still be deleted.
2. **The database refuses cross-bucket deletes.** *Built (`0064`).* Every foreign key to `teams` except `team_members` changes from `ON DELETE CASCADE` to `ON DELETE NO ACTION`: the delete is refused while anything points at the team. (NO ACTION rather than RESTRICT because it is checked after the whole statement, so deleting a class, which removes both sides, still works. Team files hang off teams alone, so a trigger clears the class's team work first.) Deleting a team that has data becomes "archive team" (`teams.archived_at`). `team_recorded_work(team_ids)` says what is recorded, read from the schema, for the warnings.
3. **A test enforces the rule.** *Built (`supabase/tests/0064_team_data_safety.sql`).* A cascade is allowed within one bucket, or from the basics into a bucket (deleting a class, a student or an activity). The test fails on any other `CASCADE`, and on a table with no bucket. The table-to-bucket map is the "Its data" lines in [buckets.md](buckets.md); a unit test keeps the two lists the same.
4. **Live questions stops borrowing from Live discussion grading.** *Built (`0065`).* It used that bucket's absence table for roll call (`0051`) and its permission (`can_run_checkins_course`). Absences are now part of the basics ("attendance"), and Live questions has its own TF switch, `courses.tf_can_run_live`, checked by `can_run_live_course`. Each class's switch started at whatever its check-in switch was, so nothing changed for anyone on the day. A TF with it can start team mode, close a session, add a late student and release answers, and can read a live session's absences; making a session visible stays with the instructor and scoring stays with grading.
5. **The one rule tied to a person goes.** *Built (`0066`).* `can_write_rubric` granted rubric edits to one TF by a hard-coded email (`0036`, `0037`). It now reads `course_tfs.can_edit_rubric`, a setting the instructor turns on for each TF ("Edits rubrics" on the TFs page), and grading must still be on for TFs. The migration carried it over to the TF the old rule named, reading the address from the old function rather than copying it into the file.

Deleting a whole class stays a full delete, admin only, after an export.

## 5. Class rules

### Where they live

- **Code:** one folder per rule set, apart from the general product: `src/classRules/ap50/` for AP 50's own rules, `src/classRules/common/` for rules any class may want. Each rule is a small module that names the bucket it changes and supplies the changed behaviour (the kinds it adds, a rubric to seed, a grade calculation, when work counts as late). General code asks "is rule X on for this class?" at the few places a rule plugs in, and never mentions AP 50.
- **Database:** `course_rules(course_id, rule_id, enabled, updated_by, updated_at)`. A missing row is off. Where a rule must hold in the database (for example "hand-ins close at the deadline", enforced by a trigger today), the trigger reads `course_rule_on(course_id, 'common.handins_close')`.
- **Registry:** `src/classRules/registry.ts` lists every rule: id, name, plain description, which bucket it changes, and what the standard behaviour is when it's off. The admin page is drawn from it.

### What AP 50's rules are

Seven AP 50 rules: AP 50 activity kinds; Amplify is answered on Amplify; Combo rubric filled in automatically; A Combo is one PDF; A week is worth 30; Earlier weeks turn Late; AP 50's check-in sheet. One common rule, on for AP 50: Hand-ins close at the deadline. The hard-coded rubric editor becomes a setting on each TF, not a rule. Several things that started in AP 50 stay standard for every class, such as the per-activity grade export.

Each one, with where it lives in the code today and the standard behaviour when it's off, is in [ap50-rules.md](ap50-rules.md).

### New rules

The admin page has a "Need a rule that isn't here?" box. A request is a note to the developers, not a setting: a rule has to be built once, and after that any class can switch it on. Free text can't change how the app behaves by itself.

## 6. Database

New migration, following the existing conventions (safe to re-run, a header saying why, a prerequisite check, `security definer` helpers with `search_path = public`).

```sql
-- Bucket ids and what each needs. The TypeScript registry must match (a test checks).
create table if not exists buckets (
  id                 text primary key,
  requires           text[] not null default '{}',
  on_for_new_classes boolean not null default false  -- until the admin page picks them
);

create table if not exists course_buckets (
  course_id  uuid not null references courses(id) on delete cascade,
  bucket_id  text not null references buckets(id),
  enabled    boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  primary key (course_id, bucket_id)
);

create table if not exists course_rules (
  course_id  uuid not null references courses(id) on delete cascade,
  rule_id    text not null,
  enabled    boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  primary key (course_id, rule_id)
);

-- Who switched what, when. Answers "why did Projects disappear?"
create table if not exists class_changes (
  id         bigserial primary key,
  course_id  uuid not null references courses(id) on delete cascade,
  kind       text not null check (kind in ('bucket', 'rule')),
  item_id    text not null,
  enabled    boolean not null,
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default now()
);

-- Active = on, and everything it needs is active. Missing row = off.
create or replace function bucket_on(cid uuid, bid text) returns boolean ...
create or replace function course_rule_on(cid uuid, rid text) returns boolean ...
```

- **Backfill:** every existing course gets every bucket that exists today, on, and every AP 50 rule, on. AP 50 sees no change.
- **Defaults afterwards:** a missing row is off, so adding a new bucket or rule never changes a running class. A class created later gets the buckets marked `on_for_new_classes` (built in phase 1: today's eight).
- **Writes** go through `set_course_bucket` and `set_course_rule` RPCs, which also write `class_changes`.
- **Reads:** course staff and enrolled students can read their class's rows; the apps need them to draw their tabs.

### Platform admins

```sql
create table if not exists platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create or replace function is_platform_admin() returns boolean ...
```

Admins **don't** get a blanket bypass of the course rules. Student work is student records. The admin page reads class metadata only (names, terms, the instructor's email, counts, bucket and rule states) through `security definer` functions, never submissions or grades.

### Creating a class for someone else

`admin_create_course(name, term, code, instructor_email, buckets text[])`:

- If the instructor has an account, they become `owner_id`.
- If not, the class is created with `pending_owner_email` and claimed when that person signs up or signs in, following the existing TF-invitation-by-email pattern (`course_tfs`, `0007`).
- Writes the `course_buckets` rows and the join codes (`course_invites`) in the same transaction.

## 7. Code

### Two registries

```
src/buckets/
  types.ts       BucketId, BucketDef
  registry.ts    BUCKETS: the only list of buckets
  active.ts      isActive(), activeFrom()
  data.ts        loadActiveBuckets(courseId)
src/classRules/
  types.ts       RuleId, RuleDef
  registry.ts    RULES: the only list of class rules
  active.ts      ruleOn(), rulesFrom()
  data.ts        loadClassRules(courseId)
  ap50/          one file per AP 50 rule that needs one
  common/        rules any class can switch on
```

```ts
type BucketId =
  | "assignments" | "teams" | "live_discussion" | "live_questions" | "projects"
  | "peer_eval" | "team_files" | "instructor_ai" | "progress" | "workspace"
  | "student_ai" | "formative";

interface BucketDef {
  id: BucketId;
  label: string;                 // admin page
  blurb: string;                 // one line under the label
  requires: BucketId[];
  activityTypes: ActivityType[]; // offered by "Add activity" when active
  facultyTabs: FacultyTab[];     // { screen, label, icon }
  studentTabs: StudentTab[];
  tables: string[];              // the data it owns; drives the cascade test
}

interface RuleDef {
  id: RuleId;                    // e.g. "ap50.week_worth_30"
  set: "ap50";                   // which rule set it belongs to
  bucket: BucketId;              // the bucket it changes
  label: string;
  description: string;           // what it does when on
  standard: string;              // what happens when it's off
}
```

### Where the switches go

Each place below exists today; the change is to read the registry instead of a fixed list.

| Today | Change |
|---|---|
| Faculty tabs, a fixed list with permission filters (`src/faculty/FacultyApp.tsx:1207-1233`) | Built from `facultyTabs` of active buckets, then the existing permission filters |
| Faculty screen switch (`FacultyApp.tsx:884`) and its "not allowed here" redirect (`:770`) | Look up the screen's bucket; inactive redirects the same way |
| Faculty activity-type screens (`FacultyApp.tsx:937`, `:954`) | Same check by type |
| Student tabs, three fixed buttons (`src/student/StudentApp.tsx:934-975`) | Built from `studentTabs` of active buckets |
| Student activity-type screens (`StudentApp.tsx:1154`, `:1171`) | Same check by type |
| "Add activity" menu (`src/faculty/live/AddActivityMenu.tsx`) | Offers `activityTypes` of active buckets |
| Kind dropdown (`src/faculty/ActivityDetail.tsx:1558`) | The standard "Assignment" kind, plus AP 50's kinds when that rule is on |
| Faculty data load (`FacultyApp.tsx:564`) and the student's enrolment load | One more query: the class's buckets and rules |

Permissions and buckets stay separate questions, and a screen needs both: `capabilitiesFor` (`FacultyApp.tsx:113`) answers "may this person do it?"; buckets answer "does this class have it?".

### Students and instructors in several classes

- **Students** get a class switcher. Today the student app shows only the oldest class joined (`src/checkins/studentData.ts:104`), although "Join another class" exists.
- **Which app opens** is decided per class, not per account. Today one account gets one app (`app/ck/page.tsx:83-128`), so an instructor enrolled as a student somewhere is sent to the student app. The switcher lists every class with the person's role in it; picking one opens the right app.
- **New instructors no longer get two AP 50 courses.** They used to, from `ensureSessions` in `src/checkins/data.ts`. An instructor with no class sees "Your class is being set up" (or a way to create one; Decision 3).

### What changes for instructors

Drawn in `docs/mockups/instructor/`.

- **The sidebar shows only what the class has.** Check-in appears only with Live discussion grading, Projects only with Project grading. Live questions and Team evaluation leave the "+ Activity" menu when their buckets are off.
- **The roster stays when Teams is off.** Today the roster and the class code live on the Teams screen. They're part of the basics, so in a class without Teams that tab becomes "Students", with no team tools.
- **First sign-in has a short checklist:** share the class code, add TFs (optional), form teams (only with Teams), add the first activity. The class arrives with Week 1 so "+ Activity" works at once.
- **A "Class" page** shows what the class includes and its class rules, read-only, with "Ask your admin for a change". The instructor owns the name, the word for a week and the class code.
- **The class switcher** becomes one list of every class, with the person's role in each.
- **New assignments use the standard kind.** The instructor picks who hands in (each student, each team or both) and how it's graded (points or completion). AP 50's kinds appear only where its rule is on.
- **Forming new teams starts a new team set** from the current week, and the dialog lists what the old set keeps.

### What changes for students

Drawn in `docs/mockups/student/`.

- **A class switcher.** A student in two classes picks between them; each shows what's due. "Join another class" moves into the same menu.
- **Each class shows only what it has.** In a class without Team files, that tab isn't there. Activities read "Assignment" unless the class has AP 50's kinds switched on.
- **Late and closed come from the class's rules.** By default a hand-in after the deadline is accepted and marked Late, and the page says so before the upload. Where "Hand-ins close at the deadline" is on (AP 50), the page says the hand-in is closed and to ask staff to reopen it, as today.
- **A bucket switched off mid-term takes away its screens, not the student's grades.** Grades already earned stay in Graded, read-only (Decision 1), so the total doesn't move. Students aren't told about buckets; they just see a class with fewer things in it.
- **On-platform work and AI for students** are a concept only (screen 5): drafts saved as the student works, sticky notes and a timeline to show how the answer developed, and an AI helper that says plainly the instructor can read the conversation.

## 8. Admin page

A new page, `app/admin/page.tsx`, separate from `/ck`, open only to platform admins. Mockups in `docs/mockups/admin/`.

- **Classes:** every class, its instructor, student count, the buckets on, the class rules on. Search by name or instructor.
- **New class:** name, term, instructor's email, course code (optional), then the buckets, grouped. Buckets that aren't built yet are shown but can't be ticked.
- **A class:** tabs for **Buckets** (switches, what each holds, what it needs), **Class rules** (switches grouped by rule set), **People**, and a **Change log**. Switching a bucket off asks for confirmation and says what's kept.
- **Buckets:** the catalogue: every bucket, what it's for, built or not, who asked for it.
- **Class rules:** every rule set and rule, and the classes using each.
- **Platform:** admins; AI on or off for the platform; the AI allow-list, moved from the `ASSISTANT_ALLOWED_EMAILS` environment variable into the database so it can change without a redeploy.

After an admin creates a class, the instructor's only setup is sharing the join code, plus forming teams if the class uses them.

## 9. Order of work

Each phase ships on its own and leaves AP 50 working. [verification.md](verification.md) says how each is proved.

| Phase | What | Visible change |
|---|---|---|
| 0. Data safety | Re-forming makes a new team set; cross-bucket deletes refused; the cascade test; attendance in the basics; Live questions' own permission; the rubric email rule replaced | None, except that re-forming keeps old teams |
| 1. Bucket switches | `buckets`, `course_buckets`, `class_changes`, `platform_admins` (added by hand until phase 3), backfill; the bucket registry; every switch point in section 7; the delete warning names what is recorded in each bucket | None for AP 50 |
| 2. Class rules | `course_rules`, backfill; `src/classRules/ap50/`; each AP 50 rule moved out of general code, with the standard behaviour beside it | None for AP 50; other classes get standard behaviour |
| 3. Admin and many classes | `/admin` for platform admins, create class, pending-owner claim; stop creating AP 50 courses for new instructors; student class switcher; per-class app choice | The admin page; new instructors get no AP 50 courses |
| 4. Database enforcement | `bucket_on()` in student write rules and RPCs of each bucket | None in the app |
| 5. New buckets | Student progress page; On-platform work; AI for students; Formative checks; individual projects if needed | New features |

Phase 0 comes first because without it "off" isn't lossless.

**Status.** Phase 0 is done. Phase 1 is done (`0067_bucket_switches.sql`, `src/buckets/`):

- Every class that existed got every bucket, on; a class made since gets the buckets marked `on_for_new_classes`. A missing row is off.
- Platform admins switch a bucket with `set_course_bucket`, logged in `class_changes`. Nobody else can, the instructor included (Decision 2). Admins are added by hand in SQL until the admin page.
- Both apps read the class's buckets with the rest of their data. Tabs and screens of a bucket that is off are hidden, and a link to one lands on Activities with a note (faculty) or on the list (students).
- "+ Activity" offers only the kinds of active buckets.
- Staff see an off bucket's activities greyed, marked "… off", and open them read-only. Students don't see them, except work already graded, which stays read-only so grades don't move (Decision 1).
- Without Teams the Teams tab is "Students": the roster and class code, no team tools.
- The instructor AI helper goes with its bucket.
- Deleting an activity or a student still takes everything recorded under it, but the warning now counts it by bucket, read from the schema (`recorded_under`), and says when some of it is in a bucket that is off.

Phase 2 is done (`0068_class_rules.sql`, `src/classRules/`):

- Every class that existed got all eight rules, on, so AP 50 works as before. A class made since gets none, so it has the standard behaviour. A missing row is off.
- Platform admins switch a rule with `set_course_rule`, logged in `class_changes` beside the bucket switches. Nobody else can.
- Both apps read the class's rules with its buckets. Until they are read (a database before 0068, or data built by hand in a test) every rule counts as on, which is how the code behaved before rules.
- Each AP 50 rule is a module in `src/classRules/ap50/` or a `ruleOn()` check at the one place it plugs in; [ap50-rules.md](ap50-rules.md) lists them. The standard behaviour is beside each one.
- The standard kind is "Assignment" (`activities.type = 'assignment'`), and its scope is the instructor's choice (`activities.scope`). Every screen reads scope through `scopeOf()`.
- A class without AP 50's sheet names its own two check-in scores (`courses.checkin_scores`).
- The database's hand-in deadline (`hand_in_open`) reads "Hand-ins close at the deadline". Without it a late hand-in goes in and is marked Late.

Phase 3 is done (`0069_admin_classes.sql`, `app/admin/`, `src/admin/`):

- **The admin page** is at `/admin`, for platform admins only; anyone else is told it isn't for them. It has the class list (search, term filter), New class (picking a bucket picks what it needs; unbuilt buckets are shown, not tickable), a class's page (Buckets, Class rules, People, Change log), the bucket and rule catalogues, and Platform (admins and the AI helper).
- **Creating a class** (`admin_create_course`) makes it ready in one step: the buckets asked for and what they need, its class rules, week 1, and a student and a TF join code. Every switch is in the change log.
- **The instructor claims it.** For someone who has signed in, the class is theirs at once. Otherwise it waits for their email (`courses.pending_owner_email`), and `claim_my_classes()` hands it over the first time they sign in with that address, confirmed. Only an admin can say who a class is for, and a class that has an owner is never claimed.
- **Nothing is created for new accounts any more.** An instructor with no class sees "Your class is being set up", naming the email the admin needs. The choose-side screen says "I'm teaching" rather than "Set up my course". Decision 3 stays open: instructors can't create their own class from the app.
- **What admins can read** is class details only: names, terms, codes, the instructor's and TFs' names and emails, counts, switches and the change log. No student names, work or grades, and no wider read on any class table; each read is a function that checks the caller is an admin.
- **Students in several classes** pick the class in the sidebar; the choice is remembered on that device.
- **An account that teaches and is a student** gets a link from each app to the other. A student account that owns a class and is on nobody's roster opens the instructor app.
- **The AI allow-list is in the database** (`ai_allowed`), with a switch for the whole platform (`platform_settings`). The server asks `my_ai_access()` with the person's own sign-in. Either list lets someone in; the switch, off, keeps everyone out. `ASSISTANT_ALLOWED_EMAILS` still works beside it.
- **Admins add and remove admins** on the Platform screen, by the email someone has signed in with. The last admin can't be removed. The first admin is still added by hand in SQL.

Phase 4 is done (`0070_bucket_enforcement.sql`):

- **The database refuses students' writes to a bucket that is off.** Every table of every bucket has one trigger (`trg_bucket_writes`). A write by someone signed in who isn't the class's instructor or a TF is refused when the table's bucket isn't active, or when the activity the row belongs to is in a bucket that isn't active. Being a trigger, it also covers the functions that write for students (a live vote, a team's lock, a leader vote, a peer evaluation), and any written later.
- **Hand-ins follow their activity.** `check_in_results` is in the basics, so it is guarded by the activity's bucket alone: no hand-in to a live activity with Live questions off.
- **Teams off doesn't stop team hand-ins.** A team assignment is in Assignments. Handing it in records the team as it stood (`activity_rosters`), so that table follows the activity's bucket rather than Teams.
- **Files too.** Students can't upload or delete a hand-in PDF, a recording or a team file while its bucket is off (restrictive storage policies).
- **Staff and the server are never refused.** The instructor and TFs still write (the apps show them an off bucket read-only), and so does anything with nobody signed in. Reads are untouched, so graded work stays visible (Decision 1).
- **The AI routes ask too.** `/api/assistant`, `/api/live-import` and `/api/live-explain` refuse a class without the Instructor AI helper bucket, asking `bucket_on` with the instructor's own sign-in.
- **Activity kinds by bucket** are in the database (`buckets.activity_types`), as in the registry.

Phase 5 has started. On-platform work is built (`0071_on_platform_work.sql`, `src/work/`):

- **Students write their own answer in a work space.** It is the "My work" screen with drafts and notes round it. Each version of the answer is kept as a draft once typing pauses (4 seconds, or 30 at most while typing goes on), numbered 1, 2, 3...; the same text is never kept twice. Any draft can be put back in the box, and what was there is kept first. Handing in is unchanged.
- **Sticky notes** (Mark's example) sit beside the answer, each tagged with the draft the student was on.
- **Nothing is changed or deleted.** Drafts and notes have no update or delete rule; the only way in is `save_work_draft` and `add_work_note`, for the student whose work it is, on an assignment of their class that is open to them. At most 2,000 drafts and 500 notes per student and assignment.
- **Staff see how each student worked** on the assignment's page: a "How students worked" card lists every student with what they kept, and opens one student's drafts on a slider with their notes. Students are told their instructor and TFs can see them, and that they aren't graded.
- **Off for every class until an admin switches it on**, and off with Assignments. With it off, students write in the plain box and nothing new is kept; what was kept stays readable. A class whose switches can't be read is treated as before the bucket existed (`DEFAULT_ACTIVE`).
- **Not yet:** team answers keep the plain box (the team's row is shared), and PDF pages aren't part of the drafts.

AI for students is built (`0072_ai_for_students.sql`, `/api/student-ai`):

- **A tutor beside the work space.** It asks questions back, points at what to look at and checks reasoning; its instructions forbid writing the answer or the student's text, however the question is put. Each question goes with the assignment's brief and the student's latest draft (saved just before), so it talks about their work.
- **Everything is kept, and students are told.** Every question and answer, tagged with the draft the student was on; never changed or deleted. The panel says plainly that their instructor can read the conversation and that it isn't graded.
- **Staff read it beside the drafts.** "How students worked" counts each student's questions, and one student's page lists each question and answer with a button to the draft they were on.
- **On or off per class and per assignment.** An admin switches the bucket on for a class (it needs On-platform work); then the instructor can turn the tutor off for one assignment on its page. The admin page's site switch for AI turns it off everywhere.
- **Who pays:** only classes an admin switched on, 100 questions per student per assignment a day, and a brake on bursts. The site's email allow-list is for instructors and isn't asked here.
- **Known limit:** the answer is written with the student's own sign-in (there is no server key that writes past them), so a student calling the database directly could put an answer of their own making under one of their own questions, once. They can't change anything kept.
- **Not yet:** team work has no tutor; the tutor's live evaluation (`studentTutor.eval.test.ts`) needs a provider key to run.

Student progress is built (`0073_student_progress.sql`, `src/faculty/ProgressScreen.tsx`):

- **A Progress tab** lists every student: handed in, late, grade so far, and their drafts, notes and questions to the tutor when those buckets are on. Sort by name, most late or lowest grade, or show only who's falling behind (two or more late, as the page says).
- **A page per student** lists every item they can see, newest week first, where it stands and how they worked on it; each item opens its activity.
- **The same numbers as the gradebook.** Each item's state is the gradebook's cell and the grade is its Total, from the same code, so the two pages can't disagree. It counts only what students can see now, of buckets that are on.
- **No data of its own.** One read-only count (`class_work_counts`) reads as the person asking, so it shows nothing they couldn't already read. Off for every class until an admin switches it on; switching it off only hides the tab.
- **Not yet:** progress over time, and live-question or check-in participation on the student's page.

Formative checks is built (`0074_formative_checks.sql`, `src/quiz/`), as Decision 5 settled it: quizzes in a Google Form's shape, a bucket of their own.

- **A new kind of activity, Quiz.** Seven kinds of question: multiple choice, checkboxes, short answer, paragraph, number, math expression, 1–5 scale. The right answer is set on each question's card; "Start from a PDF" drafts them as it does for live questions.
- **It marks itself.** In the database, when the student hands it in (`submit_quiz`): numbers and expressions as live questions mark them, short answers ignoring capitals and spaces. Paragraphs and scales aren't marked; the instructor reads them.
- **Students see how they did straight away**: score and right or wrong per question, then the right answers and explanations on hand-in or after the due date, as the quiz says. Retakes, best try counting, unless the quiz allows one try.
- **The gradebook.** Handing in shows as turned in. "Put in the gradebook" writes complete (the default) or each student's best score, released or sent for review as the person's grading rights say.
- **The instructor's view** is a Google Form's responses: a card per question, most-missed first, and every student's answers.
- **Not yet:** time limits, question banks, sections.

That finishes what phase 5 can build now. Individual projects wait on Decision 4.

## 10. Decisions needed

1. **Grades from a bucket that's off.** *Adopted in phase 1.* Recommended: they stay in the gradebook, the export and the student's grade list, read-only. The alternative hides them, which changes students' totals when a bucket is switched off mid-term.
2. **Who switches buckets and class rules.** *Adopted in phase 1.* Recommended for the first version: platform admins only.
3. **Instructors creating their own class.** Should an instructor without an admin-made class be able to create one, or only wait for an admin?
4. **Individual projects.** Projects are graded per team today. Do Mark's or Youngjin's classes grade projects per student?
5. **Formative checks.** *Decided.* Quizzes in a Google Form's shape, a bucket of their own (built in phase 5, `0074`).
6. **Schools or departments.** Not in this design: one level of admins over all classes. Needed later if each school runs its own classes.

## 11. Things to keep in mind

- Production migrations are pasted by hand and not recorded. Every new migration must be safe to re-run and gets a check in `supabase/check_migrations.sql`.
- Most of `docs/team-module/` describes an earlier prototype. The README now describes the platform, with the bucket registry as the way in (updated in phase 1).
- AP 50 runs on the live database throughout. Each phase's proof includes "AP 50 unchanged".
