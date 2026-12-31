# Putting Class Check-ins on the web

Right now the app only runs on your laptop (`npm run dev` → `localhost:5180`).
This is how it gets a real URL you can open from any machine.

---

## ⚠️ Read this first

**Confirm migrations `0003` and `0004` are applied before real student data goes in.**

The app is behind a sign-in wall, and access is enforced by row-level security
in the database — not by the app. Those rules arrive in
`supabase/migrations/0003_auth_owner_scoped.sql` and `0004_check_secondary_refs.sql`.
Until they are run, `0001` leaves a policy that says *anyone may read and write
everything*, and both `NEXT_PUBLIC_*` values are visible in the browser bundle —
so a public URL would expose every roster and grade regardless of the login screen.

Check it in 5 seconds. Run this from the repo root — the first line loads the
keys out of `.env.local`, which your shell does not read on its own:

```bash
set -a; . ./.env.local; set +a; curl -s "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/students?select=*" -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY"
```

`[]` means the rules are live — the browser key, with no one signed in, can see
nothing. Rows coming back means they are not, and the migrations above still
need running.

(Once deployed, point it at the same values from Vercel's environment variables
to check production the same way.)

---

## The mental model

Three pieces, each doing one job:

| Piece | Job |
|---|---|
| **GitHub** | Stores the code. Already done. |
| **Vercel** | Watches GitHub, builds the app, serves it at a URL. |
| **Supabase** | Holds the data. Already running. |

Vercel is the natural host because Next.js is their framework — no configuration
files needed. (Netlify or Cloudflare Pages also work; the steps are similar.)

**How a deploy happens:** you push to `main` → GitHub notifies Vercel → Vercel
runs `npm install` and `npm run build` → if the build passes, the new version
goes live. If it fails, the old version stays up and you get an email. So a
broken build can't take the site down.

---

## Setup (about 10 minutes, once)

### 1. Create a Vercel account
Go to <https://vercel.com/signup> and **sign up with GitHub**. That way it can
see your repositories without extra setup.

### 2. Import the repository
- **Add New… → Project**
- Find `collage-team` and click **Import**
  (if it isn't listed, click *Adjust GitHub App Permissions* and grant access to
  the repo — it's private, so Vercel needs to be told it may see it)

Vercel will detect Next.js on its own. **Leave the build settings alone.**

### 3. Add the two environment variables — this is the step people miss

Before clicking Deploy, open **Environment Variables** and add:

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://vlomakaktjoertzdqnbz.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the long `eyJhbGci…` anon key |

Both are in your local `.env.local`, and in Supabase under
**Project Settings → API**.

*Why they aren't in the repo:* `.env.local` is gitignored, so the code on GitHub
has no keys in it. Every hosting platform has this same box for exactly this
reason — config lives with the deployment, not in the source.

*Why it's safe that these ship to the browser:* the `NEXT_PUBLIC_` prefix means
Next.js embeds them in the JavaScript sent to users, and the anon key is
**designed** to be public. What stops a stranger using it is supposed to be the
database's row-level security — which is why the warning at the top of this file
matters so much. The anon key is not the lock; RLS is.

**Optional — the faculty assistant.** To switch on the Assistant panel, also add
`GEMINI_API_KEY` (from aistudio.google.com → Get API key; or `ANTHROPIC_API_KEY`
from console.anthropic.com — Gemini is used when both are set) and
`ASSISTANT_ALLOWED_EMAILS` — who may use it, comma-separated: sign-in emails
(`kelly@harvard.edu`), whole domains (`@harvard.edu`, subdomains included), or
`*` for every course owner. Without it the assistant stays off in production:
anyone can sign up and make a course, so owning one proves nothing — and `*`
lets exactly those people spend the key, leaving the provider's spending cap as
the only limit. A domain is as strong as Supabase's email confirmation, so keep
"Confirm email" on. The key has **no**
`NEXT_PUBLIC_` prefix on purpose: it stays on the server, in the one route that
talks to the model (`app/api/assistant`), and never reaches a browser. Set a
monthly spend limit on that key with its provider — the route's rate limit is a
brake, not a budget.

**With Gemini, use a key from a project with billing turned on.** Every request
carries the course's student names and emails. On the Gemini API's free tier,
Google's terms let it use prompts and responses to improve its products,
including review by people; on the paid tier it does not. (Anthropic's API does
not train on API traffic by default.) An attached spreadsheet never leaves the
browser — only its column names and totals are sent. Without the key the app works exactly as before
and the panel says the assistant is not switched on.

**Optional — project videos and AI drafts** (migration `0065_project_videos.sql`). A
project can take a video from each team, and staff can ask for an AI draft of a team's
grading from it: a transcript, the moments that bear on the rubric marked on the video's
timeline, and a suggested score and reason per category. A grader sees the draft beside
their sheet and gives every score themselves; the draft is never shown to students.

- **It needs `GEMINI_API_KEY`.** Gemini is the provider here that takes video; with only
  an Anthropic key the rest of the assistant works and the draft button says the feature
  is off. `PROJECT_REVIEW_MODEL` picks the model (default: the assistant's Gemini model).
- **Billing on, without exception.** This sends students on camera to the provider. The
  free tier's terms allow Google to use what is sent to improve its products; the paid
  tier's do not. The route deletes each video from Google's Files API as soon as the
  model has answered (Google also expires them after two days).
- **Drafts cover videos up to 45 minutes.** The model's answer takes about 3 s a minute
  of talking (75 s for 24 minutes on `gemini-3.8-flash`), and a review has to finish
  inside the 300 s a Vercel function may run. A longer video is refused up front with a
  sentence saying so, and graded by hand.
- **`ASSISTANT_ALLOWED_EMAILS` has to include the TFs who grade,** not only the
  instructor: whoever may grade the course can ask for a draft, and each one spends the key.
- **To draft a video the moment a team uploads it, add `SUPABASE_SERVICE_ROLE_KEY`**
  (Supabase → Project Settings → API keys → the secret / `service_role` key) to Vercel's
  environment variables and redeploy. Never prefix it `NEXT_PUBLIC_`: it passes every
  row-level rule. It is used for one thing — a student may not read the rubric or keep a
  draft, so when a team's upload asks for one, the route reads the rubric and saves the
  draft with this key. The course's owner has to be on `ASSISTANT_ALLOWED_EMAILS`, each
  team gets three such drafts per half hour, and nothing of the draft is sent to the
  student. Without the key, drafts start when a grader opens the project, as before.
- **Raise the storage limit.** The bucket allows 200 MB a video, but Supabase's
  project-wide "Upload file size limit" (Storage → Settings) is 50 MB on Free and caps
  every bucket. On Pro, set it to at least 200 MB.
- **Tell the class.** The student upload page says that staff may use an AI model to help
  review the video and that a person gives every score. Whether students can opt out, and
  what your institution requires before student video goes to a third party, is yours to
  settle before switching this on for a course.

**Video submission activities** (migration `0066_video_activities.sql`). This adds
"Video submission" to **+ Activity**: each team hands in one video, one grader scores it
against a rubric, and **Release** writes the team's score to every member in the
gradebook. Run `0065` first, then `0066`, in the Supabase SQL editor. Running either again
is safe. `supabase/check_migrations.sql` reports both as applied once they have run. The
menu offers "Video submission" as soon as the code is deployed, and until `0066` has run
the database refuses to make one, so run it first.

**Team log and teams for one activity** (migrations `0067_team_stints.sql` and
`0068_activity_teams.sql`). The first keeps a log of who was on which team, so **Form
teams** and the assistant can avoid repeat teammates. The second lets **Form teams** make
teams for one activity without changing the class's. Run `0067`, then `0068`. Running
either again is safe, and `supabase/check_migrations.sql` reports both. The live project
already has both: they ran on Dec 20, numbered 0065 and 0066 before the video migrations
took those numbers.

**Sections inside a course** (migration `0069_sections.sql`). A course can be split into
sections: each student is in one, **Form teams** draws teams inside a section and never
across two, **Roster and teams** shows one section at a time, and each TF can be put on
the sections they lead. Run `0069` after `0068`. Running it again is safe, and
`supabase/check_migrations.sql` reports it. Until it has run the app works as before and
the **Sections** button on the roster is disabled.

**Individual videos** (migration `0072_individual_videos.sql`): lets a Video submission be
handed in by each student instead of each team (`Handed in by` on the activity's Edit page).
Run it in Supabase → SQL Editor after `0071`; running it again is safe. Until it has run the
app works as before, and choosing `Each student` says to run this file.

**Teams for chosen activities and projects** (migration `0073_project_teams.sql`):
**Form teams** can make one set of teams for any mix of activities and project fairs,
which they all run with (and the projects grade) while the class keeps its own. Run it in
Supabase → SQL Editor after `0072`; running it again is safe. Until it has run the app
works as before, and applying teams to a project alone says to run this file.

**Workspaces and the ledger** (migration `0074_workspaces_ledger.sql`): every student gets
a workspace on each project fair, a canvas with docs, notes, links and Claude chats, and
the project's page gets a **Ledger** button showing what each student and team did there.
Run it in Supabase → SQL Editor after `0073`; running it again is safe. Until it has run,
opening a workspace or a ledger says to run this file. Then, for the Claude chats:

1. Run `node scripts/ledger-secret.mjs`. It prints a secret and one SQL statement.
2. In Vercel → Settings → Environment Variables, add the secret as `LEDGER_SERVER_SECRET`,
   and an `ANTHROPIC_API_KEY` if there isn't one. Set a monthly spending limit in the
   Claude Console: any student with a workspace can chat, up to 100 prompts each in 24 hours.
3. Run the SQL statement in Supabase → SQL Editor, then redeploy.

Without these the rest of a workspace works, and a chat says it is not switched on. Tell the
class before you use it: every student accepts a notice saying what is recorded and who
reads it, and what they write in a Claude chat is sent to Anthropic.

**Students choose their own teams** (migration `0075_students_pick_teams.sql`): **Form
teams** gets **Students choose**, which opens empty teams to the class, or to chosen
activities and projects, until a time or until the instructor closes them. Run it in
Supabase → SQL Editor after `0074`; running it again is safe. Until it has run the app works
as before, and opening teams to students says to run this file.

**Replaying a session** (migration `0076_ledger_replay.sql`): a student's ledger can be read
as sessions, and each replayed on the canvas. From then on the text of every logged edit is
kept, so run it before students start: an edit logged earlier replays without its words. Run
it in Supabase → SQL Editor after `0075`; running it again is safe.

**The ledger is kept** (migration `0077_ledger_is_kept.sql`): deleting a project, or taking a
student off the roster, deletes their workspace and keeps the ledger: every prompt, reply and
logged edit, with the student's name. Staff read it under the project's **Ledger**, or under
**Deleted projects** on the Projects list. Run it in Supabase → SQL Editor after `0076`, and
before this version of the app is live: until it has run, those deletes still take the ledger
with them, whatever their dialogs say. Running it again is safe; `0074` can't be run again
after it. Deleting the course deletes its ledgers. Nothing in the app erases one student's:
if one asks for that, it is done by hand in the SQL Editor.

Never put the **`service_role`** key here. It bypasses all security and would
be handed to every visitor.

### 4. Deploy
Click **Deploy** and wait ~1 minute. You'll get a URL like
`collage-team.vercel.app`. Open it — the app should look exactly as it does
locally, reading the same Supabase data.

---

## After the first deploy

**Shipping a change** is just:

```bash
git push
```

Vercel rebuilds and updates the site in about a minute. No other steps.

**Preview deployments:** push a branch instead of `main` and Vercel builds it at
its own temporary URL, without touching the live site. Useful for trying
something risky.

```bash
git switch -c try-something
git push -u origin try-something     # → its own preview URL
```

**Rolling back:** Vercel → **Deployments** → find the last good one → **Promote
to Production**. Faster than fixing forward when something's broken in class.

**A custom domain** (e.g. `checkins.yourdomain.edu`): Vercel → **Settings →
Domains**, add it, and create the DNS record it shows you. Only worth doing once
students will see the URL.

---

## If something goes wrong

| Symptom | Cause |
|---|---|
| "Connect your database" on the live site | The env vars are missing or misspelled. Add them, then **redeploy** — env vars are read at build time, so an existing deployment won't pick them up. |
| Build fails on Vercel but works locally | Nearly always a type error. Run `npm run build` locally — it runs the same checks. |
| App loads but has no data | Check the Supabase URL is the right project, and that the tables exist (`supabase/SETUP.md`). |
| Changes don't appear | Check the deployment actually finished, and that you pushed to `main`. |

---

## Checklist

- [ ] Vercel account, signed up with GitHub
- [ ] Repo imported
- [ ] Both `NEXT_PUBLIC_SUPABASE_*` variables added
- [ ] First deploy succeeded and the URL opens
- [ ] Migrations `0002`, `0003` and `0004` run in Supabase
- [ ] Signed-out `curl` of the REST API returns `[]`
- [ ] Accounts created (a second one makes a placeholder-data sandbox)
