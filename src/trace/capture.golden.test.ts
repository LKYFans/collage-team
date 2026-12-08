// A6-export: a student's two claude.ai exports, a week apart, through the whole
// capture path (parse, suggest, tick, re-upload), against collage-trace's
// hand-checked fixture account (engine/__golden__/claude-export).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyByRules, importedChatOf, parseClaudeExport } from "./capture";
import { fixtureStore } from "./fixture";
import { createFixtureTraceData } from "./fixtureAdapter";
import { createFixtureCapture } from "./fixtureCapture";
import manifest from "./engine/__golden__/claude-export/manifest.json";

const DIR = "src/trace/engine/__golden__/claude-export";
const exportOf = (v: "export-v1" | "export-v2") => parseClaudeExport(new Uint8Array(readFileSync(join(DIR, v, "conversations.json"))), "conversations.json");
const expected = new Map(manifest.conversations.map((c) => [c.uuid, c]));

/** What the import screen suggests: the rule classifier, told whether the chat is in the team's Claude Project. */
const suggest = (c: ReturnType<typeof exportOf>["conversations"][number]) =>
  classifyByRules({ title: c.title, messages: c.messages.map((m) => ({ sender: m.sender, text: m.text })), inTeamProject: c.claude_project_id === manifest.team_claude_project_uuid });

describe("Claude export: parse, suggest, include, re-upload", () => {
  it("parses every conversation in both exports with its messages", () => {
    for (const [v, key] of [["export-v1", "messages_v1"], ["export-v2", "messages_v2"]] as const) {
      const parsed = exportOf(v);
      const want = manifest.conversations.filter((c) => c[key] > 0);
      expect(parsed.conversations.map((c) => c.claude_conversation_id).sort()).toEqual(want.map((c) => c.uuid).sort());
      for (const c of parsed.conversations) expect(c.messages, c.title ?? "").toHaveLength(expected.get(c.claude_conversation_id)![key]);
    }
  });

  it("suggests the hand-checked label for every chat", () => {
    for (const c of exportOf("export-v2").conversations) {
      expect(suggest(c).label, `${c.title}`).toBe(expected.get(c.claude_conversation_id)!.expected);
    }
  });

  it("records the on-task chats, remembers the rest as excluded, and a week later appends only what's new", async () => {
    const store = fixtureStore();
    const capture = createFixtureCapture({ role: "student", personId: "ba" }, { store });
    const staff = createFixtureTraceData({ role: "staff", personId: "staff1" }, { store });

    // Week 1: tick what the screen suggests as on-task, say no to the rest.
    const v1 = exportOf("export-v1").conversations;
    const ticked = v1.filter((c) => suggest(c).label === "on_task");
    const first = await capture.includeChats("export_upload", ticked.map(importedChatOf));
    expect(first.map((r) => [r.claudeConversationId, r.outcome, r.added])).toEqual(ticked.map((c) => [c.claude_conversation_id, "new", c.messages.length]));
    await capture.excludeChats(v1.filter((c) => !ticked.includes(c)).map((c) => c.claude_conversation_id));

    // Week 2: the screen unticks what was excluded; the student ticks the rest of the on-task chats.
    const state = await capture.captureState();
    const v2 = exportOf("export-v2").conversations.filter((c) => !state.excluded.includes(c.claude_conversation_id) && suggest(c).label === "on_task");
    const second = await capture.includeChats("export_upload", v2.map(importedChatOf));
    const outcome = { grown: "grew", unchanged: "unchanged", new: "new" } as const;
    for (const r of second) {
      const m = expected.get(r.claudeConversationId)!;
      expect(r.outcome, m.name).toBe(outcome[m.v2 as keyof typeof outcome]);
      expect(r.added, m.name).toBe(m.messages_v2 - m.messages_v1);
      expect(r.changed, m.name).toBe(0);
    }
    expect(second.map((r) => r.claudeConversationId).sort()).toEqual(manifest.conversations.filter((c) => c.expected === "on_task").map((c) => c.uuid).sort());

    // What faculty read: each on-task chat once, every message once, in claude.ai's order; nothing else.
    const chats = await staff.staffTeamChats("alpha");
    for (const r of second) {
      const t = await staff.staffChat("alpha", r.chatId!);
      const v2chat = v2.find((c) => c.claude_conversation_id === r.claudeConversationId)!;
      expect(t?.parts.flatMap((p) => p.messages.map((x) => x.text))).toEqual(v2chat.messages.map((x) => x.text));
      expect(t?.integrity).toBe("unchanged");
    }
    const titles = JSON.stringify(chats);
    for (const c of manifest.conversations.filter((x) => x.expected !== "on_task")) expect(titles).not.toContain(c.name);
  });
});
