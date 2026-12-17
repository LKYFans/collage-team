// On-platform work without React or the database: when to save a draft, what
// the save line says, and how drafts and notes are laid out over time.

import { type ActiveBuckets, isActive } from "@/buckets/active";
import { bucketOfType } from "@/buckets/registry";
import type { ActivityType } from "@/checkins/types";
import type { DraftStamp, StudentWorkSummary, WorkNote } from "./types";

/** A draft is saved once typing pauses this long... */
export const IDLE_MS = 4_000;
/** ...or once changes have waited this long, however fast the typing. */
export const MAX_WAIT_MS = 30_000;
/** Drafts further apart than this start a new working session. */
export const SESSION_GAP_MS = 30 * 60_000;

/** When the next save is due: a pause in typing, or the longest wait, whichever comes first. */
export function saveDueAt(
  lastChangeAt: number,
  firstUnsavedAt: number,
): number {
  return Math.min(lastChangeAt + IDLE_MS, firstUnsavedAt + MAX_WAIT_MS);
}

/**
 * Whether this text is a new draft. `lastSaved` is the text of the last draft
 * kept, or null before there is one: an empty box is then nothing to keep.
 */
export function worthSaving(text: string, lastSaved: string | null): boolean {
  if (text === lastSaved) return false;
  if (lastSaved === null && !text.trim()) return false;
  return true;
}

export type SaveState =
  | { kind: "idle" }
  | { kind: "waiting" }
  | { kind: "saving" }
  | { kind: "saved"; n: number }
  | { kind: "error"; message: string };

/** The line beside the answer box saying what has been kept. */
export function saveLine(state: SaveState, latest: number | null): string {
  switch (state.kind) {
    case "waiting":
    case "saving":
      return "Saving…";
    case "saved":
      return `Saved · draft ${state.n} · every change is kept`;
    case "error":
      return `Not saved: ${state.message}`;
    case "idle":
      return latest
        ? `Saved · draft ${latest} · every change is kept`
        : "Every change you make is kept as a draft";
  }
}

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** A run of drafts with no long break: one sitting's work. */
export interface Session {
  from: number;
  to: number;
  start: string;
  end: string;
  /** Words in its last draft. */
  words: number;
  /** Words gained (or lost) since the draft before it. */
  delta: number;
}

/** Drafts grouped into sittings. A gap longer than `gapMs` starts a new one. */
export function sessions(
  drafts: readonly DraftStamp[],
  gapMs = SESSION_GAP_MS,
): Session[] {
  const out: Session[] = [];
  let before = 0;
  for (const d of drafts) {
    const last = out[out.length - 1];
    if (last && Date.parse(d.created_at) - Date.parse(last.end) <= gapMs) {
      last.to = d.n;
      last.end = d.created_at;
      last.delta += d.words - last.words;
      last.words = d.words;
    } else {
      out.push({
        from: d.n,
        to: d.n,
        start: d.created_at,
        end: d.created_at,
        words: d.words,
        delta: d.words - before,
      });
    }
    before = d.words;
  }
  return out;
}

export type TimelineItem =
  | { kind: "session"; at: string; session: Session }
  | { kind: "note"; at: string; note: WorkNote };

/** Sittings and notes together, oldest first, by day. */
export function timeline(
  drafts: readonly DraftStamp[],
  notes: readonly WorkNote[],
): { day: string; items: TimelineItem[] }[] {
  const items: TimelineItem[] = [
    ...sessions(drafts).map((s) => ({
      kind: "session" as const,
      at: s.start,
      session: s,
    })),
    ...notes.map((n) => ({ kind: "note" as const, at: n.created_at, note: n })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const out: { day: string; items: TimelineItem[] }[] = [];
  for (const it of items) {
    const day = dayLabel(it.at);
    const last = out[out.length - 1];
    if (last && last.day === day) last.items.push(it);
    else out.push({ day, items: [it] });
  }
  return out;
}

export function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "+12 words", "−3 words", "same length". */
export function deltaLabel(delta: number): string {
  if (delta === 0) return "same length";
  const n = Math.abs(delta);
  return `${delta > 0 ? "+" : "−"}${n} ${n === 1 ? "word" : "words"}`;
}

/** "Draft 4" or "Drafts 4–9". */
export function draftRange(s: Pick<Session, "from" | "to">): string {
  return s.from === s.to ? `Draft ${s.from}` : `Drafts ${s.from}–${s.to}`;
}

/** The staff list: every student on the roster, in roster order, with their counts (0 for none). */
export function summaryRows<S extends { id: string }>(
  roster: readonly S[],
  summary: readonly StudentWorkSummary[],
): { student: S; drafts: number; notes: number; last_at: string | null }[] {
  const by = new Map(summary.map((r) => [r.student_id, r]));
  return roster.map((s) => {
    const r = by.get(s.id);
    return {
      student: s,
      drafts: r?.drafts ?? 0,
      notes: r?.notes ?? 0,
      last_at: r?.last_at ?? null,
    };
  });
}

/** The notes written beside one draft. */
export function notesAt(notes: readonly WorkNote[], n: number): WorkNote[] {
  return notes.filter((x) => x.draft_n === n);
}

/**
 * Whether a student writes in the work space: their own answer (a team's row
 * is shared, so team answers keep the plain box), in a class with the bucket.
 */
export function workspaceOn(
  mode: "indiv" | "team",
  buckets: ActiveBuckets | null | undefined,
): boolean {
  return mode === "indiv" && isActive(buckets, "on_platform_work");
}

/** Whether an activity's page shows staff how students worked: the same answers. */
export function workHistoryOn(
  type: ActivityType,
  teamHalf: boolean,
  buckets: ActiveBuckets | null | undefined,
): boolean {
  return (
    !teamHalf &&
    bucketOfType(type) === "assignments" &&
    isActive(buckets, "on_platform_work")
  );
}
