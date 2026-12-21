// POST /api/project-review — draft a team's project grading from their video.
// GET /api/project-review — { on, onUpload }: whether drafts are switched on
// for this site, so the screens can leave the AI out entirely when they
// aren't, and whether a team's upload sets its own draft going.
//
// The team (or a TF) has already uploaded the video to the private
// "project-videos" bucket (src/projects/videoData.ts). This checks who is
// asking, fetches the video as them, has the model watch it against the
// project's rubric, and keeps what comes back as a DRAFT the grading sheet
// shows beside each category — the words said, the moments that matter, and a
// suggested score and reason. It never writes a score. See
// src/assistant/server/projectReviewHandle.ts for the gates and
// src/projects/video.ts for what a draft is.
//
// Gemini only: it is the one provider here that takes video. With no Gemini
// key the route says the feature is off, whatever other key is set.

import { allowListFrom } from "@/assistant/server/allowList";
import { geminiVideoModel } from "@/assistant/server/geminiVideo";
import {
  draftsOnUpload,
  handleProjectReview,
  reviewsOn,
  type ProjectReviewDeps,
} from "@/assistant/server/projectReviewHandle";
import {
  siteClient,
  supabaseKeptReview,
  supabaseReviewContext,
  supabaseReviewSaver,
  supabaseVideoDownloader,
} from "@/assistant/server/projectReviewSource";
import { DEFAULT_MODELS } from "@/assistant/server/provider";
import { createRateLimiter } from "@/assistant/server/rateLimit";

export const runtime = "nodejs";
// The video is uploaded to the provider, processed there, then watched: a few
// minutes for a few minutes of footage. The handler gives the whole review one
// deadline inside this (REVIEW_MS in projectReviewHandle.ts), so the video is
// deleted from Google's side before the host would cut the function off.
export const maxDuration = 300;
// Asked fresh every time: the GET answers from the environment, which a deploy changes.
export const dynamic = "force-dynamic";

/** Two ids. Anything bigger is not this request. */
const MAX_BODY_BYTES = 2_000;

// Module scope, so the window survives between requests on a warm instance.
// A class is a couple of dozen teams, and one grader may draft them all in a
// sitting — but each draft sends a whole video, so not many more than that.
const limiter = createRateLimiter({ limit: 40, windowMs: 10 * 60_000 });
// A team's own uploads: the first, and a couple of replacements.
const teamLimiter = createRateLimiter({ limit: 3, windowMs: 30 * 60_000 });

let deps: ProjectReviewDeps | null = null;

function getDeps(): ProjectReviewDeps {
  if (deps) return deps;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase is not configured on the server.");
  const apiKey = process.env.GEMINI_API_KEY?.trim() || null;
  const modelName = process.env.PROJECT_REVIEW_MODEL?.trim() || DEFAULT_MODELS.gemini;
  // The same list as the assistant: who may spend the key. Here that has to
  // include any TF who should be able to ask, not only the instructor.
  const allowList = allowListFrom(process.env.ASSISTANT_ALLOWED_EMAILS, process.env.NODE_ENV);
  // Only for drafts a team's upload sets going: see projectReviewSource.ts.
  const site = siteClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null);
  deps = {
    // Off without a Gemini key, and off in production without a list of who may use it.
    model: apiKey && reviewsOn(process.env) ? geminiVideoModel({ apiKey, model: modelName }) : null,
    modelName,
    context: supabaseReviewContext(url, anonKey, site),
    allowed: allowList.may,
    limiter,
    teamLimiter,
    download: supabaseVideoDownloader(url, anonKey),
    kept: supabaseKeptReview(url, anonKey, site),
    save: supabaseReviewSaver(url, anonKey, site),
    log: (message, detail) => console.error(message, detail ?? ""),
  };
  return deps;
}

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status });

/** No sign-in and no database: whether the feature is on is not a secret, and the screens ask before anything else. */
export async function GET(): Promise<Response> {
  return Response.json(
    { on: reviewsOn(process.env), onUpload: draftsOnUpload(process.env) },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(req: Request): Promise<Response> {
  // Nobody without a sign-in gets as far as having their body read.
  const authorization = req.headers.get("authorization");
  if (!authorization) return fail(401, "Sign in to ask for an AI draft.");
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return fail(413, "That request could not be read.");

  let body: unknown;
  try {
    // Measured as read, not only as declared: a chunked body has no length header.
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return fail(413, "That request could not be read.");
    body = JSON.parse(raw);
  } catch {
    return fail(400, "That request could not be read.");
  }

  try {
    const out = await handleProjectReview({ authorization, body }, getDeps());
    return Response.json(out.body, { status: out.status });
  } catch (e) {
    console.error("project-review: unhandled failure", e);
    return fail(500, "The review ran into a problem. Try again.");
  }
}
