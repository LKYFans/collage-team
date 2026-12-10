// The server side of Collage Capture, the browser extension (collage-trace's
// extension/). It keeps collage-trace's API, so the same extension links to
// either app:
//
//   POST /api/link               { code, kind: "capture_extension", version, label } → { token, api_base, user_id, user_email }
//   GET  /api/capture/state      who it records for, standing choices, decisions (ids and counts only)
//   GET  /api/capture/poll       has anyone pressed "Scan now"?
//   POST /api/capture/report     a scan's counts
//   POST /api/capture/settings   the standing "record new chats in this Claude Project" choice
//   POST /api/capture/unlink     the student pressed Unlink in the extension
//   POST /api/capture/commit     one chat it read from claude.ai (gzipped when x-collage-encoding: gzip)
//
// There is no service-role key here. Every call goes to a function in 0068
// with the extension's token, using the public anon key; the database checks
// the token (only its hash is stored) and acts for that student alone.
//
// Before a commit, this applies the same rule as collage-trace's server
// (engine/capture/capture-rules.ts: included chats, or new chats in the chosen
// project that don't look personal) and the same capture guard as every other
// path (compareToRecord), so a chat claude.ai sent back looking wrong is
// refused and waits on "Add chats", marked as needing a look.
//
// Handlers take an `Rpc`, so tests drive them without a network.

import { gunzipSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { compareToRecord, guardMessage, importedChatOf, type RecordedChat } from "../capture";
import { decideAfterFetch, type AfterFetch } from "../engine/capture/capture-rules";
import type { NormalizedConversation } from "../engine/capture/normalize";

export interface RpcError {
  code?: string;
  message: string;
}

/** Call one database function as the anon role. */
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: RpcError | null }>;

/** The anon client, as the routes use it. No session: the token is the credential. */
export function anonRpc(): Rpc {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase is not configured on the server.");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return async (fn, args) => {
    const { data, error } = await db.rpc(fn, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  };
}

const NO_STORE = { "cache-control": "no-store" };

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

/** collage-trace's words, which the extension shows as they are. */
export const UNLINKED = "Collage Capture is not linked (unknown or revoked token). Link it again with a code from Add chats in Collage.";

const unauthorized = () => json({ error: UNLINKED }, 401);

/** The bearer token, if the request has one that could be ours. */
export function tokenOf(request: Request): string | null {
  const m = /^Bearer\s+(cc_[0-9a-f]{64})\s*$/i.exec(request.headers.get("authorization") ?? "");
  return m ? m[1].toLowerCase() : null;
}

/** A database error as a response: a dead token is 401, anything else 500 with its message. */
function failed(error: RpcError): Response {
  if (error.code === "28000") return unauthorized();
  return json({ error: error.message }, 500);
}

async function bodyJson(request: Request, maxBytes: number): Promise<unknown> {
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > maxBytes) throw new Error("too big");
  const bytes = request.headers.get("x-collage-encoding") === "gzip" ? gunzipSync(raw, { maxOutputLength: 64 * 1024 * 1024 }) : raw;
  return JSON.parse(bytes.toString("utf8"));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number, min = 0): v is string => typeof v === "string" && v.length >= min && v.length <= max;
const strOrNull = (v: unknown, max: number): v is string | null => v === null || str(v, max);
const optStr = (v: unknown, max: number): v is string | undefined => v === undefined || str(v, max);

// ------------------------------------------------------------------ link

const CODE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export async function handleLink(request: Request, rpc: Rpc): Promise<Response> {
  let body: unknown;
  try {
    body = await bodyJson(request, 4_000);
  } catch {
    return json({ error: "bad code" }, 400);
  }
  if (!isObj(body) || typeof body.code !== "string") return json({ error: "bad code" }, 400);
  const code = body.code.trim().toUpperCase();
  const kind = body.kind ?? "claude_code";
  if (!CODE.test(code) || !optStr(body.version, 40) || !optStr(body.label, 200)) return json({ error: "bad code" }, 400);
  if (kind !== "capture_extension") return json({ error: "This Collage links Collage Capture only." }, 400);
  const { data, error } = await rpc("capture_link", { code, version: body.version ?? null, label: body.label ?? null });
  if (error) {
    // The extension matches this exact text to tell the student to get a new code.
    if (error.code === "P0002") return json({ error: "code expired or already used" }, 404);
    return json({ error: "could not link Collage Capture" }, 500);
  }
  const linked = data as { token: string; user_id: string; user_email: string };
  return json({ token: linked.token, api_base: new URL(request.url).origin, user_id: linked.user_id, user_email: linked.user_email });
}

// ------------------------------------------------------------------ state, poll, unlink

/** A GET or POST that only needs the token and returns what the function returns. */
async function simple(request: Request, rpc: Rpc, fn: string, wrap: (data: unknown) => unknown = (d) => d): Promise<Response> {
  const token = tokenOf(request);
  if (!token) return unauthorized();
  const { data, error } = await rpc(fn, { token });
  if (error) return failed(error);
  return json(wrap(data));
}

/** GET /api/capture/state. It also tells the extension it may offer its pick of the team's Claude Project (0074). */
export const handleState = (request: Request, rpc: Rpc) =>
  simple(request, rpc, "capture_device_state", (d) => (isObj(d) ? { ...d, accepts_project_guess: true } : d));
export const handlePoll = (request: Request, rpc: Rpc) => simple(request, rpc, "capture_device_poll");
export const handleUnlink = (request: Request, rpc: Rpc) => simple(request, rpc, "capture_device_unlink", (t) => ({ unlinked_at: t }));

// ------------------------------------------------------------------ report

// about_project (0073): of the waiting chats, those that match the project text. Sent only with project text.
const COUNTS = ["chats_seen", "fetched", "recorded_chats", "new_events", "auto_recorded", "waiting", "held_personal", "needs_check", "about_project", "errors"] as const;

export async function handleReport(request: Request, rpc: Rpc): Promise<Response> {
  const token = tokenOf(request);
  if (!token) return unauthorized();
  let body: unknown;
  try {
    body = await bodyJson(request, 8_000);
  } catch {
    return json({ error: "Bad request." }, 422);
  }
  if (!isObj(body) || !isObj(body.counts) || !optStr(body.version, 40)) return json({ error: "Bad request." }, 422);
  const problem = body.problem ?? null;
  if (!strOrNull(problem, 300)) return json({ error: "Bad request." }, 422);
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(body.counts)) {
    if (!(COUNTS as readonly string[]).includes(k) || typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 1_000_000) {
      return json({ error: "Bad request." }, 422);
    }
    counts[k] = v;
  }
  for (const k of COUNTS) counts[k] ??= 0;
  const { data, error } = await rpc("capture_device_report", { token, counts, problem, version: body.version ?? null });
  if (error) return failed(error);
  return json({ last_scan_at: data });
}

// ------------------------------------------------------------------ settings

export async function handleSettings(request: Request, rpc: Rpc): Promise<Response> {
  const token = tokenOf(request);
  if (!token) return unauthorized();
  let body: unknown;
  try {
    body = await bodyJson(request, 4_000);
  } catch {
    return json({ error: "Bad request." }, 422);
  }
  if (
    !isObj(body) ||
    !strOrNull(body.claude_project_id ?? null, 200) ||
    !strOrNull(body.claude_project_name ?? null, 300) ||
    typeof body.auto_include_project !== "boolean" ||
    !optStr(body.version, 40) ||
    (body.guess !== undefined && typeof body.guess !== "boolean")
  ) {
    return json({ error: "Bad request." }, 422);
  }
  // `guess` (0074): the team's project the extension picked out while the student has chosen nothing. Only sent
  // when set, so a Save from an older extension still reaches a database without 0074.
  const { data, error } = await rpc("capture_device_settings", {
    token,
    project_id: body.claude_project_id ?? null,
    project_name: body.claude_project_name ?? null,
    auto: body.auto_include_project,
    version: body.version ?? null,
    ...(body.guess === true ? { guess: true } : {}),
  });
  if (error) return failed(error);
  return json({ settings: data });
}

// ------------------------------------------------------------------ commit

/** The extension's chat, checked field by field (collage-trace's normalizedConversation). */
export function conversationOf(v: unknown): NormalizedConversation | null {
  if (!isObj(v) || !str(v.claude_conversation_id, 200, 1) || !strOrNull(v.title, 2000) || !strOrNull(v.claude_project_id, 200)) return null;
  if (!Array.isArray(v.messages) || v.messages.length > 20_000) return null;
  const messages: NormalizedConversation["messages"] = [];
  for (const m of v.messages) {
    if (!isObj(m) || !str(m.claude_message_id, 200, 1) || (m.sender !== "human" && m.sender !== "assistant") || !str(m.created_at, 64) || !str(m.text, 2_000_000)) {
      return null;
    }
    if (Number.isNaN(Date.parse(m.created_at))) return null;
    messages.push({ claude_message_id: m.claude_message_id.trim(), sender: m.sender, created_at: m.created_at, text: m.text });
  }
  return { claude_conversation_id: v.claude_conversation_id.trim(), title: v.title, claude_project_id: v.claude_project_id, messages };
}

const WHY: Record<Exclude<AfterFetch, "record" | "auto_record">, string> = {
  skip_excluded: "You left this chat out, so it is not recorded.",
  hold_personal: "This chat looks personal, so it waits for you to decide in Collage.",
  wait: "This chat is new: it waits for you to decide in Collage.",
};

interface OnRecord {
  decision: "include" | "exclude" | null;
  chat_id: string | null;
  messages: { claude_message_id: string; content_hash: string }[];
  settings: { auto_include_project: boolean; claude_project_id: string | null } | null;
}

export async function handleCommit(request: Request, rpc: Rpc): Promise<Response> {
  const token = tokenOf(request);
  if (!token) return unauthorized();
  let body: unknown;
  try {
    body = await bodyJson(request, 32 * 1024 * 1024);
  } catch {
    return json({ error: "The upload could not be read." }, 400);
  }
  const conv = isObj(body) ? conversationOf(body.conversation) : null;
  if (!conv || (isObj(body) && body.auto !== undefined && typeof body.auto !== "boolean")) return json({ error: "Bad request." }, 422);

  // What the record says about this chat, and the student's standing choice.
  const { data, error } = await rpc("capture_device_chat", { token, conversation_id: conv.claude_conversation_id });
  if (error) return failed(error);
  const rec = data as OnRecord;
  const settings = rec.settings ?? { auto_include_project: false, claude_project_id: null };
  const outcome = decideAfterFetch(
    conv,
    rec.decision ? { claude_conversation_id: conv.claude_conversation_id, decision: rec.decision, message_count: rec.messages.length } : undefined,
    settings,
  );
  if (outcome !== "record" && outcome !== "auto_record") return json({ error: WHY[outcome], outcome }, 409);

  // The capture guard, as on every path: a chat that looks re-keyed, mass-edited or unreadable waits for the student.
  const chat = importedChatOf(conv);
  const recorded: RecordedChat | undefined =
    rec.decision === "include" && rec.chat_id
      ? { claudeConversationId: conv.claude_conversation_id, chatId: rec.chat_id, messages: rec.messages.map((m) => ({ claudeMessageId: m.claude_message_id, contentHash: m.content_hash })) }
      : undefined;
  const cmp = await compareToRecord(chat, recorded);
  if (cmp.outcome === "refused" && cmp.refusedFor) {
    return json({ error: guardMessage(cmp.refusedFor, conv.title), outcome: "check", reason: cmp.refusedFor }, 409);
  }

  const { data: written, error: writeError } = await rpc("capture_device_record", {
    token,
    chat: {
      claude_conversation_id: chat.claudeConversationId,
      title: chat.title,
      started_at: chat.startedAt,
      messages: chat.messages.map((m) => ({ claude_message_id: m.claudeMessageId, role: m.role, sent_at: m.sentAt, text: m.text })),
    },
    auto: outcome === "auto_record",
    project_id: conv.claude_project_id,
  });
  if (writeError) {
    // The database applies the rule again; it can only disagree if the student changed their mind mid-scan.
    const m = /^(skip_excluded|wait): (.*)$/.exec(writeError.message);
    if (m) return json({ error: m[2], outcome: m[1] }, 409);
    return failed(writeError);
  }
  const result = written as { chat_id: string; outcome: string; added: number; changed: number; missing: number };
  return json({ appended: result.added, outcome, chat_id: result.chat_id, recorded: result.outcome }, 201);
}
