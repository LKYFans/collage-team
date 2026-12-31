// POST /api/workspace-chat — one turn of a student's Claude chat.
//
// The browser sends the prompt and which chat it is for (src/workspace/
// chatClient.ts); this has the database check whose chat that is, asks Claude
// with the chat's history, records the prompt and the reply in the ledger, and
// returns both. See src/assistant/server/workspaceChatHandle.ts for the gates.
//
// Anthropic only, whatever ASSISTANT_PROVIDER says: the block is called a Claude
// chat, and the notice each student accepts names Anthropic as who reads it.

import { anthropicModel } from "@/assistant/server/anthropic";
import { DEFAULT_MODELS } from "@/assistant/server/provider";
import { createRateLimiter } from "@/assistant/server/rateLimit";
import { handleWorkspaceChat, type WorkspaceChatDeps } from "@/assistant/server/workspaceChatHandle";
import { supabaseTurnLedger } from "@/assistant/server/workspaceChatSource";
import { MAX_PROMPT, type ChatResponse } from "@/workspace/chat";

export const runtime = "nodejs";
// The provider call is allowed two tries of two minutes (anthropic.ts).
export const maxDuration = 300;

/** A prompt at its longest, every character escaped, and two ids. */
const MAX_BODY_CHARS = MAX_PROMPT * 6 + 1_000;

// Module scope, so the window survives between requests on a warm instance. The
// day's limit is the ledger's (DAILY_PROMPTS); this only stops a stuck page.
const limiter = createRateLimiter({ limit: 20, windowMs: 5 * 60_000 });

let deps: WorkspaceChatDeps | null = null;

function getDeps(): WorkspaceChatDeps {
  if (deps) return deps;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase is not configured on the server.");
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  const secret = process.env.LEDGER_SERVER_SECRET?.trim();
  const modelName = process.env.WORKSPACE_CHAT_MODEL?.trim() || DEFAULT_MODELS.anthropic;
  if (!apiKey) console.error("workspace-chat is off: ANTHROPIC_API_KEY is not set");
  if (!secret) console.error("workspace-chat is off: LEDGER_SERVER_SECRET is not set (scripts/ledger-secret.mjs makes one)");
  deps = {
    chat:
      apiKey && secret
        ? { model: anthropicModel({ apiKey, model: modelName }), modelName, ledger: supabaseTurnLedger(url, anonKey, secret) }
        : null,
    limiter,
    log: (message, detail) => console.error(message, detail ?? ""),
  };
  return deps;
}

const fail = (status: number, error: string) => Response.json({ ok: false, error } satisfies ChatResponse, { status });

export async function POST(req: Request): Promise<Response> {
  // Nobody without a sign-in gets as far as having their body read.
  const authorization = req.headers.get("authorization");
  if (!authorization) return fail(401, "Sign in to use a Claude chat.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_CHARS) return fail(413, "That prompt is too long.");

  let body: unknown;
  try {
    // Measured as read, not only as declared: a chunked body has no length header.
    const raw = await req.text();
    if (raw.length > MAX_BODY_CHARS) return fail(413, "That prompt is too long.");
    body = JSON.parse(raw);
  } catch {
    return fail(400, "That request could not be read.");
  }

  try {
    const out = await handleWorkspaceChat({ authorization, body }, getDeps());
    return Response.json(out.body, { status: out.status });
  } catch (e) {
    console.error("workspace-chat: unhandled failure", e);
    return fail(500, "The chat ran into a problem. Try again.");
  }
}
