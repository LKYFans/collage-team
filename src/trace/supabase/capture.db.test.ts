// @vitest-environment node
// The capture adapter (createSupabaseCapture) on a seeded LOCAL Supabase,
// signed in as the fixture's people: the whole StudentCapture contract
// (src/trace/testing/captureContract.ts; the eval reports it as A6-db), then
// "[A5]" checks of the 0066 rules as each person reaches them through the API.
// Skips itself without a local database (src/trace/testing/localDb.ts).
//
// Staff reads go through the teaching team's own adapter
// (createSupabaseStaffReads), signed in as a staff member, under RLS.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PASSWORD, SEED_PATH, emailOf, seedId } from "../../../scripts/trace-seed";
import { composeTraceData, TraceAccessError, type TraceData } from "../data";
import { FIXTURE_NOW } from "../fixture";
import { localTraceDb } from "../testing/localDb";
import { runStudentCaptureContract, testChat } from "../testing/captureContract";
import { createSupabaseCapture } from "./capture";
import { rowsOf } from "./rows";
import { createSupabaseStaffReads } from "./staff";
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

const reads = (c: SupabaseClient): TraceData =>
  composeTraceData(
    createSupabaseStudentReads({ client: () => c, now: () => FIXTURE_NOW }),
    createSupabaseStaffReads({ client: () => c, now: () => FIXTURE_NOW }),
  );

/** Signed in once per run; the seed keeps everyone's ids. */
const as: Record<string, SupabaseClient> = {};
let people: Promise<void> | null = null;
const signedIn = () =>
  (people ??= (async () => {
    reseed();
    for (const p of ["ba", "ml", "jt", "staff1", "staff2"]) as[p] = await signIn(p);
  })());

// At the top level, so the eval finds it as A6-db ("StudentCapture contract: supabase").
if (db) {
  runStudentCaptureContract("supabase", {
    teamId: ALPHA,
    world: async () => {
      await signedIn();
      return {
        capture: createSupabaseCapture({ client: () => as.ba }),
        student: reads(as.ba),
        teammateCapture: createSupabaseCapture({ client: () => as.ml }),
        teammate: reads(as.ml),
        staff: reads(as.staff1),
        staffCapture: createSupabaseCapture({ client: () => as.staff1 }),
      };
    },
  });
} else {
  // Same name, so the eval files it under A6-db and shows it as waiting on a database.
  describe.skip("StudentCapture contract: supabase", () => {
    it("runs on a seeded local database (scripts/local-db.sh)", () => {});
  });
}

describe.skipIf(!db)("Trace capture: supabase", () => {
  beforeAll(signedIn);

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
