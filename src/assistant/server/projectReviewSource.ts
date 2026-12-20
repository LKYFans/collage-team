// Everything the project-video review reads and writes in Supabase, as the
// person asking.
//
// Same rule as verify.ts and importDownload.ts: each client is made with the
// grader's own token, so the project, the rubric, the team's video row, the
// video's bytes and the draft that is saved all go through the same
// row-level security as they would from the grader's browser (0059, 0065).
// There is no service-role key in this app, and the review does not need one —
// a video the grader cannot watch is one this route cannot send anywhere.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CategoryKind, ProjectCategory } from "@/projects/types";
import type { AiReview, ProjectAiReview, ProjectReviewRequest, VideoMime } from "@/projects/video";
import type { Downloaded } from "./liveImportHandle";
import type { ReviewContext } from "./projectReviewHandle";

function clientFor(url: string, anonKey: string, token: string): SupabaseClient {
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

/** A category row as the app reads it: five levels, and a scale on a database without 0062. */
function asCategory(row: Record<string, unknown>): ProjectCategory {
  const levels = Array.isArray(row.levels) ? (row.levels as unknown[]).map((l) => String(l ?? "")) : [];
  while (levels.length < 5) levels.push("");
  const kind: CategoryKind = row.kind === "measured" ? "measured" : "scale";
  return {
    ...(row as unknown as ProjectCategory),
    levels: levels.slice(0, 5),
    kind,
    unit: typeof row.unit === "string" ? row.unit : "",
  };
}

/** A kept draft as the app reads it: its three lists are lists whatever the column holds. */
export function asReview(row: Record<string, unknown>): ProjectAiReview {
  const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    project_id: String(row.project_id),
    team_id: String(row.team_id),
    video_path: String(row.video_path ?? ""),
    model: String(row.model ?? ""),
    transcript: list(row.transcript),
    moments: list(row.moments),
    suggestions: list(row.suggestions),
    notes: typeof row.notes === "string" ? row.notes : "",
    created_at: String(row.created_at ?? ""),
  };
}

/**
 * Who is asking, and what they are asking about.
 *
 * Whoever may GRADE the course — its owner, or a TF while TFs may grade
 * (can_grade_course, 0007) — because a draft is only of use to someone who can
 * then fill in a sheet, and 0065 lets nobody else keep one. A student reads
 * their course's projects too (0063), so reading the project row proves
 * nothing; the grading question is asked outright.
 */
export function supabaseReviewContext(url: string, anonKey: string) {
  return async (token: string, request: ProjectReviewRequest): Promise<ReviewContext> => {
    const sb = clientFor(url, anonKey, token);

    const { data: auth, error: authError } = await sb.auth.getUser(token);
    if (authError || !auth.user) {
      return { ok: false, status: 401, error: "Your sign-in has expired. Reload the page and sign in again." };
    }

    const { data: project, error: projectError } = await sb
      .from("projects")
      .select("id, course_id")
      .eq("id", request.projectId)
      .maybeSingle();
    if (projectError) throw new Error(`reading the project failed: ${projectError.message}`);
    // One answer for missing and not yours: a stranger learns nothing.
    if (!project) return { ok: false, status: 404, error: "That project isn't available." };

    const { data: mayGrade, error: gradeError } = await sb.rpc("can_grade_course", { cid: project.course_id });
    if (gradeError) throw new Error(`checking who may grade failed: ${gradeError.message}`);
    if (mayGrade !== true) {
      return { ok: false, status: 403, error: "Only staff who can grade this course can ask for an AI draft." };
    }

    const { data: categories, error: catError } = await sb
      .from("project_categories")
      .select("*")
      .eq("project_id", request.projectId)
      .order("position")
      .order("id");
    if (catError) throw new Error(`reading the rubric failed: ${catError.message}`);

    const { data: video, error: videoError } = await sb
      .from("project_videos")
      .select("path, mime, size_bytes, duration_s")
      .eq("project_id", request.projectId)
      .eq("team_id", request.teamId)
      .maybeSingle();
    if (videoError) throw new Error(`reading the video failed: ${videoError.message}`);
    if (!video) return { ok: false, status: 404, error: "That team hasn't handed in a video." };

    const duration = video.duration_s === null || video.duration_s === undefined ? null : Number(video.duration_s);
    return {
      ok: true,
      userId: auth.user.id,
      email: auth.user.email ?? null,
      categories: ((categories ?? []) as Record<string, unknown>[]).map(asCategory),
      video: {
        path: String(video.path),
        mime: String(video.mime) as VideoMime,
        size_bytes: Number(video.size_bytes),
        duration_s: duration !== null && Number.isFinite(duration) ? duration : null,
      },
    };
  };
}

/** Fetch a team's video from the private "project-videos" bucket, as the grader. */
export function supabaseVideoDownloader(url: string, anonKey: string) {
  return async (token: string, path: string): Promise<Downloaded> => {
    const { data, error } = await clientFor(url, anonKey, token).storage.from("project-videos").download(path);
    if (error || !data) {
      const message = error?.message ?? "no file came back";
      // Storage answers "not found" both for an object that is not there and
      // for one the policies hide — which, for this route, is the same thing.
      const status = (error as { status?: number } | null)?.status;
      return { ok: false, missing: status === 400 || status === 404 || /not found/i.test(message), message };
    }
    return { ok: true, file: data };
  };
}

/** The team's kept draft, or null: one per team per project (0065). */
export function supabaseKeptReview(url: string, anonKey: string) {
  return async (token: string, request: ProjectReviewRequest): Promise<ProjectAiReview | null> => {
    const { data, error } = await clientFor(url, anonKey, token)
      .from("project_ai_reviews")
      .select("*")
      .eq("project_id", request.projectId)
      .eq("team_id", request.teamId)
      .maybeSingle();
    if (error) throw new Error(`reading the kept draft failed: ${error.message}`);
    return data ? asReview(data as Record<string, unknown>) : null;
  };
}

/** Keep the draft, replacing the one before: one per team per project (0065). */
export function supabaseReviewSaver(url: string, anonKey: string) {
  return async (
    token: string,
    row: ProjectReviewRequest & AiReview & { video_path: string; model: string },
  ): Promise<ProjectAiReview> => {
    const { data, error } = await clientFor(url, anonKey, token)
      .from("project_ai_reviews")
      .upsert(
        {
          project_id: row.projectId,
          team_id: row.teamId,
          video_path: row.video_path,
          model: row.model,
          transcript: row.transcript,
          moments: row.moments,
          suggestions: row.suggestions,
          notes: row.notes,
        },
        { onConflict: "project_id,team_id" },
      )
      .select()
      .single();
    if (error || !data) throw new Error(error?.message ?? "the draft did not come back");
    return asReview(data as Record<string, unknown>);
  };
}
