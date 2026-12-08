// Seed the Progress demo (0064) into a DEV database: Team Alpha's trail from
// the designs, laid over a term whose week 7 is this week, plus a Team Beta
// that Team Alpha must not be able to see.
//
//   scripts/local-db.sh                        # a local Supabase with every migration
//   node scripts/dev-seed-progress.ts          # reads the local keys itself
//
// Re-runnable: it deletes the demo course (everything hangs off it) and builds
// it again. Accounts are kept and their passwords reset.
//
// It refuses to write anywhere but a local Supabase. The live collage-team
// project is refused outright, whatever the flags say. A hosted DEV project can
// be seeded with DEV_SEED_ALLOW_REMOTE=1 plus SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY in the environment.
//
// Sign in as ada@dev.collage.test (Team Alpha), eli@dev.collage.test (Team
// Beta) or instructor@dev.collage.test; the password is DEV_SEED_PASSWORD,
// "progress-demo" by default.

import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  DEMO_BETA,
  DEMO_CHATS,
  DEMO_COURSE,
  DEMO_INSTRUCTOR,
  DEMO_MILESTONES,
  DEMO_SOURCES,
  DEMO_STUDENTS,
  DEMO_TEAMS,
  whenToDate,
  type DemoChat,
  type DemoSource,
  type When,
} from "../src/progress/demo.ts";

/** The live project. Never seeded, never written to, by this script. */
const LIVE_PROJECT_REF = "vlomakaktjoertzdqnbz";

function localKeys(): { url: string; key: string } | null {
  try {
    const out = execFileSync("npx", ["--yes", "supabase@2", "--workdir", ".localdev", "status", "-o", "env"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const val = (name: string) => out.match(new RegExp(`^${name}="?([^"\\n]*)"?$`, "m"))?.[1] ?? "";
    const url = val("API_URL");
    const key = val("SERVICE_ROLE_KEY");
    return url && key ? { url, key } : null;
  } catch {
    return null;
  }
}

function target(): { url: string; key: string } {
  const envUrl = process.env.SUPABASE_URL;
  const envKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const t = envUrl && envKey ? { url: envUrl, key: envKey } : localKeys();
  if (!t) {
    throw new Error("No local Supabase found. Start one with scripts/local-db.sh, or set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }
  const host = new URL(t.url).hostname;
  if (t.url.includes(LIVE_PROJECT_REF)) {
    throw new Error(`Refusing: ${t.url} is the live collage-team project.`);
  }
  const local = host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (!local && process.env.DEV_SEED_ALLOW_REMOTE !== "1") {
    throw new Error(`Refusing: ${t.url} is not a local Supabase. For a hosted DEV project, set DEV_SEED_ALLOW_REMOTE=1.`);
  }
  return t;
}

/**
 * The Monday that makes this week teaching week 7, as "YYYY-MM-DD" in local
 * time. The demo's last entry is week 7's Tuesday morning, so before then it
 * goes back a week more (this week is week 8): nothing recorded in the future.
 */
function defaultWeek1(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const iso = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const w1 = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 6 * 7);
  if (whenToDate([7, 1, "10:00"], iso(w1)) > now) w1.setDate(w1.getDate() - 7);
  return iso(w1);
}

async function must<T>(label: string, q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data as T;
}

async function ensureUser(db: SupabaseClient, email: string, name: string, role: "student" | "instructor", password: string) {
  // listUsers pages; the dev database is small, so the first few pages are plenty.
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    const found = data.users.find((u) => u.email?.toLowerCase() === email);
    if (found) {
      const { error: upd } = await db.auth.admin.updateUserById(found.id, { password, email_confirm: true });
      if (upd) throw new Error(`reset ${email}: ${upd.message}`);
      return found.id;
    }
    if (data.users.length < 200) break;
  }
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name, role },
  });
  if (error || !data.user) throw new Error(`create ${email}: ${error?.message}`);
  return data.user.id;
}

async function main() {
  const { url, key } = target();
  const week1 = process.env.DEV_SEED_WEEK1 || defaultWeek1();
  const password = process.env.DEV_SEED_PASSWORD || "progress-demo";
  const at = (w: When) => whenToDate(w, week1).toISOString();
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  console.log(`Seeding the Progress demo into ${url}`);
  console.log(`Week 1 starts ${week1}, so this week is week 7.`);

  // Accounts.
  const instructorUid = await ensureUser(db, DEMO_INSTRUCTOR.email, DEMO_INSTRUCTOR.name, "instructor", password);
  const studentUid = new Map<string, string>();
  for (const s of DEMO_STUDENTS) studentUid.set(s.key, await ensureUser(db, s.email, s.name, "student", password));

  // Start over: the course cascades to the roster, the teams and every progress row.
  await must("delete old demo course", db.from("courses").delete().eq("owner_id", instructorUid).eq("name", DEMO_COURSE.name));

  const [course] = await must<{ id: string }[]>(
    "course",
    db.from("courses").insert({ ...DEMO_COURSE, owner_id: instructorUid }).select("id"),
  );

  const students = await must<{ id: string; email: string }[]>(
    "students",
    db.from("students")
      .insert(DEMO_STUDENTS.map((s, i) => ({ course_id: course.id, name: s.name, email: s.email, user_id: studentUid.get(s.key), position: i })))
      .select("id,email"),
  );
  const sid = new Map(DEMO_STUDENTS.map((s) => [s.key, students.find((r) => r.email === s.email)!.id]));
  const ownerUid = (rosterKey: string) => studentUid.get(rosterKey)!;

  const [set] = await must<{ id: string }[]>(
    "team set",
    db.from("team_sets").insert({ course_id: course.id, name: "Project teams", team_size: 4 }).select("id"),
  );
  await must("current team set", db.from("courses").update({ current_team_set_id: set.id }).eq("id", course.id));

  const teams = await must<{ id: string; name: string }[]>(
    "teams",
    db.from("teams")
      .insert([
        { team_set_id: set.id, name: DEMO_TEAMS.alpha.name, position: 0 },
        { team_set_id: set.id, name: DEMO_TEAMS.beta.name, position: 1 },
      ])
      .select("id,name"),
  );
  const teamId = {
    alpha: teams.find((t) => t.name === DEMO_TEAMS.alpha.name)!.id,
    beta: teams.find((t) => t.name === DEMO_TEAMS.beta.name)!.id,
  };
  await must(
    "team members",
    db.from("team_members").insert(DEMO_STUDENTS.map((s) => ({ team_id: teamId[s.team], student_id: sid.get(s.key) }))),
  );

  // The course's side: the term and its milestones.
  await must("term", db.from("progress_terms").insert({ course_id: course.id, week1_starts_on: week1 }));
  const milestones = await must<{ id: string; title: string }[]>(
    "milestones",
    db.from("progress_milestones")
      .insert(DEMO_MILESTONES.map((m, i) => ({ course_id: course.id, title: m.title, asks: m.asks, due_at: at(m.due), position: i })))
      .select("id,title"),
  );
  const mid = new Map(DEMO_MILESTONES.map((m) => [m.key, milestones.find((r) => r.title === m.title)!.id]));

  // Each team's side.
  await must(
    "projects",
    db.from("progress_projects").insert([
      { team_id: teamId.alpha, title: DEMO_TEAMS.alpha.project },
      { team_id: teamId.beta, title: DEMO_TEAMS.beta.project },
    ]),
  );
  await must(
    "milestone marks",
    db.from("progress_marks").insert(
      DEMO_MILESTONES.filter((m) => m.done).map((m) => ({
        milestone_id: mid.get(m.key),
        team_id: teamId.alpha,
        done_at: at(m.done!.at),
        claim: m.done!.claim ?? "",
        note: m.done!.note ?? "",
      })),
    ),
  );

  const insertSources = async (team: string, list: DemoSource[]) => {
    const rows = await must<{ id: string }[]>(
      "sources",
      db.from("progress_sources")
        .insert(
          list.map((s) => ({
            team_id: team,
            kind: s.kind,
            authors: s.authors,
            year: s.year,
            title: s.title,
            container: s.container ?? "",
            volume: s.volume ?? "",
            issue: s.issue ?? "",
            pages: s.pages ?? "",
            doi: s.doi ?? "",
            url: s.url ?? "",
            note: s.note ?? "",
            added_by: sid.get(s.by) ?? null,
            added_at: at(s.added),
          })),
        )
        .select("id"),
    );
    // PostgREST returns inserted rows in the order sent.
    return new Map(list.map((s, i) => [s.key, rows[i].id]));
  };

  const insertChats = async (team: string, list: DemoChat[], sourceId: Map<string, string>) => {
    let messages = 0;
    for (const c of list) {
      const [chat] = await must<{ id: string }[]>(
        `chat ${c.key}`,
        db.from("progress_chats")
          .insert({
            team_id: team,
            student_id: sid.get(c.owner),
            title: c.title,
            claude_url: `https://claude.ai/chat/demo-${c.key}`,
            started_at: at(c.started),
          })
          .select("id"),
      );
      let position = 0;
      for (const u of c.uploads) {
        const [upload] = await must<{ id: string }[]>(
          `upload for ${c.key}`,
          db.from("progress_uploads").insert({ chat_id: chat.id, captured_at: at(u.at), via: u.via }).select("id"),
        );
        await must(
          `messages for ${c.key}`,
          db.from("progress_messages").insert(
            u.messages.map((m) => ({
              chat_id: chat.id,
              upload_id: upload.id,
              position: position++,
              role: m.role,
              sent_at: at(m.at),
              body: m.redacted ? null : m.text ?? "",
              redacted_at: m.redacted ? at(m.redacted) : null,
              redacted_by: m.redacted ? ownerUid(c.owner) : null,
            })),
          ),
        );
        messages += u.messages.length;
      }
      if (c.sources.length) {
        await must(
          `sources for ${c.key}`,
          db.from("progress_chat_sources").insert(c.sources.map((k) => ({ chat_id: chat.id, source_id: sourceId.get(k) }))),
        );
      }
    }
    return messages;
  };

  const alphaSources = await insertSources(teamId.alpha, DEMO_SOURCES);
  const alphaMessages = await insertChats(teamId.alpha, DEMO_CHATS, alphaSources);
  const betaSources = await insertSources(teamId.beta, DEMO_BETA.sources);
  const betaMessages = await insertChats(teamId.beta, DEMO_BETA.chats, betaSources);

  console.log(
    `Done: ${DEMO_CHATS.length} chats (${alphaMessages} messages) and ${DEMO_SOURCES.length} sources for ${DEMO_TEAMS.alpha.name}; ` +
      `${DEMO_BETA.chats.length} chat (${betaMessages} messages) for ${DEMO_TEAMS.beta.name}.`,
  );
  console.log(`Sign in as ${DEMO_STUDENTS[0].email} / ${password}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
