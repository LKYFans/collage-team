// The StudentCapture contract, as tests any capture adapter must pass.
//
//   runStudentCaptureContract("supabase", setupFn)   // in the adapter's own *.test.ts
//
// These are the accuracy rules for putting chats on a student's record: only
// what was ticked, append-only, nothing overwritten, exclusions remembered
// (a deleted chat's too), redaction kept. The fixture adapter passes them (src/trace/capture.test.ts);
// the Supabase adapter must pass the same suite against a local database
// before it merges into trace-dev. Add a rule here, not in one adapter's tests.
//
// Every test makes its own claude.ai ids (UUIDs), so a world backed by one
// database can be reused across tests without reseeding.

import { describe, expect, it } from "vitest";
import { CaptureError, messageTextSha256, type ImportedChat, type ImportedMessage, type StudentCapture } from "../capture";
import { TraceAccessError, type TraceData } from "../data";
import type { CaptureSource } from "../registry";
import type { ChatThread } from "../types";

export interface CaptureWorld {
  /** Signed in as a student on `teamId`. `student` is the same person's reads. */
  capture: StudentCapture;
  student: TraceData;
  /** Another member of the same team. */
  teammateCapture: StudentCapture;
  teammate: TraceData;
  /** Teaching team for the course. */
  staff: TraceData;
  /** The same staff member, asking to capture: must be refused. */
  staffCapture: StudentCapture;
}

export interface CaptureSetup {
  world(): CaptureWorld | Promise<CaptureWorld>;
  teamId: string;
}

const VIA: CaptureSource = "export_upload";
const uuid = () => globalThis.crypto.randomUUID();

/** A claude.ai chat as the parser hands it over. Messages a minute apart, student first. */
export function testChat(texts: string[], opts: { title?: string; id?: string; ids?: string[]; start?: string } = {}): ImportedChat {
  const start = Date.parse(opts.start ?? "2027-02-10T10:00:00Z");
  const messages: ImportedMessage[] = texts.map((text, i) => ({
    claudeMessageId: opts.ids?.[i] ?? uuid(),
    role: i % 2 === 0 ? "student" : "claude",
    sentAt: new Date(start + i * 60_000).toISOString(),
    text,
  }));
  return { claudeConversationId: opts.id ?? uuid(), title: opts.title ?? "Pricing models", startedAt: messages[0]?.sentAt ?? new Date(start).toISOString(), messages };
}

/** The same chat with messages changed, added or dropped, keeping ids where the text matches by position. */
function again(chat: ImportedChat, texts: (string | null)[]): ImportedChat {
  const last = chat.messages[chat.messages.length - 1];
  const t0 = Date.parse(last?.sentAt ?? chat.startedAt);
  const messages: ImportedMessage[] = [];
  texts.forEach((text, i) => {
    if (text === null) return;
    const old = chat.messages[i];
    messages.push(old ? { ...old, text } : { claudeMessageId: uuid(), role: i % 2 === 0 ? "student" : "claude", sentAt: new Date(t0 + (i + 1) * 60_000).toISOString(), text });
  });
  return { ...chat, messages };
}

const texts = (t: ChatThread | null) => (t?.parts ?? []).flatMap((p) => p.messages.map((m) => m.text));
const unique = (s: string) => `${s} ${uuid().slice(0, 8)}`;

async function one(capture: StudentCapture, chat: ImportedChat) {
  const [r] = await capture.includeChats(VIA, [chat]);
  return r;
}

export function runStudentCaptureContract(name: string, s: CaptureSetup): void {
  describe(`StudentCapture contract: ${name}`, () => {
    it("a ticked chat goes on the record as one part, in order, and its author and staff can read it", async () => {
      const w = await s.world();
      const a = testChat([unique("How do seat-based and outcome pricing differ?"), "Seat pricing charges per agent...", "Which fits Zendesk?"]);
      const b = testChat([unique("Summarise the Zendesk 10-K risk factors"), "The main risks are..."], { title: "10-K risks" });
      const results = await w.capture.includeChats(VIA, [a, b]);
      expect(results.map((r) => [r.claudeConversationId, r.outcome, r.added, r.changed])).toEqual([
        [a.claudeConversationId, "new", 3, 0],
        [b.claudeConversationId, "new", 2, 0],
      ]);
      const chatId = results[0].chatId!;
      expect(chatId).toBeTruthy();

      const mine = await w.student.studentChat(chatId);
      expect(mine?.title).toBe(a.title);
      expect(mine?.parts).toHaveLength(1);
      expect(mine?.parts[0].via).toBe(VIA);
      // Times are compared as instants: adapters may write the same instant differently ("…00Z" vs "…00.000Z").
      expect(mine?.parts[0].messages.map((m) => [m.role, Date.parse(m.at), m.text])).toEqual(a.messages.map((m) => [m.role, Date.parse(m.sentAt), m.text]));
      expect(mine?.integrity).toBe("unchanged");
      const listed = (await w.student.studentChats()).find((c) => c.id === chatId);
      expect(listed).toMatchObject({ messageCount: 3, captureCount: 1 });
      expect([Date.parse(listed!.startedAt), Date.parse(listed!.lastMessageAt)]).toEqual([Date.parse(a.messages[0].sentAt), Date.parse(a.messages[2].sentAt)]);

      expect(texts(await w.staff.staffChat(s.teamId, chatId))).toEqual(a.messages.map((m) => m.text));
      // Rule 13: teammates see that the chat exists on the timeline, not its messages.
      expect((await w.teammate.studentProgress()).entries.some((e) => e.kind === "chat" && e.chatId === chatId)).toBe(true);
      expect(await w.teammate.studentChat(chatId)).toBeNull();
    });

    it("records each message's claude.ai id and the sha256 of its text", async () => {
      const w = await s.world();
      const a = testChat([unique("A question"), "An answer"]);
      const { chatId } = await one(w.capture, a);
      const rec = (await w.capture.captureState()).recorded.find((r) => r.claudeConversationId === a.claudeConversationId);
      expect(rec?.chatId).toBe(chatId);
      const want = await Promise.all(
        a.messages.map(async (m) => ({ claudeMessageId: m.claudeMessageId, contentHash: await messageTextSha256({ claude_message_id: m.claudeMessageId, sender: "human", created_at: m.sentAt, text: m.text }) })),
      );
      expect(rec?.messages).toEqual(want);
      for (const m of rec?.messages ?? []) expect(m.contentHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it("an excluded chat is remembered by its id and never recorded", async () => {
      const w = await s.world();
      const id = uuid();
      await w.capture.excludeChats([id, id]);
      const st = await w.capture.captureState();
      expect(st.excluded.filter((x) => x === id)).toHaveLength(1);
      expect(st.recorded.some((r) => r.claudeConversationId === id)).toBe(false);
      expect((await w.teammateCapture.captureState()).excluded).not.toContain(id);
    });

    it("uploading the same chat again changes nothing", async () => {
      const w = await s.world();
      const a = testChat([unique("Q"), "A", "Q2", "A2"]);
      const first = await one(w.capture, a);
      const before = await w.capture.captureState();
      const r = await one(w.capture, a);
      expect(r).toMatchObject({ chatId: first.chatId, outcome: "unchanged", added: 0, changed: 0 });
      expect((await w.student.studentChat(first.chatId!))?.parts).toHaveLength(1);
      expect(await w.capture.captureState()).toEqual(before);
    });

    it("a chat that grew adds only its new messages, as a new part", async () => {
      const w = await s.world();
      const a = testChat([unique("Q1"), "A1"]);
      const { chatId } = await one(w.capture, a);
      const grown = again(a, [a.messages[0].text, "A1", "Q2", "A2"]);
      expect(await one(w.capture, grown)).toMatchObject({ chatId, outcome: "grew", added: 2, changed: 0 });
      const t = await w.student.studentChat(chatId!);
      expect(t?.parts.map((p) => p.messages.length)).toEqual([2, 2]);
      expect(t?.parts[1].via).toBe(VIA);
      expect(texts(t)).toEqual(grown.messages.map((m) => m.text));
      expect(t?.integrity).toBe("unchanged");
    });

    it("text that changed on claude.ai is counted, never written over the record", async () => {
      const w = await s.world();
      const a = testChat([unique("Q1"), "A1", "Q2", "A2"]);
      const { chatId } = await one(w.capture, a);
      const edited = again(a, [a.messages[0].text, "A1 (edited)", "Q2", "A2", "Q3"]);
      expect(await one(w.capture, edited)).toMatchObject({ chatId, outcome: "changed", added: 1, changed: 1 });
      const t = await w.student.studentChat(chatId!);
      expect(texts(t)).toEqual([...a.messages.map((m) => m.text), "Q3"]);
      expect(t?.integrity).toBe("changed");
      expect((await w.staff.staffChat(s.teamId, chatId!))?.integrity).toBe("changed");
    });

    it("uploading the same changed chat again writes nothing more", async () => {
      const w = await s.world();
      const a = testChat([unique("Q1"), "A1", "Q2", "A2"]);
      const { chatId } = await one(w.capture, a);
      const edited = again(a, [a.messages[0].text, "A1 (edited)", "Q2", "A2"]);
      expect(await one(w.capture, edited)).toMatchObject({ outcome: "changed", added: 0, changed: 1 });
      const state = await w.capture.captureState();
      const thread = await w.student.studentChat(chatId!);
      // claude.ai's copy still differs, so it still says so, but the record doesn't grow.
      expect(await one(w.capture, edited)).toMatchObject({ outcome: "changed", added: 0, changed: 1 });
      expect(await w.capture.captureState()).toEqual(state);
      expect(await w.student.studentChat(chatId!)).toEqual(thread);
    });

    it("a message gone from claude.ai stays on the record", async () => {
      const w = await s.world();
      const a = testChat([unique("Q1"), "A1", "Q2", "A2"]);
      const { chatId } = await one(w.capture, a);
      expect(await one(w.capture, again(a, [a.messages[0].text, "A1", null, "A2"]))).toMatchObject({ outcome: "changed", added: 0, changed: 1 });
      expect(texts(await w.student.studentChat(chatId!))).toEqual(a.messages.map((m) => m.text));
    });

    it("a change that looks like claude.ai's format, not the student, is refused and writes nothing", async () => {
      const w = await s.world();
      const a = testChat([unique("Q1"), "A1", "Q2", "A2"]);
      const { chatId } = await one(w.capture, a);
      const before = await w.capture.captureState();
      const rekeyed = testChat(a.messages.map((m) => m.text), { id: a.claudeConversationId });
      const mass = again(a, [a.messages[0].text, "x1", "x2", "x3"]);
      const empty = { ...a, messages: [] };
      const r = await w.capture.includeChats(VIA, [rekeyed]);
      expect(r[0]).toMatchObject({ chatId, outcome: "refused", added: 0, refusedFor: "ids_changed" });
      expect(await one(w.capture, mass)).toMatchObject({ outcome: "refused", refusedFor: "mass_change", added: 0 });
      expect(await one(w.capture, empty)).toMatchObject({ outcome: "refused", refusedFor: "no_messages", added: 0 });
      expect(await w.capture.captureState()).toEqual(before);
      const t = await w.student.studentChat(chatId!);
      expect(texts(t)).toEqual(a.messages.map((m) => m.text));
      expect(t?.integrity).toBe("unchanged");
    });

    it("a new chat with no messages or no readable text is refused and not recorded", async () => {
      const w = await s.world();
      const none = testChat([]);
      const images = testChat(["[Image]", "[Image] [File]"]);
      const r = await w.capture.includeChats(VIA, [none, images]);
      expect(r.map((x) => [x.outcome, x.refusedFor, x.chatId])).toEqual([
        ["refused", "no_messages", null],
        ["refused", "no_text", null],
      ]);
      const ids = (await w.capture.captureState()).recorded.map((x) => x.claudeConversationId);
      expect(ids).not.toContain(none.claudeConversationId);
      expect(ids).not.toContain(images.claudeConversationId);
    });

    it("a chat on the record can't be excluded (redact instead)", async () => {
      const w = await s.world();
      const a = testChat([unique("Q"), "A"]);
      const { chatId } = await one(w.capture, a);
      await expect(w.capture.excludeChats([a.claudeConversationId])).rejects.toBeInstanceOf(CaptureError);
      const st = await w.capture.captureState();
      expect(st.excluded).not.toContain(a.claudeConversationId);
      expect(st.recorded.some((r) => r.chatId === chatId)).toBe(true);
    });

    it("ticking a chat the student once excluded records it and forgets the exclusion", async () => {
      const w = await s.world();
      const a = testChat([unique("Q"), "A"]);
      await w.capture.excludeChats([a.claudeConversationId]);
      expect((await one(w.capture, a)).outcome).toBe("new");
      const st = await w.capture.captureState();
      expect(st.excluded).not.toContain(a.claudeConversationId);
      expect(st.recorded.some((r) => r.claudeConversationId === a.claudeConversationId)).toBe(true);
    });

    it("a deleted chat leaves the record and is remembered as a no; ticking it again records it afresh", async () => {
      const w = await s.world();
      const secret = unique("Cover letter for the summer internship");
      const a = testChat([secret, "Dear hiring manager"]);
      const { chatId } = await one(w.capture, a);
      await w.student.deleteChat(chatId!);

      let st = await w.capture.captureState();
      expect(st.recorded.some((r) => r.claudeConversationId === a.claudeConversationId)).toBe(false);
      expect(st.excluded.filter((x) => x === a.claudeConversationId)).toHaveLength(1);
      expect(await w.student.studentChat(chatId!)).toBeNull();
      expect(await w.staff.staffChat(s.teamId, chatId!)).toBeNull();
      expect((await w.staff.staffTeamChats(s.teamId)).map((c) => c.id)).not.toContain(chatId);

      const back = await one(w.capture, a);
      expect(back).toMatchObject({ outcome: "new", added: 2 });
      st = await w.capture.captureState();
      expect(st.excluded).not.toContain(a.claudeConversationId);
      expect(texts(await w.student.studentChat(back.chatId!))).toEqual([secret, "Dear hiring manager"]);
    });

    it("a redacted message stays redacted when the chat is uploaded again", async () => {
      const w = await s.world();
      const secret = unique("my landlord's phone number is");
      const a = testChat([secret, "I can't help with that.", "Back to pricing"]);
      const { chatId } = await one(w.capture, a);
      const msgId = (await w.student.studentChat(chatId!))!.parts[0].messages[0].id;
      await w.student.redactMessage(chatId!, msgId);

      expect(await one(w.capture, a)).toMatchObject({ outcome: "unchanged", added: 0, changed: 0 });
      expect(await one(w.capture, again(a, [secret, "I can't help with that.", "Back to pricing", "Sure"]))).toMatchObject({ outcome: "grew", added: 1 });
      for (const t of [await w.student.studentChat(chatId!), await w.staff.staffChat(s.teamId, chatId!)]) {
        const m = t!.parts[0].messages[0];
        expect(m.redactedAt).not.toBeNull();
        expect(m.text).toBeNull();
        expect(JSON.stringify(t)).not.toContain(secret);
      }
    });

    it("capture state is the student's own: a teammate's chats and exclusions aren't in it", async () => {
      const w = await s.world();
      const mine = testChat([unique("Mine"), "A"]);
      const theirs = testChat([unique("Theirs"), "A"]);
      const theirNo = uuid();
      await one(w.capture, mine);
      await one(w.teammateCapture, theirs);
      await w.teammateCapture.excludeChats([theirNo]);
      const me = await w.capture.captureState();
      const them = await w.teammateCapture.captureState();
      expect(me.recorded.map((r) => r.claudeConversationId)).toContain(mine.claudeConversationId);
      expect(me.recorded.map((r) => r.claudeConversationId)).not.toContain(theirs.claudeConversationId);
      expect(me.excluded).not.toContain(theirNo);
      expect(them.recorded.map((r) => r.claudeConversationId)).not.toContain(mine.claudeConversationId);
    });

    it("the same chat twice in one upload is refused before anything is written", async () => {
      const w = await s.world();
      const a = testChat([unique("Q"), "A"]);
      await expect(w.capture.includeChats(VIA, [a, a])).rejects.toBeInstanceOf(CaptureError);
      expect((await w.capture.captureState()).recorded.some((r) => r.claudeConversationId === a.claudeConversationId)).toBe(false);
    });

    it("only students add chats", async () => {
      const w = await s.world();
      await expect(w.staffCapture.captureState()).rejects.toBeInstanceOf(TraceAccessError);
      await expect(w.staffCapture.includeChats(VIA, [testChat(["Q", "A"])])).rejects.toBeInstanceOf(TraceAccessError);
      await expect(w.staffCapture.excludeChats([uuid()])).rejects.toBeInstanceOf(TraceAccessError);
    });
  });
}
