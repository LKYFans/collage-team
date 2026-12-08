// Trace: pure helpers shared by adapters and screens. No reads, no writes.

import type { CheckpointStatus, IsoDate, IsoTime, TimelineEntry } from "./types";

const DAY_MS = 86_400_000;
/** A checkpoint within this many days and not done shows as "due soon". */
export const DUE_SOON_DAYS = 7;

/** Teaching week of a moment: 1 for the week starting `weekOneMonday`. Before week 1 is 0 or less. */
export function weekOf(weekOneMonday: IsoDate, at: IsoTime): number {
  const start = Date.parse(`${weekOneMonday}T00:00:00Z`);
  return Math.floor((Date.parse(at) - start) / (7 * DAY_MS)) + 1;
}

/**
 * Where a checkpoint stands. Done on or before the deadline is "done", after
 * it "late". Not done: past the deadline "missed", within DUE_SOON_DAYS
 * "due_soon", otherwise "upcoming". No deadline and not done: "upcoming".
 */
export function checkpointStatus(due: IsoTime | undefined, doneAt: IsoTime | null, now: IsoTime): CheckpointStatus {
  if (doneAt) return due && Date.parse(doneAt) > Date.parse(due) ? "late" : "done";
  if (!due) return "upcoming";
  const left = Date.parse(due) - Date.parse(now);
  if (left < 0) return "missed";
  return left <= DUE_SOON_DAYS * DAY_MS ? "due_soon" : "upcoming";
}

/** Oldest first; ties keep a stable order by id. */
export function sortEntries<E extends Pick<TimelineEntry, "at" | "id">>(entries: E[]): E[] {
  return [...entries].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
}

/** Entries that point at `id` (a source's "used in" list). */
export function usedBy(entries: TimelineEntry[], id: string): TimelineEntry[] {
  return entries.filter((e) => e.related.includes(id));
}

/** Short label for a chip. */
export function chipLabel(e: Pick<TimelineEntry, "short" | "title" | "redacted">): string {
  if (e.redacted) return "Redacted by student";
  return e.short || e.title;
}
