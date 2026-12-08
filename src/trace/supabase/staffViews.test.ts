// The teaching team's views of the dev database, as pure mapping from 0064
// rows (staffViews.ts on rows.ts). The whole TraceData contract, both halves on
// a seeded local database, is contract.db.test.ts; these pin the numbers the
// course overview shows, on rows in memory, so they run everywhere.

import { describe, expect, it } from "vitest";
import { weekOf } from "../model";
import { courseOf, integrityOf, partsOf, type ProgressMessageRow, type ProgressSourceRow, type RosterRow } from "./rows";
import { lastScanOf, teamChats, teamEntries, teamProgressView, teamSummary, type StaffCourse, type StaffTeamRows } from "./staffViews";

// Week 1 is Mon 2 Nov 2026; "now" is Tue 8 Dec, in week 6.
const NOW = "2026-12-08T12:00:00Z";
const SECRET = "SENTINEL-REDACTED-BODY";

const milestones: StaffCourse["milestones"] = [
  { id: "m1", course_id: "c1", deliverable: "claim", title: "Question registered", asks: "One sentence.", due_at: "2026-11-13T17:00:00Z", position: 1 },
  { id: "m2", course_id: "c1", deliverable: "checkpoint", title: "Five sources", asks: "Five sources.", due_at: "2026-11-20T17:00:00Z", position: 2 },
  { id: "m3", course_id: "c1", deliverable: "checkpoint", title: "Own evidence gathered", asks: "", due_at: "2026-12-04T17:00:00Z", position: 3 },
  { id: "m4", course_id: "c1", deliverable: "artifact_version", title: "First draft", asks: "A complete draft.", due_at: "2026-12-11T17:00:00Z", position: 4 },
  { id: "m5", course_id: "c1", deliverable: "a-thing-this-course-made-up", title: "Final paper", asks: "", due_at: "2027-01-15T17:00:00Z", position: 5 },
];
const courseRow = { id: "c1", name: "Digital Innovation", code: "MG486", current_team_set_id: "set1" };
// PostgREST sends a numeric column as a string.
const course: StaffCourse = {
  course: courseOf(courseRow, { course_id: "c1", week1_starts_on: "2026-11-02", own_evidence_share: "0.25" }, milestones, NOW),
  milestones,
};

const person = (id: string, name: string, avatar_tint: string | null = null): RosterRow => ({ id, name, avatar_tint, user_id: `u-${id}` });

const source = (id: string, over: Partial<ProgressSourceRow> = {}): ProgressSourceRow => ({
  id,
  team_id: "alpha",
  kind: "source",
  recorded: "Goldfarb & Tucker (2019). Digital economics. Journal of Economic Literature 57(1), 3–43.",
  doi: "10.1257/jel.20171452",
  url: null,
  note: null,
  short: null,
  summary: null,
  file_name: null,
  file_sha256: null,
  added_by: "mei",
  added_at: "2026-11-11T19:30:00Z",
  redacted_at: null,
  ...over,
});

const msg = (id: string, chat_id: string, upload_id: string, position: number, role: ProgressMessageRow["role"], sent_at: string, body: string | null, redacted_at: string | null = null): ProgressMessageRow => ({
  id,
  chat_id,
  upload_id,
  position,
  role,
  sent_at,
  body,
  content_hash: "",
  redacted_at,
});

const chat = (id: string, student_id: string, title: string, started_at: string, decision: "include" | "undecided" = "include") => ({
  id,
  team_id: "alpha",
  student_id,
  title,
  short: null,
  summary: null,
  claude_url: id === "ch1" ? "https://claude.ai/chat/1" : null,
  decision,
  started_at,
});

const bodies: ProgressMessageRow[] = [
  msg("x2", "ch1", "u1", 2, "claude", "2026-11-05T10:12:30Z", "Seat pricing ties revenue to headcount."),
  msg("x1", "ch1", "u1", 1, "student", "2026-11-05T10:12:00Z", "Compare seat and resolution pricing."),
  // Redacted, but the row still (wrongly) holds text: it must not get through.
  msg("x3", "ch1", "u1", 3, "student", "2026-11-05T10:20:00Z", SECRET, "2026-11-08T09:00:00Z"),
  msg("x4", "ch1", "u2", 4, "student", "2026-11-16T18:40:00Z", "Has anyone moved to it?"),
  msg("x5", "ch1", "u2", 5, "claude", "2026-11-16T18:41:00Z", "Intercom has."),
  msg("y1", "ch2", "u4", 1, "student", "2026-11-11T18:02:00Z", "Where are churn rates?"),
  msg("y2", "ch2", "u4", 2, "claude", "2026-11-11T18:03:00Z", "Try annual reports."),
];
const stubs = bodies.map(({ body: _b, ...m }) => m);

const alpha: StaffTeamRows = {
  team: { id: "alpha", name: "Team Alpha" },
  project: "Zendesk: seats or resolutions?",
  roster: [person("bilal", "Bilal Ahmed", "rgb(31,102,163)"), person("mei", "Mei Lin"), person("sam", "Sam Okafor")],
  submissions: [
    { id: "sub1", milestone_id: "m1", team_id: "alpha", body: "Seats are the past.", content_hash: "", file_name: null, file_sha256: null, submitted_by: "u-mei", submitted_at: "2026-11-12T15:40:00Z" },
    // A later version: the claim shown is the newest; done is still the first.
    { id: "sub2", milestone_id: "m1", team_id: "alpha", body: "Per-resolution pricing lowers churn.", content_hash: "", file_name: null, file_sha256: null, submitted_by: "u-bilal", submitted_at: "2026-11-14T09:00:00Z" },
    // Handed in by someone with no roster row on this team (staff, say): never named.
    { id: "sub3", milestone_id: "m3", team_id: "alpha", body: "Interview notes.", content_hash: "", file_name: null, file_sha256: null, submitted_by: "u-staff", submitted_at: "2026-12-03T18:20:00Z" },
  ],
  marks: [
    { milestone_id: "m1", team_id: "alpha", done_at: null, note: "Registered in seminar.", submission_id: "sub2", decision: "approved", decided_at: "2026-11-15T10:00:00Z" },
    // Marked done without a submission.
    { milestone_id: "m2", team_id: "alpha", done_at: "2026-11-21T11:05:00Z", note: "", submission_id: null, decision: "received", decided_at: null },
  ],
  sources: [
    source("s1"),
    source("s2", { recorded: "Brynjolfsson, Li & Raymond (2025). Generative AI at work. The Quarterly Journal of Economics.", doi: null, added_by: "bilal", added_at: "2026-11-12T09:10:00Z" }),
    source("e1", { kind: "evidence", recorded: "Interview with a support lead", doi: null, summary: "Forty minutes by video.", added_by: "sam", added_at: "2026-11-27T17:45:00Z" }),
    // Redacted by the student who added it: that it was there stays.
    source("s3", { recorded: null, doi: null, added_by: "mei", added_at: "2026-11-13T08:00:00Z", redacted_at: "2026-11-14T08:00:00Z" }),
  ],
  chats: [
    chat("ch1", "bilal", "Seats or resolutions", "2026-11-05T10:12:00Z"),
    chat("ch2", "mei", "Finding churn data", "2026-11-11T18:02:00Z"),
    // Not decided yet: the database doesn't give staff these, and if it did they'd stay off the record.
    chat("ch3", "sam", "SENTINEL-UNDECIDED", "2026-11-20T10:00:00Z", "undecided"),
  ],
  uploads: [
    { id: "u1", chat_id: "ch1", captured_at: "2026-11-07T09:30:00Z", via: "export_upload" },
    { id: "u2", chat_id: "ch1", captured_at: "2026-11-17T12:00:00Z", via: "capture_extension" },
    // A re-scan that found nothing new.
    { id: "u3", chat_id: "ch1", captured_at: "2026-11-18T12:00:00Z", via: "capture_extension" },
    { id: "u4", chat_id: "ch2", captured_at: "2026-11-11T19:20:00Z", via: "capture_extension" },
    { id: "u5", chat_id: "ch3", captured_at: "2026-12-07T12:00:00Z", via: "capture_extension" },
  ],
  messages: stubs,
  chatSources: [
    { chat_id: "ch2", source_id: "s1" },
    { chat_id: "ch2", source_id: "s2" },
    // A source since redacted: not offered as a link.
    { chat_id: "ch2", source_id: "s3" },
  ],
  milestoneLinks: [
    { milestone_id: "m1", team_id: "alpha", chat_id: "ch1", source_id: null },
    { milestone_id: "m1", team_id: "alpha", chat_id: "ch3", source_id: null },
    { milestone_id: "m2", team_id: "alpha", chat_id: null, source_id: "s1" },
  ],
  rosterByUser: new Map([["u-mei", "mei"], ["u-bilal", "bilal"]]),
};

const empty: StaffTeamRows = {
  team: { id: "gamma", name: "Team Gamma" },
  project: null,
  roster: [person("cher", "Cher")],
  marks: [],
  submissions: [],
  sources: [],
  chats: [],
  uploads: [],
  messages: [],
  chatSources: [],
  milestoneLinks: [],
  rosterByUser: new Map(),
};

describe("chats", () => {
  it("lists included chats newest first, counting what the thread shows", () => {
    const list = teamChats(alpha);
    expect(list.map((c) => [c.id, c.messageCount, c.redactedCount, c.captureCount])).toEqual([
      ["ch1", 5, 1, 2],
      ["ch2", 2, 0, 1],
    ]);
    expect(list[0]).toMatchObject({ authorId: "bilal", startedAt: "2026-11-05T10:12:00Z", lastMessageAt: "2026-11-16T18:41:00Z" });
    expect(list[1].sourceIds).toEqual(["s1", "s2"]);
    expect(list[0].sourceIds).toEqual([]);
  });

  it("counts captures the way the thread lays them out", () => {
    const parts = partsOf(alpha.uploads.filter((u) => u.chat_id === "ch1"), bodies.filter((m) => m.chat_id === "ch1"));
    expect(parts.map((p) => [p.via, p.messages.map((m) => m.id)])).toEqual([
      ["export_upload", ["x1", "x2", "x3"]],
      ["capture_extension", ["x4", "x5"]],
    ]);
    expect(teamChats(alpha)[0].captureCount).toBe(parts.length);
    const x3 = parts[0].messages[2];
    expect(x3).toEqual({ id: "x3", role: "student", at: "2026-11-05T10:20:00Z", text: null, redactedAt: "2026-11-08T09:00:00Z" });
  });

  it("checks the recorded text against what was captured", async () => {
    const hash = async (s: string) =>
      Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
    const kept = await Promise.all(bodies.map(async (m) => ({ ...m, content_hash: m.redacted_at ? "gone" : await hash(m.body!) })));
    expect(await integrityOf(kept)).toBe("unchanged");
    expect(await integrityOf(kept.map((m) => (m.id === "x4" ? { ...m, body: "Edited later." } : m)))).toBe("changed");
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

  it("has each included chat, source, piece of evidence and milestone, and nothing undecided", () => {
    expect(entries.map((e) => `${e.kind}:${e.id}`)).toEqual([
      "chat:ch1",
      "chat:ch2",
      "source:s1",
      "source:s2",
      "milestone:m1",
      "source:s3",
      "milestone:m2",
      "evidence:e1",
      "milestone:m3",
      "milestone:m4",
      "milestone:m5",
    ]);
    expect(JSON.stringify(entries)).not.toContain("SENTINEL-UNDECIDED");
  });

  it("links only to what is on the record, and every link resolves", () => {
    expect(byId.get("ch2")).toMatchObject({ byId: "mei", related: ["s1", "s2"] });
    expect(byId.get("m1")).toMatchObject({ related: ["ch1"] });
    expect(byId.get("s3")).toMatchObject({ title: "", redacted: true, byId: "mei" });
    expect(byId.get("e1")).toMatchObject({ kind: "evidence", title: "Interview with a support lead", summary: "Forty minutes by video." });
    for (const e of entries) for (const r of e.related) expect(byId.has(r), `${e.id} → ${r}`).toBe(true);
  });

  it("gives each milestone its status, newest claim, who handed it in and what it asks", () => {
    const m = (id: string) => byId.get(id)!;
    expect(m("m1")).toMatchObject({
      status: "done",
      at: "2026-11-12T15:40:00Z",
      claim: "Per-resolution pricing lowers churn.",
      byId: "bilal",
      summary: "Registered in seminar.",
      deliverable: "claim",
    });
    expect(m("m2")).toMatchObject({ status: "late", at: "2026-11-21T11:05:00Z", summary: "Five sources." });
    expect(m("m3")).toMatchObject({ status: "done", claim: "Interview notes." });
    expect(m("m3")).not.toHaveProperty("byId");
    expect(m("m3")).not.toHaveProperty("summary");
    expect(m("m4")).toMatchObject({ status: "due_soon", at: "2026-12-11T17:00:00Z", due: "2026-12-11T17:00:00Z", deliverable: "artifact_version" });
    expect(m("m5")).toMatchObject({ status: "upcoming", deliverable: "checkpoint" });
    const gamma = teamEntries(course, empty, NOW).filter((e) => e.kind === "milestone");
    expect(gamma.map((e) => (e.kind === "milestone" ? e.status : ""))).toEqual(["missed", "missed", "missed", "due_soon", "upcoming"]);
  });

  it("says when the team last scanned with Collage Capture, from chats on the record", () => {
    expect(lastScanOf(alpha)).toBe("2026-11-18T12:00:00Z");
    const v = teamProgressView(course, alpha, NOW);
    expect([v.lastScanAt, v.asOf, v.insights]).toEqual(["2026-11-18T12:00:00Z", NOW, []]);
    expect(teamProgressView(course, empty, NOW).lastScanAt).toBeNull();
  });

  it("carries the course's own-evidence target, as the student sees it", () => {
    expect(teamProgressView(course, alpha, NOW).course.targets).toEqual({ ownEvidenceShare: 0.25 });
  });
});

describe("course overview", () => {
  it("agrees with the team's own views", () => {
    const row = teamSummary(course, alpha, NOW);
    const progress = teamProgressView(course, alpha, NOW);
    const chats = teamChats(alpha);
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
    expect(row.counts).toEqual({ chats: 2, messages: 7, redacted: 1, sources: 3, evidence: 1 });
    expect(row.counts.messages).toBe(chats.reduce((n, c) => n + c.messageCount, 0));
    expect(row.counts.sources).toBe(progress.entries.filter((e) => e.kind === "source").length);
    const ms = progress.entries.filter((e) => e.kind === "milestone");
    expect(row.milestones.map((m) => [m.id, m.status])).toEqual(ms.map((m) => [m.id, m.kind === "milestone" ? m.status : ""]));
    expect(row.next).toMatchObject({ id: "m4", status: "due_soon" });
  });

  it("knows when a team last did something, and how long it has been quiet", () => {
    const row = teamSummary(course, alpha, NOW);
    // The undecided chat's capture on 7 Dec isn't on the record: it doesn't count.
    expect(row.lastActivityAt).toBe("2026-12-03T18:20:00Z");
    expect(row.quietDays).toBe(4);
    const g = teamSummary(course, empty, NOW);
    expect(g).toMatchObject({ lastActivityAt: null, quietDays: null, counts: { chats: 0, messages: 0, redacted: 0, sources: 0, evidence: 0 } });
    expect(g.team.project).toBe("");
    expect(g.next).toMatchObject({ id: "m1", status: "missed" });
  });

  it("never carries a redacted message's text, a redacted source, or an undecided chat", () => {
    const views = [teamProgressView(course, alpha, NOW), teamChats(alpha), teamSummary(course, alpha, NOW)];
    const blob = JSON.stringify(views);
    for (const s of [SECRET, "SENTINEL-UNDECIDED", "ch3"]) expect(blob).not.toContain(s);
  });
});
