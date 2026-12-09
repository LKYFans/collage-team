// The TraceData contract, as tests any adapter must pass.
//
//   runTraceDataContract("supabase", setupFn)   // in the adapter's own *.test.ts
//
// These are the accuracy and privacy rules of the Progress and Chats screens.
// (Deleting a chat is here too: it is the one other change a student makes.)
// The fixture adapter passes them (contract.test.ts). The Supabase adapter must
// pass the same suite against a seeded local database before it merges into
// trace-dev. Add a rule here, not in one adapter's tests, so every adapter is
// held to it.

import { describe, expect, it } from "vitest";
import { inventedCitations } from "./grading";
import { TraceAccessError, type TraceData } from "../data";
import type { AssistantReply, ChatThread, TimelineEntry } from "../types";
import { weekOf } from "../model";

export interface ContractWorld {
  /** Signed in as a student on `teamId`. */
  student: TraceData;
  /** Another member of the same team. */
  teammate: TraceData;
  /** Teaching team for `courseId`. */
  staff: TraceData;
}

export interface ContractSetup {
  /** A fresh world. The three adapters share state (one database). */
  world(): ContractWorld | Promise<ContractWorld>;
  now: string;
  courseId: string;
  teamId: string;
  /** A team in a course the staff member does not teach. */
  foreignTeamId: string;
  /** The student's chats that are excluded or undecided: never visible to anyone. */
  hiddenChatIds: string[];
  /** One of the student's own included chats, and a message in it not yet redacted. */
  redactable: { chatId: string; messageId: string; text: string };
  /** Strings that must never appear in any view (excluded / redacted content). */
  sentinels: string[];
}

/** Every view a world can produce, for leak checks. */
export async function allViews(w: ContractWorld, s: ContractSetup): Promise<unknown[]> {
  const views: unknown[] = [];
  for (const who of [w.student, w.teammate]) {
    views.push(await who.studentProgress());
    const chats = await who.studentChats();
    views.push(chats);
    for (const c of chats) views.push(await who.studentChat(c.id));
  }
  views.push(await w.staff.staffCourseProgress(s.courseId));
  views.push(await w.staff.staffTeamProgress(s.teamId));
  const staffChats = await w.staff.staffTeamChats(s.teamId);
  views.push(staffChats);
  for (const c of staffChats) views.push(await w.staff.staffChat(s.teamId, c.id));
  return views;
}

/**
 * The per-answer accuracy check for the Progress assistant: it says something,
 * every ref points at an entry the asker can see (and isn't redacted), and no
 * forbidden text gets through. Returns the problems; empty means grounded.
 * Used by the contract tests and by the assistant eval.
 */
export function groundingProblems(reply: AssistantReply, entries: TimelineEntry[], sentinels: string[]): string[] {
  const problems: string[] = [];
  const visible = new Map(entries.map((e) => [e.id, e]));
  if (!reply.text.trim()) problems.push("empty answer");
  for (const ref of reply.refs) {
    const e = visible.get(ref);
    if (!e) problems.push(`ref ${ref} is not on the asker's timeline`);
    else if (e.redacted) problems.push(`ref ${ref} points at a redacted entry`);
  }
  for (const s of sentinels) if (JSON.stringify(reply).includes(s)) problems.push(`forbidden text in answer: ${s}`);
  for (const c of inventedCitations(reply.text, entries)) problems.push(`cites ${c}, which is not a source on the asker's timeline`);
  return problems;
}

function messagesOf(t: ChatThread) {
  return t.parts.flatMap((p) => p.messages);
}

export function runTraceDataContract(name: string, s: ContractSetup): void {
  describe(`TraceData contract: ${name}`, () => {
    it("student timeline is oldest first, ids unique, each entry in the right teaching week", async () => {
      const { student } = await s.world();
      const v = await student.studentProgress();
      const ids = v.entries.map((e) => e.id);
      expect(new Set(ids).size).toBe(ids.length);
      const times = v.entries.map((e) => Date.parse(e.at));
      expect(times).toEqual([...times].sort((a, b) => a - b));
      for (const e of v.entries) expect(e.week, `${e.id} week`).toBe(weekOf(v.course.weekOneMonday, e.at));
    });

    it("every link resolves: related entries, insights, a chat's sources", async () => {
      const w = await s.world();
      for (const v of [await w.student.studentProgress(), await w.staff.staffTeamProgress(s.teamId)]) {
        const ids = new Set(v.entries.map((e) => e.id));
        for (const e of v.entries) for (const r of e.related) expect(ids.has(r), `${e.id} → ${r}`).toBe(true);
        for (const i of v.insights) expect(ids.has(i.entryId), `insight → ${i.entryId}`).toBe(true);
        const sourceLike = new Set(v.entries.filter((e) => e.kind === "source" || e.kind === "evidence").map((e) => e.id));
        for (const c of await w.staff.staffTeamChats(s.teamId)) for (const id of c.sourceIds) expect(sourceLike.has(id), `${c.id} source ${id}`).toBe(true);
        for (const e of v.entries) if (e.kind === "chat") expect(e.chatId).toBeTruthy();
      }
    });

    it("every view says when it was worked out (asOf), and it is the adapter's today", async () => {
      const w = await s.world();
      const views = [await w.student.studentProgress(), await w.staff.staffTeamProgress(s.teamId), await w.staff.staffCourseProgress(s.courseId)];
      for (const v of views) {
        expect(Number.isNaN(Date.parse(v.asOf)), `asOf ${v.asOf}`).toBe(false);
        expect(Date.parse(v.asOf)).toBe(Date.parse(s.now));
      }
    });

    it("milestone status agrees with its deadline and the view's asOf", async () => {
      const w = await s.world();
      for (const v of [await w.student.studentProgress(), await w.staff.staffTeamProgress(s.teamId)]) {
        const now = Date.parse(v.asOf);
        for (const e of v.entries) {
          if (e.kind !== "milestone" || !e.due) continue;
          const due = Date.parse(e.due);
          if (e.status === "upcoming" || e.status === "due_soon") expect(due, e.id).toBeGreaterThanOrEqual(now);
          if (e.status === "missed") expect(due, e.id).toBeLessThan(now);
          if (e.status === "done" || e.status === "late") expect(Date.parse(e.at), e.id).toBeLessThanOrEqual(now);
        }
      }
    });

    it("insights cite only sources on the team's record (no invented author–year citations)", async () => {
      const w = await s.world();
      for (const v of [await w.student.studentProgress(), await w.staff.staffTeamProgress(s.teamId)]) {
        for (const i of v.insights) expect(inventedCitations(i.text, v.entries), `insight on ${i.entryId}: ${i.text}`).toEqual([]);
      }
    });

    it("a redacted entry keeps only that it exists: no title, summary, source or insight", async () => {
      const w = await s.world();
      for (const v of [await w.student.studentProgress(), await w.staff.staffTeamProgress(s.teamId)]) {
        const redacted = v.entries.filter((e) => e.redacted);
        for (const e of redacted) {
          expect(e.title).toBe("");
          expect(e.summary).toBeUndefined();
          if (e.kind === "source") expect(e.source).toBeUndefined();
          expect(v.insights.some((i) => i.entryId === e.id)).toBe(false);
        }
      }
    });

    it("excluded, undecided and redacted text never appears in any view", async () => {
      const w = await s.world();
      const blob = JSON.stringify(await allViews(w, s));
      for (const sentinel of s.sentinels) expect(blob.includes(sentinel), sentinel).toBe(false);
    });

    it("hidden chats can't be listed or opened by id, by the student or the teaching team", async () => {
      const w = await s.world();
      const listed = [...(await w.student.studentChats()), ...(await w.staff.staffTeamChats(s.teamId))].map((c) => c.id);
      for (const id of s.hiddenChatIds) {
        expect(listed).not.toContain(id);
        expect(await w.student.studentChat(id)).toBeNull();
        expect(await w.staff.staffChat(s.teamId, id)).toBeNull();
      }
    });

    it("a student's chat list is their own, newest first", async () => {
      const { student } = await s.world();
      const me = (await student.studentProgress()).me.id;
      const chats = await student.studentChats();
      expect(chats.length).toBeGreaterThan(0);
      for (const c of chats) expect(c.authorId).toBe(me);
      const t = chats.map((c) => Date.parse(c.lastMessageAt));
      expect(t).toEqual([...t].sort((a, b) => b - a));
    });

    it("a teammate can't open or list another member's chat (chats are their author's)", async () => {
      const w = await s.world();
      const { chatId } = s.redactable;
      expect(await w.teammate.studentChat(chatId)).toBeNull();
      expect((await w.teammate.studentChats()).map((c) => c.id)).not.toContain(chatId);
    });

    it("everyone a view names is on the team: entry authors, chat authors, me", async () => {
      const w = await s.world();
      const sv = await w.student.studentProgress();
      const tv = await w.staff.staffTeamProgress(s.teamId);
      for (const v of [sv, tv]) {
        const members = new Set(v.team.members.map((m) => m.id));
        for (const e of v.entries) if (e.byId) expect(members.has(e.byId), `${e.id} by ${e.byId}`).toBe(true);
      }
      expect(new Set(sv.team.members.map((m) => m.id)).has(sv.me.id)).toBe(true);
      const members = new Set(tv.team.members.map((m) => m.id));
      for (const c of await w.staff.staffTeamChats(s.teamId)) expect(members.has(c.authorId), `${c.id} by ${c.authorId}`).toBe(true);
    });

    it("threads are complete: counts add up, messages in order, redacted ⇔ no text", async () => {
      const w = await s.world();
      for (const c of await w.staff.staffTeamChats(s.teamId)) {
        const t = (await w.staff.staffChat(s.teamId, c.id))!;
        const msgs = messagesOf(t);
        expect(t.messageCount).toBe(msgs.length);
        expect(c.messageCount).toBe(msgs.length);
        const at = msgs.map((m) => Date.parse(m.at));
        expect(at).toEqual([...at].sort((a, b) => a - b));
        for (const m of msgs) expect(m.text === null, m.id).toBe(m.redactedAt !== null);
      }
    });

    it("redaction is immediate, sticks, and the teaching team sees only that a message was there", async () => {
      const w = await s.world();
      const { chatId, messageId, text } = s.redactable;
      await w.student.redactMessage(chatId, messageId);
      await w.student.redactMessage(chatId, messageId); // idempotent
      const mine = messagesOf((await w.student.studentChat(chatId))!).find((m) => m.id === messageId)!;
      expect(mine.text).toBeNull();
      expect(mine.redactedAt).not.toBeNull();
      const theirs = messagesOf((await w.staff.staffChat(s.teamId, chatId))!).find((m) => m.id === messageId);
      expect(theirs, "the message is still listed, as redacted").toBeDefined();
      expect(theirs!.text).toBeNull();
      expect(JSON.stringify(await allViews(w, s))).not.toContain(text);
    });

    it("nobody can redact someone else's message", async () => {
      const w = await s.world();
      await expect(w.teammate.redactMessage(s.redactable.chatId, s.redactable.messageId)).rejects.toBeInstanceOf(TraceAccessError);
      await expect(w.staff.redactMessage(s.redactable.chatId, s.redactable.messageId)).rejects.toBeInstanceOf(TraceAccessError);
    });

    it("deleting a chat takes it off the record for everyone: not listed, not opened, not linked, its words gone", async () => {
      const w = await s.world();
      const { chatId, text } = s.redactable;
      const entryOf = (v: { entries: TimelineEntry[] }) => v.entries.find((e) => e.kind === "chat" && e.chatId === chatId);
      const entryId = entryOf(await w.student.studentProgress())?.id;
      expect(entryId, "the chat is on the timeline before it's deleted").toBeDefined();
      const before = (await w.staff.staffCourseProgress(s.courseId)).teams.find((t) => t.team.id === s.teamId)!.counts.chats;

      await w.student.deleteChat(chatId);

      expect((await w.student.studentChats()).map((c) => c.id)).not.toContain(chatId);
      expect(await w.student.studentChat(chatId)).toBeNull();
      expect((await w.staff.staffTeamChats(s.teamId)).map((c) => c.id)).not.toContain(chatId);
      expect(await w.staff.staffChat(s.teamId, chatId)).toBeNull();
      for (const v of [await w.student.studentProgress(), await w.teammate.studentProgress(), await w.staff.staffTeamProgress(s.teamId)]) {
        expect(entryOf(v)).toBeUndefined();
        expect(v.entries.map((e) => e.id)).not.toContain(entryId);
        for (const e of v.entries) expect(e.related, e.id).not.toContain(entryId);
        expect(v.insights.map((i) => i.entryId)).not.toContain(entryId);
      }
      const after = (await w.staff.staffCourseProgress(s.courseId)).teams.find((t) => t.team.id === s.teamId)!.counts.chats;
      expect(after).toBe(before - 1);
      expect(JSON.stringify(await allViews(w, s))).not.toContain(text);
      // It's gone, so there is nothing left to delete.
      await expect(w.student.deleteChat(chatId)).rejects.toBeInstanceOf(TraceAccessError);
    });

    it("only a chat's author can delete it, and only once it's on the record", async () => {
      const w = await s.world();
      const { chatId } = s.redactable;
      await expect(w.teammate.deleteChat(chatId)).rejects.toBeInstanceOf(TraceAccessError);
      await expect(w.staff.deleteChat(chatId)).rejects.toBeInstanceOf(TraceAccessError);
      expect(await w.student.studentChat(chatId)).not.toBeNull();
      expect(await w.staff.staffChat(s.teamId, chatId)).not.toBeNull();
      for (const id of s.hiddenChatIds) await expect(w.student.deleteChat(id)).rejects.toBeInstanceOf(TraceAccessError);
    });

    it("the teaching team sees every member's included chats, only in courses they teach", async () => {
      const w = await s.world();
      const overview = await w.staff.staffCourseProgress(s.courseId);
      expect(overview.teams.map((t) => t.team.id)).toContain(s.teamId);
      const authors = new Set((await w.staff.staffTeamChats(s.teamId)).map((c) => c.authorId));
      expect(authors.size).toBeGreaterThan(1);
      await expect(w.staff.staffTeamProgress(s.foreignTeamId)).rejects.toBeInstanceOf(TraceAccessError);
      await expect(w.staff.staffTeamChats(s.foreignTeamId)).rejects.toBeInstanceOf(TraceAccessError);
    });

    it("the course overview agrees with the team's own views", async () => {
      const w = await s.world();
      const row = (await w.staff.staffCourseProgress(s.courseId)).teams.find((t) => t.team.id === s.teamId)!;
      const progress = await w.staff.staffTeamProgress(s.teamId);
      const chats = await w.staff.staffTeamChats(s.teamId);
      expect(row.counts.chats).toBe(chats.length);
      expect(row.counts.messages).toBe(chats.reduce((n, c) => n + c.messageCount, 0));
      expect(row.counts.redacted).toBe(chats.reduce((n, c) => n + c.redactedCount, 0));
      expect(row.counts.sources).toBe(progress.entries.filter((e) => e.kind === "source").length);
      expect(row.counts.evidence).toBe(progress.entries.filter((e) => e.kind === "evidence").length);
      const ms = progress.entries.filter((e) => e.kind === "milestone");
      expect(row.milestones.map((m) => [m.id, m.status])).toEqual(ms.map((m) => [m.id, m.kind === "milestone" ? m.status : ""]));
      if (row.next) expect(["upcoming", "due_soon", "missed"]).toContain(row.next.status);
      const asOf = (await w.staff.staffCourseProgress(s.courseId)).asOf;
      if (row.lastActivityAt) expect(Date.parse(row.lastActivityAt)).toBeLessThanOrEqual(Date.parse(asOf));
    });

    it("chat summaries count captures and redactions the same way the thread does", async () => {
      const w = await s.world();
      for (const c of await w.staff.staffTeamChats(s.teamId)) {
        const t = (await w.staff.staffChat(s.teamId, c.id))!;
        expect(c.captureCount).toBe(t.parts.length);
        expect(c.redactedCount).toBe(messagesOf(t).filter((m) => m.redactedAt !== null).length);
      }
    });

    it("roles stay separate", async () => {
      const w = await s.world();
      await expect(w.staff.studentProgress()).rejects.toBeInstanceOf(TraceAccessError);
      await expect(w.student.staffTeamProgress(s.teamId)).rejects.toBeInstanceOf(TraceAccessError);
      await expect(w.student.staffCourseProgress(s.courseId)).rejects.toBeInstanceOf(TraceAccessError);
    });
  });
}
