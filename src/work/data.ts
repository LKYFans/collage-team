// Reading and writing drafts and notes. Students write only through
// save_work_draft and add_work_note (0071), which check it's their own work on
// an open assignment and that the bucket is on. Reads follow row-level
// security: a student their own, staff their class's.

import { requireSupabase } from "@/lib/supabaseClient";
import { dbError } from "@/checkins/data";
import type {
  DraftStamp,
  NoteColor,
  StudentWorkSummary,
  WorkCount,
  WorkNote,
} from "./types";

const db = () => requireSupabase();

/** Rows per request: the API returns at most 1,000 at a time. */
const PAGE = 1000;

/** One student's drafts on an assignment, oldest first, without their text. */
export async function loadDraftList(
  activityId: string,
  studentId: string,
): Promise<DraftStamp[]> {
  const out: DraftStamp[] = [];
  // A student keeps at most 2,000 drafts (0071), so this is three requests at most.
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .rpc("work_draft_list", { aid: activityId, sid: studentId })
      .range(from, from + PAGE - 1);
    if (error) throw dbError(error);
    const rows = (data ?? []) as DraftStamp[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** One draft's text. */
export async function loadDraftBody(
  activityId: string,
  studentId: string,
  n: number,
): Promise<string> {
  const { data, error } = await db()
    .from("work_drafts")
    .select("body")
    .eq("activity_id", activityId)
    .eq("student_id", studentId)
    .eq("n", n)
    .maybeSingle();
  if (error) throw dbError(error);
  if (!data)
    throw new Error(`Draft ${n} isn't there any more. Reload and try again.`);
  return (data as { body: string }).body;
}

/** One student's notes on an assignment, oldest first. At most 500 (0071). */
export async function loadNotes(
  activityId: string,
  studentId: string,
): Promise<WorkNote[]> {
  const { data, error } = await db()
    .from("work_notes")
    .select("id,activity_id,student_id,body,color,draft_n,created_at")
    .eq("activity_id", activityId)
    .eq("student_id", studentId)
    .order("created_at");
  if (error) throw dbError(error);
  return (data ?? []) as WorkNote[];
}

/** Keep this text as the next draft. Returns its number (the last one's, when unchanged). */
export async function saveDraft(
  activityId: string,
  body: string,
): Promise<number> {
  const { data, error } = await db().rpc("save_work_draft", {
    aid: activityId,
    body,
  });
  if (error) throw dbError(error);
  return data as number;
}

export async function addNote(
  activityId: string,
  body: string,
  color: NoteColor,
): Promise<WorkNote> {
  const { data, error } = await db().rpc("add_work_note", {
    aid: activityId,
    body,
    color,
  });
  if (error) throw dbError(error);
  return data as WorkNote;
}

/** Per student: how many drafts and notes on an assignment, and when. */
export async function loadWorkSummary(
  activityId: string,
): Promise<StudentWorkSummary[]> {
  const { data, error } = await db().rpc("work_summary", { aid: activityId });
  if (error) throw dbError(error);
  return (data ?? []) as StudentWorkSummary[];
}

/**
 * Per assignment and student of a class: drafts, notes and questions to the
 * tutor (0073). Only rows with any; row-level security decides whose.
 */
export async function loadWorkCounts(courseId: string): Promise<WorkCount[]> {
  const out: WorkCount[] = [];
  // One row per student per assignment they've worked on: past 1,000 in a
  // big class, so in pages, in a fixed order.
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .rpc("class_work_counts", { cid: courseId })
      .order("activity_id")
      .order("student_id")
      .range(from, from + PAGE - 1);
    if (error) throw dbError(error);
    const rows = (data ?? []) as WorkCount[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
