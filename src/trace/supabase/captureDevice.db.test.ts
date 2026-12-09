// @vitest-environment node
// Collage Capture end to end on a seeded LOCAL Supabase: the API handlers the
// extension calls (captureDevice.ts), with the public anon key and nothing
// else, against 0068's functions, while the student and staff act through
// their own signed-in clients. Skips itself without a local database
// (src/trace/testing/localDb.ts). The eval reports it as A7-db.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PASSWORD, SEED_PATH, emailOf, seedId } from "../../../scripts/trace-seed";
import type { ImportedChat } from "../capture";
import type { NormalizedConversation } from "../engine/capture/normalize";
import { localTraceDb } from "../testing/localDb";
import { createSupabaseCapture } from "./capture";
import { createSupabaseCaptureLink } from "./captureLink";
import { handleCommit, handleLink, handlePoll, handleReport, handleSettings, handleState, handleUnlink, type Rpc } from "./captureDevice";

const db = localTraceDb();
const ALPHA = seedId("team", "alpha");
const BA = seedId("student", "ba");

function reseed(): void {
  execFileSync("psql", [db!.dbUrl, "-q", "-v", "ON_ERROR_STOP=1", "-f", join(process.cwd(), SEED_PATH)], { stdio: ["ignore", "ignore", "pipe"] });
}

function client(): SupabaseClient {
  return createClient(db!.url, db!.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function signIn(personId: string): Promise<SupabaseClient> {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email: emailOf(personId), password: SEED_PASSWORD });
  if (error) throw new Error(`Sign-in as ${personId} failed: ${error.message}`);
  return c;
}

/** What the routes use: the anon key, no session. */
function anon(): Rpc {
  const c = client();
  return async (fn, args) => {
    const { data, error } = await c.rpc(fn, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  };
}

const ORIGIN = "http://localhost:5181";
const req = (path: string, token: string | null, body?: unknown) =>
  new Request(`${ORIGIN}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

function conv(id: string, title: string, texts: string[], project: string | null = null): NormalizedConversation {
  return {
    claude_conversation_id: id,
    title,
    claude_project_id: project,
    messages: texts.map((text, i) => ({
      claude_message_id: `${id}-m${i + 1}`,
      sender: i % 2 === 0 ? "human" : "assistant",
      created_at: `2027-01-2${i}T10:00:00Z`,
      text,
    })),
  };
}

const asImported = (c: NormalizedConversation): ImportedChat => ({
  claudeConversationId: c.claude_conversation_id,
  title: c.title ?? "Untitled chat",
  startedAt: c.messages[0].created_at,
  messages: c.messages.map((m) => ({ claudeMessageId: m.claude_message_id, role: m.sender === "human" ? "student" : "claude", sentAt: m.created_at, text: m.text })),
});

describe.skipIf(!db)("Collage Capture API: supabase", () => {
  let ba: SupabaseClient;
  let staff1: SupabaseClient;
  let staff2: SupabaseClient;
  let ml: SupabaseClient;
  const rpc = () => anon();

  beforeAll(async () => {
    reseed();
    [ba, staff1, staff2, ml] = await Promise.all([signIn("ba"), signIn("staff1"), signIn("staff2"), signIn("ml")]);
  });

  async function link(): Promise<string> {
    const { data, error } = await ba.rpc("capture_new_link_code", { sid: BA });
    expect(error).toBeNull();
    const res = await handleLink(req("/api/link", null, { code: (data as { code: string }).code, kind: "capture_extension", version: "0.1.0" }), rpc());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; api_base: string; user_email: string };
    expect(body.api_base).toBe(ORIGIN);
    expect(body.user_email).toBe(emailOf("ba"));
    return body.token;
  }

  it("[A7-db] links with a code from the student, and records only what the student allows", async () => {
    const token = await link();

    const state = (await (await handleState(req("/api/capture/state", token), rpc())).json()) as {
      team: { id: string; term_starts_on: string | null };
      conversations: { claude_conversation_id: string; decision: string }[];
    };
    expect(state.team.id).toBe(ALPHA);
    expect(state.team.term_starts_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // A new chat waits for the student.
    const interviews = conv("c0ffee00-0000-4000-8000-000000000001", "Interview plan", ["Who do we interview?", "A support lead."]);
    let res = await handleCommit(req("/api/capture/commit", token, { conversation: interviews, auto: false }), rpc());
    expect(res.status).toBe(409);
    expect(((await res.json()) as { outcome: string }).outcome).toBe("wait");

    // The student ticks it on "Add chats from claude.ai" (the review reads it from the extension).
    const capture = createSupabaseCapture({ client: () => ba });
    const [saved] = await capture.includeChats("capture_extension", [asImported(interviews)]);
    expect(saved.outcome).toBe("new");

    // The next scan brings only its new message.
    const grown = { ...interviews, messages: [...interviews.messages, { claude_message_id: `${interviews.claude_conversation_id}-m3`, sender: "human" as const, created_at: "2027-01-23T10:00:00Z", text: "And a pricing manager?" }] };
    res = await handleCommit(req("/api/capture/commit", token, { conversation: grown, auto: false }), rpc());
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ appended: 1, outcome: "record", recorded: "grew" });
    res = await handleCommit(req("/api/capture/commit", token, { conversation: grown, auto: false }), rpc());
    expect(await res.json()).toMatchObject({ appended: 0, recorded: "unchanged" });

    // The teaching team reads it; a teammate sees only that it exists.
    const { data: staffMsgs } = await staff1.from("progress_messages").select("body").eq("chat_id", saved.chatId!);
    expect(staffMsgs?.map((m) => m.body)).toContain("And a pricing manager?");
    const { data: mateMsgs } = await ml.from("progress_messages").select("body").eq("chat_id", saved.chatId!);
    expect(mateMsgs).toEqual([]);

    // Automatic recording, for the project the student chose.
    res = await handleSettings(req("/api/capture/settings", token, { claude_project_id: "proj-alpha", claude_project_name: "Team Alpha", auto_include_project: true }), rpc());
    expect(((await res.json()) as { settings: { auto_include_project: boolean } }).settings.auto_include_project).toBe(true);
    const inProject = conv("c0ffee00-0000-4000-8000-000000000002", "Pricing model draft", ["Draft the pricing model.", "Here is a first draft."], "proj-alpha");
    res = await handleCommit(req("/api/capture/commit", token, { conversation: inProject, auto: true }), rpc());
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ outcome: "auto_record", recorded: "new" });
    const personal = conv("c0ffee00-0000-4000-8000-000000000003", "Feeling low", ["My therapist says my depression is back."], "proj-alpha");
    res = await handleCommit(req("/api/capture/commit", token, { conversation: personal, auto: true }), rpc());
    expect(((await res.json()) as { outcome: string }).outcome).toBe("hold_personal");

    const { data: mine } = await ba.from("progress_chats").select("claude_conversation_id, decision").eq("student_id", BA).like("claude_conversation_id", "c0ffee00-%");
    expect(mine?.map((c) => c.claude_conversation_id).sort()).toEqual([interviews.claude_conversation_id, inProject.claude_conversation_id]);

    // A chat the student leaves out is refused, then and later.
    const leftOut = conv("c0ffee00-0000-4000-8000-000000000004", "Weekend plans", ["Plan my weekend."], "proj-alpha");
    await capture.excludeChats([leftOut.claude_conversation_id]);
    res = await handleCommit(req("/api/capture/commit", token, { conversation: leftOut, auto: true }), rpc());
    expect(((await res.json()) as { outcome: string }).outcome).toBe("skip_excluded");
    const after = (await (await handleState(req("/api/capture/state", token), rpc())).json()) as typeof state;
    expect(after.conversations.find((c) => c.claude_conversation_id === leftOut.claude_conversation_id)?.decision).toBe("exclude");
  });

  it("[A7-db] Scan now: only the student asks (not their teaching team), the extension sees it and reports counts", async () => {
    const token = await link();
    const poll = async () => ((await (await handlePoll(req("/api/capture/poll", token), rpc())).json()) as { scan_due: boolean }).scan_due;
    expect(await poll()).toBe(false);

    for (const other of [staff1, staff2, ml]) {
      expect((await other.rpc("capture_request_scan", { sid: BA })).error?.message).toMatch(/only the student can ask/i);
    }
    expect(await poll()).toBe(false);
    const asked = await ba.rpc("capture_request_scan", { sid: BA });
    expect(asked.error).toBeNull();
    expect(await poll()).toBe(true);

    const res = await handleReport(req("/api/capture/report", token, { version: "0.1.0", counts: { chats_seen: 7, waiting: 2 }, problem: null }), rpc());
    expect(res.status).toBe(200);
    expect(await poll()).toBe(false);

    const { data } = await staff1.rpc("capture_status_of", { sids: [BA] });
    expect(data).toMatchObject([{ student_id: BA, linked: true, last_scan: { chats_seen: 7, waiting: 2 } }]);
    const { data: other } = await staff2.rpc("capture_status_of", { sids: [BA] });
    expect(other).toEqual([]);
  });

  it("[A7-db] unlinking, from the extension or from Collage, stops the token at once", async () => {
    let token = await link();
    expect((await handleUnlink(req("/api/capture/unlink", token, {}), rpc())).status).toBe(200);
    expect((await handleState(req("/api/capture/state", token), rpc())).status).toBe(401);

    token = await link();
    expect((await ba.rpc("capture_unlink")).error).toBeNull();
    expect((await handlePoll(req("/api/capture/poll", token), rpc())).status).toBe(401);
    const { data } = await ba.rpc("capture_status_of", { sids: [BA] });
    expect(data).toMatchObject([{ linked: false }]);
  });
  it("[A7-db] the screens' CaptureLink: the student's code, status and unlink; staff read status but can't ask for a scan", async () => {
    const mine = createSupabaseCaptureLink({ client: () => ba, studentId: BA });
    const { data: who } = await ba.auth.getUser();
    expect(await mine.accountId()).toBe(who.user!.id);

    const code = await mine.newLinkCode();
    expect(code.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const res = await handleLink(req("/api/link", null, { code: code.code, kind: "capture_extension", version: "0.1.0" }), rpc());
    expect(res.status).toBe(200);
    const linked = await mine.statusOf([BA]);
    expect(linked).toMatchObject([{ studentId: BA, linked: true, extensionVersion: "0.1.0" }]);

    // Staff on the course see it (counts only) but can't ask for a scan (0070); a teammate sees nothing and can't either.
    const staff = createSupabaseCaptureLink({ client: () => staff1, studentId: null });
    expect((await staff.statusOf([BA, seedId("student", "ml")])).map((r) => r.studentId)).toEqual([BA]);
    await expect(staff.requestScan(BA)).rejects.toThrow(/only the student can ask/i);
    expect(await mine.requestScan(BA)).toMatch(/^\d{4}-/);
    const mate = createSupabaseCaptureLink({ client: () => ml, studentId: seedId("student", "ml") });
    expect(await mate.statusOf([BA])).toEqual([]);
    await expect(mate.requestScan(BA)).rejects.toThrow(/only the student can ask/i);
    await expect(staff.newLinkCode()).rejects.toThrow(/only students link/i);

    await mine.unlink();
    expect((await mine.statusOf([BA]))[0].linked).toBe(false);
    await expect(mine.requestScan(BA)).rejects.toThrow(/isn't linked/i);
  });
});
