// What a team adds to its own record besides chats, and what a course's
// instructor sets for every team. Write-side, so TraceData stays read-only
// (like StudentCapture for chats).
//
// StudentRecord, for the signed-in student, on their own team:
//   - addSource: a source in their own words (the reference list is formatted
//     from it), or the team's own evidence (what it is, and a file's name and
//     fingerprint: the file itself never leaves the student's computer), with
//     the chats of theirs that used it;
//   - linkSource / unlinkSource: which of the team's sources a chat of theirs
//     used. Taking a link back leaves the source on the record;
//   - nameProject: the team's project line ("Zendesk: seats or resolutions?");
//   - handIn: the team's words for a milestone (a claim). Add-only: a second
//     hand-in is a new version, and the first one is when it was done.
// CoursePlanning, for the course's instructor (a TF reads it, can't change it):
//   - week 1 (week numbers everywhere count from it) and the share of a team's
//     sources that should be its own evidence (what "What's weak?" checks);
//   - the milestones every team works to, with their deadlines. One a team
//     has handed work in for can't be deleted.
// Both are held to the same rules for every adapter by runTraceRecordContract
// (./testing/recordContract.ts).

import type { DeliverableType } from "./registry";
import type { IsoDate, IsoTime } from "./types";

export interface NewSource {
  kind: "source" | "evidence";
  /** The source as the student would cite it, or for own evidence, what it is ("Interview: support lead, UK fintech"). */
  recorded: string;
  doi?: string;
  url?: string;
  note?: string;
  /** A chip's label, for own evidence ("Interview"). Sources get theirs from the citation. */
  short?: string;
  /** One line on what it is or what it showed. */
  summary?: string;
  /** Own evidence kept as a file: its name and sha256 (hex). Only own evidence carries one. */
  file?: { name: string; sha256: string };
  /** Chats of the student's own, on the record, that used it. */
  chatIds?: string[];
}

export interface StudentRecord {
  /** Returns the new entry's id (as the timeline shows it). */
  addSource(source: NewSource): Promise<string>;
  linkSource(chatId: string, sourceId: string): Promise<void>;
  unlinkSource(chatId: string, sourceId: string): Promise<void>;
  nameProject(title: string): Promise<void>;
  handIn(milestoneId: string, body: string): Promise<void>;
}

export interface PlanMilestone {
  id: string;
  deliverable: DeliverableType;
  title: string;
  /** What it asks a team for, in a sentence. "" when nothing. */
  asks: string;
  due: IsoTime | null;
  /** How many teams have handed work in for it. More than 0: it can't be deleted. */
  handedIn: number;
}

export interface CoursePlan {
  courseId: string;
  /** Monday of teaching week 1; null until the instructor sets it. */
  weekOneMonday: IsoDate | null;
  /** 0 to 1; null when the course sets no target. */
  ownEvidenceShare: number | null;
  /** In the order the course lists them (by due date, then as added). */
  milestones: PlanMilestone[];
  /** True for the course's instructor; a TF reads the plan but can't change it. */
  canEdit: boolean;
}

export interface MilestoneDraft {
  /** Absent: a new milestone. */
  id?: string;
  deliverable: DeliverableType;
  title: string;
  asks?: string;
  due: IsoTime | null;
}

export interface CoursePlanning {
  coursePlan(courseId: string): Promise<CoursePlan>;
  /** `weekOneMonday` must be a Monday. */
  saveTerm(courseId: string, term: { weekOneMonday: IsoDate; ownEvidenceShare: number | null }): Promise<void>;
  /** Adds or changes one milestone; returns its id. */
  saveMilestone(courseId: string, milestone: MilestoneDraft): Promise<string>;
  /** Refused once a team has handed work in for it. */
  deleteMilestone(courseId: string, milestoneId: string): Promise<void>;
}

/** A plain refusal a screen can show as it is. */
export class RecordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecordError";
  }
}

// ------------------------------------------------------------- shared rules
// Checked in the browser before anything is sent, by every adapter, so the
// student hears the same words whichever one is behind the screen. The
// database checks them again.

const HEX64 = /^[0-9a-f]{64}$/;

/** The source as it will be stored, or a RecordError saying what is wrong. */
export function cleanSource(s: NewSource): Required<Pick<NewSource, "kind" | "recorded" | "chatIds">> & Omit<NewSource, "kind" | "recorded" | "chatIds"> {
  const t = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);
  if (s.kind !== "source" && s.kind !== "evidence") throw new RecordError("A source is a source or the team's own evidence.");
  const recorded = t(s.recorded);
  if (!recorded) throw new RecordError(s.kind === "evidence" ? "Say what the evidence is." : "Write the source as you would cite it.");
  if (recorded.length > 2000) throw new RecordError("That's too long for one source.");
  if (s.kind === "source" && s.file) throw new RecordError("Only own evidence carries a file.");
  const sha = s.file?.sha256.trim().toLowerCase();
  if (s.file && (!t(s.file.name) || !sha || !HEX64.test(sha))) throw new RecordError("A file needs its name and its fingerprint.");
  const out = {
    kind: s.kind,
    recorded,
    chatIds: [...new Set(s.chatIds ?? [])],
    ...(t(s.doi) ? { doi: t(s.doi) } : {}),
    ...(t(s.url) ? { url: t(s.url) } : {}),
    ...(t(s.note) ? { note: t(s.note) } : {}),
    ...(t(s.short) ? { short: t(s.short)!.slice(0, 120) } : {}),
    ...(t(s.summary) ? { summary: t(s.summary)!.slice(0, 600) } : {}),
    ...(s.file ? { file: { name: s.file.name.trim(), sha256: sha! } } : {}),
  };
  if ((out.doi?.length ?? 0) > 300 || (out.url?.length ?? 0) > 2000 || (out.file?.name.length ?? 0) > 300) {
    throw new RecordError("That link or file name is too long.");
  }
  return out;
}

export function cleanProjectTitle(title: string): string {
  const t = title.trim();
  if (!t) throw new RecordError("Give your project a name.");
  if (t.length > 200) throw new RecordError("Keep the name under 200 characters.");
  return t;
}

export function cleanHandIn(body: string): string {
  const t = body.trim();
  if (!t) throw new RecordError("Write what you're handing in.");
  if (t.length > 5000) throw new RecordError("Keep it under 5,000 characters.");
  return t;
}

export function cleanMilestone(m: MilestoneDraft): Required<Omit<MilestoneDraft, "id">> & Pick<MilestoneDraft, "id"> {
  const title = m.title.trim();
  if (!title) throw new RecordError("Give the milestone a title.");
  if (title.length > 120) throw new RecordError("Keep the title under 120 characters.");
  const asks = (m.asks ?? "").trim();
  if (asks.length > 600) throw new RecordError("Keep what it asks for under 600 characters.");
  if (m.due !== null && Number.isNaN(Date.parse(m.due))) throw new RecordError("That deadline isn't a date.");
  return { ...(m.id ? { id: m.id } : {}), deliverable: m.deliverable, title, asks, due: m.due === null ? null : new Date(m.due).toISOString().replace(".000Z", "Z") };
}

export function cleanTerm(term: { weekOneMonday: IsoDate; ownEvidenceShare: number | null }): { weekOneMonday: IsoDate; ownEvidenceShare: number | null } {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(term.weekOneMonday) ? new Date(`${term.weekOneMonday}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== term.weekOneMonday) throw new RecordError("Week 1 needs a date.");
  if (d.getUTCDay() !== 1) throw new RecordError("Week 1 starts on a Monday.");
  const share = term.ownEvidenceShare;
  if (share !== null && !(share >= 0 && share <= 1)) throw new RecordError("The own-evidence share is between 0% and 100%.");
  return { weekOneMonday: term.weekOneMonday, ownEvidenceShare: share };
}

/** Milestones in the order a plan lists them: by deadline (none last), then as given. */
export function planOrder<T extends { due: IsoTime | null }>(ms: T[]): T[] {
  return ms
    .map((m, i) => ({ m, i }))
    .sort((a, b) => (a.m.due ? Date.parse(a.m.due) : Infinity) - (b.m.due ? Date.parse(b.m.due) : Infinity) || a.i - b.i)
    .map((x) => x.m);
}
