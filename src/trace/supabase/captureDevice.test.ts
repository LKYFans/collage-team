// @vitest-environment node
// Collage Capture's API (captureDevice.ts) against a fake database: what each
// route sends to 0068's functions, and what it answers the extension. The
// rule (what may be recorded) and the capture guard run here, before anything
// is written; supabase/tests/0068_collage_capture_rules.sql checks the
// database side and captureDevice.db.test.ts the two together.

import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { messageTextSha256 } from "../capture";
import type { NormalizedConversation } from "../engine/capture/normalize";
import {
  conversationOf,
  handleCommit,
  handleLink,
  handlePoll,
  handleReport,
  handleSettings,
  handleState,
  tokenOf,
  UNLINKED,
  type Rpc,
  type RpcError,
} from "./captureDevice";

const TOKEN = `cc_${"ab".repeat(32)}`;
const AUTH = { authorization: `Bearer ${TOKEN}` };

/** A fake database: answers per function, and a log of what was called. */
function fakeDb(answers: Record<string, unknown | ((args: Record<string, unknown>) => unknown)>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const rpc: Rpc = async (fn, args) => {
    calls.push({ fn, args });
    const a = answers[fn];
    if (a === undefined) throw new Error(`unexpected call to ${fn}`);
    const out = typeof a === "function" ? (a as (x: Record<string, unknown>) => unknown)(args) : a;
    if (out instanceof Error) return { data: null, error: { code: (out as Error & { code?: string }).code, message: out.message } as RpcError };
    return { data: out, error: null };
  };
  return { rpc, calls };
}

function dbError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://collage.example${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const get = (path: string, headers: Record<string, string> = AUTH) => new Request(`https://collage.example${path}`, { headers });

function conv(over: Partial<NormalizedConversation> = {}): NormalizedConversation {
  return {
    claude_conversation_id: "11111111-2222-4333-8444-555555555555",
    title: "Zendesk pricing interviews",
    claude_project_id: "proj-team",
    messages: [
      { claude_message_id: "m1", sender: "human", created_at: "2027-01-20T10:00:00Z", text: "Who should we interview about outcome pricing?" },
      { claude_message_id: "m2", sender: "assistant", created_at: "2027-01-20T10:01:00Z", text: "Start with a support lead and a pricing manager." },
    ],
    ...over,
  };
}

const notOnRecord = { decision: null, chat_id: null, messages: [], settings: { auto_include_project: false, claude_project_id: null } };

describe("[A7] Collage Capture API: who is calling", () => {
  it("takes only a Collage Capture token from the Authorization header", () => {
    expect(tokenOf(get("/api/capture/state"))).toBe(TOKEN);
    expect(tokenOf(get("/api/capture/state", { authorization: `Bearer ${TOKEN.toUpperCase().replace("CC_", "cc_")}` }))).toBe(TOKEN);
    expect(tokenOf(get("/api/capture/state", {}))).toBeNull();
    expect(tokenOf(get("/api/capture/state", { authorization: "Bearer eyJhbGciOi.a.b" }))).toBeNull();
  });

  it("turns away a request without a token before asking the database", async () => {
    const { rpc, calls } = fakeDb({});
    const res = await handleState(get("/api/capture/state", {}), rpc);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: UNLINKED });
    expect(calls).toEqual([]);
  });

  it("answers 401 when the database says the token is dead, so the extension forgets the link", async () => {
    const { rpc } = fakeDb({ capture_device_poll: dbError("28000", "Collage Capture is not linked") });
    const res = await handlePoll(get("/api/capture/poll"), rpc);
    expect(res.status).toBe(401);
  });

  it("passes state through, uncached, saying it takes the extension's pick of the team's project (0074)", async () => {
    const state = { user: { id: "u" }, team: null, settings: {}, conversations: [] };
    const { rpc, calls } = fakeDb({ capture_device_state: state });
    const res = await handleState(get("/api/capture/state"), rpc);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ...state, accepts_project_guess: true });
    expect(calls).toEqual([{ fn: "capture_device_state", args: { token: TOKEN } }]);
  });
});

describe("[A7] Collage Capture API: linking", () => {
  it("trades a code for a token and says where to call", async () => {
    const { rpc, calls } = fakeDb({ capture_link: { token: TOKEN, user_id: "u1", user_email: "ba@trace.test", student_id: "s1" } });
    const res = await handleLink(post("/api/link", { code: " k7qd-3xpa ", kind: "capture_extension", version: "0.1.0" }), rpc);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token: TOKEN, api_base: "https://collage.example", user_id: "u1", user_email: "ba@trace.test" });
    expect(calls[0]).toEqual({ fn: "capture_link", args: { code: "K7QD-3XPA", version: "0.1.0", label: null } });
  });

  it("uses the words the extension looks for when a code is spent", async () => {
    const { rpc } = fakeDb({ capture_link: dbError("P0002", "code expired or already used") });
    const res = await handleLink(post("/api/link", { code: "K7QD-3XPA", kind: "capture_extension" }), rpc);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "code expired or already used" });
  });

  it("refuses a malformed code, and the Claude Code plugin, without a database call", async () => {
    const { rpc, calls } = fakeDb({});
    expect((await handleLink(post("/api/link", { code: "nope", kind: "capture_extension" }), rpc)).status).toBe(400);
    expect((await handleLink(post("/api/link", { code: "K7QD-3XPA" }), rpc)).status).toBe(400);
    expect(calls).toEqual([]);
  });
});

describe("[A7] Collage Capture API: reports and settings", () => {
  it("stores counts only, filling in counts an older extension doesn't send", async () => {
    const { rpc, calls } = fakeDb({ capture_device_report: "2027-01-20T10:00:00Z" });
    const res = await handleReport(post("/api/capture/report", { version: "0.1.0", counts: { chats_seen: 4, waiting: 1 }, problem: null }, AUTH), rpc);
    expect(res.status).toBe(200);
    expect(calls[0].args.counts).toEqual({
      chats_seen: 4, fetched: 0, recorded_chats: 0, new_events: 0, auto_recorded: 0, waiting: 1, held_personal: 0, needs_check: 0, about_project: 0, errors: 0,
    });
  });

  it("takes how many waiting chats match the project text (0073)", async () => {
    const { rpc, calls } = fakeDb({ capture_device_report: "2027-01-20T10:00:00Z" });
    const res = await handleReport(post("/api/capture/report", { version: "0.2.0", counts: { waiting: 5, about_project: 2 }, problem: null }, AUTH), rpc);
    expect(res.status).toBe(200);
    expect(calls[0].args.counts).toMatchObject({ waiting: 5, about_project: 2 });
  });

  it("refuses anything in a report that isn't a known count", async () => {
    const { rpc, calls } = fakeDb({});
    expect((await handleReport(post("/api/capture/report", { counts: { title: 3 } }, AUTH), rpc)).status).toBe(422);
    expect((await handleReport(post("/api/capture/report", { counts: { waiting: "My chat" } }, AUTH), rpc)).status).toBe(422);
    expect((await handleReport(post("/api/capture/report", { counts: {}, problem: "x".repeat(301) }, AUTH), rpc)).status).toBe(422);
    expect(calls).toEqual([]);
  });

  it("saves the standing project choice", async () => {
    const settings = { auto_include_project: true, claude_project_id: "proj-team", claude_project_name: "Team Alpha" };
    const { rpc, calls } = fakeDb({ capture_device_settings: settings });
    const res = await handleSettings(
      post("/api/capture/settings", { claude_project_id: "proj-team", claude_project_name: "Team Alpha", auto_include_project: true }, AUTH),
      rpc,
    );
    expect(await res.json()).toEqual({ settings });
    expect(calls[0].args).toEqual({ token: TOKEN, project_id: "proj-team", project_name: "Team Alpha", auto: true, version: null });
  });

  it("passes on the extension's guess at the team's project (0074), and sends nothing extra when there is none", async () => {
    const settings = { auto_include_project: true, claude_project_id: "proj-team", claude_project_name: "MG486 Team Alpha", chosen: false };
    const { rpc, calls } = fakeDb({ capture_device_settings: settings });
    const guessed = await handleSettings(
      post("/api/capture/settings", { claude_project_id: "proj-team", claude_project_name: "MG486 Team Alpha", auto_include_project: true, guess: true }, AUTH),
      rpc,
    );
    expect(await guessed.json()).toEqual({ settings });
    expect(calls[0].args).toEqual({ token: TOKEN, project_id: "proj-team", project_name: "MG486 Team Alpha", auto: true, version: null, guess: true });
    await handleSettings(post("/api/capture/settings", { claude_project_id: null, auto_include_project: false, guess: false }, AUTH), rpc);
    expect(calls[1].args).not.toHaveProperty("guess");
  });

  it("refuses a guess that isn't true or false", async () => {
    const { rpc, calls } = fakeDb({});
    const res = await handleSettings(post("/api/capture/settings", { claude_project_id: "p", auto_include_project: true, guess: "yes" }, AUTH), rpc);
    expect(res.status).toBe(422);
    expect(calls).toEqual([]);
  });
});

describe("[A7] Collage Capture API: what a scan may record", () => {
  it("records new messages in a chat the student included", async () => {
    const c = conv();
    const recorded = { claude_message_id: "m1", content_hash: await messageTextSha256(c.messages[0]) };
    const { rpc, calls } = fakeDb({
      capture_device_chat: { ...notOnRecord, decision: "include", chat_id: "chat-1", messages: [recorded] },
      capture_device_record: { chat_id: "chat-1", outcome: "grew", added: 1, changed: 0, missing: 0 },
    });
    const res = await handleCommit(post("/api/capture/commit", { conversation: c, auto: false }, AUTH), rpc);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ appended: 1, outcome: "record", chat_id: "chat-1", recorded: "grew" });
    const sent = calls[1].args;
    expect(sent.auto).toBe(false);
    expect(sent.chat).toEqual({
      claude_conversation_id: c.claude_conversation_id,
      title: "Zendesk pricing interviews",
      started_at: "2027-01-20T10:00:00Z",
      messages: [
        { claude_message_id: "m1", role: "student", sent_at: "2027-01-20T10:00:00Z", text: c.messages[0].text },
        { claude_message_id: "m2", role: "claude", sent_at: "2027-01-20T10:01:00Z", text: c.messages[1].text },
      ],
    });
  });

  it("reads a gzipped body, as the extension sends it", async () => {
    const { rpc } = fakeDb({
      capture_device_chat: { ...notOnRecord, decision: "include", chat_id: "chat-1", messages: [] },
      capture_device_record: { chat_id: "chat-1", outcome: "grew", added: 2, changed: 0, missing: 0 },
    });
    const req = new Request("https://collage.example/api/capture/commit", {
      method: "POST",
      headers: { ...AUTH, "content-type": "application/json", "x-collage-encoding": "gzip" },
      body: gzipSync(Buffer.from(JSON.stringify({ conversation: conv(), auto: false }))),
    });
    expect((await handleCommit(req, rpc)).status).toBe(201);
  });

  it("never records a chat the student left out", async () => {
    const { rpc, calls } = fakeDb({ capture_device_chat: { ...notOnRecord, decision: "exclude" } });
    const res = await handleCommit(post("/api/capture/commit", { conversation: conv(), auto: true }, AUTH), rpc);
    expect(res.status).toBe(409);
    expect((await res.json()).outcome).toBe("skip_excluded");
    expect(calls.map((c) => c.fn)).toEqual(["capture_device_chat"]);
  });

  it("keeps a new chat waiting unless the student switched on automatic recording for its project", async () => {
    const off = fakeDb({ capture_device_chat: notOnRecord });
    const r1 = await handleCommit(post("/api/capture/commit", { conversation: conv(), auto: true }, AUTH), off.rpc);
    expect(r1.status).toBe(409);
    expect((await r1.json()).outcome).toBe("wait");

    const other = fakeDb({ capture_device_chat: { ...notOnRecord, settings: { auto_include_project: true, claude_project_id: "proj-other" } } });
    const r2 = await handleCommit(post("/api/capture/commit", { conversation: conv(), auto: true }, AUTH), other.rpc);
    expect((await r2.json()).outcome).toBe("wait");
    expect([...off.calls, ...other.calls].map((c) => c.fn)).toEqual(["capture_device_chat", "capture_device_chat"]);
  });

  it("records a new chat in the chosen project, as automatic", async () => {
    const { rpc, calls } = fakeDb({
      capture_device_chat: { ...notOnRecord, settings: { auto_include_project: true, claude_project_id: "proj-team" } },
      capture_device_record: { chat_id: "chat-2", outcome: "new", added: 2, changed: 0, missing: 0 },
    });
    const res = await handleCommit(post("/api/capture/commit", { conversation: conv(), auto: true }, AUTH), rpc);
    expect(res.status).toBe(201);
    expect((await res.json()).outcome).toBe("auto_record");
    expect(calls[1].args).toMatchObject({ auto: true, project_id: "proj-team" });
  });

  it("holds back a chat in the chosen project that looks personal", async () => {
    const personal = conv({
      title: "Doctor's appointment",
      messages: [{ claude_message_id: "m1", sender: "human", created_at: "2027-01-20T10:00:00Z", text: "My therapist said my anxiety is worse; how do I tell my doctor?" }],
    });
    const { rpc, calls } = fakeDb({ capture_device_chat: { ...notOnRecord, settings: { auto_include_project: true, claude_project_id: "proj-team" } } });
    const res = await handleCommit(post("/api/capture/commit", { conversation: personal, auto: true }, AUTH), rpc);
    expect(res.status).toBe(409);
    expect((await res.json()).outcome).toBe("hold_personal");
    expect(calls.map((c) => c.fn)).toEqual(["capture_device_chat"]);
  });

  it("refuses a chat that came back looking re-keyed, so it waits as needing a look", async () => {
    const c = conv();
    const before = await Promise.all(
      ["old-1", "old-2", "old-3"].map(async (id, i) => ({ claude_message_id: id, content_hash: await messageTextSha256({ ...c.messages[0], claude_message_id: id, text: `recorded ${i}` }) })),
    );
    const { rpc, calls } = fakeDb({ capture_device_chat: { ...notOnRecord, decision: "include", chat_id: "chat-1", messages: before } });
    const res = await handleCommit(post("/api/capture/commit", { conversation: c }, AUTH), rpc);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body).toMatchObject({ outcome: "check", reason: "ids_changed" });
    expect(body.error).toContain("Zendesk pricing interviews");
    expect(calls.map((x) => x.fn)).toEqual(["capture_device_chat"]);
  });

  it("passes on the database's own refusal if the student changed their mind mid-scan", async () => {
    const { rpc } = fakeDb({
      capture_device_chat: { ...notOnRecord, decision: "include", chat_id: "chat-1", messages: [] },
      capture_device_record: dbError("P0001", "skip_excluded: You left this chat out, so it is not recorded."),
    });
    const res = await handleCommit(post("/api/capture/commit", { conversation: conv() }, AUTH), rpc);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "You left this chat out, so it is not recorded.", outcome: "skip_excluded" });
  });

  it("refuses a malformed chat", () => {
    expect(conversationOf(conv())).not.toBeNull();
    expect(conversationOf({ ...conv(), claude_conversation_id: "" })).toBeNull();
    expect(conversationOf({ ...conv(), messages: [{ claude_message_id: "m1", sender: "system", created_at: "2027-01-20T10:00:00Z", text: "x" }] })).toBeNull();
    expect(conversationOf({ ...conv(), messages: [{ claude_message_id: "m1", sender: "human", created_at: "yesterday", text: "x" }] })).toBeNull();
  });
});
