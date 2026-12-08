// The teaching team's views, built from 0064 rows with the mapping in rows.ts,
// so a team's staff and its students see one timeline, worked out one way.
// Pure: no reads, and `now` is passed in, so every number the course overview
// shows can be pinned by a test. staff.ts does the reading and the access
// checks.
//
// Staff read a team's included chats only (RLS; filtered again here), never an
// undecided one, and a redacted message arrives with its text already gone.
// None of this needs message text: the course overview and a team's lists
// count messages, they don't quote them. One chat in full is staff.ts's
// staffChat, through rows.ts's partsOf.

import type { ChatSummary, Course, IsoTime, MilestoneMark, StaffTeamProgressView, StaffTeamSummary, TimelineEntry } from "../types";
import {
  chatSummaryOf,
  iso,
  teamOf,
  timelineOf,
  visibleSourceIds,
  type ChatSourceRow,
  type MilestoneLinkRow,
  type ProgressChatRow,
  type ProgressMarkRow,
  type ProgressMessageStub,
  type ProgressMilestoneRow,
  type ProgressSourceRow,
  type ProgressSubmissionRow,
  type ProgressUploadRow,
  type RosterRow,
} from "./rows";

const DAY_MS = 86_400_000;

/** The course side every team page shares. */
export interface StaffCourse {
  course: Course;
  milestones: ProgressMilestoneRow[];
}

/** One team's trail, as its teaching team may read it. */
export interface StaffTeamRows {
  team: { id: string; name: string };
  project: string | null;
  /** The team's members, in roster order. */
  roster: RosterRow[];
  marks: ProgressMarkRow[];
  submissions: ProgressSubmissionRow[];
  sources: ProgressSourceRow[];
  chats: ProgressChatRow[];
  /** The captures of those chats. */
  uploads: ProgressUploadRow[];
  /** Their messages, without text. */
  messages: ProgressMessageStub[];
  chatSources: ChatSourceRow[];
  milestoneLinks: MilestoneLinkRow[];
  /** submitted_by (auth user) → roster id, from rosterIdsByUser. */
  rosterByUser: ReadonlyMap<string, string>;
}

/** Only an included chat is on a team's record. */
export const includedChats = (t: StaffTeamRows): ProgressChatRow[] => t.chats.filter((c) => c.decision === "include");

/** The team's timeline, oldest first: the same entries its members see. */
export function teamEntries(c: StaffCourse, t: StaffTeamRows, now: IsoTime): TimelineEntry[] {
  return timelineOf(
    {
      course: c.course,
      memberIds: new Set(t.roster.map((r) => r.id)),
      milestones: c.milestones,
      marks: t.marks,
      submissions: t.submissions,
      sources: t.sources,
      chats: includedChats(t),
      chatSources: t.chatSources,
      milestoneLinks: t.milestoneLinks,
      rosterByUser: t.rosterByUser,
    },
    now,
  );
}

/** The team's included chats, newest first (by their last message). */
export function teamChats(t: StaffTeamRows): ChatSummary[] {
  const visible = visibleSourceIds(t.sources);
  return includedChats(t)
    .map((c) => chatSummaryOf(c, t.messages, t.chatSources, visible))
    .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt) || a.id.localeCompare(b.id));
}

/** When the team last scanned with Collage Capture, of the captures staff can see. */
export function lastScanOf(t: StaffTeamRows): IsoTime | null {
  const chats = new Set(includedChats(t).map((c) => c.id));
  const scans = t.uploads.filter((u) => u.via === "capture_extension" && chats.has(u.chat_id)).map((u) => Date.parse(u.captured_at));
  return scans.length ? iso(new Date(Math.max(...scans)).toISOString()) : null;
}

export function teamProgressView(c: StaffCourse, t: StaffTeamRows, now: IsoTime): StaffTeamProgressView {
  return {
    course: c.course,
    team: teamOf(t.team, t.project, t.roster),
    entries: teamEntries(c, t, now),
    // From the assistant layer; none without AI.
    insights: [],
    lastScanAt: lastScanOf(t),
    asOf: now,
  };
}

/**
 * One row of the course overview. Its counts agree with the team's own views
 * by construction: they are read off the same entries and chat summaries.
 */
export function teamSummary(c: StaffCourse, t: StaffTeamRows, now: IsoTime): StaffTeamSummary {
  const entries = teamEntries(c, t, now);
  const chats = teamChats(t);
  const nowMs = Date.parse(now);
  const milestones: MilestoneMark[] = entries.flatMap((e) =>
    e.kind === "milestone" ? [{ id: e.id, title: e.title, deliverable: e.deliverable, due: e.due, status: e.status }] : [],
  );
  const onRecord = new Set(chats.map((ch) => ch.id));
  // The newest thing the team did: an entry, a later draft handed in, or a
  // later capture or message on an older chat. Never a deadline still to come.
  const happened = [
    ...entries.filter((e) => e.kind !== "milestone" || e.status === "done" || e.status === "late").map((e) => e.at),
    ...t.submissions.map((s) => s.submitted_at),
    ...t.uploads.filter((u) => onRecord.has(u.chat_id)).map((u) => u.captured_at),
    ...chats.map((ch) => ch.lastMessageAt),
  ]
    .map((at) => Date.parse(at))
    .filter((ms) => !Number.isNaN(ms) && ms <= nowMs);
  const last = happened.length ? Math.max(...happened) : null;
  return {
    team: teamOf(t.team, t.project, t.roster),
    counts: {
      chats: chats.length,
      messages: chats.reduce((n, ch) => n + ch.messageCount, 0),
      redacted: chats.reduce((n, ch) => n + ch.redactedCount, 0),
      sources: entries.filter((e) => e.kind === "source").length,
      evidence: entries.filter((e) => e.kind === "evidence").length,
    },
    lastActivityAt: last === null ? null : iso(new Date(last).toISOString()),
    quietDays: last === null ? null : Math.floor((nowMs - last) / DAY_MS),
    milestones,
    next: milestones.find((m) => m.status !== "done" && m.status !== "late"),
  };
}
