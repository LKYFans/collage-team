import { describe, expect, it } from "vitest";
import { FIXTURE_COURSE_ID, FIXTURE_STAFF, getTraceData, threadItems, type MilestoneEntry, type StaffTeamSummary, type TimelineEntry } from "@/trace";
import {
  attentionOf,
  captureLabel,
  chatMarkdown,
  countsLine,
  formatTime,
  milestoneWords,
  provenanceOf,
  staffEntryMeta,
  weekSpan,
} from "./view";

const members = [
  { id: "ba", name: "Bilal A.", initials: "BA" },
  { id: "ml", name: "Mei L.", initials: "ML" },
];

const summary = (over: Partial<StaffTeamSummary>): StaffTeamSummary => ({
  team: { id: "t", name: "Team", project: "", members },
  counts: { chats: 0, messages: 0, redacted: 0, sources: 0, evidence: 0 },
  lastActivityAt: "2027-02-20T10:00:00Z",
  quietDays: 2,
  milestones: [],
  ...over,
});

describe("what staff look at first", () => {
  it("puts a missed milestone before a quiet team, and says when there is nothing at all", () => {
    const missed = { id: "m", title: "Claim registered", deliverable: "claim" as const, status: "missed" as const };
    expect(attentionOf(summary({ milestones: [missed] }))).toBe("Missed: Claim registered");
    expect(attentionOf(summary({ milestones: [missed, { ...missed, id: "n" }] }))).toBe("Missed 2 milestones");
    expect(attentionOf(summary({ quietDays: 9 }))).toBe("Nothing new in 9 days");
    expect(attentionOf(summary({ quietDays: 6 }))).toBeNull();
    expect(attentionOf(summary({ lastActivityAt: null, quietDays: null }))).toBe("Nothing recorded yet");
  });

  it("counts in words", () => {
    expect(countsLine(summary({ counts: { chats: 1, messages: 12, redacted: 2, sources: 3, evidence: 1 } }))).toBe(
      "1 chat · 12 messages · 2 redacted · 3 sources · 1 piece of own evidence",
    );
    expect(countsLine(summary({}))).toBe("0 chats · 0 messages · 0 sources");
  });

  it("names a milestone's state", () => {
    expect(milestoneWords({ id: "m", title: "Dossier", deliverable: "dossier", status: "late", due: "2027-01-27T23:59:00Z" })).toBe("Dossier: done late");
    expect(milestoneWords({ id: "m", title: "Demo Day", deliverable: "demo_day", status: "upcoming", due: "2027-03-24T14:00:00Z" })).toBe(
      "Demo Day: coming up, due Wed 24 Mar",
    );
  });
});

describe("timeline lines", () => {
  it("says who and when, and how long a chat is", () => {
    const chat = { id: "c", kind: "chat", week: 6, at: "2027-02-16T10:00:00Z", title: "T", byId: "ba", redacted: false, related: [], chatId: "c" } as TimelineEntry;
    expect(staffEntryMeta(chat, members, { messageCount: 6, redactedCount: 1 })).toBe("Bilal A. · Tue 16 Feb · 6 messages · 1 redacted");
    expect(staffEntryMeta({ ...chat, byId: "gone" }, members)).toBe("A former member · Tue 16 Feb");
    const m: MilestoneEntry = {
      id: "m", kind: "milestone", week: 3, at: "2027-01-28T10:00:00Z", title: "Dossier", redacted: false, related: [],
      deliverable: "dossier", due: "2027-01-27T23:59:00Z", status: "late",
    };
    expect(staffEntryMeta({ ...m, status: "late" }, members)).toBe("Done Thu 28 Jan · after the Wed 27 Jan deadline");
    expect(staffEntryMeta({ ...m, status: "missed", at: m.due! }, members)).toBe("Missed · Was due Wed 27 Jan");
  });

  it("spans a teaching week", () => {
    expect(weekSpan("2027-01-11", 1)).toBe("11–17 Jan");
    expect(weekSpan("2027-01-11", 3)).toBe("25–31 Jan");
    expect(weekSpan("2027-01-14", 3)).toBe("28 Jan – 3 Feb");
  });

  it("reads time in London", () => {
    expect(formatTime("2027-01-16T14:05:00Z")).toBe("14:05");
    expect(formatTime("2027-06-01T14:05:00Z")).toBe("15:05");
  });
});

describe("a chat, on the demo team", () => {
  const trace = getTraceData(FIXTURE_STAFF);

  it("labels each upload, says how it was recorded, and exports no redacted text", async () => {
    const overview = await trace.staffCourseProgress(FIXTURE_COURSE_ID);
    const teamId = overview.teams[0].team.id;
    const chats = await trace.staffTeamChats(teamId);
    const withRedaction = chats.find((c) => c.redactedCount > 0) ?? chats[0];
    const thread = (await trace.staffChat(teamId, withRedaction.id))!;
    const items = threadItems(thread);
    const first = items.find((i) => i.type === "capture")!;
    expect(first.type === "capture" && captureLabel(first)).toMatch(/^Upload 1 · \w{3} \d{1,2} \w{3} · .+ · \d+ messages?$/);
    expect(provenanceOf(thread, () => "Collage Capture")).toMatch(/^Recorded via Collage Capture on /);
    const md = chatMarkdown({ thread, items, team: "Team Alpha", author: "Bilal A.", sources: [] });
    expect(md).toContain(`# ${thread.title}`);
    for (const m of thread.parts.flatMap((p) => p.messages)) {
      if (m.redactedAt) expect(md).toContain("Redacted by student on");
    }
    expect(md).not.toMatch(/SENTINEL/);
  });
});
