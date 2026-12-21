// The project-video review route, with everything that touches the network
// passed in.
//
// Same plumbing as the PDF import (liveImportHandle.ts), in the same
// cheapest-first order and for the same reason: the model call is the step
// that costs money — here a whole video's worth — so every gate that can
// refuse runs before it. The video is not in the request: the team (or a TF)
// uploaded it to the private "project-videos" bucket long before, and the
// download here is made with the GRADER'S sign-in, through that bucket's
// policies (0065). The route holds no key that could read past them.
//
// Unlike the import, this one keeps what it made. A review takes minutes and a
// grader may well have put their phone down by the time it lands, so the draft
// is saved — again as the grader, under their own row-level security — rather
// than handed to a browser tab that might be gone. What it saves is a DRAFT in
// project_ai_reviews. It never writes a score: that table (0059) is only ever
// written by a person pressing a number on their own sheet.
//
// Two people can ask. A grader, as ever. And a member of the team, the moment
// their upload lands (src/student/projects/TeamVideo.tsx), so the draft is
// waiting when a grader first opens them. A student can read neither the
// rubric before results are out nor any draft, so for them the rubric is read
// and the draft kept with the site's own key (SUPABASE_SERVICE_ROLE_KEY; with
// none set, only graders can ask), the course's OWNER has to be someone who may
// spend the model key, and nothing of the draft goes back to their browser.
//
// One clock for the whole request. The route's ceiling is maxDuration (300 s,
// app/api/project-review/route.ts); past it the host kills the function, and a
// video already handed to Google stays there for two days. So the review is
// given a deadline counted from when this handler started, the download a
// limit of its own, and what is left after the deadline is room to save the
// draft and answer.

import type { ProjectCategory } from "@/projects/types";
import {
  MAX_REVIEW_SECONDS,
  MAX_VIDEO_BYTES,
  VIDEO_MIMES,
  fmtSize,
  isVideoPath,
  type AiReview,
  type ProjectAiReview,
  type ProjectReviewRequest,
  type ProjectReviewResponse,
  type ProjectVideo,
} from "@/projects/video";
import { allowListFrom } from "./allowList";
import type { VideoModel } from "./geminiVideo";
import { bearer, wait } from "./handle";
import type { Downloaded } from "./liveImportHandle";
import { ModelError, type ModelResult } from "./model";
import { DRAFT_REVIEW, PROJECT_REVIEW_PROMPT, parseReview, reviewAsk } from "./projectReview";
import type { RateLimiter } from "./rateLimit";

/** What a review needs, read as the person asking — or why they can't have one. */
export type ReviewContext =
  | {
      ok: true;
      userId: string;
      /**
       * Who is asking: someone who may grade the course, or a member of the
       * team whose video it is, whose upload sets the draft going.
       */
      by: ReviewAsker;
      /** Whose say-so spends the key: the grader asking, or for a team the course's owner. */
      email: string | null;
      categories: ProjectCategory[];
      video: Pick<ProjectVideo, "path" | "mime" | "size_bytes" | "duration_s">;
    }
  | { ok: false; status: 401 | 403 | 404 | 409; error: string };

export type ReviewAsker = "grader" | "team";

export interface ProjectReviewDeps {
  /** Null when no Gemini key is configured — the review is then off. */
  model: VideoModel | null;
  /** The model's name, kept with the draft. */
  modelName: string;
  /** Who is asking, whether they may grade this project, its rubric and the team's video. */
  context: (token: string, request: ProjectReviewRequest) => Promise<ReviewContext>;
  /** Whether this account may spend the key at all — see allowList.ts. */
  allowed: (email: string | null) => boolean;
  limiter: RateLimiter;
  /** The same, for drafts a team's own upload sets going: counted per team, and far fewer. */
  teamLimiter: RateLimiter;
  /** Fetch an object from the "project-videos" bucket as the person whose token this is. */
  download: (token: string, path: string) => Promise<Downloaded>;
  /** The team's kept draft, if there is one: read as a grader with their token, for a team with the site's key. */
  kept: (token: string, request: ProjectReviewRequest, by: ReviewAsker) => Promise<ProjectAiReview | null>;
  /** Keep the draft: as a grader with their token, for a team with the site's key. */
  save: (
    token: string,
    row: ProjectReviewRequest & AiReview & { video_path: string; model: string },
    by: ReviewAsker,
  ) => Promise<ProjectAiReview>;
  /** Server-side only. Never shown to the grader. */
  log: (message: string, detail?: unknown) => void;
}

/**
 * Whether AI drafts from video are on for this site: a Gemini key is set and
 * the list of who may spend it is on (allowList.ts). The route's model and its
 * GET both ask this, so the screens and the route agree on whether it is on
 * at all; whether one account may use it is still the route's to say.
 */
export function reviewsOn(env: {
  GEMINI_API_KEY?: string;
  ASSISTANT_ALLOWED_EMAILS?: string;
  NODE_ENV?: string;
}): boolean {
  return Boolean(env.GEMINI_API_KEY?.trim()) && allowListFrom(env.ASSISTANT_ALLOWED_EMAILS, env.NODE_ENV).on;
}

/** Whether a team's upload can set its own draft going: drafts are on, and the site has a key to keep one with. */
export function draftsOnUpload(env: Parameters<typeof reviewsOn>[0] & { SUPABASE_SERVICE_ROLE_KEY?: string }): boolean {
  return reviewsOn(env) && Boolean(env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export interface ProjectReviewResult {
  status: number;
  body: ProjectReviewResponse;
}

const refuse = (status: number, error: string): ProjectReviewResult => ({ status, body: { ok: false, error } });

/** From the handler's start, when the model call must have ended: 30 s short of the route's 300 s, to save and answer. */
export const REVIEW_MS = 270_000;
/** The most the video's download from Supabase may take. */
export const DOWNLOAD_MS = 60_000;

/** `work`, or a failed download once `ms` have passed. */
function timedDownload(work: Promise<Downloaded>, ms: number): Promise<Downloaded> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Downloaded>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, missing: false, message: `no video after ${ms / 1000} s` }), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseProjectReviewRequest(
  body: unknown,
): { ok: true; request: ProjectReviewRequest } | { ok: false; error: string } {
  if (!isObj(body)) return { ok: false, error: "it is not an object" };
  const { projectId, teamId } = body;
  if (typeof projectId !== "string" || !ID_RE.test(projectId)) return { ok: false, error: "no project" };
  if (typeof teamId !== "string" || !ID_RE.test(teamId)) return { ok: false, error: "no team" };
  return { ok: true, request: { projectId, teamId } };
}

/**
 * A video says so in its first bytes: MP4 and QuickTime have "ftyp" at byte 4,
 * WebM starts with the EBML header. Checked here rather than trusting the
 * stored content type, which is whatever the uploader claimed — and a model
 * call is too dear to spend on a renamed zip.
 */
export function looksLikeVideo(head: Uint8Array): boolean {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, j) => head[i + j] === b);
  return at(4, 0x66, 0x74, 0x79, 0x70) || at(0, 0x1a, 0x45, 0xdf, 0xa3);
}

function providerFailure(e: unknown, log: ProjectReviewDeps["log"]): ProjectReviewResult {
  log("project-review: model call failed", e);
  if (e instanceof ModelError && e.kind === "auth") {
    return refuse(503, "The AI key was refused. Whoever runs this site needs to replace it.");
  }
  if (e instanceof ModelError && e.kind === "busy") {
    return refuse(503, "The video took too long to review just now. Try again in a minute; a shorter video is quicker.");
  }
  return refuse(502, "That video could not be reviewed just now. Try again.");
}

/** What the model returned, as a draft or a sentence saying why there is none. */
function toReview(
  result: ModelResult,
  context: Extract<ReviewContext, { ok: true }>,
  log: ProjectReviewDeps["log"],
): { ok: true; review: AiReview } | { ok: false; refusal: ProjectReviewResult } {
  const call = result.toolCalls.find((c) => c.name === DRAFT_REVIEW.name);
  // Cut off at the output limit: a draft missing its last categories must not
  // be offered as the whole review.
  if (result.truncated) {
    log("project-review: answer cut off at the output limit", { drafted: Boolean(call) });
    return { ok: false, refusal: refuse(422, "That video is too long to review in one go. Ask the team for a shorter one.") };
  }
  if (!call) {
    log("project-review: no draft in the answer", { said: result.text.length, calls: result.toolCalls.map((c) => c.name) });
    return { ok: false, refusal: refuse(422, "Nothing could be drafted from that video.") };
  }
  const parsed = parseReview(call.input, context.categories, context.video.duration_s);
  if (!parsed.ok) {
    log("project-review: unreadable draft", { error: parsed.error });
    return { ok: false, refusal: refuse(502, `The draft could not be read back (${parsed.error}). Try again.`) };
  }
  return { ok: true, review: parsed.review };
}

export async function handleProjectReview(
  req: { authorization: string | null; body: unknown },
  deps: ProjectReviewDeps,
): Promise<ProjectReviewResult> {
  const deadline = Date.now() + REVIEW_MS;
  if (!deps.model) return refuse(503, "AI drafts from video are not switched on for this site yet.");

  const token = bearer(req.authorization);
  if (!token) return refuse(401, "Sign in to ask for an AI draft.");

  const parsed = parseProjectReviewRequest(req.body);
  if (!parsed.ok) return refuse(400, `That request could not be read: ${parsed.error}.`);
  const { request } = parsed;

  let context: ReviewContext;
  try {
    context = await deps.context(token, request);
  } catch (e) {
    deps.log("project-review: sign-in check failed", e);
    return refuse(502, "Your sign-in could not be checked just now. Try again.");
  }
  if (!context.ok) return refuse(context.status, context.error);
  const { by } = context;
  // A draft is the staff's: a student who set one going is told only that it is done.
  const done = (review: ProjectAiReview): ProjectReviewResult => ({
    status: 200,
    body: { ok: true, review: by === "grader" ? review : null },
  });
  if (!deps.allowed(context.email)) {
    return refuse(
      403,
      by === "grader"
        ? "AI drafts are not switched on for your account. Ask whoever runs this site to add you."
        : "AI drafts are not switched on for this course.",
    );
  }
  if (!context.categories.length) return refuse(409, "This project has no rubric yet, so there is nothing to draft against.");

  const { video } = context;
  // Only a path the upload could have made for THIS project and team is
  // fetched, and its size and type are refused from the row before a byte moves.
  if (!isVideoPath(video.path, request.projectId, request.teamId)) {
    deps.log("project-review: a video row with a path that isn't its own", { path: video.path });
    return refuse(404, "That team's video could not be found. Ask them to upload it again.");
  }
  if (!(VIDEO_MIMES as readonly string[]).includes(video.mime)) return refuse(415, "That file is not a video.");
  if (video.size_bytes > MAX_VIDEO_BYTES) {
    return refuse(413, `That video is over ${fmtSize(MAX_VIDEO_BYTES)}. Ask the team for a smaller one.`);
  }
  // A length the browser couldn't read is tried; one known to be too long isn't.
  if (video.duration_s !== null && video.duration_s > MAX_REVIEW_SECONDS) {
    const minutes = Math.round(video.duration_s / 60);
    return refuse(
      422,
      `AI drafts cover videos up to ${MAX_REVIEW_SECONDS / 60} minutes, and this one is ${minutes}. Grade it by hand, or ask the team for a shorter cut.`,
    );
  }

  // Another grader's draft of this very video landed first: theirs is the
  // draft, and no model is asked. Two first requests at the same moment can
  // both get past this and both call the model; the later save replaces the
  // earlier (one row per team). Rare enough not to lock for.
  try {
    const kept = await deps.kept(token, request, by);
    if (kept && kept.video_path === video.path) return done(kept);
  } catch (e) {
    // Not knowing is no reason to refuse: draft it.
    deps.log("project-review: reading the kept draft failed", e);
  }

  // A team is counted as one, whichever member uploads: replacing a video over
  // and over is the one way a student could run up the bill.
  const taken = by === "grader" ? deps.limiter.take(context.userId) : deps.teamLimiter.take(request.teamId);
  if (!taken.ok) {
    return refuse(429, `That is a lot of AI drafts in a short time. Try again in ${wait(taken.retryAfterSec)}.`);
  }

  let got: Downloaded;
  try {
    got = await timedDownload(deps.download(token, video.path), DOWNLOAD_MS);
  } catch (e) {
    got = { ok: false, missing: false, message: e instanceof Error ? e.message : String(e) };
  }
  if (!got.ok) {
    deps.log("project-review: download failed", { path: video.path, message: got.message });
    return got.missing
      ? refuse(404, "That team's video could not be found. Ask them to upload it again.")
      : refuse(502, "That video could not be fetched just now. Try again.");
  }
  // Again from the bytes: the row is what the uploader said about them.
  if (got.file.size > MAX_VIDEO_BYTES) {
    return refuse(413, `That video is over ${fmtSize(MAX_VIDEO_BYTES)}. Ask the team for a smaller one.`);
  }
  const head = new Uint8Array(await got.file.slice(0, 12).arrayBuffer());
  if (!looksLikeVideo(head)) return refuse(415, "That file is not a video.");

  let result: ModelResult;
  try {
    result = await deps.model({
      system: PROJECT_REVIEW_PROMPT,
      text: reviewAsk(context.categories, video.duration_s),
      tool: DRAFT_REVIEW,
      video: got.file,
      mimeType: video.mime,
      // Ids, not names: nothing that says whose video it is goes to the provider.
      displayName: `project-${request.projectId.slice(0, 8)}-team-${request.teamId.slice(0, 8)}`,
      deadline,
    });
  } catch (e) {
    return providerFailure(e, deps.log);
  }
  const drafted = toReview(result, context, deps.log);
  if (!drafted.ok) return drafted.refusal;

  try {
    const review = await deps.save(
      token,
      { ...request, ...drafted.review, video_path: video.path, model: deps.modelName },
      by,
    );
    return done(review);
  } catch (e) {
    deps.log("project-review: saving the draft failed", e);
    return refuse(502, "The draft was made but could not be saved. Try again.");
  }
}
