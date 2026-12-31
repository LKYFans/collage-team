// One turn of a student's Claude chat on their workspace, with everything that
// touches the network passed in.
//
// The turn is recorded before the student sees the reply, and a turn that can't
// be recorded is not shown: the ledger is the record of how AI was used, so a
// reply that isn't in it must not have been given. That is also why the reply
// comes back whole instead of streaming.
//
// Who is asking is settled by the database, as them: it hands over a chat's
// history only to the student it belongs to (0074, workspaceChatSource.ts). The
// instructors' allow-list (allowList.ts) doesn't apply. What a student can
// spend is held by the count of their prompts in the last 24 hours, which the
// ledger itself keeps, with the in-memory limiter for a page stuck in a loop.

import { MAX_PROMPT, type ChatRequest, type ChatResponse } from "@/workspace/chat";
import type { AiMessage } from "@/workspace/types";
import { bearer, wait } from "./handle";
import { ModelError, type Model, type ModelResult, type ModelTurn } from "./model";
import type { RateLimiter } from "./rateLimit";

/** Prompts one student may send in any 24 hours, across all their chats. */
export const DAILY_PROMPTS = 100;
const DAY_SEC = 24 * 60 * 60;

/** How much of a chat goes back to the model. Past this its oldest turns are left out. */
export const HISTORY_CHARS = 120_000;

export type Asked<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

export interface TurnContext {
  studentId: string;
  /** Prompts in the last 24 hours, and when the first of them was sent. */
  sent: number;
  firstAt: string | null;
  /** The chat so far, oldest first. */
  history: ModelTurn[];
}

export interface Turn extends ChatRequest {
  reply: string;
  model: string;
  tookMs: number;
}

/** The database's side of a turn, as the student whose token it is. */
export interface TurnLedger {
  context: (token: string, blockId: string) => Promise<Asked<TurnContext>>;
  record: (token: string, turn: Turn) => Promise<Asked<AiMessage[]>>;
}

export interface WorkspaceChatDeps {
  /** Null when the site has no model key, or no secret to record turns with. */
  chat: { model: Model; modelName: string; ledger: TurnLedger } | null;
  limiter: RateLimiter;
  /** Server-side only. Never shown to the student. */
  log: (message: string, detail?: unknown) => void;
  now?: () => number;
}

export interface WorkspaceChatResult {
  status: number;
  body: ChatResponse;
}

/** The same for everyone on every turn, so the provider can keep it cached. */
export const CHAT_PROMPT = `You are Claude, in a chat box on a university student's workspace for a team project. The student may use AI freely on this project. Their instructor and teammates can read this chat, and it is recorded; say so if you are asked whether it is private.

Help with whatever they ask, at the length it needs. When something they say or plan looks wrong, tell them and explain why. You can't open links or see the rest of their workspace, so ask them to paste what you need.

The chat box shows plain text only. Write without Markdown: no asterisks, pound signs, tables or backticks. Separate paragraphs with a blank line, and start list items with a hyphen or a number.`;

const refuse = (status: number, error: string): WorkspaceChatResult => ({ status, body: { ok: false, error } });

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && ID_RE.test(v);

/** Without what Postgres can't keep: a NUL, or half of an emoji cut in two. */
const storable = (text: string) => text.replace(/\0|\p{Surrogate}/gu, "").trim();

export function parseChatRequest(body: unknown): Asked<ChatRequest> {
  const { blockId, session, prompt } = (body ?? {}) as Record<string, unknown>;
  if (!isId(blockId) || !isId(session) || typeof prompt !== "string") {
    return { ok: false, status: 400, error: "That request could not be read." };
  }
  const text = storable(prompt);
  if (!text) return { ok: false, status: 400, error: "Write something to send first." };
  if (text.length > MAX_PROMPT) {
    return { ok: false, status: 413, error: `That is ${text.length.toLocaleString("en")} characters. The most is ${MAX_PROMPT.toLocaleString("en")}.` };
  }
  return { ok: true, value: { blockId, session, prompt: text } };
}

/** The end of a chat that fits, starting on a prompt. */
export function recent(history: ModelTurn[], most = HISTORY_CHARS): ModelTurn[] {
  let from = history.length;
  let chars = 0;
  while (from > 0 && chars + history[from - 1].text.length <= most) {
    from -= 1;
    chars += history[from].text.length;
  }
  while (from < history.length && history[from].role !== "user") from += 1;
  return history.slice(from);
}

function providerFailure(e: unknown, log: WorkspaceChatDeps["log"]): WorkspaceChatResult {
  log("workspace-chat: model call failed", e);
  if (e instanceof ModelError && e.kind === "auth") {
    return refuse(503, "Claude's key was refused. Whoever runs this site needs to replace it.");
  }
  if (e instanceof ModelError && e.kind === "busy") {
    return refuse(503, "Claude is busy right now. Try again in a minute.");
  }
  return refuse(502, "No reply came back just now. Try again.");
}

/** The words to record as the reply, or null when there were none. */
function replyOf(result: ModelResult): string | null {
  const text = storable(result.text);
  if (result.refused) return [text, "(Claude declined to answer this.)"].filter(Boolean).join("\n\n");
  if (!text) return null;
  return result.truncated ? `${text}\n\n(The reply reached its length limit and stops here.)` : text;
}

export async function handleWorkspaceChat(
  req: { authorization: string | null; body: unknown },
  deps: WorkspaceChatDeps,
): Promise<WorkspaceChatResult> {
  const { chat, limiter, log } = deps;
  const now = deps.now ?? Date.now;
  if (!chat) return refuse(503, "Claude chats are not switched on for this site yet.");

  const token = bearer(req.authorization);
  if (!token) return refuse(401, "Sign in to use a Claude chat.");

  const parsed = parseChatRequest(req.body);
  if (!parsed.ok) return refuse(parsed.status, parsed.error);
  const { blockId, prompt } = parsed.value;

  let context: Asked<TurnContext>;
  try {
    context = await chat.ledger.context(token, blockId);
  } catch (e) {
    log("workspace-chat: reading the chat failed", e);
    return refuse(502, "Your chat could not be read just now. Try again.");
  }
  if (!context.ok) return refuse(context.status, context.error);
  const { studentId, sent, firstAt, history } = context.value;

  if (sent >= DAILY_PROMPTS) {
    const free = firstAt ? Math.ceil((Date.parse(firstAt) - now()) / 1000) + DAY_SEC : DAY_SEC;
    return refuse(429, `You have sent ${sent} prompts in 24 hours, which is the most. You can send another in ${wait(Math.max(1, free))}.`);
  }
  const taken = limiter.take(studentId);
  if (!taken.ok) return refuse(429, `That is a lot of prompts at once. Try again in ${wait(taken.retryAfterSec)}.`);

  const asked = now();
  let result: ModelResult;
  try {
    result = await chat.model({
      system: CHAT_PROMPT,
      turns: [...recent(history), { role: "user", text: prompt }],
      tools: [],
      continues: true,
    });
  } catch (e) {
    return providerFailure(e, log);
  }
  const reply = replyOf(result);
  if (!reply) {
    log("workspace-chat: an answer with no words in it", { truncated: Boolean(result.truncated) });
    return refuse(502, "No reply came back just now. Try again.");
  }

  let recorded: Asked<AiMessage[]>;
  try {
    recorded = await chat.ledger.record(token, { ...parsed.value, reply, model: chat.modelName, tookMs: now() - asked });
  } catch (e) {
    log("workspace-chat: recording the turn failed", e);
    return refuse(502, "Claude replied, but the reply could not be recorded, so it is not shown. Try again.");
  }
  if (!recorded.ok) return refuse(recorded.status, recorded.error);
  return { status: 200, body: { ok: true, messages: recorded.value } };
}
