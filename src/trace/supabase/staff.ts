// The teaching team's half of the dev-database adapter: the course overview, a
// team's timeline and chats, and one chat in full, read from the 0064 tables
// under RLS. Read-only. src/trace/index.ts composes it with the student half
// (./student.ts) via composeTraceData.
//
// The database decides who reads what (progress_reads_team, progress_reads_chat:
// a course's owner and its TFs read every team in it, and only included
// chats). This file adds the read model's rules on top, through the same
// mapping the student half uses (rows.ts), and says "no access" plainly: a
// team or course the signed-in person doesn't teach is a TraceAccessError,
// never an empty page that looks like a team with nothing recorded.
//
//   createSupabaseStaffReads()                         the app's signed-in client
//   createSupabaseStaffReads({ client, now })          tests: a signed-in client, a fixed today

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabase } from "@/lib/supabaseClient";
import { selectAll, selectAllIn } from "@/checkins/data";
import { TraceAccessError, type StaffTraceReads } from "../data";
import type { ChatSummary, ChatThread, IsoTime, StaffCourseProgress, StaffTeamProgressView } from "../types";
import {
  COLUMNS,
  chatSummaryOf,
  courseOf,
  guarded,
  integrityOf,
  partsOf,
  rosterIdsByUser,
  rowsOf,
  visibleSourceIds,
  type ChatSourceRow,
  type CourseRow,
  type MilestoneLinkRow,
  type ProgressChatRow,
  type ProgressMarkRow,
  type ProgressMessageRow,
  type ProgressMessageStub,
  type ProgressMilestoneRow,
  type ProgressSourceRow,
  type ProgressSubmissionRow,
  type ProgressTermRow,
  type ProgressUploadRow,
  type RosterRow,
} from "./rows";
import { teamChats, teamProgressView, teamSummary, type StaffCourse, type StaffTeamRows } from "./staffViews";

export interface SupabaseStaffOptions {
  /** The signed-in client. Default: the app's. */
  client?: () => SupabaseClient;
  /** "Today" for statuses and asOf. Default: the clock. */
  now?: () => IsoTime;
}

/** A team page asks for its timeline and its chats together; one read serves both for a few seconds. */
const REUSE_MS = 5_000;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type TeamRow = { id: string; name: string };

export function createSupabaseStaffReads(opts: SupabaseStaffOptions = {}): StaffTraceReads {
  const db = opts.client ?? requireSupabase;
  const clock = opts.now ?? (() => new Date().toISOString());
  const recent = new Map<string, { at: number; read: Promise<{ courseId: string; course: StaffCourse; trail: StaffTeamRows }> }>();

  // ---------------------------------------------------------------- access

  /** The course, its weeks and milestones, for its owner or a TF; anyone else is refused. */
  async function courseFor(courseId: string, now: IsoTime): Promise<{ row: CourseRow; course: StaffCourse }> {
    const refuse = () => new TraceAccessError("You don't teach this course.");
    if (!uuid.test(courseId)) throw refuse();
    if (!(await rowsOf<boolean | null>(db().rpc("progress_staff", { cid: courseId })))) throw refuse();
    const [row, term, milestones] = await Promise.all([
      rowsOf<CourseRow | null>(db().from("courses").select(COLUMNS.course).eq("id", courseId).maybeSingle()),
      rowsOf<ProgressTermRow | null>(db().from("progress_terms").select(COLUMNS.term).eq("course_id", courseId).maybeSingle()),
      selectAll<ProgressMilestoneRow>((from, to) =>
        db().from("progress_milestones").select(COLUMNS.milestone).eq("course_id", courseId).order("position").order("id").range(from, to),
      ),
    ]);
    if (!row) throw refuse();
    return { row, course: { course: courseOf(row, term, milestones, now), milestones } };
  }

  // ----------------------------------------------------------------- trails

  /**
   * Every team's trail, read in one pass for all of them. Message text is
   * never read here: the overview and a team's lists only count messages.
   */
  async function trails(courseId: string, teams: TeamRow[]): Promise<StaffTeamRows[]> {
    const ids = teams.map((t) => t.id);
    if (ids.length === 0) return [];
    const [members, projects, marks, submissions, sources, chats, milestoneLinks] = await Promise.all([
      selectAllIn<{ team_id: string; student_id: string }>(ids, (chunk, from, to) =>
        db().from("team_members").select("team_id,student_id").in("team_id", chunk).order("team_id").order("student_id").range(from, to),
      ),
      selectAllIn<{ team_id: string; title: string }>(ids, (chunk, from, to) =>
        db().from("progress_projects").select("team_id,title").in("team_id", chunk).order("team_id").range(from, to),
      ),
      selectAllIn<ProgressMarkRow>(ids, (chunk, from, to) =>
        db().from("progress_marks").select(COLUMNS.mark).in("team_id", chunk).order("team_id").order("milestone_id").range(from, to),
      ),
      selectAllIn<ProgressSubmissionRow>(ids, (chunk, from, to) =>
        db().from("progress_submissions").select(COLUMNS.submission).in("team_id", chunk).order("submitted_at").order("id").range(from, to),
      ),
      selectAllIn<ProgressSourceRow>(ids, (chunk, from, to) =>
        db().from("progress_sources").select(COLUMNS.source).in("team_id", chunk).order("added_at").order("id").range(from, to),
      ),
      // RLS gives staff included chats only; asked for explicitly all the same.
      selectAllIn<ProgressChatRow>(ids, (chunk, from, to) =>
        db().from("progress_chats").select(COLUMNS.chat).in("team_id", chunk).eq("decision", "include")
          .order("started_at").order("id").range(from, to),
      ),
      selectAllIn<MilestoneLinkRow>(ids, (chunk, from, to) =>
        db().from("progress_milestone_links").select(COLUMNS.milestoneLink).in("team_id", chunk)
          .order("team_id").order("milestone_id").order("chat_id").order("source_id").range(from, to),
      ),
    ]);
    const chatIds = chats.map((c) => c.id);
    const none = <R,>(): Promise<R[]> => Promise.resolve([]);
    const studentIds = [...new Set(members.map((m) => m.student_id))];
    const [uploads, messages, chatSources, roster, rosterByUser] = await Promise.all([
      chatIds.length
        ? selectAllIn<ProgressUploadRow>(chatIds, (chunk, from, to) =>
            db().from("progress_uploads").select(COLUMNS.upload).in("chat_id", chunk).order("chat_id").order("captured_at").order("id").range(from, to),
          )
        : none<ProgressUploadRow>(),
      chatIds.length
        ? selectAllIn<ProgressMessageStub>(chatIds, (chunk, from, to) =>
            db().from("progress_messages").select(COLUMNS.messageStub).in("chat_id", chunk).order("chat_id").order("position").range(from, to),
          )
        : none<ProgressMessageStub>(),
      chatIds.length
        ? selectAllIn<ChatSourceRow>(chatIds, (chunk, from, to) =>
            db().from("progress_chat_sources").select(COLUMNS.chatSource).in("chat_id", chunk).order("chat_id").order("source_id").range(from, to),
          )
        : none<ChatSourceRow>(),
      studentIds.length
        ? selectAllIn<RosterRow>(studentIds, (chunk, from, to) =>
            db().from("students").select(COLUMNS.roster).in("id", chunk).order("position").order("id").range(from, to),
          )
        : Promise.resolve([] as RosterRow[]),
      rosterIdsByUser(db(), courseId, submissions.map((s) => s.submitted_by)),
    ]);
    const chatTeam = new Map(chats.map((c) => [c.id, c.team_id]));
    const ofChat = <R extends { chat_id: string }>(rows: R[], teamId: string) => rows.filter((r) => chatTeam.get(r.chat_id) === teamId);
    return teams.map((team) => {
      const memberIds = new Set(members.filter((m) => m.team_id === team.id).map((m) => m.student_id));
      return {
        team,
        project: projects.find((p) => p.team_id === team.id)?.title ?? null,
        roster: roster.filter((r) => memberIds.has(r.id)),
        marks: marks.filter((k) => k.team_id === team.id),
        submissions: submissions.filter((s) => s.team_id === team.id),
        sources: sources.filter((s) => s.team_id === team.id),
        chats: chats.filter((c) => c.team_id === team.id),
        uploads: ofChat(uploads, team.id),
        messages: ofChat(messages, team.id),
        chatSources: ofChat(chatSources, team.id),
        milestoneLinks: milestoneLinks.filter((l) => l.team_id === team.id),
        rosterByUser,
      };
    });
  }

  /** One team, for a team page: refused unless the signed-in person teaches its course. */
  function team(teamId: string): Promise<{ courseId: string; course: StaffCourse; trail: StaffTeamRows }> {
    const hit = recent.get(teamId);
    if (hit && Date.now() - hit.at < REUSE_MS) return hit.read;
    const read = guarded(async () => {
      if (!uuid.test(teamId)) throw new TraceAccessError();
      const courseId = await rowsOf<string | null>(db().rpc("progress_team_course", { tid: teamId }));
      if (!courseId) throw new TraceAccessError();
      // Whether the team exists in a course they don't teach is not theirs to know: one refusal for both.
      const { course } = await courseFor(courseId, clock()).catch((e: unknown) => {
        throw e instanceof TraceAccessError ? new TraceAccessError() : e;
      });
      const row = await rowsOf<TeamRow | null>(db().from("teams").select("id,name").eq("id", teamId).maybeSingle());
      if (!row) throw new TraceAccessError();
      const [trail] = await trails(courseId, [row]);
      return { courseId, course, trail };
    });
    recent.set(teamId, { at: Date.now(), read });
    read.catch(() => recent.delete(teamId));
    return read;
  }

  return {
    staffCourseProgress: (courseId) =>
      guarded(async (): Promise<StaffCourseProgress> => {
        const now = clock();
        const { row, course } = await courseFor(courseId, now);
        // The teams the class is using now: the course's current team set, in its order.
        const teams = row.current_team_set_id
          ? await selectAll<TeamRow>((from, to) =>
              db().from("teams").select("id,name").eq("team_set_id", row.current_team_set_id!).order("position").order("id").range(from, to),
            )
          : [];
        const all = await trails(courseId, teams);
        return { course: course.course, teams: all.map((t) => teamSummary(course, t, now)), asOf: now };
      }),

    staffTeamProgress: (teamId) =>
      guarded(async (): Promise<StaffTeamProgressView> => {
        const { course, trail } = await team(teamId);
        return teamProgressView(course, trail, clock());
      }),

    staffTeamChats: (teamId) => guarded(async (): Promise<ChatSummary[]> => teamChats((await team(teamId)).trail)),

    staffChat: (teamId, chatId) =>
      guarded(async (): Promise<ChatThread | null> => {
        const { trail } = await team(teamId);
        if (!uuid.test(chatId)) return null;
        const chat = await rowsOf<ProgressChatRow | null>(
          db().from("progress_chats").select(COLUMNS.chat).eq("id", chatId).eq("team_id", teamId).eq("decision", "include").maybeSingle(),
        );
        if (!chat) return null;
        const [uploads, messages, chatSources] = await Promise.all([
          selectAll<ProgressUploadRow>((from, to) =>
            db().from("progress_uploads").select(COLUMNS.upload).eq("chat_id", chatId).order("captured_at").order("id").range(from, to),
          ),
          selectAll<ProgressMessageRow>((from, to) =>
            db().from("progress_messages").select(COLUMNS.message).eq("chat_id", chatId).order("position").range(from, to),
          ),
          selectAll<ChatSourceRow>((from, to) =>
            db().from("progress_chat_sources").select(COLUMNS.chatSource).eq("chat_id", chatId).order("source_id").range(from, to),
          ),
        ]);
        return {
          ...chatSummaryOf(chat, messages, chatSources, visibleSourceIds(trail.sources)),
          parts: partsOf(uploads, messages),
          ...(chat.claude_url ? { claudeUrl: chat.claude_url } : {}),
          integrity: await integrityOf(messages, uploads),
        };
      }),
  };
}
