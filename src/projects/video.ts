// A team's project video, and the AI draft made from it (0065): the shapes,
// and everything worked out from them with no reads or writes.
//
// Shared by the browser (the upload, the player, the grading sheet) and the
// route that asks the model (src/assistant/server/projectReview*.ts), so there
// is one place that says what a draft is.
//
// A DRAFT IS NOT A GRADE. The model watches the video, writes down what was
// said, marks the moments that bear on the rubric and suggests a score and a
// reason for each category. A grader sees that beside their own sheet and
// takes a suggestion or doesn't; what counts, and what a student ever reads,
// is only what the grader saved under their own name (0059, 0063).

import type { ProjectCategory } from "./types";

// ------------------------------------------------------------- the video

/** The bucket's own limit (0065), checked on both sides so neither finds out from the other. */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

/** What the bucket takes (0065): what a phone or a screen recorder writes. */
export const VIDEO_MIMES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export type VideoMime = (typeof VIDEO_MIMES)[number];

const EXT_MIME: Record<string, VideoMime> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};
const MIME_EXT: Record<VideoMime, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

/**
 * A file's video type, by what the browser says or — when it says nothing, as
 * some do for .mov — by its name. Null: not a video this takes.
 */
export function videoMimeOf(file: { type: string; name: string }): VideoMime | null {
  const said = file.type.toLowerCase().split(";")[0].trim();
  if ((VIDEO_MIMES as readonly string[]).includes(said)) return said as VideoMime;
  if (said) return null;
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "";
  return EXT_MIME[ext] ?? null;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const VIDEO_FILE = /^\d{1,16}-[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(mp4|mov|webm)$/;

/**
 * Where a team's video goes in the "project-videos" bucket:
 * <projectId>/<teamId>/<time>-<name>.<ext>.
 *
 * The two ids come first because the bucket's policies (0065) read them from
 * the path to decide who may touch the object. The name is cut down to
 * letters, digits, dots, dashes and underscores, the extension is the type's
 * own, and the time in front keeps a replacement from colliding with the
 * video it replaces.
 */
export function videoPath(projectId: string, teamId: string, fileName: string, mime: VideoMime, now: number): string {
  const base = fileName.replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const safe =
    base
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")
      .slice(0, 80)
      .replace(/[^A-Za-z0-9]+$/, "") || "video";
  return `${projectId}/${teamId}/${Math.floor(now)}-${safe}.${MIME_EXT[mime]}`;
}

/** Whether a path is one videoPath could have made for this project and team — nothing else is fetched. */
export function isVideoPath(path: string, projectId: string, teamId: string): boolean {
  const prefix = `${projectId}/${teamId}/`;
  return new RegExp(`^${UUID}/${UUID}/`, "i").test(path) && path.startsWith(prefix) && VIDEO_FILE.test(path.slice(prefix.length));
}

/** One team's video on one project (project_videos, 0065). */
export interface ProjectVideo {
  project_id: string;
  team_id: string;
  path: string;
  mime: VideoMime;
  size_bytes: number;
  /** What the browser read off the file. Null when it couldn't. */
  duration_s: number | null;
  uploaded_by: string | null;
  created_at: string;
}

// ----------------------------------------------------------- the draft

/**
 * What kind of thing a marked moment is — the highlights a grader would have
 * noted with a pen, the way a match replay marks its goals and fouls.
 */
export const MOMENT_KINDS = ["demo", "problem", "explanation", "evidence", "teamwork", "other"] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

export const MOMENT_KIND_LABEL: Record<MomentKind, string> = {
  demo: "Demo",
  problem: "Problem",
  explanation: "Explanation",
  evidence: "Evidence",
  teamwork: "Teamwork",
  other: "Other",
};

/** Which way a moment pushes the score of the categories it bears on. */
export const MOMENT_WEIGHS = ["for", "against", "neutral"] as const;
export type MomentWeighs = (typeof MOMENT_WEIGHS)[number];

/** The longest a moment's label and its explanation are kept. */
export const MOMENT_LABEL_MAX = 80;
export const MOMENT_WHY_MAX = 400;
/** The most moments a draft keeps: past this a timeline is noise. */
export const MAX_MOMENTS = 40;
/** The most transcript lines kept, and the longest one. */
export const MAX_TRANSCRIPT_LINES = 800;
export const TRANSCRIPT_LINE_MAX = 600;
export const NOTES_MAX = 4000;

/** A stretch of the video worth a grader's attention. Times are seconds from the start. */
export interface Moment {
  start: number;
  end: number;
  kind: MomentKind;
  weighs: MomentWeighs;
  /** A few words: "Arm lifts the full load". */
  label: string;
  /** What happens, and why it bears on the rubric. */
  why: string;
  /** The categories it bears on, by id. May be none. */
  categories: string[];
}

/** One line of what was said. */
export interface TranscriptLine {
  /** Seconds from the start. */
  t: number;
  text: string;
}

/** The model's draft for one category. */
export interface Suggestion {
  category_id: string;
  /** Null: the video doesn't show enough to say. */
  score: number | null;
  reason: string;
  /** Indexes into the draft's moments: the evidence for this score. */
  moments: number[];
}

/** Everything the model hands back about one video. */
export interface AiReview {
  transcript: TranscriptLine[];
  moments: Moment[];
  suggestions: Suggestion[];
  /** What it couldn't judge, or anything else the grader should know. */
  notes: string;
}

/** A kept draft (project_ai_reviews, 0065). */
export interface ProjectAiReview extends AiReview {
  project_id: string;
  team_id: string;
  /** The video it watched. */
  video_path: string;
  model: string;
  created_at: string;
}

/** POST /api/project-review. */
export interface ProjectReviewRequest {
  projectId: string;
  teamId: string;
}

export type ProjectReviewResponse = { ok: true; review: ProjectAiReview } | { ok: false; error: string };

// ------------------------------------------------------ worked out from it

/** "0:07", "12:40", "1:02:03". */
export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "184 MB", "3.2 MB". */
export function fmtSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${Math.round(mb)} MB` : `${Math.max(0.1, Math.round(mb * 10) / 10)} MB`;
}

/**
 * The draft is about footage the team has since replaced (or removed): its
 * times and quotes point at a video nobody will grade.
 */
export function isStale(review: Pick<ProjectAiReview, "video_path"> | null, video: Pick<ProjectVideo, "path"> | null): boolean {
  return Boolean(review && (!video || video.path !== review.video_path));
}

/** The draft's suggestion for a category, if it has one. */
export function suggestionFor(review: AiReview | null | undefined, categoryId: string): Suggestion | null {
  return review?.suggestions.find((s) => s.category_id === categoryId) ?? null;
}

/** A suggestion's evidence: its moments, in the order they happen, each with its index in the draft. */
export function evidenceFor(review: AiReview, s: Pick<Suggestion, "moments">): { index: number; moment: Moment }[] {
  return [...new Set(s.moments)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < review.moments.length)
    .map((index) => ({ index, moment: review.moments[index] }))
    .sort((a, b) => a.moment.start - b.moment.start || a.index - b.index);
}

/**
 * How long the timeline is: the video's own length when the browser has read
 * it, else whatever the draft's last time says, so the markers still spread
 * out before the video's metadata has loaded.
 */
export function timelineLength(duration: number | null | undefined, review: AiReview | null | undefined): number {
  if (duration && Number.isFinite(duration) && duration > 0) return duration;
  const last = Math.max(
    0,
    ...(review?.moments.map((m) => m.end) ?? []),
    ...(review?.transcript.map((l) => l.t) ?? []),
  );
  return last > 0 ? last : 0;
}

/** Where a moment's marker sits on the timeline, as fractions of its length. */
export function markerSpan(m: Pick<Moment, "start" | "end">, length: number): { left: number; width: number } {
  if (!(length > 0)) return { left: 0, width: 0 };
  const left = Math.min(1, Math.max(0, m.start / length));
  const right = Math.min(1, Math.max(left, m.end / length));
  return { left, width: right - left };
}

/** The transcript line being said at `t`: the last one that has started. -1 before the first. */
export function lineAt(transcript: TranscriptLine[], t: number): number {
  let at = -1;
  for (let i = 0; i < transcript.length; i++) {
    if (transcript[i].t <= t) at = i;
    else break;
  }
  return at;
}

/** The rubric as the model is shown it: each category under a short ref ("C1"), never its id. */
export function categoryRefs(categories: Pick<ProjectCategory, "id">[]): Map<string, string> {
  return new Map(categories.map((c, i) => [`C${i + 1}`, c.id]));
}
