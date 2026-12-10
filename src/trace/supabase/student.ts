// The student half of the dev-database adapter: the signed-in student's
// Progress tab and their own chats, read from the 0064 tables under RLS, and
// the two things they change here: redacting a message in a chat of their own,
// and deleting a chat of their own from the record (0069).
//
// RLS decides what comes back (a team's trail for its members; a chat's words
// for its author). This file adds the read model's rules on top: only included
// chats are on the timeline or in the chat list, a student lists and opens only
// their own chats, and a redacted message never carries text.
//
//   createSupabaseStudentReads()                         the app's signed-in client
//   createSupabaseStudentReads({ client, now })          tests: a signed-in client, a fixed today

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabase } from "@/lib/supabaseClient";
import { dbError, selectAll, selectAllIn } from "@/checkins/data";
import { TraceAccessError, type StudentTraceReads } from "../data";
import type { ChatSummary, ChatThread, IsoTime, StudentProgressView } from "../types";
import {
  COLUMNS,
  chatSummaryOf,
  courseOf,
  guarded,
  integrityOf,
  iso,
  partsOf,
  personOf,
  rosterIdsByUser,
  rowsOf,
  teamOf,
  timelineOf,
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

export interface SupabaseStudentOptions {
  /** The signed-in client. Default: the app's. */
  client?: () => SupabaseClient;
  /** "Today" for statuses and asOf. Default: the clock. */
  now?: () => IsoTime;
  /**
   * Which of the signed-in person's enrolments (a students.id), for someone on
   * more than one course. Default: their most recent one with a team.
   */
  studentId?: string;
}

/** Who is asking: their roster row, course and current team. */
export interface Me {
  student: RosterRow;
  course: CourseRow;
  team: { id: string; name: string };
  /** The team's roster rows, in roster order. */
  roster: RosterRow[];
}

/**
 * The signed-in person's roster row, course and current team, or
 * TraceAccessError. `studentId` picks one enrolment for someone on more than
 * one course; by default, their most recent one with a team. The database
 * checks the session again on every read (RLS): this only decides whose
 * record to build or add to.
 */
export async function signedInStudent(db: SupabaseClient, studentId?: string, notStudent = "Only students have a Progress tab."): Promise<Me> {
  const { data, error } = await db.auth.getSession();
  const uid = data?.session?.user?.id;
  if (error || !uid) throw new TraceAccessError("Sign in to see your progress.");

  let q = db.from("students").select(`${COLUMNS.roster},course_id,created_at`).eq("user_id", uid);
  if (studentId) q = q.eq("id", studentId);
  const enrolments = await rowsOf<(RosterRow & { course_id: string; created_at: string })[]>(q.order("created_at", { ascending: false }).order("id"));
  if (!enrolments?.length) throw new TraceAccessError(notStudent);

  for (const s of enrolments) {
    const course = await rowsOf<CourseRow | null>(db.from("courses").select(COLUMNS.course).eq("id", s.course_id).maybeSingle());
    if (!course?.current_team_set_id) continue;
    const teams = await rowsOf<{ id: string; name: string }[]>(
      db.from("teams").select("id,name").eq("team_set_id", course.current_team_set_id).order("position").order("id"),
    );
    const mine = await rowsOf<{ team_id: string }[]>(
      db.from("team_members").select("team_id").eq("student_id", s.id).in("team_id", teams.map((t) => t.id)),
    );
    const team = teams.find((t) => mine.some((m) => m.team_id === t.id));
    if (!team) continue;
    const memberIds = (await rowsOf<{ student_id: string }[]>(db.from("team_members").select("student_id").eq("team_id", team.id))).map(
      (m) => m.student_id,
    );
    const roster = await rowsOf<RosterRow[]>(
      db.from("students").select(COLUMNS.roster).in("id", memberIds).order("position").order("id"),
    );
    return { student: s, course, team, roster };
  }
  throw new TraceAccessError("You're not on a team yet.");
}

export function createSupabaseStudentReads(opts: SupabaseStudentOptions = {}): StudentTraceReads {
  const db = opts.client ?? requireSupabase;
  const clock = opts.now ?? (() => new Date().toISOString());
  let me: Promise<Me> | null = null;

  /** The signed-in student, worked out once per adapter. */
  function whoAmI(): Promise<Me> {
    me ??= signedInStudent(db(), opts.studentId).catch((e: unknown) => {
      me = null;
      throw e;
    });
    return me;
  }


  /** The team's sources (to know which a chat may still point at). */
  const teamSources = (teamId: string) =>
    selectAll<ProgressSourceRow>((from, to) =>
      db().from("progress_sources").select(COLUMNS.source).eq("team_id", teamId).order("added_at").order("id").range(from, to),
    );

  /** One of my own included chats, or null. */
  async function myChat(m: Me, chatId: string): Promise<ProgressChatRow | null> {
    return rowsOf<ProgressChatRow | null>(
      db()
        .from("progress_chats")
        .select(COLUMNS.chat)
        .eq("id", chatId)
        .eq("student_id", m.student.id)
        .eq("team_id", m.team.id)
        .eq("decision", "include")
        .maybeSingle(),
    );
  }

  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  return {
    studentProgress: () =>
      guarded(async (): Promise<StudentProgressView> => {
        const now = clock();
        const m = await whoAmI();
        const teamId = m.team.id;
        const [term, project, milestones, marks, submissions, sources, chats, milestoneLinks] = await Promise.all([
          rowsOf<ProgressTermRow | null>(db().from("progress_terms").select(COLUMNS.term).eq("course_id", m.course.id).maybeSingle()),
          rowsOf<{ title: string } | null>(db().from("progress_projects").select("title").eq("team_id", teamId).maybeSingle()),
          selectAll<ProgressMilestoneRow>((from, to) =>
            db().from("progress_milestones").select(COLUMNS.milestone).eq("course_id", m.course.id)
              .order("position").order("id").range(from, to),
          ),
          selectAll<ProgressMarkRow>((from, to) =>
            db().from("progress_marks").select(COLUMNS.mark).eq("team_id", teamId).order("milestone_id").range(from, to),
          ),
          selectAll<ProgressSubmissionRow>((from, to) =>
            db().from("progress_submissions").select(COLUMNS.submission).eq("team_id", teamId)
              .order("submitted_at").order("id").range(from, to),
          ),
          teamSources(teamId),
          selectAll<ProgressChatRow>((from, to) =>
            db().from("progress_chats").select(COLUMNS.chat).eq("team_id", teamId).order("started_at").order("id").range(from, to),
          ),
          selectAll<MilestoneLinkRow>((from, to) =>
            db().from("progress_milestone_links").select(COLUMNS.milestoneLink).eq("team_id", teamId)
              .order("milestone_id").order("chat_id").order("source_id").range(from, to),
          ),
        ]);
        const included = chats.filter((c) => c.decision === "include");
        const mineIds = chats.filter((c) => c.student_id === m.student.id).map((c) => c.id);
        const [chatSources, rosterByUser, lastScan] = await Promise.all([
          selectAllIn<ChatSourceRow>(included.map((c) => c.id), (ids, from, to) =>
            db().from("progress_chat_sources").select(COLUMNS.chatSource).in("chat_id", ids).order("chat_id").order("source_id").range(from, to),
          ),
          rosterIdsByUser(db(), m.course.id, submissions.map((s) => s.submitted_by)),
          // When my Collage Capture last scanned: my own captures, included or not yet decided.
          mineIds.length
            ? rowsOf<{ captured_at: IsoTime }[]>(
                db().from("progress_uploads").select("captured_at").in("chat_id", mineIds).eq("via", "capture_extension")
                  .order("captured_at", { ascending: false }).limit(1),
              )
            : Promise.resolve([] as { captured_at: IsoTime }[]),
        ]);
        const course = courseOf(m.course, term, milestones, now);
        const entries = timelineOf(
          {
            course,
            memberIds: new Set(m.roster.map((r) => r.id)),
            milestones,
            marks,
            submissions,
            sources,
            chats: included,
            chatSources,
            milestoneLinks,
            rosterByUser,
          },
          now,
        );
        return {
          course,
          team: teamOf(m.team, project?.title ?? null, m.roster),
          me: personOf(m.student),
          entries,
          // From the assistant layer; none without AI.
          insights: [],
          lastScanAt: iso(lastScan[0]?.captured_at ?? null),
          asOf: now,
        };
      }),

    studentChats: () =>
      guarded(async (): Promise<ChatSummary[]> => {
        const m = await whoAmI();
        const chats = await selectAll<ProgressChatRow>((from, to) =>
          db().from("progress_chats").select(COLUMNS.chat).eq("team_id", m.team.id).eq("student_id", m.student.id)
            .eq("decision", "include").order("started_at").order("id").range(from, to),
        );
        if (chats.length === 0) return [];
        const ids = chats.map((c) => c.id);
        const [messages, chatSources, sources] = await Promise.all([
          selectAllIn<ProgressMessageStub>(ids, (chunk, from, to) =>
            db().from("progress_messages").select(COLUMNS.messageStub).in("chat_id", chunk).order("chat_id").order("position").range(from, to),
          ),
          selectAllIn<ChatSourceRow>(ids, (chunk, from, to) =>
            db().from("progress_chat_sources").select(COLUMNS.chatSource).in("chat_id", chunk).order("chat_id").order("source_id").range(from, to),
          ),
          teamSources(m.team.id),
        ]);
        const visible = visibleSourceIds(sources);
        return chats
          .map((c) => chatSummaryOf(c, messages, chatSources, visible))
          .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt) || a.id.localeCompare(b.id));
      }),

    studentChat: (chatId) =>
      guarded(async (): Promise<ChatThread | null> => {
        if (!uuid.test(chatId)) return null;
        const m = await whoAmI();
        const chat = await myChat(m, chatId);
        if (!chat) return null;
        const [uploads, messages, chatSources, sources] = await Promise.all([
          selectAll<ProgressUploadRow>((from, to) =>
            db().from("progress_uploads").select(COLUMNS.upload).eq("chat_id", chatId).order("captured_at").order("id").range(from, to),
          ),
          selectAll<ProgressMessageRow>((from, to) =>
            db().from("progress_messages").select(COLUMNS.message).eq("chat_id", chatId).order("position").range(from, to),
          ),
          selectAll<ChatSourceRow>((from, to) =>
            db().from("progress_chat_sources").select(COLUMNS.chatSource).eq("chat_id", chatId).order("source_id").range(from, to),
          ),
          teamSources(m.team.id),
        ]);
        return {
          ...chatSummaryOf(chat, messages, chatSources, visibleSourceIds(sources)),
          parts: partsOf(uploads, messages),
          ...(chat.claude_url ? { claudeUrl: chat.claude_url } : {}),
          integrity: await integrityOf(messages, uploads),
        };
      }),

    redactMessage: (chatId, messageId) =>
      guarded(async (): Promise<void> => {
        const refuse = () => new TraceAccessError("You can only redact messages in your own chats.");
        if (!uuid.test(chatId) || !uuid.test(messageId)) throw refuse();
        const m = await whoAmI();
        const chat = await myChat(m, chatId);
        if (!chat) throw refuse();
        const msg = await rowsOf<{ id: string } | null>(
          db().from("progress_messages").select("id").eq("id", messageId).eq("chat_id", chatId).maybeSingle(),
        );
        if (!msg) throw refuse();
        const { error } = await db().rpc("redact_progress_message", { mid: messageId });
        if (error) {
          if (/only the person whose chat/i.test(error.message)) throw refuse();
          throw dbError(error);
        }
      }),

    deleteChat: (chatId) =>
      guarded(async (): Promise<void> => {
        const refuse = () => new TraceAccessError("You can only delete your own chats.");
        if (!uuid.test(chatId)) throw refuse();
        const m = await whoAmI();
        // Only a chat of my own that's on the record; the database checks again.
        if (!(await myChat(m, chatId))) throw refuse();
        const { error } = await db().rpc("delete_progress_chat", { cid: chatId });
        if (error) {
          if (/only the person whose chat|isn't there any more/i.test(error.message)) throw refuse();
          throw dbError(error);
        }
      }),
  };
}
