// Who is asking, checked against Supabase with their own sign-in.
//
// The token the browser sends is the instructor's session, so the course row
// is read AS her, through the same row-level security as everything else. The
// server holds no key that could read past that — there is no service-role key
// anywhere in this app, and the assistant does not need one.
//
// Owner only — and owning is necessary, not sufficient: any account can make a
// course (0028), so allowList.ts decides who may spend the key at all. Owner,
// because every change the assistant can draft is a roster write, and
// roster writes are the owner's alone in RLS (Capabilities.manageRoster). A TF
// let in here could draft and preview a change that would then fail on Apply,
// which is the "control that always fails" the faculty app avoids everywhere.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { TutorMessage } from "../studentAi";
import type { AiAccess } from "./allowList";
import type { Verified } from "./handle";
import { TutorRefusal, type StudentAiDeps } from "./studentAiHandle";

export function supabaseVerifier(url: string, anonKey: string) {
  return async (token: string, courseId: string): Promise<Verified> => {
    const sb = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: auth, error: authError } = await sb.auth.getUser(token);
    if (authError || !auth.user) {
      return {
        ok: false,
        status: 401,
        error: "Your sign-in has expired. Reload the page and sign in again.",
      };
    }

    const [{ data: course, error }, access, classOn] = await Promise.all([
      sb.from("courses").select("id, owner_id").eq("id", courseId).maybeSingle(),
      aiAccess(sb),
      aiBucketOn(sb, courseId),
    ]);
    if (error) throw new Error(`reading the course failed: ${error.message}`);
    if (!course || course.owner_id !== auth.user.id) {
      return {
        ok: false,
        status: 403,
        error:
          "Only this course's instructor can use the assistant. It drafts changes to the teams, " +
          "and teams are the instructor's to change.",
      };
    }
    return { ok: true, userId: auth.user.id, email: auth.user.email ?? null, access, classOn };
  };
}

/**
 * Whether the class has the Instructor AI helper bucket on (0067), asked with
 * the instructor's own sign-in. Null when it can't say — a database without
 * 0067, or the call failing — and the other checks decide alone.
 */
export async function aiBucketOn(sb: Pick<SupabaseClient, "rpc">, courseId: string): Promise<boolean | null> {
  try {
    const { data, error } = await sb.rpc("bucket_on", { cid: courseId, bid: "instructor_ai" });
    if (error) return null;
    return typeof data === "boolean" ? data : null;
  } catch {
    return null;
  }
}

/** The same, for the class an activity is in. */
export async function activityAiBucketOn(
  sb: Pick<SupabaseClient, "rpc" | "from">,
  activityId: string,
): Promise<boolean | null> {
  try {
    const { data, error } = await sb.from("activities").select("course_id").eq("id", activityId).maybeSingle();
    if (error || !data) return null;
    return aiBucketOn(sb, (data as { course_id: string }).course_id);
  } catch {
    return null;
  }
}

/**
 * The admin page's word on this account (0069): the AI helper off for the
 * site, or this address on its list. Null when it can't say — a database
 * without 0069, or the call failing — and the site's own list decides alone.
 */
export async function aiAccess(sb: Pick<SupabaseClient, "rpc">): Promise<AiAccess | null> {
  try {
    const { data, error } = await sb.rpc("my_ai_access");
    if (error) return null;
    return data === "off" || data === "listed" || data === "unlisted" ? data : null;
  } catch {
    return null;
  }
}

/**
 * The same check for an activity, for the explanation route: does this
 * sign-in own the course the activity is on? Asked through owns_activity
 * (0044), the rule that lets her save an explanation (0051) — so nobody is
 * handed a draft they could not keep. A TF gets a 403, as with the import.
 */
export function supabaseActivityVerifier(url: string, anonKey: string) {
  return async (token: string, activityId: string): Promise<Verified> => {
    const sb = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: auth, error: authError } = await sb.auth.getUser(token);
    if (authError || !auth.user) {
      return { ok: false, status: 401, error: "Your sign-in has expired. Reload the page and sign in again." };
    }

    const [{ data: owns, error }, access, classOn] = await Promise.all([
      sb.rpc("owns_activity", { aid: activityId }),
      aiAccess(sb),
      activityAiBucketOn(sb, activityId),
    ]);
    if (error) throw new Error(`checking the activity failed: ${error.message}`);
    if (owns !== true) {
      return { ok: false, status: 403, error: "Only this course's instructor can write explanations." };
    }
    return { ok: true, userId: auth.user.id, email: auth.user.email ?? null, access, classOn };
  };
}

/**
 * A database refusal the student can read, by its Postgres code (0072 raises
 * each with a sentence written for them). Anything else is the server's
 * problem, not theirs, and is thrown as it is.
 */
export function tutorRefusal(error: { code?: string; message: string }): TutorRefusal | null {
  const status =
    error.code === "42501" ? 403 : error.code === "54000" ? 429 : error.code === "22004" || error.code === "22001" ? 400 : null;
  return status ? new TutorRefusal(status, error.message) : null;
}

/**
 * The student tutor's database, as the student: their sign-in checked, the
 * admin page's site switch read, and the two 0072 functions called with
 * their own token. No key here could write past them.
 */
export function supabaseStudentDb(url: string, anonKey: string): StudentAiDeps["connect"] {
  return async (token) => {
    const sb = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: auth, error: authError } = await sb.auth.getUser(token);
    if (authError || !auth.user) {
      return { ok: false, status: 401, error: "Your sign-in has expired. Reload the page and sign in again." };
    }
    const fail = (what: string, error: { code?: string; message: string }): never => {
      throw tutorRefusal(error) ?? new Error(`${what} failed: ${error.message}`);
    };
    return {
      ok: true,
      db: {
        userId: auth.user.id,
        access: await aiAccess(sb),
        ask: async (activityId, question) => {
          const { data, error } = await sb.rpc("ask_student_ai", { aid: activityId, question });
          if (error) fail("ask_student_ai", error);
          return data;
        },
        answer: async (questionId, text) => {
          const { data, error } = await sb.rpc("answer_student_ai", { qid: questionId, answer: text });
          if (error) fail("answer_student_ai", error);
          return data as TutorMessage;
        },
      },
    };
  };
}
