// The teaching team's reads of the Progress tables (0064) and the roster
// around them. Read-only, under RLS: progress_reads_team lets a course's owner
// and its TFs read every team in it, and nobody else. Every list is read a page
// at a time (collage-team's selectAll), so a busy course is never cut off at the
// server's row limit.

import { requireSupabase } from "@/lib/supabaseClient";
import { dbError, selectAll, selectAllIn } from "@/checkins/data";
import type {
  ChatSourceLink,
  CourseRows,
  ProgressChat,
  ProgressMark,
  ProgressMessage,
  ProgressMilestone,
  ProgressSource,
  ProgressTerm,
  ProgressUpload,
  RosterRow,
  TeamRow,
  TeamRows,
} from "./rows";

const db = () => requireSupabase();
type Paged<Row> = PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;
type One<Row> = PromiseLike<{ data: Row | null; error: { message: string } | null }>;

/** A database without 0064: there is nothing to show yet, and the page says why. */
export class ProgressNotInstalledError extends Error {
  constructor() {
    super("This database doesn't record team progress yet: it needs the Progress tables (migration 0064).");
    this.name = "ProgressNotInstalledError";
  }
}

const TABLES = /\bprogress_(terms|projects|milestones|marks|sources|chats|uploads|messages|chat_sources|staff|team_course)\b/;
const MISSING = /does not exist|schema cache|could not find/i;

export async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    if (TABLES.test(m) && MISSING.test(m)) throw new ProgressNotInstalledError();
    throw e;
  }
}

async function one<Row>(q: One<Row>): Promise<Row | null> {
  const res = await q;
  if (res.error) throw dbError(res.error);
  return res.data;
}

// ------------------------------------------------------------------ access

/** Whether the signed-in person teaches this course: its owner, or one of its TFs. */
export async function teachesCourse(courseId: string): Promise<boolean> {
  return Boolean(await one<boolean>(db().rpc("progress_staff", { cid: courseId }) as unknown as One<boolean>));
}

/** The course a team belongs to, or null when there is no such team. */
export async function courseOfTeam(teamId: string): Promise<string | null> {
  return one<string>(db().rpc("progress_team_course", { tid: teamId }) as unknown as One<string>);
}

// ------------------------------------------------------------------ course

/** The course, its weeks, its milestones and its roster. */
export async function readCourse(courseId: string): Promise<CourseRows | null> {
  const [course, term, milestones, roster] = await Promise.all([
    one<CourseRows["course"]>(db().from("courses").select("id,name,code").eq("id", courseId).maybeSingle()),
    one<ProgressTerm>(db().from("progress_terms").select("course_id,week1_starts_on").eq("course_id", courseId).maybeSingle()),
    selectAll<ProgressMilestone>(
      (from, to) =>
        db()
          .from("progress_milestones")
          .select("id,course_id,title,asks,due_at,position")
          .eq("course_id", courseId)
          .order("due_at")
          .order("position")
          .order("id")
          .range(from, to) as unknown as Paged<ProgressMilestone>,
    ),
    selectAll<RosterRow>(
      (from, to) =>
        db()
          .from("students")
          .select("id,name,avatar_tint")
          .eq("course_id", courseId)
          .order("position")
          .order("id")
          .range(from, to) as unknown as Paged<RosterRow>,
    ),
  ]);
  return course ? { course, term, milestones, roster } : null;
}

async function withMembers(teams: { id: string; name: string; position: number }[]): Promise<TeamRow[]> {
  const members = teams.length
    ? await selectAllIn<{ team_id: string; student_id: string }>(
        teams.map((t) => t.id),
        (chunk, from, to) =>
          db()
            .from("team_members")
            .select("team_id,student_id")
            .in("team_id", chunk)
            .order("team_id")
            .order("student_id")
            .range(from, to) as unknown as Paged<{ team_id: string; student_id: string }>,
      )
    : [];
  return teams.map((t) => ({ ...t, memberIds: members.filter((m) => m.team_id === t.id).map((m) => m.student_id) }));
}

/** The teams the class is using now (the course's current team set), in their order. */
export async function readCourseTeams(courseId: string): Promise<TeamRow[]> {
  const c = await one<{ current_team_set_id: string | null }>(
    db().from("courses").select("current_team_set_id").eq("id", courseId).maybeSingle(),
  );
  if (!c?.current_team_set_id) return [];
  const setId = c.current_team_set_id;
  const teams = await selectAll<{ id: string; name: string; position: number }>(
    (from, to) =>
      db()
        .from("teams")
        .select("id,name,position")
        .eq("team_set_id", setId)
        .order("position")
        .order("id")
        .range(from, to) as unknown as Paged<{ id: string; name: string; position: number }>,
  );
  return withMembers(teams);
}

export async function readTeam(teamId: string): Promise<TeamRow | null> {
  const t = await one<{ id: string; name: string; position: number }>(
    db().from("teams").select("id,name,position").eq("id", teamId).maybeSingle(),
  );
  return t ? (await withMembers([t]))[0] : null;
}

// ------------------------------------------------------------------- trail

/**
 * Every team's trail, read in one pass for all of them. `bodies: false` is the
 * course overview: it counts messages and never needs their words, so it
 * doesn't fetch them.
 */
export async function readTrails(teams: TeamRow[], opts: { bodies: boolean }): Promise<TeamRows[]> {
  const ids = teams.map((t) => t.id);
  if (!ids.length) return [];
  const [projects, marks, sources, chats] = await Promise.all([
    selectAllIn<{ team_id: string; title: string }>(
      ids,
      (chunk, from, to) =>
        db().from("progress_projects").select("team_id,title").in("team_id", chunk).order("team_id").range(from, to) as unknown as Paged<{
          team_id: string;
          title: string;
        }>,
    ),
    selectAllIn<ProgressMark>(
      ids,
      (chunk, from, to) =>
        db()
          .from("progress_marks")
          .select("milestone_id,team_id,done_at,claim,note")
          .in("team_id", chunk)
          .order("team_id")
          .order("milestone_id")
          .range(from, to) as unknown as Paged<ProgressMark>,
    ),
    selectAllIn<ProgressSource>(
      ids,
      (chunk, from, to) =>
        db()
          .from("progress_sources")
          .select("id,team_id,kind,authors,year,title,container,volume,issue,pages,doi,url,note,added_by,added_at")
          .in("team_id", chunk)
          .order("added_at")
          .order("id")
          .range(from, to) as unknown as Paged<ProgressSource>,
    ),
    selectAllIn<ProgressChat>(
      ids,
      (chunk, from, to) =>
        db()
          .from("progress_chats")
          .select("id,team_id,student_id,title,claude_url,started_at")
          .in("team_id", chunk)
          .order("started_at")
          .order("id")
          .range(from, to) as unknown as Paged<ProgressChat>,
    ),
  ]);
  const chatIds = chats.map((c) => c.id);
  const [uploads, messages, links] = chatIds.length
    ? await Promise.all([
        selectAllIn<ProgressUpload>(
          chatIds,
          (chunk, from, to) =>
            db()
              .from("progress_uploads")
              .select("id,chat_id,captured_at,via")
              .in("chat_id", chunk)
              .order("id")
              .range(from, to) as unknown as Paged<ProgressUpload>,
        ),
        selectAllIn<ProgressMessage>(
          chatIds,
          (chunk, from, to) =>
            db()
              .from("progress_messages")
              .select(opts.bodies ? "id,chat_id,upload_id,position,role,sent_at,body,redacted_at" : "id,chat_id,upload_id,position,role,sent_at,redacted_at")
              .in("chat_id", chunk)
              .order("chat_id")
              .order("position")
              .order("id")
              .range(from, to) as unknown as Paged<ProgressMessage>,
        ),
        selectAllIn<ChatSourceLink>(
          chatIds,
          (chunk, from, to) =>
            db()
              .from("progress_chat_sources")
              .select("chat_id,source_id")
              .in("chat_id", chunk)
              .order("chat_id")
              .order("source_id")
              .range(from, to) as unknown as Paged<ChatSourceLink>,
        ),
      ])
    : [[], [], []];
  const chatTeam = new Map(chats.map((c) => [c.id, c.team_id]));
  return teams.map((team) => ({
    team,
    project: projects.find((p) => p.team_id === team.id)?.title ?? null,
    marks: marks.filter((k) => k.team_id === team.id),
    sources: sources.filter((s) => s.team_id === team.id),
    chats: chats.filter((c) => c.team_id === team.id),
    uploads: uploads.filter((u) => chatTeam.get(u.chat_id) === team.id),
    messages: messages
      .filter((m) => chatTeam.get(m.chat_id) === team.id)
      .map((m) => (opts.bodies ? m : { ...m, body: null })),
    links: links.filter((l) => chatTeam.get(l.chat_id) === team.id),
  }));
}
