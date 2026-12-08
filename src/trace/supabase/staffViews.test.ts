// The staff half of the dev database's TraceData, as pure mapping from 0064
// rows. The contract's staff rules (testing/contract.ts) are checked here on
// rows in memory; the full suite runs once the student half exists.

import { describe, expect, it } from "vitest";
import { weekOf } from "../model";
import type { ChatThread } from "../types";
import type { CourseRows, ProgressMessage, ProgressSource, TeamRows } from "./rows";
import { chatSummaries, chatThread, courseOf, personOf, recordedSource, teamEntries, teamProgressView, teamSummary } from "./staffViews";

// Week 1 is Mon 2 Nov 2026; "now" is Tue 8 Dec, in week 6.
const NOW = "2026-12-08T12:00:00Z";
const SECRET = "SENTINEL-REDACTED-BODY";

const course: CourseRows = {
  course: { id: "c1", name: "Digital Innovation", code: "MG486" },
  term: { course_id: "c1", week1_starts_on: "2026-11-02" },
  milestones: [
    { id: "m1", course_id: "c1", title: "Question registered", asks: "One sentence.", due_at: "2026-11-13T17:00:00Z", position: 1 },
    { id: "m2", course_id: "c1", title: "Five sources", asks: "Five sources.", due_at: "2026-11-20T17:00:00Z", position: 2 },
    { id: "m3", course_id: "c1", title: "Own evidence gathered", asks: "", due_at: "2026-12-04T17:00:00Z", position: 3 },
    { id: "m4", course_id: "c1", title: "First draft", asks: "A complete draft.", due_at: "2026-12-11T17:00:00Z", position: 4 },
    { id: "m5", course_id: "c1", title: "Final paper", asks: "", due_at: "2027-01-15T17:00:00Z", position: 5 },
  ],
  roster: [
    { id: "bilal", name: "Bilal Ahmed", avatar_tint: "rgb(31,102,163)" },
    { id: "mei", name: "Mei Lin", avatar_tint: null },
    { id: "sam", name: "Sam Okafor", avatar_tint: null },
    { id: "cher", name: "Cher", avatar_tint: null },
  ],
};

const source = (id: string, over: Partial<ProgressSource> = {}): ProgressSource => ({
  id,
  team_id: "alpha",
  kind: "source",
  authors: [{ family: "Goldfarb", initials: "A" }, { family: "Tucker", initials: "C" }],
  year: 2019,
  title: "Digital economics",
  container: "Journal of Economic Literature",
  volume: "57",
  issue: "1",
  pages: "3–43",
  doi: "10.1257/jel.20171452",
  url: "",
  note: "",
  added_by: "mei",
  added_at: "2026-11-11T19:30:00Z",
  ...over,
});

const msg = (id: string, chat_id: string, upload_id: string, position: number, role: ProgressMessage["role"], sent_at: string, body: string | null, redacted_at: string | null = null): ProgressMessage => ({
  id,
  chat_id,
  upload_id,
  position,
  role,
  sent_at,
  body,
  redacted_at,
});

const alpha: TeamRows = {
  team: { id: "alpha", name: "Team Alpha", position: 1, memberIds: ["bilal", "mei", "sam"] },
  project: "Zendesk: seats or resolutions?",
  marks: [
    { milestone_id: "m1", team_id: "alpha", done_at: "2026-11-12T15:40:00Z", claim: "Per-resolution pricing lowers churn.", note: "Registered in seminar." },
    { milestone_id: "m2", team_id: "alpha", done_at: "2026-11-21T11:05:00Z", claim: "", note: "" },
    { milestone_id: "m3", team_id: "alpha", done_at: "2026-12-03T18:20:00Z", claim: "", note: "" },
  ],
  sources: [
    source("s1"),
    source("s2", { authors: [{ family: "Brynjolfsson" }, { family: "Li" }, { family: "Raymond" }], year: 2025, title: "Generative AI at work", container: "The Quarterly Journal of Economics", volume: "", issue: "", pages: "", doi: "", added_by: "bilal", added_at: "2026-11-12T09:10:00Z" }),
    source("e1", { kind: "evidence", authors: [], year: null, title: "Interview with a support lead", container: "", volume: "", issue: "", pages: "", doi: "", note: "Forty minutes by video.", added_by: "sam", added_at: "2026-11-27T17:45:00Z" }),
  ],
  chats: [
    { id: "ch1", team_id: "alpha", student_id: "bilal", title: "Seats or resolutions", claude_url: "https://claude.ai/chat/1", started_at: "2026-11-05T10:12:00Z" },
    { id: "ch2", team_id: "alpha", student_id: "mei", title: "Finding churn data", claude_url: "", started_at: "2026-11-11T18:02:00Z" },
  ],
  uploads: [
    { id: "u1", chat_id: "ch1", captured_at: "2026-11-07T09:30:00Z", via: "export" },
    { id: "u2", chat_id: "ch1", captured_at: "2026-11-17T12:00:00Z", via: "extension" },
    // A re-scan that found nothing new.
    { id: "u3", chat_id: "ch1", captured_at: "2026-11-18T12:00:00Z", via: "extension" },
    { id: "u4", chat_id: "ch2", captured_at: "2026-11-11T19:20:00Z", via: "extension" },
  ],
  messages: [
    msg("x2", "ch1", "u1", 2, "claude", "2026-11-05T10:12:30Z", "Seat pricing ties revenue to headcount."),
    msg("x1", "ch1", "u1", 1, "student", "2026-11-05T10:12:00Z", "Compare   seat and resolution pricing."),
    // Redacted, but the row still (wrongly) holds text: it must not get through.
    msg("x3", "ch1", "u1", 3, "student", "2026-11-05T10:20:00Z", SECRET, "2026-11-08T09:00:00Z"),
    msg("x4", "ch1", "u2", 4, "student", "2026-11-16T18:40:00Z", "Has anyone moved to it?"),
    msg("x5", "ch1", "u2", 5, "claude", "2026-11-16T18:41:00Z", "Intercom has."),
    msg("y1", "ch2", "u4", 1, "student", "2026-11-11T18:02:00Z", "Where are churn rates?"),
    msg("y2", "ch2", "u4", 2, "claude", "2026-11-11T18:03:00Z", "Try annual reports."),
  ],
  links: [
    { chat_id: "ch2", source_id: "s1" },
    { chat_id: "ch2", source_id: "s2" },
    // A link to a source that isn't this team's (the database refuses these; the mapping ignores them too).
    { chat_id: "ch1", source_id: "elsewhere" },
  ],
};

const empty: TeamRows = {
  team: { id: "gamma", name: "Team Gamma", position: 3, memberIds: ["cher"] },
  project: null,
  marks: [],
  sources: [],
  chats: [],
  uploads: [],
  messages: [],
  links: [],
};

const messagesOf = (t: ChatThread) => t.parts.flatMap((p) => p.messages);

describe("people and course", () => {
  it("shows people the way the Trace screens do", () => {
    expect(personOf({ id: "b", name: "Bilal  Ahmed", avatar_tint: "#1f66a3" })).toEqual({ id: "b", name: "Bilal A.", initials: "BA", tint: "#1f66a3" });
    expect(personOf({ id: "c", name: "Cher", avatar_tint: null })).toEqual({ id: "c", name: "Cher", initials: "C" });
    expect(personOf({ id: "m", name: "Mary Ann de la Cruz", avatar_tint: null })).toEqual({ id: "m", name: "Mary C.", initials: "MC" });
  });

  it("counts weeks from the course's week 1, or from the Monday of its first deadline", () => {
    expect(courseOf(course, NOW)).toEqual({ id: "c1", code: "MG486", title: "Digital Innovation", weekOneMonday: "2026-11-02" });
    // First deadline Fri 13 Nov: weeks count from Mon 9 Nov.
    expect(courseOf({ ...course, term: null }, NOW).weekOneMonday).toBe("2026-11-09");
    // Nothing to go on: this week.
    expect(courseOf({ ...course, term: null, milestones: [] }, NOW).weekOneMonday).toBe("2026-12-07");
  });
});

describe("sources", () => {
  it("records a citation as the text the engine reads", () => {
    expect(recordedSource(source("s1"))).toEqual({
      recorded: "Goldfarb & Tucker (2019). Digital economics. Journal of Economic Literature 57(1), 3–43.",
      doi: "10.1257/jel.20171452",
    });
    expect(recordedSource(alpha.sources[1]).recorded).toBe(
      "Brynjolfsson, Li & Raymond (2025). Generative AI at work. The Quarterly Journal of Economics.",
    );
  });
});

describe("chats", () => {
  it("lists chats newest first, counting what the thread shows", () => {
    const list = chatSummaries(alpha);
    expect(list.map((c) => [c.id, c.messageCount, c.redactedCount, c.captureCount])).toEqual([
      ["ch1", 5, 1, 2],
      ["ch2", 2, 0, 1],
    ]);
    expect(list[0]).toMatchObject({ authorId: "bilal", startedAt: "2026-11-05T10:12:00Z", lastMessageAt: "2026-11-16T18:41:00Z" });
    expect(list[1].sourceIds).toEqual(["s1", "s2"]);
    expect(list[0].sourceIds).toEqual([]);
  });

  it("lays a chat out upload by upload, in order, leaving out uploads that brought nothing", () => {
    const t = chatThread(alpha, "ch1")!;
    expect(t.parts.map((p) => [p.via, p.messages.map((m) => m.id)])).toEqual([
      ["export_upload", ["x1", "x2", "x3"]],
      ["capture_extension", ["x4", "x5"]],
    ]);
    expect(t.integrity).toBe("unchecked");
    expect(t.claudeUrl).toBe("https://claude.ai/chat/1");
    const at = messagesOf(t).map((m) => Date.parse(m.at));
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it("never carries a redacted message's text, whatever the row holds", () => {
    const t = chatThread(alpha, "ch1")!;
    const x3 = messagesOf(t).find((m) => m.id === "x3")!;
    expect(x3).toEqual({ id: "x3", role: "student", at: "2026-11-05T10:20:00Z", text: null, redactedAt: "2026-11-08T09:00:00Z" });
    for (const m of messagesOf(t)) expect(m.text === null).toBe(m.redactedAt !== null);
    const views = [teamProgressView(course, alpha, NOW), chatSummaries(alpha), t, teamSummary(course, alpha, NOW)];
    expect(JSON.stringify(views)).not.toContain(SECRET);
  });

  it("has no chat that isn't the team's", () => {
    expect(chatThread(alpha, "nope")).toBeNull();
  });
});

describe("timeline", () => {
  const entries = teamEntries(course, alpha, NOW);
  const byId = new Map(entries.map((e) => [e.id, e]));

  it("is oldest first, ids unique, each entry in its teaching week", () => {
    const ids = entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    const t = entries.map((e) => Date.parse(e.at));
    expect(t).toEqual([...t].sort((a, b) => a - b));
    for (const e of entries) expect(e.week, e.id).toBe(weekOf("2026-11-02", e.at));
  });

  it("has each chat, source, piece of evidence and milestone", () => {
    expect(entries.map((e) => `${e.kind}:${e.id}`)).toEqual([
      "chat:ch1",
      "chat:ch2",
      "source:s1",
      "source:s2",
      "milestone:m1",
      "milestone:m2",
      "evidence:e1",
      "milestone:m3",
      "milestone:m4",
      "milestone:m5",
    ]);
  });

  it("describes chats and sources, and every link resolves", () => {
    expect(byId.get("ch1")).toMatchObject({ byId: "bilal", chatId: "ch1", summary: "Opens with: “Compare seat and resolution pricing.”", related: [] });
    expect(byId.get("ch2")).toMatchObject({ related: ["s1", "s2"] });
    expect(byId.get("s1")).toMatchObject({ title: "Goldfarb & Tucker (2019). Digital economics", short: "Goldfarb & Tucker (2019)", byId: "mei" });
    expect(byId.get("e1")).toMatchObject({ kind: "evidence", title: "Interview with a support lead", summary: "Forty minutes by video." });
    for (const e of entries) for (const r of e.related) expect(byId.has(r), `${e.id} → ${r}`).toBe(true);
  });

  it("gives each milestone its status, claim and what it asks", () => {
    const m = (id: string) => byId.get(id)!;
    expect(m("m1")).toMatchObject({ status: "done", at: "2026-11-12T15:40:00Z", claim: "Per-resolution pricing lowers churn.", summary: "Registered in seminar.", deliverable: "checkpoint" });
    expect(m("m2")).toMatchObject({ status: "late", summary: "Five sources." });
    expect(m("m3")).toMatchObject({ status: "done" });
    expect(m("m3")).not.toHaveProperty("summary");
    expect(m("m4")).toMatchObject({ status: "due_soon", at: "2026-12-11T17:00:00Z", due: "2026-12-11T17:00:00Z" });
    expect(m("m5")).toMatchObject({ status: "upcoming" });
    const gamma = teamEntries(course, empty, NOW).filter((e) => e.kind === "milestone");
    expect(gamma.map((e) => (e.kind === "milestone" ? e.status : ""))).toEqual(["missed", "missed", "missed", "due_soon", "upcoming"]);
  });

  it("says when the team last scanned with Collage Capture", () => {
    expect(teamProgressView(course, alpha, NOW).lastScanAt).toBe("2026-11-18T12:00:00Z");
    expect(teamProgressView(course, alpha, NOW).asOf).toBe(NOW);
    expect(teamProgressView(course, empty, NOW).lastScanAt).toBeNull();
  });
});

describe("course overview", () => {
  it("agrees with the team's own views", () => {
    const row = teamSummary(course, alpha, NOW);
    const progress = teamProgressView(course, alpha, NOW);
    const chats = chatSummaries(alpha);
    expect(row.team).toEqual({
      id: "alpha",
      name: "Team Alpha",
      project: "Zendesk: seats or resolutions?",
      members: [
        { id: "bilal", name: "Bilal A.", initials: "BA", tint: "rgb(31,102,163)" },
        { id: "mei", name: "Mei L.", initials: "ML" },
        { id: "sam", name: "Sam O.", initials: "SO" },
      ],
    });
    expect(row.counts).toEqual({ chats: 2, messages: 7, redacted: 1, sources: 2, evidence: 1 });
    expect(row.counts.messages).toBe(chats.reduce((n, c) => n + c.messageCount, 0));
    const ms = progress.entries.filter((e) => e.kind === "milestone");
    expect(row.milestones.map((m) => [m.id, m.status])).toEqual(ms.map((m) => [m.id, m.kind === "milestone" ? m.status : ""]));
    expect(row.next).toMatchObject({ id: "m4", status: "due_soon" });
  });

  it("knows when a team last did something, and how long it has been quiet", () => {
    const row = teamSummary(course, alpha, NOW);
    expect(row.lastActivityAt).toBe("2026-12-03T18:20:00Z");
    expect(row.quietDays).toBe(4);
    const g = teamSummary(course, empty, NOW);
    expect(g).toMatchObject({ lastActivityAt: null, quietDays: null, counts: { chats: 0, messages: 0, redacted: 0, sources: 0, evidence: 0 } });
    expect(g.team.project).toBe("");
    expect(g.next).toMatchObject({ id: "m1", status: "missed" });
  });

  it("counts from message stubs when the bodies weren't read", () => {
    const stubs: TeamRows = { ...alpha, messages: alpha.messages.map((m) => ({ ...m, body: null })) };
    expect(teamSummary(course, stubs, NOW).counts).toEqual(teamSummary(course, alpha, NOW).counts);
  });
});
