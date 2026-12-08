// Rows of the Progress tables (supabase/migrations/0064_progress_and_chats.sql)
// and the roster around them, and how they become the read model (../types.ts).
// Shared by both halves of the dev-database adapter (student.ts, staff.ts) so a
// student and their teaching team see the same timeline, worked out the same
// way. Storage shapes stay in src/trace/supabase/: screens never see them.
//
// The mapping functions are pure (no reads; `now` is passed in), so every
// number a screen shows can be pinned by a test. The one read here is
// rosterIdsByUser, which both halves need.
//
// People: whose something is (a chat's student_id, a source's added_by) is a
// roster row, students.id, which is what Person.id is. Who did something while
// signed in (a submission's submitted_by) is an auth user. Map auth users to
// roster rows with rosterIdsByUser before anything leaves the adapter; an auth
// user with no roster row on the course (staff) never becomes a byId.

import type { SupabaseClient } from "@supabase/supabase-js";
import { dbError, selectAllIn } from "@/checkins/data";
import { sourceShortName, sourceTitle } from "../bibliography";
import { checkpointStatus, sortEntries, weekOf } from "../model";
import { DELIVERABLE_TYPES, type CaptureSource, type DeliverableType } from "../registry";
import type {
  ChatMessage,
  ChatPart,
  ChatSummary,
  Course,
  IntegrityState,
  IsoDate,
  IsoTime,
  Person,
  SourceRecord,
  Team,
  TimelineEntry,
} from "../types";

// ------------------------------------------------------------------- rows

export interface CourseRow {
  id: string;
  name: string;
  code: string | null;
  current_team_set_id: string | null;
}

export interface ProgressTermRow {
  course_id: string;
  /** The Monday of teaching week 1, as YYYY-MM-DD. */
  week1_starts_on: IsoDate;
  /** Share of a team's sources that should be its own evidence, 0–1; null when the course sets none. */
  own_evidence_share: number | string | null;
}

export interface ProgressMilestoneRow {
  id: string;
  course_id: string;
  /** Free text in the database; deliverableOf() maps it onto the registry. */
  deliverable: string;
  title: string;
  asks: string;
  due_at: IsoTime | null;
  position: number;
}

/** What a team handed in for a milestone. Add-only: the newest is current. */
export interface ProgressSubmissionRow {
  id: string;
  milestone_id: string;
  team_id: string;
  body: string;
  content_hash: string;
  file_name: string | null;
  file_sha256: string | null;
  /** An auth user, not a roster row. */
  submitted_by: string;
  submitted_at: IsoTime;
}

/** The teaching team's decision on a team's milestone. */
export interface ProgressMarkRow {
  milestone_id: string;
  team_id: string;
  done_at: IsoTime | null;
  note: string;
  submission_id: string | null;
  decision: "received" | "approved" | "revise";
  decided_at: IsoTime | null;
}

export interface ProgressSourceRow {
  id: string;
  team_id: string;
  kind: "source" | "evidence";
  /** As the student recorded it. Null once redacted. */
  recorded: string | null;
  doi: string | null;
  url: string | null;
  note: string | null;
  short: string | null;
  summary: string | null;
  file_name: string | null;
  file_sha256: string | null;
  /** A roster row. */
  added_by: string | null;
  added_at: IsoTime;
  redacted_at: IsoTime | null;
}

export interface ProgressChatRow {
  id: string;
  team_id: string;
  /** Whose chat it is: a roster row. */
  student_id: string;
  title: string;
  short: string | null;
  summary: string | null;
  claude_url: string | null;
  decision: "undecided" | "include";
  started_at: IsoTime;
}

export interface ProgressUploadRow {
  id: string;
  chat_id: string;
  captured_at: IsoTime;
  via: CaptureSource;
  /** claude.ai message ids this capture found reading differently from the record (0066). */
  changed_message_ids?: string[];
  /** claude.ai message ids on the record that this capture no longer had (0066). */
  missing_message_ids?: string[];
}

export interface ProgressMessageRow {
  id: string;
  chat_id: string;
  upload_id: string;
  position: number;
  role: "student" | "claude";
  sent_at: IsoTime;
  /** Null once redacted (and not selected at all where text isn't needed). */
  body: string | null;
  content_hash: string;
  redacted_at: IsoTime | null;
  /** claude.ai's id for the message, when it arrived from an export (0066). */
  claude_message_id?: string | null;
}

/** A message without its text: for counts and dates. */
export type ProgressMessageStub = Omit<ProgressMessageRow, "body">;

export interface ChatSourceRow {
  chat_id: string;
  source_id: string;
}

export interface MilestoneLinkRow {
  milestone_id: string;
  team_id: string;
  chat_id: string | null;
  source_id: string | null;
}

/** A roster row: a student on the course. */
export interface RosterRow {
  id: string;
  name: string;
  avatar_tint: string | null;
  user_id: string | null;
}

/** Column lists, so both halves read the same shapes. */
export const COLUMNS = {
  course: "id,name,code,current_team_set_id",
  term: "course_id,week1_starts_on,own_evidence_share",
  milestone: "id,course_id,deliverable,title,asks,due_at,position",
  submission: "id,milestone_id,team_id,body,content_hash,file_name,file_sha256,submitted_by,submitted_at",
  mark: "milestone_id,team_id,done_at,note,submission_id,decision,decided_at",
  source: "id,team_id,kind,recorded,doi,url,note,short,summary,file_name,file_sha256,added_by,added_at,redacted_at",
  chat: "id,team_id,student_id,title,short,summary,claude_url,decision,started_at",
  upload: "id,chat_id,captured_at,via,changed_message_ids,missing_message_ids",
  /** Without the text: for counts and dates. */
  messageStub: "id,chat_id,upload_id,position,role,sent_at,content_hash,redacted_at",
  message: "id,chat_id,upload_id,position,role,sent_at,body,content_hash,redacted_at",
  chatSource: "chat_id,source_id",
  milestoneLink: "milestone_id,team_id,chat_id,source_id",
  roster: "id,name,avatar_tint,user_id",
} as const;

// -------------------------------------------------------------------- time

/**
 * A database timestamp as the read model writes it: UTC, "2027-02-22T10:14:00Z"
 * (PostgREST sends "+00:00"; milliseconds only when there are some).
 */
export function iso(t: string): IsoTime;
export function iso(t: string | null): IsoTime | null;
export function iso(t: string | null): IsoTime | null {
  if (t === null) return null;
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? t : new Date(ms).toISOString().replace(".000Z", "Z");
}

// ------------------------------------------------------- a missing database

/** A database without 0064: there is nothing to show yet, and the page says why. */
export class ProgressNotInstalledError extends Error {
  constructor() {
    super("This database doesn't record team progress yet. It needs the Progress tables (migration 0064).");
    this.name = "ProgressNotInstalledError";
  }
}

const TABLES = /\bprogress_[a-z_]+\b/;
const MISSING = /does not exist|schema cache|could not find/i;

/** Runs a read, turning "no such table" into ProgressNotInstalledError. */
export async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    if (TABLES.test(m) && MISSING.test(m)) throw new ProgressNotInstalledError();
    throw e;
  }
}

type Res<T> = { data: T | null; error: { message: string } | null };

/** A query's rows, or its error as an Error. */
export async function rowsOf<T>(q: PromiseLike<Res<T>>): Promise<T> {
  const res = await q;
  if (res.error) throw dbError(res.error);
  return res.data as T;
}

// ------------------------------------------------------------------ people

/**
 * Auth user → roster row on this course, for everyone in `uids` who has one.
 * Reads under RLS, so it finds people the caller may see (a student: their
 * teammates; staff: the course). Staff have no roster row and are left out.
 */
export async function rosterIdsByUser(client: SupabaseClient, courseId: string, uids: string[]): Promise<Map<string, string>> {
  const want = [...new Set(uids.filter(Boolean))];
  if (want.length === 0) return new Map();
  const rows = await selectAllIn<{ id: string; user_id: string }>(want, (ids, from, to) =>
    client.from("students").select("id,user_id").eq("course_id", courseId).in("user_id", ids).order("id").range(from, to),
  );
  return new Map(rows.map((r) => [r.user_id, r.id]));
}

/** "Bilal Ahmed" → "Bilal A." and "BA", the way the Trace screens show people. */
export function personOf(r: Pick<RosterRow, "id" | "name" | "avatar_tint">): Person {
  const parts = r.name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  return {
    id: r.id,
    name: last ? `${first} ${last[0]}.` : first || r.name,
    initials: ((first[0] ?? "") + (last[0] ?? "")).toUpperCase() || "?",
    ...(r.avatar_tint ? { tint: r.avatar_tint } : {}),
  };
}

// ------------------------------------------------------------------ course

function mondayOf(at: number): IsoDate {
  const d = new Date(at);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

/**
 * The course as the screens know it. Week 1 is the course's own setting
 * (progress_terms); a course without one counts weeks from the Monday of its
 * first deadline, or this week, so the timeline still groups. Its targets come
 * from the same row; a course that sets none has none.
 */
export function courseOf(c: CourseRow, term: ProgressTermRow | null, milestones: ProgressMilestoneRow[], now: IsoTime): Course {
  const firstDue = milestones.flatMap((m) => (m.due_at ? [Date.parse(m.due_at)] : [])).sort((a, b) => a - b)[0];
  return {
    id: c.id,
    code: c.code ?? "",
    title: c.name,
    weekOneMonday: term?.week1_starts_on ?? mondayOf(firstDue ?? Date.parse(now)),
    ...targetsOf(term),
  };
}

function targetsOf(term: ProgressTermRow | null): Pick<Course, "targets"> {
  const share = term?.own_evidence_share;
  return share === null || share === undefined ? {} : { targets: { ownEvidenceShare: Number(share) } };
}

/** A team with its members in roster order (`roster` already ordered). */
export function teamOf(team: { id: string; name: string }, project: string | null, roster: RosterRow[]): Team {
  return { id: team.id, name: team.name, project: project ?? "", members: roster.map(personOf) };
}

/** The registry's deliverable, or "checkpoint" for one a course added that the screens don't know. */
export function deliverableOf(d: string): DeliverableType {
  return (DELIVERABLE_TYPES as readonly string[]).includes(d) ? (d as DeliverableType) : "checkpoint";
}

// ---------------------------------------------------------------- timeline

/** Everything one team's timeline is built from, as the reader may see it. */
export interface TimelineRows {
  course: Course;
  /** The team's members (roster ids): only they are ever named as an entry's author. */
  memberIds: ReadonlySet<string>;
  milestones: ProgressMilestoneRow[];
  marks: ProgressMarkRow[];
  submissions: ProgressSubmissionRow[];
  sources: ProgressSourceRow[];
  /** The team's chats the reader may see; only included ones become entries. */
  chats: ProgressChatRow[];
  chatSources: ChatSourceRow[];
  milestoneLinks: MilestoneLinkRow[];
  /** submitted_by (auth user) → roster id, from rosterIdsByUser. */
  rosterByUser: ReadonlyMap<string, string>;
}

const text = (s: string | null | undefined): string | undefined => (s && s.trim() ? s : undefined);

/** A source row as the engine reads it. Null when redacted. */
export function sourceRecordOf(s: ProgressSourceRow): SourceRecord | null {
  if (s.redacted_at || !s.recorded) return null;
  return {
    recorded: s.recorded,
    ...(text(s.doi) ? { doi: s.doi! } : {}),
    ...(text(s.url) ? { url: s.url! } : {}),
    ...(text(s.note) ? { note: s.note! } : {}),
  };
}

/** Sources a link may point at: the team's, not redacted. */
export function visibleSourceIds(sources: ProgressSourceRow[]): Set<string> {
  return new Set(sources.filter((s) => !s.redacted_at && s.recorded).map((s) => s.id));
}

/**
 * The team's timeline, oldest first. Included chats, every source (a redacted
 * one keeps only that it was there), and every course milestone with this
 * team's progress on it:
 *   - done when the team first handed something in for it, otherwise when the
 *     teaching team marked it done;
 *   - its claim is the newest submission's words, its author whoever handed
 *     that in (when they are on the team);
 *   - its line is the teaching team's note on it, else what it asks for.
 */
export function timelineOf(r: TimelineRows, now: IsoTime): TimelineEntry[] {
  const wk = (at: IsoTime) => weekOf(r.course.weekOneMonday, at);
  const member = (id: string | null | undefined) => (id && r.memberIds.has(id) ? id : undefined);
  const chats = r.chats.filter((c) => c.decision === "include");
  const visible = new Set<string>([...visibleSourceIds(r.sources), ...chats.map((c) => c.id), ...r.milestones.map((m) => m.id)]);
  const keep = (ids: string[]) => [...new Set(ids)].filter((id) => visible.has(id));
  const out: TimelineEntry[] = [];

  for (const c of chats) {
    const at = iso(c.started_at);
    out.push({
      id: c.id, kind: "chat", week: wk(at), at, title: c.title,
      ...(text(c.short) ? { short: c.short! } : {}), ...(text(c.summary) ? { summary: c.summary! } : {}),
      ...(member(c.student_id) ? { byId: c.student_id } : {}),
      redacted: false,
      related: keep(r.chatSources.filter((l) => l.chat_id === c.id).map((l) => l.source_id)),
      chatId: c.id,
      ...(text(c.claude_url) ? { claudeUrl: c.claude_url! } : {}),
    });
  }

  for (const s of r.sources) {
    const at = iso(s.added_at);
    const base = { id: s.id, week: wk(at), at, related: [] as string[], ...(member(s.added_by) ? { byId: s.added_by! } : {}) };
    const rec = sourceRecordOf(s);
    if (!rec) {
      out.push({ ...base, kind: s.kind, title: "", redacted: true });
    } else if (s.kind === "evidence") {
      out.push({
        ...base, kind: "evidence", title: rec.recorded, redacted: false,
        ...(text(s.short) ? { short: s.short! } : {}), ...(text(s.summary) ? { summary: s.summary! } : {}),
        ...(text(s.file_name) ? { fileName: s.file_name! } : {}), ...(text(s.file_sha256) ? { sha256: s.file_sha256! } : {}),
      });
    } else {
      out.push({
        ...base, kind: "source", title: sourceTitle(rec), short: text(s.short) ?? sourceShortName(rec),
        ...(text(s.summary) ? { summary: s.summary! } : {}), redacted: false, source: rec,
      });
    }
  }

  for (const m of r.milestones) {
    const subs = r.submissions
      .filter((s) => s.milestone_id === m.id)
      .sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at) || a.id.localeCompare(b.id));
    const mark = r.marks.find((k) => k.milestone_id === m.id);
    const newest = subs[subs.length - 1];
    const doneAt = iso(subs[0]?.submitted_at ?? mark?.done_at ?? null);
    const due = m.due_at ? iso(m.due_at) : undefined;
    const at = doneAt ?? due ?? now;
    const by = newest ? member(r.rosterByUser.get(newest.submitted_by)) : undefined;
    const line = text(mark?.note) ?? text(m.asks);
    out.push({
      id: m.id, kind: "milestone", week: wk(at), at, title: m.title,
      ...(line ? { summary: line } : {}), ...(by ? { byId: by } : {}),
      redacted: false,
      related: keep(r.milestoneLinks.filter((l) => l.milestone_id === m.id).map((l) => l.chat_id ?? l.source_id ?? "")),
      deliverable: deliverableOf(m.deliverable),
      ...(due ? { due } : {}),
      status: checkpointStatus(due, doneAt, now),
      ...(newest ? { claim: newest.body } : {}),
    });
  }

  return sortEntries(out);
}

// ------------------------------------------------------------------- chats

/** A message as screens see it: a redacted one never carries text, whatever the row holds. */
export function messageOf(m: ProgressMessageRow): ChatMessage {
  return { id: m.id, role: m.role, at: iso(m.sent_at), text: m.redacted_at ? null : m.body, redactedAt: iso(m.redacted_at) };
}

const byPosition = (a: ProgressMessageStub, b: ProgressMessageStub) => a.position - b.position;

/** Each capture that brought messages, in the order they arrived. A scan that found nothing new is not a part. */
export function partsOf(uploads: ProgressUploadRow[], messages: ProgressMessageRow[]): ChatPart[] {
  return [...uploads]
    .sort((a, b) => Date.parse(a.captured_at) - Date.parse(b.captured_at) || a.id.localeCompare(b.id))
    .map((u) => ({
      capturedAt: iso(u.captured_at),
      via: u.via,
      messages: messages.filter((m) => m.upload_id === u.id).sort(byPosition).map(messageOf),
    }))
    .filter((p) => p.messages.length > 0);
}

/** A chat's line in a list: dates and counts from its messages, the sources it drew on that are still visible. */
export function chatSummaryOf(
  chat: ProgressChatRow,
  messages: ProgressMessageStub[],
  chatSources: ChatSourceRow[],
  visibleSources: ReadonlySet<string>,
): ChatSummary {
  const mine = messages.filter((m) => m.chat_id === chat.id).sort(byPosition);
  const startedAt = iso(mine[0]?.sent_at ?? chat.started_at);
  return {
    id: chat.id,
    title: chat.title,
    authorId: chat.student_id,
    startedAt,
    lastMessageAt: mine.length ? iso(mine[mine.length - 1].sent_at) : startedAt,
    messageCount: mine.length,
    redactedCount: mine.filter((m) => m.redacted_at).length,
    // Same rule as partsOf: a capture counts when it brought messages.
    captureCount: new Set(mine.map((m) => m.upload_id)).size,
    sourceIds: [...new Set(chatSources.filter((l) => l.chat_id === chat.id && visibleSources.has(l.source_id)).map((l) => l.source_id))],
  };
}

async function sha256Hex(s: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Does the recorded copy still match what was captured? Every message's text
 * is checked against the fingerprint the database took when it arrived. A
 * redacted message has no text left to check and doesn't count against it.
 * A later capture that found claude.ai's copy reading differently, or missing
 * messages, also makes it "changed": the record keeps the first copy, and the
 * teaching team should know the two disagree. "unchecked" where this browser
 * can't compute a fingerprint.
 */
export async function integrityOf(messages: ProgressMessageRow[], uploads: ProgressUploadRow[] = []): Promise<IntegrityState> {
  if (uploads.some((u) => (u.changed_message_ids?.length ?? 0) > 0 || (u.missing_message_ids?.length ?? 0) > 0)) return "changed";
  if (!globalThis.crypto?.subtle) return "unchecked";
  for (const m of messages) {
    if (m.redacted_at || m.body === null) continue;
    if ((await sha256Hex(m.body)) !== m.content_hash) return "changed";
  }
  return "unchanged";
}
