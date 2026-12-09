import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_CHARS, compareToRecord, importedChatOf, keptText, type RecordedChat } from "./capture";
import { fixtureStore } from "./fixture";
import { createFixtureTraceData } from "./fixtureAdapter";
import { createFixtureCapture } from "./fixtureCapture";
import { runStudentCaptureContract, testChat } from "./testing/captureContract";

runStudentCaptureContract("fixture", {
  teamId: "alpha",
  world() {
    const store = fixtureStore();
    return {
      capture: createFixtureCapture({ role: "student", personId: "ba" }, { store }),
      student: createFixtureTraceData({ role: "student", personId: "ba" }, { store }),
      teammateCapture: createFixtureCapture({ role: "student", personId: "ml" }, { store }),
      teammate: createFixtureTraceData({ role: "student", personId: "ml" }, { store }),
      staff: createFixtureTraceData({ role: "staff", personId: "staff1" }, { store }),
      staffCapture: createFixtureCapture({ role: "staff", personId: "staff1" }, { store }),
    };
  },
});

describe("importedChatOf", () => {
  it("maps the parser's conversation, names an untitled chat and keeps message order", () => {
    const c = importedChatOf({
      claude_conversation_id: "c1",
      title: "  ",
      claude_project_id: null,
      messages: [
        { claude_message_id: "m1", sender: "human", created_at: "2027-02-01T10:00:00.000Z", text: "Q" },
        { claude_message_id: "m2", sender: "assistant", created_at: "2027-02-01T10:01:00.000Z", text: "A" },
      ],
    });
    expect(c).toEqual({
      claudeConversationId: "c1",
      title: "Untitled chat",
      startedAt: "2027-02-01T10:00:00.000Z",
      messages: [
        { claudeMessageId: "m1", role: "student", sentAt: "2027-02-01T10:00:00.000Z", text: "Q" },
        { claudeMessageId: "m2", role: "claude", sentAt: "2027-02-01T10:01:00.000Z", text: "A" },
      ],
    });
  });
});

describe("keptText", () => {
  it("keeps a message whole up to the record's limit", () => {
    const text = "x".repeat(MAX_MESSAGE_CHARS);
    expect(keptText(text)).toBe(text);
    expect(keptText("Q")).toBe("Q");
  });

  it("keeps the start of a longer message and says it was cut, the same way every time", () => {
    const text = "Row 1;".repeat(35_000); // 210,000 characters
    const kept = keptText(text);
    expect(kept.length).toBeLessThanOrEqual(MAX_MESSAGE_CHARS);
    expect(text.startsWith(kept.slice(0, kept.indexOf("\n\n[Cut here")))).toBe(true);
    expect(kept.endsWith("[Cut here: this message had 210,000 characters, more than Collage keeps. The start of it is above.]")).toBe(true);
    expect(keptText(text)).toBe(kept);
  });

  it("never splits an emoji at the cut", () => {
    const kept = keptText("😀".repeat(MAX_MESSAGE_CHARS));
    expect(kept.length).toBeLessThanOrEqual(MAX_MESSAGE_CHARS);
    expect(kept).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it("is applied to every message of a chat on its way to the record", () => {
    const c = importedChatOf({
      claude_conversation_id: "c1",
      title: "Data",
      claude_project_id: null,
      messages: [{ claude_message_id: "m1", sender: "assistant", created_at: "2027-02-01T10:00:00.000Z", text: "y".repeat(MAX_MESSAGE_CHARS + 1) }],
    });
    expect(c.messages[0].text.length).toBeLessThanOrEqual(MAX_MESSAGE_CHARS);
    expect(c.messages[0].text).toContain("[Cut here: this message had 200,001 characters");
  });
});

describe("compareToRecord", () => {
  const chat = testChat(["Q1", "A1", "Q2", "A2"], { ids: ["m1", "m2", "m3", "m4"] });
  const recordOf = async (n: number): Promise<RecordedChat> => {
    const first = await compareToRecord({ ...chat, messages: chat.messages.slice(0, n) }, undefined);
    return { claudeConversationId: chat.claudeConversationId, chatId: "x", messages: chat.messages.slice(0, n).map((m) => ({ claudeMessageId: m.claudeMessageId, contentHash: first.textHashes[m.claudeMessageId] })) };
  };

  it("names each outcome and lists exactly what to append", async () => {
    expect(await compareToRecord(chat, undefined)).toMatchObject({ outcome: "new", newIds: ["m1", "m2", "m3", "m4"], refusedFor: null });
    expect(await compareToRecord(chat, await recordOf(2))).toMatchObject({ outcome: "grew", newIds: ["m3", "m4"], changedIds: [], missingIds: [] });
    expect(await compareToRecord(chat, await recordOf(4))).toMatchObject({ outcome: "unchanged", newIds: [] });
    const edited = { ...chat, messages: chat.messages.map((m) => (m.claudeMessageId === "m2" ? { ...m, text: "A1!" } : m)) };
    expect(await compareToRecord(edited, await recordOf(4))).toMatchObject({ outcome: "changed", newIds: [], changedIds: ["m2"] });
  });

  it("refuses without anything to append", async () => {
    const rekeyed = testChat(["Q1", "A1", "Q2", "A2"], { id: chat.claudeConversationId });
    const r = await compareToRecord(rekeyed, await recordOf(4));
    expect(r).toMatchObject({ outcome: "refused", refusedFor: "ids_changed", newIds: [] });
  });

  it("hashes the text exactly as stored: sha256 hex of its UTF-8", async () => {
    const r = await compareToRecord(testChat(["abc"], { ids: ["m1"] }), undefined);
    expect(r.textHashes.m1).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
