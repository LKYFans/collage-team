// POST /api/project-rubric-import — draft a project's rubric from a PDF.
//
// The browser has already uploaded the PDF to the private "imports" bucket
// (src/faculty/projects/rubricImportClient.ts); this reads the path, checks
// who is asking, fetches the PDF as them, and asks the model to lay it out as
// categories with five levels each. It writes nothing: the draft goes back to
// the project editor, where the instructor edits it and saves it herself. See
// src/assistant/server/rubricImportHandle.ts for the gates and
// src/projects/rubricDraft.ts for what comes back.

import { allowListFrom } from "@/assistant/server/allowList";
import { anthropicModel } from "@/assistant/server/anthropic";
import { geminiModel } from "@/assistant/server/gemini";
import { supabaseDownloader } from "@/assistant/server/importDownload";
import { chooseProvider } from "@/assistant/server/provider";
import { createRateLimiter } from "@/assistant/server/rateLimit";
import { handleRubricImport, type RubricImportDeps } from "@/assistant/server/rubricImportHandle";
import { supabaseVerifier } from "@/assistant/server/verify";

export const runtime = "nodejs";
// A PDF read whole can take the model a minute or more, and the provider call
// is allowed one retry (see gemini.ts and anthropic.ts).
export const maxDuration = 300;

/** Two ids and a path. Anything bigger is not this request. */
const MAX_BODY_BYTES = 4_000;

// Module scope, so the window survives between requests on a warm instance.
const limiter = createRateLimiter({ limit: 10, windowMs: 10 * 60_000 });

let deps: RubricImportDeps | null = null;

function getDeps(): RubricImportDeps {
  if (deps) return deps;
  const choice = chooseProvider(process.env);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase is not configured on the server.");
  const allowList = allowListFrom(process.env.ASSISTANT_ALLOWED_EMAILS, process.env.NODE_ENV);
  deps = {
    // Off without a key, and off in production without a list of who may use it.
    model:
      choice && allowList.on
        ? choice.provider === "gemini"
          ? geminiModel({ apiKey: choice.apiKey, model: choice.model })
          : anthropicModel({ apiKey: choice.apiKey, model: choice.model })
        : null,
    verify: supabaseVerifier(url, anonKey),
    allowed: allowList.may,
    limiter,
    download: supabaseDownloader(url, anonKey),
    log: (message, detail) => console.error(message, detail ?? ""),
  };
  return deps;
}

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status });

export async function POST(req: Request): Promise<Response> {
  // Nobody without a sign-in gets as far as having their body read.
  const authorization = req.headers.get("authorization");
  if (!authorization) return fail(401, "Sign in to import a rubric.");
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
    const out = await handleRubricImport({ authorization, body }, getDeps());
    return Response.json(out.body, { status: out.status });
  } catch (e) {
    console.error("project-rubric-import: unhandled failure", e);
    return fail(500, "The import ran into a problem. Try again.");
  }
}
