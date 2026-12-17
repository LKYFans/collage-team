// POST /api/student-ai — a student's question to the tutor beside their work.
//
// The browser sends the assignment and the question (src/work/tutor.ts); this
// checks who is asking, keeps the question, asks the model, keeps the answer
// and hands both back. Everything is written with the student's own sign-in.
// See src/assistant/server/studentAiHandle.ts for the gates.

import { anthropicModel } from "@/assistant/server/anthropic";
import { geminiModel } from "@/assistant/server/gemini";
import { chooseProvider } from "@/assistant/server/provider";
import { createRateLimiter } from "@/assistant/server/rateLimit";
import { handleStudentAi, type StudentAiDeps } from "@/assistant/server/studentAiHandle";
import { supabaseStudentDb } from "@/assistant/server/verify";

export const runtime = "nodejs";
// One short answer, but the provider call is allowed one retry (gemini.ts, anthropic.ts).
export const maxDuration = 120;

/** A 2,000-character question, escaped, and the assignment's id. */
const MAX_BODY_BYTES = 16_000;

// Module scope, so the window survives between requests on a warm instance.
// A brake on a stuck loop; 0072 caps a day at 100 questions an assignment.
const limiter = createRateLimiter({ limit: 30, windowMs: 10 * 60_000 });

let deps: StudentAiDeps | null = null;

function getDeps(): StudentAiDeps {
  if (deps) return deps;
  const choice = chooseProvider(process.env);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase is not configured on the server.");
  deps = {
    // Off without a key. Who may ask is decided per request, in the database.
    model: choice
      ? choice.provider === "gemini"
        ? geminiModel({ apiKey: choice.apiKey, model: choice.model })
        : anthropicModel({ apiKey: choice.apiKey, model: choice.model })
      : null,
    connect: supabaseStudentDb(url, anonKey),
    limiter,
    log: (message, detail) => console.error(message, detail ?? ""),
  };
  return deps;
}

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status });

export async function POST(req: Request): Promise<Response> {
  // Nobody without a sign-in gets as far as having their body read.
  const authorization = req.headers.get("authorization");
  if (!authorization) return fail(401, "Sign in to ask the tutor.");
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return fail(413, "That question is too long. Keep it under 2,000 characters.");

  let body: unknown;
  try {
    // Measured as read, not only as declared: a chunked body has no length header.
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return fail(413, "That question is too long. Keep it under 2,000 characters.");
    body = JSON.parse(raw);
  } catch {
    return fail(400, "That request could not be read.");
  }

  try {
    const out = await handleStudentAi({ authorization, body }, getDeps());
    return Response.json(out.body, { status: out.status });
  } catch (e) {
    console.error("student-ai: unhandled failure", e);
    return fail(500, "The tutor ran into a problem. Ask again.");
  }
}
