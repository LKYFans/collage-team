// The student tutor's route, with everything that touches the network passed
// in.
//
// The gates run cheapest-first, and the question is kept before the model is
// asked: the record is the point of the bucket, so nothing reaches the model
// that isn't in it. The answer is kept before it is shown, for the same
// reason; an answer that couldn't be kept isn't shown at all.
//
// Who may spend the key: a student of a class a platform admin switched AI
// for students on for (only an admin can, 0067), on an assignment their
// instructor hasn't turned it off for. ask_student_ai (0072) checks those as
// the student. The admin page's switch for the whole site, off, keeps every
// student out as it does every instructor. The site's email allow-list is
// for instructors, and isn't asked here.

import { TUTOR_LIMITS, type StudentAiResponse, type TutorMessage } from "../studentAi";
import { AI_OFF, type AiAccess } from "./allowList";
import { bearer, wait } from "./handle";
import { ModelError, type Model, type ModelResult } from "./model";
import type { RateLimiter } from "./rateLimit";
import { readAsked, TUTOR_MAX_OUTPUT_TOKENS, TUTOR_PROMPT, tutorTurns } from "./studentTutor";

/** A refusal the database gave in words for the student: shown as it is. */
export class TutorRefusal extends Error {
  constructor(
    readonly status: 400 | 403 | 429,
    message: string,
  ) {
    super(message);
    this.name = "TutorRefusal";
  }
}

/** The student's own database session, from their sign-in. */
export interface StudentDb {
  userId: string;
  /** The admin page's word on this account (0069); null when unknown. */
  access: AiAccess | null;
  /** ask_student_ai: keep the question, get the context. Throws TutorRefusal. */
  ask: (activityId: string, question: string) => Promise<unknown>;
  /** answer_student_ai: keep the answer. Throws TutorRefusal. */
  answer: (questionId: string, text: string) => Promise<TutorMessage>;
}

export interface StudentAiDeps {
  /** Null when no provider key is configured: the tutor is then off. */
  model: Model | null;
  connect: (token: string) => Promise<{ ok: true; db: StudentDb } | { ok: false; status: 401; error: string }>;
  limiter: RateLimiter;
  /** Server-side only. Never shown to the student. */
  log: (message: string, detail?: unknown) => void;
}

export interface StudentAiResult {
  status: number;
  body: StudentAiResponse;
}

const refuse = (status: number, error: string, question?: TutorMessage): StudentAiResult => ({
  status,
  body: question ? { ok: false, error, question } : { ok: false, error },
});

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseStudentAiRequest(
  body: unknown,
): { ok: true; activityId: string; question: string } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { ok: false, error: "it is not an object" };
  const { activityId, question } = body as Record<string, unknown>;
  if (typeof activityId !== "string" || !ID_RE.test(activityId)) return { ok: false, error: "no assignment" };
  if (typeof question !== "string" || !question.trim()) return { ok: false, error: "no question" };
  return { ok: true, activityId, question: question.trim() };
}

function providerFailure(e: unknown, log: StudentAiDeps["log"], question: TutorMessage): StudentAiResult {
  log("student-ai: model call failed", e);
  if (e instanceof ModelError && e.kind === "busy") {
    return refuse(503, "The tutor is busy right now. Ask again in a minute.", question);
  }
  if (e instanceof ModelError && e.kind === "auth") {
    return refuse(503, "The tutor can't be reached just now. Tell your instructor.", question);
  }
  return refuse(502, "No answer came back just now. Ask again.", question);
}

/** The answer as it will be kept: whole, or marked where it was cut off. */
export function answerText(result: ModelResult): string | null {
  const text = result.text.trim();
  if (!text) return null;
  const marked = result.truncated ? `${text} …` : text;
  return marked.length > TUTOR_LIMITS.answer ? `${marked.slice(0, TUTOR_LIMITS.answer - 2)} …` : marked;
}

export async function handleStudentAi(
  req: { authorization: string | null; body: unknown },
  deps: StudentAiDeps,
): Promise<StudentAiResult> {
  if (!deps.model) return refuse(503, "The AI tutor isn't switched on for this site yet.");

  const token = bearer(req.authorization);
  if (!token) return refuse(401, "Sign in to ask the tutor.");

  const parsed = parseStudentAiRequest(req.body);
  if (!parsed.ok) return refuse(400, `That request could not be read: ${parsed.error}.`);
  if (parsed.question.length > TUTOR_LIMITS.question) {
    return refuse(400, "That question is too long. Keep it under 2,000 characters.");
  }

  let conn: Awaited<ReturnType<StudentAiDeps["connect"]>>;
  try {
    conn = await deps.connect(token);
  } catch (e) {
    deps.log("student-ai: sign-in check failed", e);
    return refuse(502, "Your sign-in could not be checked just now. Try again.");
  }
  if (!conn.ok) return refuse(conn.status, conn.error);
  const { db } = conn;

  if (db.access === "off") return refuse(403, AI_OFF);
  const taken = deps.limiter.take(db.userId);
  if (!taken.ok) {
    return refuse(429, `That's a lot of questions in a short time. Try again in ${wait(taken.retryAfterSec)}.`);
  }

  // Kept first: from here on, the question is in the record whatever happens.
  let raw: unknown;
  try {
    raw = await db.ask(parsed.activityId, parsed.question);
  } catch (e) {
    if (e instanceof TutorRefusal) return refuse(e.status, e.message);
    deps.log("student-ai: keeping the question failed", e);
    return refuse(502, "Your question couldn't be kept just now, so it wasn't asked. Try again.");
  }
  const asked = readAsked(raw);
  if (!asked) {
    deps.log("student-ai: unreadable context from ask_student_ai", { type: typeof raw });
    return refuse(502, "Your question couldn't be kept just now, so it wasn't asked. Try again.");
  }
  const question: TutorMessage = {
    id: asked.id,
    role: "student",
    body: parsed.question,
    question_id: null,
    draft_n: asked.context.draftN,
    created_at: asked.createdAt,
  };

  let result: ModelResult;
  try {
    result = await deps.model({
      system: TUTOR_PROMPT,
      turns: tutorTurns(asked.context, parsed.question),
      tools: [],
      maxOutputTokens: TUTOR_MAX_OUTPUT_TOKENS,
    });
  } catch (e) {
    return providerFailure(e, deps.log, question);
  }
  const text = answerText(result);
  if (!text) {
    deps.log("student-ai: an empty answer", { truncated: Boolean(result.truncated), calls: result.toolCalls.length });
    return refuse(502, "No answer came back just now. Ask again.", question);
  }

  let answer: TutorMessage;
  try {
    answer = await db.answer(asked.id, text);
  } catch (e) {
    deps.log("student-ai: keeping the answer failed", e);
    const why = e instanceof TutorRefusal ? ` ${e.message}` : "";
    return refuse(502, `The tutor's answer couldn't be kept, so it isn't shown.${why} Ask again.`, question);
  }
  return { status: 200, body: { ok: true, question, answer } };
}
