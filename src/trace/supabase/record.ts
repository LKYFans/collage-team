// StudentRecord and CoursePlanning on the dev database (0064, 0071), under
// RLS. The student writes go through 0071's functions, which file a source
// as the caller, on their own team, and link only their own chats; a project
// name and a hand-in are plain inserts the policies allow (0064, 0071). The
// plan is the course owner's, through 0064's owner policies; a TF reads it.

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabase } from "@/lib/supabaseClient";
import { selectAll, selectAllIn } from "@/checkins/data";
import { TraceAccessError } from "../data";
import {
  RecordError,
  cleanHandIn,
  cleanMilestone,
  cleanProjectTitle,
  cleanSource,
  cleanTerm,
  planOrder,
  type CoursePlan,
  type CoursePlanning,
  type StudentRecord,
} from "../record";
import { COLUMNS, deliverableOf, guarded, iso, rowsOf, type ProgressMilestoneRow, type ProgressTermRow } from "./rows";
import { signedInStudent, type Me } from "./student";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The database's own refusals, worded for a person; anything else is a plain failure. */
const OWN_WORDS = [
  /A file needs its name and its fingerprint/,
  /Only own evidence carries a file/,
  /Say what the source is/,
  /That link or file name is too long/,
  /You can only link your own chats on the record/,
  /You can only link sources to your own chats/,
  /That source isn't on your team's record/,
  /You can only add to your own team's record/,
  /Teams have handed work in for this milestone, so it can't be deleted/,
  /That milestone belongs to another course/,
];

function refusal(error: { message: string }, otherwise: string): Error {
  for (const w of OWN_WORDS) {
    const m = error.message.match(w);
    if (m) return new RecordError(`${m[0]}.`);
  }
  if (/row-level security|permission denied/i.test(error.message)) return new RecordError(otherwise);
  return new Error(error.message);
}

export interface SupabaseRecordOptions {
  client?: () => SupabaseClient;
  /** Which enrolment, for someone on more than one course (a roster id). Default: their newest with a team. */
  studentId?: string | null;
}

export function createSupabaseRecord(opts: SupabaseRecordOptions = {}): StudentRecord {
  const db = opts.client ?? requireSupabase;
  let me: Promise<Me> | null = null;
  const whoAmI = (): Promise<Me> => {
    if (opts.studentId === null) return Promise.reject(new TraceAccessError("Only students add to a team's record."));
    me ??= signedInStudent(db(), opts.studentId, "Only students add to a team's record.").catch((e: unknown) => {
      me = null;
      throw e;
    });
    return me;
  };
  const ids = (...xs: string[]) => {
    if (!xs.every((x) => uuid.test(x))) throw new RecordError("That isn't on your team's record.");
  };

  return {
    addSource: (input) =>
      guarded(async () => {
        const s = cleanSource(input);
        ids(...s.chatIds);
        const m = await whoAmI();
        const { data, error } = await db().rpc("add_progress_source", {
          team: m.team.id,
          source: {
            kind: s.kind, recorded: s.recorded, doi: s.doi ?? null, url: s.url ?? null, note: s.note ?? null,
            short: s.short ?? null, summary: s.summary ?? null, file_name: s.file?.name ?? null, file_sha256: s.file?.sha256 ?? null,
          },
          chats: s.chatIds,
        });
        if (error) throw refusal(error, "You can only add to your own team's record.");
        return data as string;
      }),

    linkSource: (chatId, sourceId) =>
      guarded(async () => {
        ids(chatId, sourceId);
        await whoAmI();
        const { error } = await db().rpc("link_progress_source", { chat: chatId, source: sourceId });
        if (error) throw refusal(error, "You can only link sources to your own chats.");
      }),

    unlinkSource: (chatId, sourceId) =>
      guarded(async () => {
        ids(chatId, sourceId);
        await whoAmI();
        const { error } = await db().rpc("unlink_progress_source", { chat: chatId, source: sourceId });
        if (error) throw refusal(error, "You can only link sources to your own chats.");
      }),

    nameProject: (title) =>
      guarded(async () => {
        const t = cleanProjectTitle(title);
        const m = await whoAmI();
        const { error } = await db().from("progress_projects").upsert({ team_id: m.team.id, title: t }, { onConflict: "team_id" });
        if (error) throw refusal(error, "Only your team can name its project.");
      }),

    handIn: (milestoneId, body) =>
      guarded(async () => {
        const text = cleanHandIn(body);
        if (!uuid.test(milestoneId)) throw new RecordError("That milestone isn't on your course.");
        const m = await whoAmI();
        const ms = await rowsOf<{ id: string } | null>(
          db().from("progress_milestones").select("id").eq("id", milestoneId).eq("course_id", m.course.id).maybeSingle(),
        );
        if (!ms) throw new RecordError("That milestone isn't on your course.");
        const { error } = await db().from("progress_submissions").insert({ milestone_id: milestoneId, team_id: m.team.id, body: text });
        if (error) throw refusal(error, "You can only hand in for your own team.");
      }),
  };
}

export interface SupabasePlanningOptions {
  client?: () => SupabaseClient;
}

export function createSupabaseCoursePlanning(opts: SupabasePlanningOptions = {}): CoursePlanning {
  const db = opts.client ?? requireSupabase;
  const notYours = () => new RecordError("Only the course's instructor can change its plan.");

  /** The course, if the signed-in person teaches it; `edit` also needs them to run it. */
  async function access(courseId: string, edit = false): Promise<{ canEdit: boolean }> {
    const refuse = () => new TraceAccessError("You don't teach this course.");
    if (!uuid.test(courseId)) throw refuse();
    const [staff, owner] = await Promise.all([
      rowsOf<boolean | null>(db().rpc("progress_staff", { cid: courseId })),
      rowsOf<boolean | null>(db().rpc("progress_owner", { cid: courseId })),
    ]);
    if (!staff) throw refuse();
    if (edit && !owner) throw notYours();
    return { canEdit: !!owner };
  }

  return {
    coursePlan: (courseId) =>
      guarded(async (): Promise<CoursePlan> => {
        const { canEdit } = await access(courseId);
        const [term, milestones] = await Promise.all([
          rowsOf<ProgressTermRow | null>(db().from("progress_terms").select(COLUMNS.term).eq("course_id", courseId).maybeSingle()),
          selectAll<ProgressMilestoneRow>((from, to) =>
            db().from("progress_milestones").select(COLUMNS.milestone).eq("course_id", courseId).order("position").order("id").range(from, to),
          ),
        ]);
        const handedIn = await selectAllIn<{ milestone_id: string; team_id: string }>(milestones.map((m) => m.id), (chunk, from, to) =>
          db().from("progress_submissions").select("milestone_id,team_id").in("milestone_id", chunk).order("milestone_id").order("id").range(from, to),
        );
        const teamsFor = (id: string) => new Set(handedIn.filter((h) => h.milestone_id === id).map((h) => h.team_id)).size;
        const share = term?.own_evidence_share;
        return {
          courseId,
          weekOneMonday: term?.week1_starts_on ?? null,
          ownEvidenceShare: share === null || share === undefined ? null : Number(share),
          milestones: planOrder(
            milestones.map((m) => ({
              id: m.id, deliverable: deliverableOf(m.deliverable), title: m.title, asks: m.asks,
              due: m.due_at ? iso(m.due_at) : null, handedIn: teamsFor(m.id),
            })),
          ),
          canEdit,
        };
      }),

    saveTerm: (courseId, term) =>
      guarded(async () => {
        const t = cleanTerm(term);
        await access(courseId, true);
        const { error } = await db()
          .from("progress_terms")
          .upsert(
            { course_id: courseId, week1_starts_on: t.weekOneMonday, own_evidence_share: t.ownEvidenceShare, updated_at: new Date().toISOString() },
            { onConflict: "course_id" },
          );
        if (error) throw refusal(error, notYours().message);
      }),

    saveMilestone: (courseId, draft) =>
      guarded(async () => {
        const m = cleanMilestone(draft);
        if (m.id && !uuid.test(m.id)) throw new RecordError("That milestone isn't on this course.");
        await access(courseId, true);
        const row = { deliverable: m.deliverable, title: m.title, asks: m.asks, due_at: m.due };
        if (m.id) {
          const { data, error } = await db().from("progress_milestones").update(row).eq("id", m.id).eq("course_id", courseId).select("id");
          if (error) throw refusal(error, notYours().message);
          if (!data?.length) throw new RecordError("That milestone isn't on this course.");
          return m.id;
        }
        const last = await rowsOf<{ position: number }[]>(
          db().from("progress_milestones").select("position").eq("course_id", courseId).order("position", { ascending: false }).limit(1),
        );
        const { data, error } = await db()
          .from("progress_milestones")
          .insert({ course_id: courseId, ...row, position: (last[0]?.position ?? 0) + 1 })
          .select("id")
          .single();
        if (error) throw refusal(error, notYours().message);
        return (data as { id: string }).id;
      }),

    deleteMilestone: (courseId, milestoneId) =>
      guarded(async () => {
        if (!uuid.test(milestoneId)) throw new RecordError("That milestone isn't on this course.");
        await access(courseId, true);
        const { data, error } = await db().from("progress_milestones").delete().eq("id", milestoneId).eq("course_id", courseId).select("id");
        if (error) throw refusal(error, notYours().message);
        if (!data?.length) throw new RecordError("That milestone isn't on this course.");
      }),
  };
}
