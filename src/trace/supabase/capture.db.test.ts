// @vitest-environment node
// The capture adapter (createSupabaseCapture) on a seeded LOCAL Supabase,
// signed in as the fixture's people: the whole StudentCapture contract
// (src/trace/testing/captureContract.ts; the eval reports it as A6-db), then
// "[A5]" checks of the 0066 rules as each person reaches them through the API.
// Skips itself without a local database (src/trace/testing/localDb.ts).
//
// Staff reads: the teaching team's adapter (createSupabaseStaffReads) is the
// faculty session's and not on trace-dev yet, so `staff` here is a small
// stand-in that opens a chat through the staff member's own signed-in client,
// under RLS, with the same row helpers. Swap it for createSupabaseStaffReads
// once that merges.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PASSWORD, SEED_PATH, emailOf, seedId } from "../../../scripts/trace-seed";
import { composeTraceData, TraceAccessError, type StaffTraceReads, type TraceData } from "../data";
import { FIXTURE_NOW } from "../fixture";
import { localTraceDb } from "../testing/localDb";
import { runStudentCaptureContract, testChat } from "../testing/captureContract";
import type { ChatThread } from "../types";
import { createSupabaseCapture } from "./capture";
import {
  COLUMNS,
  chatSummaryOf,
  integrityOf,
  partsOf,
  rowsOf,
  type ProgressChatRow,
  type ProgressMessageRow,
  type ProgressUploadRow,
} from "./rows";
import { createSupabaseStudentReads } from "./student";

const db = localTraceDb();
const ALPHA = seedId("team", "alpha");
const BETA = seedId("team", "beta");

function reseed(): void {
  execFileSync("psql", [db!.dbUrl, "-q", "-v", "ON_ERROR_STOP=1", "-f", join(process.cwd(), SEED_PATH)], { stdio: ["ignore", "ignore", "pipe"] });
}

async function signIn(personId: string): Promise<SupabaseClient> {
  const c = createClient(db!.url, db!.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: emailOf(personId), password: SEED_PASSWORD });
  if (error) throw new Error(`Sign-in as ${personId} failed: ${error.message}`);
  return c;
}

const refuse = () => Promise.reject(new Error("Not used by the capture contract."));

/** The teaching team's chat reader, through their own session (see the note at the top). */
function staffStandIn(c: SupabaseClient): StaffTraceReads {
  return {
    staffCourseProgress: refuse,
    staffTeamProgress: refuse,
    staffTeamChats: refuse,
    async staffChat(teamId: string, chatId: string): Promise<ChatThread | null> {
      const chat = await rowsOf<ProgressChatRow | null>(
        c.from("progress_chats").select(COLUMNS.chat).eq("id", chatId).eq("team_id", teamId).eq("decision", "include").maybeSingle(),
      );
      if (!chat) return null;
      const [uploads, messages] = await Promise.all([
        rowsOf<ProgressUploadRow[]>(c.from("progress_uploads").select(COLUMNS.upload).eq("chat_id", chatId).order("captured_at").order("id")),
        rowsOf<ProgressMessageRow[]>(c.from("progress_messages").select(COLUMNS.message).eq("chat_id", chatId).order("position")),
      ]);
      return { ...chatSummaryOf(chat, messages, [], new Set()), parts: partsOf(uploads, messages), integrity: await integrityOf(messages, uploads) };
    },
  };
}

const as: Record<string, SupabaseClient> = {};
const reads = (c: SupabaseClient): TraceData => composeTraceData(createSupabaseStudentReads({ client: () => c, now: () => FIXTURE_NOW }), staffStandIn(c));

describe.skipIf(!db)("Trace capture: supabase", () => {
  beforeAll(async () => {
    reseed();
    for (const p of ["ba", "ml", "jt", "staff1", "staff2"]) as[p] = await signIn(p);
  });

  runStudentCaptureContract("supabase", {
    teamId: ALPHA,
    world: () => ({
      capture: createSupabaseCapture({ client: () => as.ba }),
      student: reads(as.ba),
      teammateCapture: createSupabaseCapture({ client: () => as.ml }),
      teammate: reads(as.ml),
      staff: reads(as.staff1),
      staffCapture: createSupabaseCapture({ client: () => as.staff1 }),
    }),
  });

  // ------------------------------------------------------- [A5] the 0066 rules

  const rpcError = async (c: SupabaseClient, fn: string, args: Record<string, unknown>) => (await c.rpc(fn, args)).error?.message ?? null;
  const chatArg = (texts: string[]) => {
    const t = testChat(texts);
    return {
      claude_conversation_id: t.claudeConversationId,
      title: t.title,
      started_at: t.startedAt,
      messages: t.messages.map((m) => ({ claude_message_id: m.claudeMessageId, role: m.role, sent_at: m.sentAt, text: m.text })),
    };
  };

  it("[A5] a student adds chats only to their own team, and staff add none", async () => {
    const one = [chatArg(["Q", "A"])];
    expect(await rpcError(as.ba, "record_progress_export", { team: BETA, via: "export_upload", chats: one })).toMatch(/own team/);
    expect(await rpcError(as.jt, "record_progress_export", { team: ALPHA, via: "export_upload", chats: one })).toMatch(/own team/);
    expect(await rpcError(as.staff1, "record_progress_export", { team: ALPHA, via: "export_upload", chats: one })).toMatch(/own team/);
    const anon = createClient(db!.url, db!.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    expect(await rpcError(anon, "record_progress_export", { team: ALPHA, via: "export_upload", chats: one })).not.toBeNull();
  });

  it("[A5] the list of chats a student said no to is theirs alone", async () => {
    const id = globalThis.crypto.randomUUID();
    await createSupabaseCapture({ client: () => as.ba }).excludeChats([id]);
    const seen = async (c: SupabaseClient) =>
      (await rowsOf<{ claude_conversation_id: string }[]>(c.from("progress_excluded_conversations").select("claude_conversation_id").eq("claude_conversation_id", id))).length;
    expect(await seen(as.ba)).toBe(1);
    for (const who of ["ml", "jt", "staff1", "staff2"]) expect(await seen(as[who])).toBe(0);
    const { error } = await as.ba.from("progress_excluded_conversations").insert({ student_id: seedId("student", "ml"), claude_conversation_id: "x" });
    expect(error).not.toBeNull();
  });

  it("[A5] chats can't be written around the functions, and a message's claude.ai id never changes", async () => {
    const [r] = await createSupabaseCapture({ client: () => as.ba }).includeChats("export_upload", [testChat(["Mine", "Yes"])]);
    const { error: direct } = await as.ba.from("progress_messages").insert({ chat_id: r.chatId, position: 99, role: "student", sent_at: FIXTURE_NOW, body: "x" });
    expect(direct).not.toBeNull();
    // Not even the database owner can change it.
    let refused = "";
    try {
      execFileSync("psql", [db!.dbUrl, "-v", "ON_ERROR_STOP=1", "-c", `update progress_messages set claude_message_id = 'other' where chat_id = '${r.chatId}'`], {
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      refused = String((e as { stderr?: Buffer }).stderr ?? e);
    }
    expect(refused).toMatch(/redacted, not changed/);
  });

  it("[A5] staff are refused by the adapter before anything is sent", async () => {
    await expect(createSupabaseCapture({ client: () => as.staff1, studentId: null }).captureState()).rejects.toBeInstanceOf(TraceAccessError);
  });
});
