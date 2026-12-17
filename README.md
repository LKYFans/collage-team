# Collage Team

A course platform for team- and project-based classes. It started as Harvard's AP 50 and is
becoming modular: each class has the **buckets** (pieces of functionality) it needs, switched
on or off per class without losing data, and the **class rules** that change how a bucket works
for that class.

- What each bucket is, what exists and what is still to build: [`docs/buckets.md`](docs/buckets.md)
- The design for buckets, class rules and the admin page: [`docs/modules-design.md`](docs/modules-design.md)
- AP 50's own rules: [`docs/ap50-rules.md`](docs/ap50-rules.md)
- What every change must prove, and how: [`docs/verification.md`](docs/verification.md)

## Stack

Next.js (App Router) · React 18 · TypeScript · Supabase (Postgres with row-level security,
auth, storage) · Vitest · Playwright.

## Run

```bash
npm install
npm run dev            # http://localhost:5180/ck
npm run typecheck
npm test               # Vitest
npm run test:sql       # SQL tests under real row-level security, on a throwaway Postgres
```

Supabase setup is in [`supabase/SETUP.md`](supabase/SETUP.md); `scripts/local-db.sh` and
`scripts/dev-local.sh` run against a local Supabase (needs Docker).

## Where things are

```
app/ck/            the app: signs you in and opens the faculty or student app
app/admin/         the admin page, for platform admins: classes, their buckets and rules
app/api/           server routes for the AI helpers
src/buckets/       THE BUCKET REGISTRY: which buckets exist, what each needs, its tabs,
                   activity kinds and tables; whether one is on in a class
src/classRules/    THE CLASS RULES: AP 50's own way of working (ap50/) and rules any class
                   may want (common/); whether one is on in a class
src/admin/         the admin page's screens and the calls behind them
src/faculty/       the instructor and TF app
src/student/       the student app
src/checkins/      data access shared by both apps (courses, roster, activities, grades)
src/live/, src/projects/, src/teameval/   one bucket each, shared by both apps
src/assistant/     the instructor AI helper
supabase/migrations/   numbered SQL migrations, each safe to re-run
supabase/tests/        SQL tests, one per migration from 0047 (npm run test:sql)
supabase/check_migrations.sql   paste into production to see which migrations are applied
```

## Adding to a bucket, or a new one

1. Add or change its entry in `src/buckets/registry.ts`: its tabs (`facultyScreens`,
   `studentScreens`), the activity kinds it offers, what it needs, and its tables.
2. A new bucket also needs a row in the `buckets` table (a new migration, with
   `on_for_new_classes` false so no running class changes) and a section in `docs/buckets.md`.
   `src/buckets/registry.test.ts` fails until the three agree.
3. Show its screens only where `isActive(data.buckets, id)` is true. Permissions stay
   separate: `capabilitiesFor` in `src/faculty/FacultyApp.tsx` says whether this person may;
   the buckets say whether the class has it.
4. Switching a bucket off must lose nothing: no delete may cascade from one bucket into
   another (`supabase/tests/0064_team_data_safety.sql` checks the schema).

Buckets are switched by platform admins (`platform_admins`), with
`select set_course_bucket('<class id>', '<bucket id>', true | false)`. Each change is logged in
`class_changes`. The admin page comes in phase 3 of the design.

## Class rules

A bucket works the standard way in every class. A class rule changes how it works for the
classes that switch it on; AP 50's rules are the first set ([`docs/ap50-rules.md`](docs/ap50-rules.md)).
To add one:

1. Add it to `src/classRules/registry.ts` and to the `class_rules` insert of a new migration;
   `src/classRules/registry.test.ts` fails until the two agree.
2. Ask `ruleOn(rules, "<id>")` at the one place it changes behaviour (or give it a small module
   in `src/classRules/<set>/`), with the standard behaviour beside it. Never test for AP 50 by
   name.
3. Test it on and off (`src/classRules/rules.test.ts`).

Rules are switched by platform admins with
`select set_course_rule('<class id>', '<rule id>', true | false)`, logged in `class_changes`.

## The admin page

Classes are set up at `/admin` by platform admins: name, term, the instructor's email and the
buckets the class needs. The instructor finds the class ready when they sign in with that email;
nothing is created for a new account any more. Admins also switch a class's buckets and rules,
add other admins, and decide who may use the AI helper. They see class details and counts, never
students' names or work.

The first admin is added by hand, once, in the SQL editor:

```sql
insert into platform_admins (user_id)
select id from auth.users where email = '<your sign-in email>';
```

## Production migrations

Migrations are pasted by hand into the Supabase SQL editor, in order. Each is safe to re-run.
After pasting, run `supabase/check_migrations.sql` to confirm.

`docs/team-module/` describes an earlier front-end prototype and is kept for history.
