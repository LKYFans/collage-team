// The tutor's browser side: when a student gets it, how a conversation pairs
// up, and what a failed request turns into.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TutorMessage } from "@/assistant/studentAi";
import { ALL_ACTIVE, DEFAULT_ACTIVE } from "@/buckets/active";
import type { BucketId } from "@/buckets/types";

const session = vi.hoisted(() => ({ token: "tok" as string | null }));
vi.mock("@/lib/supabaseClient", () => ({
  requireSupabase: () => ({
    auth: {
      getSession: async () => ({
        data: {
          session: session.token ? { access_token: session.token } : null,
        },
      }),
    },
  }),
}));

const { askTutor, exchanges, tutorOn } = await import("./tutor");

const m = (over: Partial<TutorMessage>): TutorMessage => ({
  id: "x",
  role: "student",
  body: "",
  question_id: null,
  draft_n: null,
  created_at: "2026-12-01T10:00:00Z",
  ...over,
});

describe("tutorOn", () => {
  const without = (id: BucketId) =>
    new Set([...ALL_ACTIVE].filter((b) => b !== id));

  it("needs AI for students, and the assignment not turned off", () => {
    expect(tutorOn(ALL_ACTIVE, true)).toBe(true);
    expect(tutorOn(ALL_ACTIVE, undefined)).toBe(true);
    expect(tutorOn(ALL_ACTIVE, false)).toBe(false);
    expect(tutorOn(without("ai_for_students"), true)).toBe(false);
  });

  it("is off where switches can't be read: new buckets start off", () => {
    expect(DEFAULT_ACTIVE.has("ai_for_students")).toBe(false);
    expect(tutorOn(undefined, true)).toBe(false);
    expect(tutorOn(null, true)).toBe(false);
  });
});

describe("exchanges", () => {
  it("pairs each question with its answer, keeps unanswered ones, and drops stray answers", () => {
    const out = exchanges([
      m({ id: "q1", body: "A?" }),
      m({ id: "q2", body: "B?" }),
      m({ id: "t2", role: "tutor", body: "b", question_id: "q2" }),
      m({ id: "t1", role: "tutor", body: "a", question_id: "q1" }),
      m({ id: "t9", role: "tutor", body: "stray", question_id: "q9" }),
      m({ id: "q3", body: "C?" }),
    ]);
    expect(
      out.map((p) => `${p.question.body}=${p.answer?.body ?? "-"}`),
    ).toEqual(["A?=a", "B?=b", "C?=-"]);
  });
});

describe("askTutor", () => {
  beforeEach(() => {
    session.token = "tok";
  });

  it("posts the question with the student's sign-in and hands back what the route said", async () => {
    const reply = {
      ok: true,
      question: m({ id: "q" }),
      answer: m({ id: "t", role: "tutor" }),
    };
    const f = vi.fn(
      async () => new Response(JSON.stringify(reply), { status: 200 }),
    );
    expect(await askTutor("a1", "Why?", f as unknown as typeof fetch)).toEqual(
      reply,
    );
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/student-ai");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer tok",
    );
    expect(JSON.parse(init.body as string)).toEqual({
      activityId: "a1",
      question: "Why?",
    });
  });

  it("passes on a refusal, with the kept question", async () => {
    const reply = { ok: false, error: "Busy.", question: m({ id: "q" }) };
    const f = vi.fn(
      async () => new Response(JSON.stringify(reply), { status: 503 }),
    );
    expect(await askTutor("a1", "Why?", f as unknown as typeof fetch)).toEqual(
      reply,
    );
  });

  it("says so without a sign-in, a connection or a readable answer", async () => {
    session.token = null;
    const f = vi.fn();
    expect(await askTutor("a1", "Why?", f as unknown as typeof fetch)).toEqual({
      ok: false,
      error: "Your sign-in has expired. Reload the page and sign in again.",
    });
    expect(f).not.toHaveBeenCalled();
    session.token = "tok";
    const down = vi.fn(async () =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    expect(
      (await askTutor("a1", "Why?", down as unknown as typeof fetch)).ok,
    ).toBe(false);
    const html = vi.fn(
      async () => new Response("<html>504</html>", { status: 504 }),
    );
    expect(
      await askTutor("a1", "Why?", html as unknown as typeof fetch),
    ).toEqual({
      ok: false,
      error: "No answer came back. Ask again.",
    });
  });
});
