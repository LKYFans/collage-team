// The student tutor's route, minus the network. Every gate is pinned in the
// order it runs, because each stops somebody spending the model key who
// should not; and the record is pinned too: the question is kept before the
// model is asked, and an answer is shown only once it is kept.

import { describe, expect, it, vi } from "vitest";
import type { TutorMessage } from "../studentAi";
import { AI_OFF } from "./allowList";
import { ModelError, type Model } from "./model";
import { answerText, handleStudentAi, parseStudentAiRequest, TutorRefusal, type StudentAiDeps, type StudentDb } from "./studentAiHandle";
import { TUTOR_PROMPT } from "./studentTutor";
import { tutorRefusal } from "./verify";

const activityId = "7c2a4d3b-2222-4333-8444-a55566667777";
const qid = "11111111-2222-4333-8444-555566667777";
const body = { activityId, question: "  Where do I start?  " };

const asked = {
  id: qid,
  created_at: "2026-12-01T10:00:00Z",
  draft_n: 3,
  title: "Forces",
  topic: "Week 2",
  brief: "Explain the push.",
  draft: "Mass times acceleration",
  history: [{ question: "What's a force?", answer: "What do you think pushes the cart?" }],
};

const kept = (text: string): TutorMessage => ({
  id: "a1",
  role: "tutor",
  body: text,
  question_id: qid,
  draft_n: 3,
  created_at: "2026-12-01T10:00:05Z",
});

function student(over: Partial<StudentDb> = {}): StudentDb {
  return {
    userId: "u1",
    access: "unlisted",
    ask: vi.fn(async () => asked),
    answer: vi.fn(async (_q: string, text: string) => kept(text)),
    ...over,
  };
}

function deps(over: Partial<StudentAiDeps> = {}, db: StudentDb = student()): StudentAiDeps & { db: StudentDb } {
  return {
    model: vi.fn<Model>(async () => ({ text: "What do you already know about the cart?", toolCalls: [] })),
    connect: vi.fn(async () => ({ ok: true as const, db })),
    limiter: { take: vi.fn(() => ({ ok: true as const })) },
    log: vi.fn(),
    db,
    ...over,
  };
}

const call = (d: StudentAiDeps, auth: string | null = "Bearer tok", b: unknown = body) =>
  handleStudentAi({ authorization: auth, body: b }, d);

describe("handleStudentAi", () => {
  it("keeps the question, asks the tutor, keeps the answer, and hands both back", async () => {
    const d = deps();
    const out = await call(d);
    expect(out).toEqual({
      status: 200,
      body: {
        ok: true,
        question: {
          id: qid,
          role: "student",
          body: "Where do I start?",
          question_id: null,
          draft_n: 3,
          created_at: "2026-12-01T10:00:00Z",
        },
        answer: kept("What do you already know about the cart?"),
      },
    });
    expect(d.connect).toHaveBeenCalledWith("tok");
    expect(d.db.ask).toHaveBeenCalledWith(activityId, "Where do I start?");
    expect(d.db.answer).toHaveBeenCalledWith(qid, "What do you already know about the cart?");
    // Kept before asked, and asked before the answer is kept.
    const order = [vi.mocked(d.db.ask), vi.mocked(d.model as Model), vi.mocked(d.db.answer)].map(
      (f) => f.mock.invocationCallOrder[0],
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("puts the tutor's rules, the earlier turns and the student's work to the model, and asks for words", async () => {
    const d = deps();
    await call(d);
    const sent = vi.mocked(d.model as Model).mock.calls[0][0];
    expect(sent.system).toBe(TUTOR_PROMPT);
    expect(sent.tools).toEqual([]);
    expect(sent.maxOutputTokens).toBeLessThanOrEqual(2_000);
    expect(sent.turns.map((t) => t.role)).toEqual(["user", "assistant", "user"]);
    expect(sent.turns[0].text).toBe("What's a force?");
    const last = sent.turns[2].text;
    expect(last).toContain("<assignment>\nForces (Week 2)\n\nExplain the push.\n</assignment>");
    expect(last).toContain("<student_draft>\nDraft 3:\nMass times acceleration\n</student_draft>");
    expect(last).toContain("<question>\nWhere do I start?\n</question>");
  });

  it("is switched off without a model, before reading anything else", async () => {
    const d = deps({ model: null });
    expect(await call(d, null)).toEqual({
      status: 503,
      body: { ok: false, error: "The AI tutor isn't switched on for this site yet." },
    });
    expect(d.connect).not.toHaveBeenCalled();
  });

  it("needs a sign-in, then a readable request, before checking it", async () => {
    const d = deps();
    expect((await call(d, null)).status).toBe(401);
    expect((await call(d, "Basic x")).status).toBe(401);
    expect((await call(d, "Bearer tok", { activityId: "nope", question: "x" })).status).toBe(400);
    expect((await call(d, "Bearer tok", { activityId, question: "   " })).status).toBe(400);
    expect((await call(d, "Bearer tok", [])).status).toBe(400);
    expect(await call(d, "Bearer tok", { activityId, question: "x".repeat(2_001) })).toEqual({
      status: 400,
      body: { ok: false, error: "That question is too long. Keep it under 2,000 characters." },
    });
    expect(d.connect).not.toHaveBeenCalled();
    expect((await call(d, "Bearer tok", { activityId, question: "x".repeat(2_000) })).status).toBe(200);
  });

  it("passes on an expired sign-in, and says so when it can't be checked", async () => {
    const expired = deps({ connect: vi.fn(async () => ({ ok: false as const, status: 401 as const, error: "Expired." })) });
    expect(await call(expired)).toEqual({ status: 401, body: { ok: false, error: "Expired." } });
    const down = deps({ connect: vi.fn(async () => Promise.reject(new Error("network"))) });
    expect((await call(down)).status).toBe(502);
    expect(down.model).not.toHaveBeenCalled();
  });

  it("keeps everyone out when the admin page has the AI off for the site, before keeping anything", async () => {
    const d = deps({}, student({ access: "off" }));
    expect(await call(d)).toEqual({ status: 403, body: { ok: false, error: AI_OFF } });
    expect(d.db.ask).not.toHaveBeenCalled();
    expect(d.model).not.toHaveBeenCalled();
  });

  it("brakes a burst of questions per person, before keeping one", async () => {
    const d = deps({ limiter: { take: vi.fn(() => ({ ok: false as const, retryAfterSec: 90 })) } });
    expect(await call(d)).toEqual({
      status: 429,
      body: { ok: false, error: "That's a lot of questions in a short time. Try again in 2 minutes." },
    });
    expect(d.limiter.take).toHaveBeenCalledWith("u1");
    expect(d.db.ask).not.toHaveBeenCalled();
  });

  it("shows the database's own refusal as it is, and asks nothing", async () => {
    for (const [status, msg] of [
      [403, "The AI tutor is switched off for this class."],
      [403, "Your instructor has the AI tutor switched off for this assignment."],
      [429, "That's 100 questions to the tutor on this assignment in a day, the most it takes. Try again tomorrow."],
    ] as const) {
      const d = deps({}, student({ ask: vi.fn(async () => Promise.reject(new TutorRefusal(status, msg))) }));
      expect(await call(d)).toEqual({ status, body: { ok: false, error: msg } });
      expect(d.model).not.toHaveBeenCalled();
    }
  });

  it("asks nothing when the question couldn't be kept, and doesn't show why", async () => {
    for (const ask of [vi.fn(async () => Promise.reject(new Error("db down"))), vi.fn(async () => ({ id: qid }))]) {
      const d = deps({}, student({ ask }));
      expect(await call(d)).toEqual({
        status: 502,
        body: { ok: false, error: "Your question couldn't be kept just now, so it wasn't asked. Try again." },
      });
      expect(d.model).not.toHaveBeenCalled();
      expect(d.log).toHaveBeenCalled();
    }
  });

  it("hands the kept question back when the model fails, sorted by what the student can do", async () => {
    const cases = [
      [new ModelError("busy", "429"), 503, "The tutor is busy right now. Ask again in a minute."],
      [new ModelError("auth", "bad key"), 503, "The tutor can't be reached just now. Tell your instructor."],
      [new Error("boom"), 502, "No answer came back just now. Ask again."],
    ] as const;
    for (const [err, status, msg] of cases) {
      const d = deps({ model: vi.fn<Model>(async () => Promise.reject(err)) });
      const out = await call(d);
      expect(out.status).toBe(status);
      expect(out.body).toMatchObject({ ok: false, error: msg, question: { id: qid, body: "Where do I start?" } });
      expect(d.db.answer).not.toHaveBeenCalled();
    }
  });

  it("keeps no empty answer", async () => {
    const d = deps({ model: vi.fn<Model>(async () => ({ text: "  ", toolCalls: [] })) });
    expect((await call(d)).body).toMatchObject({ ok: false, error: "No answer came back just now. Ask again.", question: { id: qid } });
    expect(d.db.answer).not.toHaveBeenCalled();
  });

  it("doesn't show an answer that couldn't be kept", async () => {
    const d = deps(
      {},
      student({
        answer: vi.fn(async () =>
          Promise.reject(new TutorRefusal(403, "That part of the class is switched off just now, so nothing in it can change.")),
        ),
      }),
    );
    const out = await call(d);
    expect(out.status).toBe(502);
    expect(out.body).toMatchObject({
      ok: false,
      error:
        "The tutor's answer couldn't be kept, so it isn't shown. That part of the class is switched off just now, so nothing in it can change. Ask again.",
      question: { id: qid },
    });
    expect(JSON.stringify(out.body)).not.toContain("already know");
  });
});

describe("answerText", () => {
  it("trims, marks a cut-off answer, and keeps at most 8,000 characters", () => {
    expect(answerText({ text: "  Hi  ", toolCalls: [] })).toBe("Hi");
    expect(answerText({ text: "Half", toolCalls: [], truncated: true })).toBe("Half …");
    expect(answerText({ text: "", toolCalls: [] })).toBeNull();
    const long = answerText({ text: "y".repeat(9_000), toolCalls: [] })!;
    expect(long).toHaveLength(8_000);
    expect(long.endsWith(" …")).toBe(true);
  });
});

describe("parseStudentAiRequest", () => {
  it("wants an assignment id and a question", () => {
    expect(parseStudentAiRequest({ activityId, question: " Q " })).toEqual({ ok: true, activityId, question: "Q" });
    expect(parseStudentAiRequest({ activityId })).toEqual({ ok: false, error: "no question" });
    expect(parseStudentAiRequest({ question: "Q" })).toEqual({ ok: false, error: "no assignment" });
    expect(parseStudentAiRequest(null)).toEqual({ ok: false, error: "it is not an object" });
  });
});

describe("tutorRefusal", () => {
  it("passes on the refusals 0072 writes for students, and nothing else", () => {
    expect(tutorRefusal({ code: "42501", message: "Off." })).toEqual(new TutorRefusal(403, "Off."));
    expect(tutorRefusal({ code: "42501", message: "Off." })?.status).toBe(403);
    expect(tutorRefusal({ code: "54000", message: "Full." })?.status).toBe(429);
    expect(tutorRefusal({ code: "22004", message: "Empty." })?.status).toBe(400);
    expect(tutorRefusal({ code: "22001", message: "Long." })?.status).toBe(400);
    expect(tutorRefusal({ code: "PGRST202", message: "No function." })).toBeNull();
    expect(tutorRefusal({ message: "Network." })).toBeNull();
  });
});
