// @vitest-environment node
// The student half of the dev-database adapter, on a seeded LOCAL Supabase,
// signed in as the fixture's people. Skips itself without one
// (src/trace/testing/localDb.ts); `npm run eval:trace` passes the local keys.
//
// Two kinds of test:
//   - the student methods give exactly the fixture's views (same timeline, same
//     chats), so screens built on the fixture are right on the database;
//   - "[A5]" tests: the database's own rules, as each signed-in person reaches
//     them through the API (RLS), not through this adapter.
// The whole TraceData contract on the database, both halves composed, is
// src/trace/supabase/contract.db.test.ts (faculty session).

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SEED_PASSWORD, SEED_PATH, emailOf, seedId } from "../../../scripts/trace-seed";
import { TraceAccessError } from "../data";
import { FIXTURE_NOW, SENTINELS } from "../fixture";
import { createFixtureTraceData } from "../fixtureAdapter";
import { traceBibliography } from "../bibliography";
import { localTraceDb } from "../testing/localDb";
import type { ChatThread, StudentProgressView, TimelineEntry } from "../types";
import { createSupabaseStudentReads } from "./student";

const db = localTraceDb();
const id = seedId;
const ALPHA = id("team", "alpha");
const BETA = id("team", "beta");

function reseed(): void {
  execFileSync("psql", [db!.dbUrl, "-q", "-v", "ON_ERROR_STOP=1", "-f", join(process.cwd(), SEED_PATH)], { stdio: ["ignore", "ignore", "pipe"] });
}

async function signIn(personId: string): Promise<SupabaseClient> {
  const c = createClient(db!.url, db!.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: emailOf(personId), password: SEED_PASSWORD });
  if (error) throw new Error(`Sign-in as ${personId} failed: ${error.message}`);
  return c;
}

const readsAs = (c: SupabaseClient) => createSupabaseStudentReads({ client: () => c, now: () => FIXTURE_NOW });
const fixtureAs = (personId: string) => createFixtureTraceData({ role: "student", personId });

/** An entry as a person reads it, with ids replaced by what they point at, so the fixture and the database compare. */
function readable(v: StudentProgressView, e: TimelineEntry) {
  const label = new Map(v.entries.map((x) => [x.id, `${x.kind}:${x.title || "(redacted)"}`]));
  const name = (pid?: string) => v.team.members.find((m) => m.id === pid)?.name;
  const { id: _id, related, byId, ...rest } = e;
  const out: Record<string, unknown> = { ...rest, related: related.map((r) => label.get(r)).sort() };
  if (e.kind === "chat") delete out.chatId;
  out.by = name(byId);
  return out;
}

function messages(t: ChatThread | null) {
  return (t?.parts ?? []).flatMap((p) => p.messages.map((m) => ({ role: m.role, at: m.at, text: m.text, redacted: m.redactedAt !== null, via: p.via })));
}

describe.skipIf(!db)("Trace student half: supabase", () => {
  const as: Record<string, SupabaseClient> = {};
  let admin: SupabaseClient;

  beforeAll(async () => {
    reseed();
    for (const p of ["ba", "ml", "jt", "staff1", "staff2"]) as[p] = await signIn(p);
    admin = createClient(db!.url, db!.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  });
  beforeEach(() => reseed());

  // ------------------------------------------------ the fixture, on the database

  it("shows the fixture's Progress tab, entry for entry", async () => {
    for (const who of ["ba", "ml"]) {
      const fx = await fixtureAs(who).studentProgress();
      const dbv = await readsAs(as[who]).studentProgress();
      expect(dbv.entries.map((e) => readable(dbv, e))).toEqual(fx.entries.map((e) => readable(fx, e)));
      expect({ ...dbv.course, id: "" }).toEqual({ ...fx.course, id: "" });
      expect(dbv.team.members.map(({ id: _i, ...p }) => p)).toEqual(fx.team.members.map(({ id: _i, ...p }) => p));
      expect([dbv.team.name, dbv.team.project, dbv.me.name]).toEqual([fx.team.name, fx.team.project, fx.me.name]);
      expect(dbv.asOf).toBe(FIXTURE_NOW);
      expect(dbv.insights).toEqual([]);
    }
  });

  it("says who handed in the team's claim, by their name on the team", async () => {
    const v = await readsAs(as.ml).studentProgress();
    const claim = v.entries.find((e) => e.kind === "milestone" && e.deliverable === "claim");
    expect(v.team.members.find((m) => m.id === claim?.byId)?.name).toBe("Bilal A.");
  });

  it("knows when my Collage Capture last scanned", async () => {
    expect((await readsAs(as.ba).studentProgress()).lastScanAt).toBe("2027-02-24T07:00:00Z");
  });

  it("formats the same reference list as the fixture", async () => {
    const fx = await fixtureAs("ba").studentProgress();
    const dbv = await readsAs(as.ba).studentProgress();
    for (const style of ["harvard", "apa"] as const) {
      expect(traceBibliography(dbv.entries, style).entries.map((e) => e.plain)).toEqual(traceBibliography(fx.entries, style).entries.map((e) => e.plain));
    }
  });

  it("lists my own included chats, newest first, as the fixture does", async () => {
    for (const who of ["ba", "ml"]) {
      const shape = (cs: Awaited<ReturnType<ReturnType<typeof fixtureAs>["studentChats"]>>) =>
        cs.map(({ id: _i, authorId: _a, sourceIds, ...c }) => ({ ...c, sources: sourceIds.length }));
      expect(shape(await readsAs(as[who]).studentChats())).toEqual(shape(await fixtureAs(who).studentChats()));
    }
  });

  it("opens my chat in full, every capture in order, and the recorded copy checks out", async () => {
    for (const c of ["c1", "c4", "c6"]) {
      const t = await readsAs(as.ba).studentChat(id("chat", c));
      expect(messages(t), c).toEqual(messages(await fixtureAs("ba").studentChat(c)));
      expect(t?.integrity).toBe("unchanged");
    }
  });

  it("never opens a chat that isn't mine and included", async () => {
    const ba = readsAs(as.ba);
    const ml = readsAs(as.ml);
    expect(await ba.studentChat(id("chat", "cx")), "excluded").toBeNull();
    expect(await ml.studentChat(id("chat", "cu")), "undecided, even by its author").toBeNull();
    expect(await ml.studentChat(id("chat", "c5")), "a teammate's").toBeNull();
    expect(await readsAs(as.jt).studentChat(id("chat", "c5")), "another team's").toBeNull();
    expect(await ba.studentChat("not-an-id")).toBeNull();
    expect((await ml.studentChats()).map((c) => c.id)).not.toContain(id("chat", "c5"));
  });

  it("redaction erases the text for good; only the author can do it", async () => {
    const [chatId, messageId] = [id("chat", "c5"), id("message", "c5a")];
    await expect(readsAs(as.ml).redactMessage(chatId, messageId)).rejects.toBeInstanceOf(TraceAccessError);
    await expect(readsAs(as.staff1).redactMessage(chatId, messageId)).rejects.toBeInstanceOf(TraceAccessError);
    await expect(readsAs(as.ba).redactMessage(id("chat", "c6"), messageId), "a message of another chat").rejects.toBeInstanceOf(TraceAccessError);
    const ba = readsAs(as.ba);
    await ba.redactMessage(chatId, messageId);
    await ba.redactMessage(chatId, messageId);
    const m = (await ba.studentChat(chatId))!.parts.flatMap((p) => p.messages).find((x) => x.id === messageId)!;
    expect([m.text, m.redactedAt !== null]).toEqual([null, true]);
    const { data } = await as.staff1.from("progress_messages").select("body,redacted_at").eq("id", messageId).single();
    expect(data).toMatchObject({ body: null });
    expect((await ba.studentChats()).find((c) => c.id === chatId)?.redactedCount).toBe(1);
    expect((await ba.studentChat(chatId))?.integrity).toBe("unchanged");
  });

  it("a teaching-team account has no Progress tab; a student is on their own team", async () => {
    await expect(readsAs(as.staff1).studentProgress()).rejects.toBeInstanceOf(TraceAccessError);
    await expect(readsAs(as.staff1).studentChats()).rejects.toBeInstanceOf(TraceAccessError);
    const jt = await readsAs(as.jt).studentProgress();
    expect([jt.team.name, jt.me.name]).toEqual(["Team Beta", "Jo T."]);
    expect(jt.entries.filter((e) => e.kind !== "milestone").map((e) => e.title)).toEqual(["Klarna support costs"]);
  });

  it("everyone a view names is on the team; nothing excluded or redacted gets through", async () => {
    const views: unknown[] = [];
    for (const who of ["ba", "ml", "jt"]) {
      const r = readsAs(as[who]);
      const v = await r.studentProgress();
      const members = new Set(v.team.members.map((m) => m.id));
      expect(members.has(v.me.id)).toBe(true);
      for (const e of v.entries) if (e.byId) expect(members.has(e.byId), e.title).toBe(true);
      const chats = await r.studentChats();
      for (const c of chats) expect(c.authorId).toBe(v.me.id);
      views.push(v, chats, ...(await Promise.all(chats.map((c) => r.studentChat(c.id)))));
    }
    const blob = JSON.stringify(views);
    for (const s of SENTINELS) expect(blob.includes(s), s).toBe(false);
  });

  // ------------------------------------------------ the database's own rules (A5)

  const TEAM_TABLES = ["progress_projects", "progress_sources", "progress_chats", "progress_marks", "progress_submissions", "progress_milestone_links"];
  const CHAT_TABLES = ["progress_uploads", "progress_messages", "progress_chat_sources"];
  const alphaChats = ["c1", "c2", "c3", "c4", "c5", "c6", "cm1", "cu"].map((c) => id("chat", c));

  async function rowsSeen(c: SupabaseClient): Promise<Record<string, number>> {
    const seen: Record<string, number> = {};
    for (const t of TEAM_TABLES) {
      const { data, error } = await c.from(t).select("team_id").eq("team_id", ALPHA);
      expect(error, t).toBeNull();
      seen[t] = data!.length;
    }
    for (const t of CHAT_TABLES) {
      const { data, error } = await c.from(t).select("chat_id").in("chat_id", alphaChats);
      expect(error, t).toBeNull();
      seen[t] = data!.length;
    }
    return seen;
  }
  const none = Object.fromEntries([...TEAM_TABLES, ...CHAT_TABLES].map((t) => [t, 0]));

  it("[A5] another team reads none of Team Alpha's trail", async () => {
    expect(await rowsSeen(as.jt)).toEqual(none);
  });

  it("[A5] another course's teaching team reads none of it", async () => {
    expect(await rowsSeen(as.staff2)).toEqual(none);
    const { data } = await as.staff2.from("progress_milestones").select("id").eq("course_id", id("course", "mg486"));
    expect(data).toEqual([]);
  });

  it("[A5] a signed-out visitor reads nothing", async () => {
    const anon = createClient(db!.url, db!.anonKey, { auth: { persistSession: false } });
    for (const t of [...TEAM_TABLES, ...CHAT_TABLES, "progress_milestones", "progress_terms"]) {
      const { data } = await anon.from(t).select("*").limit(1);
      expect(data ?? [], t).toEqual([]);
    }
  });

  it("[A5] a redacted message has no text in the database, for anyone", async () => {
    for (const who of ["ba", "staff1"]) {
      const { data } = await as[who].from("progress_messages").select("body,redacted_at,content_hash").eq("id", id("message", "c6c")).single();
      expect(data?.body, who).toBeNull();
      expect(data?.redacted_at, who).not.toBeNull();
      expect(data?.content_hash, who).toMatch(/^[0-9a-f]{64}$/);
    }
    const { data } = await admin.from("progress_messages").select("id").ilike("body", "%SENTINEL%");
    expect(data).toEqual([]);
  });

  it("[A5] an excluded chat leaves no rows at all", async () => {
    const { data: chats } = await admin.from("progress_chats").select("id").eq("claude_conversation_id", "cx");
    expect(chats).toEqual([]);
    const { data: msgs } = await admin.from("progress_messages").select("id").eq("chat_id", id("chat", "cx"));
    expect(msgs).toEqual([]);
  });

  it("[A5] an undecided chat is its author's alone", async () => {
    const cu = id("chat", "cu");
    const count = async (c: SupabaseClient, t: string) => (await c.from(t).select("id").eq(t === "progress_chats" ? "id" : "chat_id", cu)).data?.length;
    expect(await count(as.ml, "progress_chats")).toBe(1);
    expect(await count(as.ml, "progress_messages")).toBe(1);
    for (const who of ["ba", "staff1"]) {
      expect(await count(as[who], "progress_chats"), who).toBe(0);
      expect(await count(as[who], "progress_messages"), who).toBe(0);
      expect(await count(as[who], "progress_uploads"), who).toBe(0);
    }
  });

  it("[A5] teammates see that an included chat exists, never what was said in it", async () => {
    const { data: chat } = await as.ml.from("progress_chats").select("title").eq("id", id("chat", "c1"));
    expect(chat?.length).toBe(1);
    for (const t of ["progress_messages", "progress_uploads"]) {
      const { data } = await as.ml.from(t).select("id").eq("chat_id", id("chat", "c1"));
      expect(data, t).toEqual([]);
    }
    const { data: staff } = await as.staff1.from("progress_messages").select("id").eq("chat_id", id("chat", "c1"));
    expect(staff?.length).toBe(2);
  });

  it("[A5] a teammate reads zero rows of another member's messages and captures", async () => {
    const { data: chats } = await admin.from("progress_chats").select("id,student_id").eq("team_id", ALPHA);
    const chatsOf = (p: string) => chats!.filter((c) => c.student_id === id("student", p)).map((c) => c.id as string);
    for (const [reader, author] of [["ml", "ba"], ["ba", "ml"]]) {
      const theirs = chatsOf(author);
      const mine = new Set(chatsOf(reader));
      for (const t of ["progress_messages", "progress_uploads"]) {
        const { data: onRecord } = await admin.from(t).select("id").in("chat_id", theirs);
        expect(onRecord!.length, `${author}'s ${t} exist`).toBeGreaterThan(0);
        const { data, error } = await as[reader].from(t).select("id").in("chat_id", theirs);
        expect(error, t).toBeNull();
        expect(data, `${reader} reads ${author}'s ${t}`).toEqual([]);
        // And nothing slips through by another route: every row they can read is from a chat of their own.
        const { data: all } = await as[reader].from(t).select("chat_id");
        expect(all!.filter((r) => !mine.has(r.chat_id)), `${reader}'s ${t}`).toEqual([]);
      }
    }
  });

  it("[A5] a member hands in for their own team, as themselves; nobody changes it afterwards", async () => {
    const m4 = id("milestone", "m4");
    const ok = await as.ba.from("progress_submissions").insert({ milestone_id: m4, team_id: ALPHA, body: "Findings: definition, 2028, new work." }).select("id,submitted_by").single();
    expect(ok.error).toBeNull();
    const { data: me } = await as.ba.auth.getUser();
    expect(ok.data?.submitted_by).toBe(me.user?.id);
    const sub = ok.data!.id as string;

    const refused = async (label: string, run: PromiseLike<{ error: unknown }>) => {
      expect((await run).error, label).not.toBeNull();
    };
    await refused("for another team", as.ba.from("progress_submissions").insert({ milestone_id: m4, team_id: BETA, body: "x" }));
    const { data: ml } = await as.ml.auth.getUser();
    await refused("as somebody else", as.ba.from("progress_submissions").insert({ milestone_id: m4, team_id: ALPHA, body: "x", submitted_by: ml.user?.id }));
    for (const who of ["ba", "ml", "staff1"]) {
      await refused(`${who} changes it`, as[who].from("progress_submissions").update({ body: "Changed" }).eq("id", sub));
      await refused(`${who} removes it`, as[who].from("progress_submissions").delete().eq("id", sub));
    }
    const { data: after } = await admin.from("progress_submissions").select("body").eq("id", sub).single();
    expect(after?.body).toBe("Findings: definition, 2028, new work.");
  });

  it("[A5] the owner can't attach a mark to another team's submission", async () => {
    const alphaClaim = id("submission", `m1:alpha`);
    const r = await as.staff1.from("progress_marks").upsert({ milestone_id: id("milestone", "m1"), team_id: BETA, submission_id: alphaClaim, decision: "approved" });
    expect(r.error?.message).toMatch(/another milestone or team/);
  });
});
