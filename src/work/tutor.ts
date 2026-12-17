// The AI tutor beside a student's work (AI for students, 0072): asking it,
// and reading the conversation back. Asking goes through /api/student-ai,
// which keeps the question and the answer with the student's own sign-in.
// Reading follows row-level security: a student their own, staff their
// class's.

import type { StudentAiResponse, TutorMessage } from "@/assistant/studentAi";
import { dbError } from "@/checkins/data";
import { type ActiveBuckets, isActive } from "@/buckets/active";
import { requireSupabase } from "@/lib/supabaseClient";

const db = () => requireSupabase();

/** What came back from one question: both lines, or why not (with the question when it was kept). */
export type Asked =
  | { ok: true; question: TutorMessage; answer: TutorMessage }
  | { ok: false; error: string; question?: TutorMessage };

export async function askTutor(
  activityId: string,
  question: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Asked> {
  const { data } = await db().auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    return {
      ok: false,
      error: "Your sign-in has expired. Reload the page and sign in again.",
    };
  }
  let res: Response;
  try {
    res = await fetchImpl("/api/student-ai", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ activityId, question }),
    });
  } catch {
    return {
      ok: false,
      error: "Couldn't reach the server. Check your connection and ask again.",
    };
  }
  let body: StudentAiResponse | null = null;
  try {
    body = (await res.json()) as StudentAiResponse;
  } catch {
    // A host timeout or crash page is HTML, not the route's JSON.
  }
  return body ?? { ok: false, error: "No answer came back. Ask again." };
}

/** Rows per request: the API returns at most 1,000 at a time. */
const PAGE = 1000;

/** One student's conversation with the tutor on an assignment, oldest first. */
export async function loadTutorMessages(
  activityId: string,
  studentId: string,
): Promise<TutorMessage[]> {
  const out: TutorMessage[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from("student_ai_messages")
      .select("id,role,body,question_id,draft_n,created_at")
      .eq("activity_id", activityId)
      .eq("student_id", studentId)
      .order("created_at")
      .order("role")
      .range(from, from + PAGE - 1);
    if (error) throw dbError(error);
    const rows = (data ?? []) as TutorMessage[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** One student's row of student_ai_summary(). */
export interface TutorSummary {
  student_id: string;
  questions: number;
  last_at: string | null;
}

/** Per student on an assignment: how many questions to the tutor. */
export async function loadTutorSummary(
  activityId: string,
): Promise<TutorSummary[]> {
  const { data, error } = await db().rpc("student_ai_summary", {
    aid: activityId,
  });
  if (error) throw dbError(error);
  return (data ?? []) as TutorSummary[];
}

/**
 * Whether a student gets the tutor on an assignment: the class has AI for
 * students (and so On-platform work), and the instructor hasn't turned it
 * off for this one. Undefined student_ai is a database before 0072, where
 * there is no tutor to show, but the bucket can't be on there either.
 */
export function tutorOn(
  buckets: ActiveBuckets | null | undefined,
  studentAi: boolean | null | undefined,
): boolean {
  return isActive(buckets, "ai_for_students") && studentAi !== false;
}

/** Pairs each question with its answer (null when none came back), oldest first. */
export function exchanges(
  messages: readonly TutorMessage[],
): { question: TutorMessage; answer: TutorMessage | null }[] {
  const answers = new Map(
    messages
      .filter((m) => m.role === "tutor" && m.question_id)
      .map((m) => [m.question_id as string, m]),
  );
  return messages
    .filter((m) => m.role === "student")
    .map((q) => ({ question: q, answer: answers.get(q.id) ?? null }));
}
