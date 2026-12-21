// Reads and writes for project videos and their AI drafts (0065).
//
// Straight to the tables and the bucket, under RLS: a team reads and adds its
// own video, the staff read every team's, whoever may grade can add or remove
// one and keeps the AI draft. The rules the database keeps — a project has to
// take videos, one per team, nothing replaced in place, a team's video stays
// once grading has started — come back as errors worded for the person who
// hit them, and are passed on as they are.
//
// The row and the object are two things, kept in step by hand, the way audio
// is (src/checkins/audio.ts): the object goes up first and the row second, so
// a row never names a file that isn't there; on the way out the row goes
// first, so nothing lists a video while it is being deleted. A replacement
// goes up beside the old file and the row moves onto it in one step (0066),
// so the team always has one handed in; the old file goes last.

import { dbError } from "@/checkins/data";
import { put, remove, signedUrl } from "@/checkins/storage";
import { requireSupabase } from "@/lib/supabaseClient";
import {
  MAX_VIDEO_BYTES,
  fmtSize,
  videoMimeOf,
  videoPath,
  type DraftIndex,
  type ProjectAiReview,
  type ProjectReviewResponse,
  type ProjectVideo,
  type VideoIndex,
  type VideoMime,
} from "./video";

const db = () => requireSupabase();
const BUCKET = "project-videos";

/** A database without 0065: no videos, no drafts. */
export class VideosNotInstalledError extends Error {
  constructor() {
    super(
      "This database can't take project videos yet — run supabase/migrations/0065_project_videos.sql " +
        "in the Supabase SQL editor.",
    );
    this.name = "VideosNotInstalledError";
  }
}

const THINGS = /\b(project_videos|project_ai_reviews|takes_video|my_project_team)\b/;
const MISSING = /does not exist|schema cache|could not find/i;

/** Whether an error is this database not having 0065, rather than anything going wrong. */
export function videosNotInstalled(e: unknown): boolean {
  const m = String((e as Error)?.message ?? e);
  return THINGS.test(m) && MISSING.test(m);
}

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (videosNotInstalled(e)) throw new VideosNotInstalledError();
    throw e;
  }
}

/** A length in seconds, however PostgREST sent it; null when there isn't one. */
const seconds = (v: unknown): number | null => {
  const d = v === null || v === undefined ? null : Number(v);
  return d !== null && Number.isFinite(d) ? d : null;
};

const asVideo = (row: Record<string, unknown>): ProjectVideo => ({
  project_id: String(row.project_id),
  team_id: String(row.team_id),
  path: String(row.path),
  mime: String(row.mime) as VideoMime,
  size_bytes: Number(row.size_bytes),
  duration_s: seconds(row.duration_s),
  uploaded_by: typeof row.uploaded_by === "string" ? row.uploaded_by : null,
  created_at: String(row.created_at ?? ""),
});

const asReview = (row: Record<string, unknown>): ProjectAiReview => {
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
};

// ------------------------------------------------------------------ reads

/** One team's video on a project, or null. A database without 0065 has none. */
export async function loadTeamVideo(projectId: string, teamId: string): Promise<ProjectVideo | null> {
  const { data, error } = await db()
    .from("project_videos")
    .select("*")
    .eq("project_id", projectId)
    .eq("team_id", teamId)
    .maybeSingle();
  if (error) {
    if (videosNotInstalled(error)) return null;
    throw dbError(error);
  }
  return data ? asVideo(data as Record<string, unknown>) : null;
}

/** Which teams have handed a video in on this project, with its path and length: what the team list shows. */
export async function listVideoTeams(projectId: string): Promise<VideoIndex> {
  const { data, error } = await db()
    .from("project_videos")
    .select("team_id, path, duration_s")
    .eq("project_id", projectId);
  if (error) {
    if (videosNotInstalled(error)) return new Map();
    throw dbError(error);
  }
  return new Map(
    ((data ?? []) as Record<string, unknown>[]).map((r) => [
      String(r.team_id),
      { path: String(r.path), duration_s: seconds(r.duration_s) },
    ]),
  );
}

/** Which teams have a kept AI draft on this project, and the video each one watched. Staff only (0065). */
export async function listDraftPaths(projectId: string): Promise<DraftIndex> {
  const { data, error } = await db().from("project_ai_reviews").select("team_id, video_path").eq("project_id", projectId);
  if (error) {
    if (videosNotInstalled(error)) return new Map();
    throw dbError(error);
  }
  return new Map(
    ((data ?? []) as { team_id: string; video_path: string | null }[]).map((r) => [r.team_id, String(r.video_path ?? "")]),
  );
}

/**
 * Whether the signed-in person may take this team's video back now
 * (can_remove_project_video, 0065): staff always, the team only until grading
 * starts. False when it can't be asked.
 */
export async function mayReplaceVideo(projectId: string, teamId: string): Promise<boolean> {
  try {
    const { data, error } = await db().rpc("can_remove_project_video", { pid: projectId, tid: teamId });
    return !error && data === true;
  } catch {
    return false;
  }
}

/** The kept AI draft for one team, or null. Staff only: a student's read comes back empty (0065). */
export async function loadReview(projectId: string, teamId: string): Promise<ProjectAiReview | null> {
  const { data, error } = await db()
    .from("project_ai_reviews")
    .select("*")
    .eq("project_id", projectId)
    .eq("team_id", teamId)
    .maybeSingle();
  if (error) {
    if (videosNotInstalled(error)) return null;
    throw dbError(error);
  }
  return data ? asReview(data as Record<string, unknown>) : null;
}

/** The team the signed-in student is judged with on this project, or null (my_project_team, 0065). */
export function myProjectTeam(projectId: string): Promise<string | null> {
  return guarded(async () => {
    const { data, error } = await db().rpc("my_project_team", { pid: projectId });
    if (error) throw dbError(error);
    return typeof data === "string" ? data : null;
  });
}

/** A link the player can use for an hour. Null when the video can't be reached. */
export async function videoUrl(path: string): Promise<string | null> {
  return (await signedUrl(BUCKET, path)).url;
}

// ----------------------------------------------------------------- writes

/**
 * How long a video file runs, read by the browser without playing it. Null
 * when the browser can't say (a codec it doesn't have, say): the upload goes
 * ahead without it, and the review works it out from the footage.
 */
export function readDuration(file: Blob, timeoutMs = 8000): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return resolve(null);
    const url = URL.createObjectURL(file);
    const el = document.createElement("video");
    let settled = false;
    const finish = (d: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(d !== null && Number.isFinite(d) && d > 0 ? Math.round(d * 10) / 10 : null);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    el.preload = "metadata";
    el.onloadedmetadata = () => finish(el.duration);
    el.onerror = () => finish(null);
    el.src = url;
  });
}

/** Why this file can't be a team's video, in words, or null when it can. */
export function problemWithVideo(file: { type: string; name: string; size: number }): string | null {
  if (!videoMimeOf(file)) return "That isn't a video this takes. Use an .mp4, .mov or .webm file.";
  if (file.size > MAX_VIDEO_BYTES) {
    return `That video is ${fmtSize(file.size)}; the most is ${fmtSize(MAX_VIDEO_BYTES)}. Export it at a lower quality, or trim it.`;
  }
  if (file.size === 0) return "That file is empty.";
  return null;
}

/** A video file uploaded into a team's folder, not yet named by its row. */
interface SentFile {
  path: string;
  mime: VideoMime;
  size_bytes: number;
  duration_s: number | null;
}

/**
 * Put a video file into the team's folder, under a path of its own. A folder
 * holds two files at most (0066), so anything a hand-in that stopped halfway
 * left there goes first; if that can't, the upload's refusal says so.
 */
async function sendFile(projectId: string, teamId: string, file: File): Promise<SentFile> {
  const problem = problemWithVideo(file);
  if (problem) throw new Error(problem);
  const mime = videoMimeOf(file) as VideoMime;
  const duration = await readDuration(file);
  const path = videoPath(projectId, teamId, file.name, mime, Date.now());

  const strays = await db().rpc("project_video_strays", { pid: projectId, tid: teamId });
  if (!strays.error && Array.isArray(strays.data) && strays.data.length) {
    await remove(BUCKET, strays.data as string[]);
  }

  const failure = await put(BUCKET, path, file, mime);
  if (failure) {
    throw new Error(
      /row-level security|not authorized|unauthorized/i.test(failure.message)
        ? "You can't add a video for this team."
        : /exceeded the maximum allowed size|too large|413/i.test(failure.message)
          ? "That video is bigger than this site accepts. Export it at a lower quality, or trim it."
          : `The video could not be uploaded: ${failure.message}`,
    );
  }
  return { path, mime, size_bytes: file.size, duration_s: duration };
}

/**
 * Hand a team's video in. The file goes up first; if the row that names it is
 * then refused — another teammate got there first, the project stopped taking
 * videos — the file is taken back, so nothing sits in the bucket unnamed.
 */
export function uploadTeamVideo(opts: { projectId: string; teamId: string; file: File }): Promise<ProjectVideo> {
  return guarded(async () => {
    const { projectId, teamId, file } = opts;
    const sent = await sendFile(projectId, teamId, file);

    const { data, error } = await db()
      .from("project_videos")
      .insert({ project_id: projectId, team_id: teamId, ...sent })
      .select()
      .single();
    if (error || !data) {
      await remove(BUCKET, [sent.path]);
      if (error && /duplicate key|23505/i.test(error.message)) {
        throw new Error("Your team already has a video handed in. Reload to see it, and replace it if you need to.");
      }
      throw error ? dbError(error) : new Error("The video was uploaded but could not be recorded. Try again.");
    }
    return asVideo(data as Record<string, unknown>);
  });
}

/**
 * Replace a team's video without ever leaving them with none. The new file
 * goes up beside the old one, then the row moves onto it in one step
 * (replace_project_video, 0066), then the old file goes. Refused before the
 * move — the upload failed, grading has started, the activity was hidden —
 * the old video stays handed in and the new file is taken back. An old file
 * that won't go after the move is a stray the next upload clears.
 */
export function replaceTeamVideo(
  old: Pick<ProjectVideo, "project_id" | "team_id" | "path">,
  file: File,
): Promise<ProjectVideo> {
  return guarded(async () => {
    const sent = await sendFile(old.project_id, old.team_id, file);
    const { data, error } = await db().rpc("replace_project_video", {
      pid: old.project_id,
      tid: old.team_id,
      old_path: old.path,
      new_path: sent.path,
      new_mime: sent.mime,
      new_size: sent.size_bytes,
      new_duration: sent.duration_s,
    });
    if (error || !data) {
      await remove(BUCKET, [sent.path]);
      throw error ? dbError(error) : new Error("The new video was uploaded but could not be handed in. Try again.");
    }
    await remove(BUCKET, [old.path]);
    return asVideo(data as Record<string, unknown>);
  });
}

/**
 * Take a team's video back. The row first: RLS turns a delete that isn't
 * allowed into no rows rather than an error, and that is how a team finds out
 * grading has started on them.
 */
export function removeTeamVideo(video: Pick<ProjectVideo, "project_id" | "team_id" | "path">): Promise<void> {
  return guarded(async () => {
    const { data, error } = await db()
      .from("project_videos")
      .delete()
      .eq("project_id", video.project_id)
      .eq("team_id", video.team_id)
      .select("path");
    if (error) throw dbError(error);
    if (!data?.length) {
      throw new Error("This video can't be removed now: grading has started on it. Ask your instructor.");
    }
    const failure = await remove(BUCKET, [video.path]);
    if (failure) throw new Error(`The video was removed, but its file could not be deleted: ${failure.message}`);
  });
}

/**
 * Every video file on a project, removed from the bucket — for just before the
 * project itself is deleted, when the rows cascade away and would leave the
 * files behind with nothing to find them by. The strays too: files no row
 * names (0066). Best effort: a file that won't go doesn't stop the project
 * being deleted.
 */
export async function purgeProjectVideos(projectId: string): Promise<void> {
  const { data, error } = await db().from("project_videos").select("path").eq("project_id", projectId);
  if (error) return;
  const strays = await db().rpc("project_video_strays", { pid: projectId });
  const paths = [
    ...((data ?? []) as { path: string }[]).map((r) => r.path),
    ...(!strays.error && Array.isArray(strays.data) ? (strays.data as string[]) : []),
  ];
  if (paths.length) await remove(BUCKET, paths);
}

/** Drop a team's AI draft. */
export function removeReview(projectId: string, teamId: string): Promise<void> {
  return guarded(async () => {
    const { error } = await db().from("project_ai_reviews").delete().eq("project_id", projectId).eq("team_id", teamId);
    if (error) throw dbError(error);
  });
}

/** The review route said no, in its own words: `status` is its HTTP status (503 off, 403 not allowed, 429 too many). */
export class ReviewRefused extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ReviewRefused";
  }
}

/**
 * Ask for an AI draft of one team's grading from their video. Minutes, not
 * seconds: the route uploads the video to the model, waits for it to be
 * watched, and keeps the draft before answering. A refusal from the route
 * throws ReviewRefused.
 */
export async function requestReview(projectId: string, teamId: string, signal?: AbortSignal): Promise<ProjectAiReview> {
  const { data } = await db().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your sign-in has expired. Reload the page and sign in again.");

  let res: Response;
  try {
    res = await fetch("/api/project-review", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ projectId, teamId }),
      signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new Error("The review could not be reached. Check your connection and try again.");
  }

  let body: ProjectReviewResponse | null = null;
  try {
    body = (await res.json()) as ProjectReviewResponse;
  } catch {
    // A host timeout or crash page is HTML, not the route's JSON.
  }
  if (!body) {
    throw new Error(
      res.status === 504
        ? "Reviewing that video took too long. It may still finish: reload in a minute, or try a shorter video."
        : "The review sent back something unreadable. Try again.",
    );
  }
  if (!body.ok) throw new ReviewRefused(body.error, res.status);
  if (!body.review) throw new Error("The review sent back something unreadable. Try again.");
  return asReview(body.review as unknown as Record<string, unknown>);
}

/**
 * Sets the AI draft of a team's video going from a member's own browser, the
 * moment their upload lands, so it is there when a grader first opens them.
 * Nothing comes back and nothing is waited for: the route keeps the draft for
 * the staff, the request outlives this page (keepalive), and a site with no
 * drafts, or none on upload, simply says no. The staff's own queue
 * (drafts.ts) picks up any video this missed.
 */
export async function draftOnUpload(projectId: string, teamId: string): Promise<void> {
  try {
    const { data } = await db().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    void fetch("/api/project-review", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ projectId, teamId }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Never the student's problem: their video is handed in either way.
  }
}
