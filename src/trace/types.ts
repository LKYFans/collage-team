// Trace: what the Progress and Chats screens read, for students and for the
// teaching team. This is the READ MODEL, not the storage schema.
//
// Screens import from here and from `./data` (the TraceData interface) only.
// They never read tables, call Supabase or know where a chat came from. That
// keeps three things swappable without touching a screen:
//   - where the data lives (fixture now; ported tables in 0064/0065 next; maybe
//     collage-trace's API later),
//   - how progress is worked out (collage-trace's engine, synced in),
//   - which AI answers the assistant (or none: the offline fallback).
//
// Changing a type here changes the contract for every session building on
// trace-dev. Do it in its own commit, say so in the PR, and run
// `npm test -- src/trace` so the contract suite checks every adapter.

import type { CaptureSource, DeliverableType, EntryKind } from "./registry";

/** ISO 8601 timestamp, UTC ("2027-02-22T10:14:00Z"). */
export type IsoTime = string;
/** ISO calendar date ("2027-03-05"). */
export type IsoDate = string;

export interface Person {
  id: string;
  /** As the screens show it: "Bilal A." */
  name: string;
  /** "BA": avatar text. */
  initials: string;
  /** Avatar colour ("#1f66a3"); screens fall back to a default. */
  tint?: string;
}

export interface Course {
  id: string;
  /** "MG486" */
  code: string;
  title: string;
  /** Monday of teaching week 1. Week numbers everywhere are counted from here. */
  weekOneMonday: IsoDate;
  /** What the course asks of a team's record. Unset: nothing to check. */
  targets?: CourseTargets;
}

/** Course-set targets the assistant checks a team's record against. Data, not code (rule 5). */
export interface CourseTargets {
  /** Share of a team's sources that should be its own evidence (interviews, data), 0–1. MG486: 0.25. */
  ownEvidenceShare?: number;
}

export interface Team {
  id: string;
  name: string;
  /** The team's case / project line: "Zendesk: seats or resolutions?" */
  project: string;
  members: Person[];
}

/**
 * A source as the student recorded it. Free text on purpose (as in
 * collage-trace): the engine (engine/bibliography.ts) parses it into APA 7 or
 * Harvard and names any part that is missing instead of guessing it. Screens
 * format with `traceBibliography()`, never by hand.
 */
export interface SourceRecord {
  /** "Goldfarb & Tucker (2019). Digital economics. Journal of Economic Literature 57(1), 3–43." */
  recorded: string;
  doi?: string;
  url?: string;
  note?: string;
}

interface EntryBase {
  /** Stable id, unique within a team: what `related`, chips and links point at. */
  id: string;
  kind: EntryKind;
  /** Teaching week, from Course.weekOneMonday. */
  week: number;
  /** When it happened (for a milestone not yet due: its due time). */
  at: IsoTime;
  /** Full title. For a redacted entry: "" (the screen shows its own "Redacted by student"). */
  title: string;
  /** Short label for chips; falls back to title. */
  short?: string;
  /** One line under the title. Absent when redacted. */
  summary?: string;
  /** Who recorded it. Absent for course milestones. */
  byId?: string;
  redacted: boolean;
  /** Entries this one builds on (a chat's sources, a milestone's chats). Ids in the same view. */
  related: string[];
}

export interface ChatEntry extends EntryBase {
  kind: "chat";
  /** The ChatThread to open for "Read the whole chat". */
  chatId: string;
  claudeUrl?: string;
}

export interface SourceEntry extends EntryBase {
  kind: "source";
  /** Absent when redacted. */
  source?: SourceRecord;
}

export interface EvidenceEntry extends EntryBase {
  kind: "evidence";
  /** "Own evidence" file. Name and fingerprint only; the file itself stays in storage. */
  fileName?: string;
  sha256?: string;
}

export type CheckpointStatus = "done" | "late" | "due_soon" | "upcoming" | "missed";

export interface MilestoneEntry extends EntryBase {
  kind: "milestone";
  deliverable: DeliverableType;
  /** When it is due, if it has a deadline. */
  due?: IsoTime;
  status: CheckpointStatus;
  /** A registered claim's text, quoted on the timeline. */
  claim?: string;
}

export type TimelineEntry = ChatEntry | SourceEntry | EvidenceEntry | MilestoneEntry;

/** A note on one entry ("Solid framing, but 'outcome' is never defined."). Comes from the assistant layer; absent without AI. */
export interface Insight {
  entryId: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  role: "student" | "claude";
  at: IsoTime;
  /** Null when redacted. A redacted message must never carry its text, in any view. */
  text: string | null;
  /** When the student redacted it; null if not. */
  redactedAt: IsoTime | null;
}

/** One capture of a chat (each scan or upload that added messages). */
export interface ChatPart {
  capturedAt: IsoTime;
  via: CaptureSource;
  messages: ChatMessage[];
}

export type IntegrityState = "unchanged" | "changed" | "unchecked";

export interface ChatSummary {
  id: string;
  title: string;
  authorId: string;
  startedAt: IsoTime;
  lastMessageAt: IsoTime;
  messageCount: number;
  /** How many of those messages the student redacted. */
  redactedCount: number;
  /** How many captures (scans or uploads) added to this chat. */
  captureCount: number;
  /** Source/evidence entry ids this chat used. */
  sourceIds: string[];
}

export interface ChatThread extends ChatSummary {
  parts: ChatPart[];
  claudeUrl?: string;
  /** "Unchanged since recorded" for the teaching team: the recorded copy still verifies. */
  integrity: IntegrityState;
}

/** The student's Progress tab. */
export interface StudentProgressView {
  course: Course;
  team: Team;
  me: Person;
  /** Oldest first. Includes upcoming milestones. */
  entries: TimelineEntry[];
  insights: Insight[];
  /** When Collage Capture last scanned; null if never. */
  lastScanAt: IsoTime | null;
  /**
   * The instant this view was worked out at: milestone statuses, "Coming up",
   * "This week" and quiet days all mean "as of asOf". Screens group and label
   * against this, never the browser clock, so the two can't disagree.
   */
  asOf: IsoTime;
}

/** The teaching team's view of one team: same timeline, plus who did what. */
export interface StaffTeamProgressView {
  course: Course;
  team: Team;
  entries: TimelineEntry[];
  insights: Insight[];
  lastScanAt: IsoTime | null;
  /** Same as StudentProgressView.asOf: group and label this timeline against it. */
  asOf: IsoTime;
}

/** A milestone as the course overview shows it. */
export type MilestoneMark = Pick<MilestoneEntry, "id" | "title" | "deliverable" | "due" | "status">;

/** One row of the teaching team's course overview. */
export interface StaffTeamSummary {
  team: Team;
  counts: {
    chats: number;
    messages: number;
    redacted: number;
    sources: number;
    evidence: number;
  };
  lastActivityAt: IsoTime | null;
  /** Whole days since lastActivityAt; null if nothing yet. A quiet team stands out. */
  quietDays: number | null;
  /** Every milestone, oldest first. */
  milestones: MilestoneMark[];
  /** The first milestone not yet done or late, if any. */
  next?: MilestoneMark;
}

/** The teaching team's course overview: every team they can see in one course. */
export interface StaffCourseProgress {
  course: Course;
  teams: StaffTeamSummary[];
  /** Same as StudentProgressView.asOf: statuses and quietDays are as of this instant. */
  asOf: IsoTime;
}

/** An assistant answer. Every ref must be the id of an entry the asker can see. */
export interface AssistantReply {
  text: string;
  refs: string[];
  /** Set when the answer came from the offline fallback, not a model. */
  offline?: boolean;
}
