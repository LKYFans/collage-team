// A turn of a student's Claude chat, minus the network. Two things are pinned:
// nothing that should be refused reaches the model, and nothing the model said
// reaches the student unless it was recorded.

import { describe, expect, it, vi } from "vitest";
import { MAX_PROMPT } from "@/workspace/chat";
import { ModelError, type Model } from "./model";
import {
  DAILY_PROMPTS,
  handleWorkspaceChat,
  parseChatRequest,
  recent,
  type TurnContext,
  type TurnLedger,
  type WorkspaceChatDeps,
} from "./workspaceChatHandle";

const blockId = "7c2a4d3b-2222-4333-8444-a55566667777";
const session = "0b1c2d3e-2222-4333-8444-a55566667777";
const body = { blockId, session, prompt: "How long should the bridge be?" };
const NOW = Date.parse("2026-01-05T12:00:00Z");
const row = (id: number, role: "user" | "assistant", content: string) => ({
  id, block_id: blockId, role, content, model: role === "user" ? null : "model-x", created_at: "",
});

function setUp({
  context = {},
  model = async () => ({ text: "About 80 cm.", toolCalls: [] }),
  ...over
}: Partial<WorkspaceChatDeps> & { context?: Partial<TurnContext>; model?: Model } = {}) {
  let clock = NOW;
  const ledger = {
    context: vi.fn<TurnLedger["context"]>(async () => ({
      ok: true,
      value: { studentId: "s1", sent: 3, firstAt: null, history: [], ...context },
    })),
    record: vi.fn<TurnLedger["record"]>(async (_token, t) => ({
      ok: true,
      value: [row(1, "user", t.prompt), row(2, "assistant", t.reply)],
    })),
  };
  const ask = vi.fn<Model>(async (call) => {
    clock += 2500;
    return model(call);
  });
  const deps: WorkspaceChatDeps = {
    chat: { model: ask, modelName: "model-x", ledger },
    limiter: { take: vi.fn(() => ({ ok: true as const })) },
    log: vi.fn(),
    now: () => clock,
    ...over,
  };
  const call = (b: unknown = body, authorization: string | null = "Bearer tok") =>
    handleWorkspaceChat({ authorization, body: b }, deps);
  return { deps, ledger, ask, call };
}

describe("a turn of a Claude chat", () => {
  it("asks with the chat so far, records the turn, and answers with what was recorded", async () => {
    const history = [
      { role: "user" as const, text: "Hi" },
      { role: "assistant" as const, text: "Hello." },
    ];
    const { call, ask, ledger, deps } = setUp({ context: { history } });
    expect(await call()).toEqual({
      status: 200,
      body: { ok: true, messages: [row(1, "user", body.prompt), row(2, "assistant", "About 80 cm.")] },
    });
    expect(ask.mock.calls[0][0].turns).toEqual([...history, { role: "user", text: body.prompt }]);
    expect(ledger.context).toHaveBeenCalledWith("tok", blockId);
    expect(ledger.record).toHaveBeenCalledWith("tok", { ...body, reply: "About 80 cm.", model: "model-x", tookMs: 2500 });
    expect(deps.limiter.take).toHaveBeenCalledWith("s1");
  });

  it("is off without a key or a secret, before anything else", async () => {
    const { call } = setUp({ chat: null });
    const out = await call(body, null);
    expect(out).toEqual({ status: 503, body: { ok: false, error: "Claude chats are not switched on for this site yet." } });
  });

  it("refuses no sign-in, and a request it can't read, before asking the database", async () => {
    const { call, ledger } = setUp();
    expect((await call(body, null)).status).toBe(401);
    expect((await call({ ...body, blockId: "1 or true" })).status).toBe(400);
    expect((await call({ ...body, session: undefined })).status).toBe(400);
    expect((await call({ ...body, prompt: " \n " })).status).toBe(400);
    expect((await call({ ...body, prompt: "x".repeat(MAX_PROMPT + 1) })).status).toBe(413);
    expect((await call(null)).status).toBe(400);
    expect(ledger.context).not.toHaveBeenCalled();
  });

  it("passes on the database's refusal: somebody else's chat never reaches the model", async () => {
    const { call, ask, ledger } = setUp();
    ledger.context.mockResolvedValue({ ok: false, status: 403, error: "That chat isn't yours" });
    expect(await call()).toEqual({ status: 403, body: { ok: false, error: "That chat isn't yours" } });
    expect(ask).not.toHaveBeenCalled();
  });

  it("stops at the day's prompts, and says when the next can be sent", async () => {
    const { call, ask, deps } = setUp({ context: { sent: DAILY_PROMPTS, firstAt: "2026-01-04T15:00:00Z" } });
    expect(await call()).toEqual({
      status: 429,
      body: { ok: false, error: "You have sent 100 prompts in 24 hours, which is the most. You can send another in 3 hours." },
    });
    expect(ask).not.toHaveBeenCalled();
    expect(deps.limiter.take).not.toHaveBeenCalled();
  });

  it("stops a page that is stuck sending", async () => {
    const { call, ask } = setUp({ limiter: { take: () => ({ ok: false, retryAfterSec: 40 }) } });
    const out = await call();
    expect(out.status).toBe(429);
    expect(ask).not.toHaveBeenCalled();
  });

  it("keeps back a reply it couldn't record", async () => {
    const { call, ledger } = setUp();
    ledger.record.mockRejectedValue(new Error("connection reset"));
    const out = await call();
    expect(out.status).toBe(502);
    expect(JSON.stringify(out.body)).not.toContain("80 cm");
    ledger.record.mockResolvedValue({ ok: false, status: 409, error: "That chat was removed" });
    expect(await call()).toEqual({ status: 409, body: { ok: false, error: "That chat was removed" } });
  });

  it("records nothing when the model fails, or says nothing", async () => {
    for (const [model, status] of [
      [async () => Promise.reject(new ModelError("auth", "bad key")), 503],
      [async () => Promise.reject(new ModelError("busy", "429")), 503],
      [async () => Promise.reject(new Error("boom")), 502],
      [async () => ({ text: "", toolCalls: [], truncated: true }), 502],
    ] as [Model, number][]) {
      const { call, ledger, deps } = setUp({ model });
      const out = await call();
      expect(out.status).toBe(status);
      expect(JSON.stringify(out.body)).not.toMatch(/bad key|boom/);
      expect(ledger.record).not.toHaveBeenCalled();
      expect(deps.log).toHaveBeenCalled();
    }
  });

  it("records a refusal, and a reply that was cut short, as what they were", async () => {
    const reply = async (model: Model) => {
      const { call, ledger } = setUp({ model });
      expect((await call()).status).toBe(200);
      return ledger.record.mock.calls[0][1].reply;
    };
    expect(await reply(async () => ({ text: "", toolCalls: [], refused: true }))).toBe("(Claude declined to answer this.)");
    expect(await reply(async () => ({ text: "First,", toolCalls: [], truncated: true }))).toBe(
      "First,\n\n(The reply reached its length limit and stops here.)",
    );
  });
});

describe("what goes to the database", () => {
  it("has no NUL and no half of an emoji, which it would refuse after the model was paid for", () => {
    expect(parseChatRequest({ ...body, prompt: "a\0b \ud83d ok 🌉" })).toMatchObject({ value: { prompt: "ab  ok 🌉" } });
  });
});

describe("a long chat", () => {
  const history = ["aaaa", "bbbb", "cccc", "dddd"].map((text, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), text }));

  it("goes back whole while it fits, and then loses its oldest turns, never half of one", () => {
    expect(recent(history, 16)).toEqual(history);
    expect(recent(history, 15)).toEqual(history.slice(2));
    expect(recent(history, 7)).toEqual([]);
  });
});
