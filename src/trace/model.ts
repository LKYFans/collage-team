// Trace: pure helpers shared by adapters and screens. No reads, no writes.

import { CAPTURE_SOURCE_LABEL } from "./registry";
import type { ChatMessage, ChatThread, CheckpointStatus, IsoDate, IsoTime, TimelineEntry } from "./types";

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

// ---- Shared display helpers -------------------------------------------------
// Student and faculty screens show the same timeline and the same chat thread.
// They group, date and label them with these, so the two can't drift apart.

const DAY_FMT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" });

/** "Thu 14 Jan", in London time (LSE). */
export function formatDay(at: IsoTime): string {
  return DAY_FMT.format(new Date(at));
}

/** The grey line under an entry's title: its date, and what's special about it. */
export function entryMeta(e: TimelineEntry): string {
  const day = formatDay(e.at);
  if (e.kind === "evidence") return `${day} · Own evidence`;
  if (e.kind !== "milestone") return day;
  const due = e.due ? formatDay(e.due) : day;
  switch (e.status) {
    case "done":
      return day;
    case "late":
      return `${day} · after the ${due} deadline`;
    case "missed":
      return `Was due ${due}`;
    case "due_soon":
    case "upcoming":
      return `Due ${due}`;
  }
}

export interface EntryLink {
  key: string;
  label: string;
}

/** What an entry links to: a source lists the entries that used it; anything else, what it builds on. */
export function linksOf(e: TimelineEntry, entries: TimelineEntry[]): EntryLink[] {
  const byId = new Map(entries.map((x) => [x.id, x]));
  const targets = e.kind === "source" || e.kind === "evidence" ? usedBy(entries, e.id) : e.related.flatMap((id) => byId.get(id) ?? []);
  return targets.map((t) => ({ key: t.id, label: chipLabel(t) }));
}

export interface TimelineGroup {
  key: string;
  /** "Coming up", "This week", "Week 6", "Before term". */
  title: string;
  upcoming: boolean;
  entries: TimelineEntry[];
}

/**
 * The design's grouping (Main.dc.html): "Coming up" first, soonest first; then
 * this week and each earlier week, newest first within each; then anything
 * before week 1. Empty weeks are left out.
 */
export function groupTimeline(entries: TimelineEntry[], now: IsoTime, weekOneMonday: IsoDate): TimelineGroup[] {
  const t = Date.parse(now);
  const thisWeek = weekOf(weekOneMonday, now);
  const future = sortEntries(entries.filter((e) => Date.parse(e.at) > t));
  const past = sortEntries(entries.filter((e) => Date.parse(e.at) <= t)).reverse();
  const groups: TimelineGroup[] = [];
  if (future.length) groups.push({ key: "coming-up", title: "Coming up", upcoming: true, entries: future });
  const weeks = [...new Set(past.map((e) => e.week))].sort((a, b) => b - a);
  for (const w of weeks.filter((n) => n >= 1)) {
    groups.push({ key: `week-${w}`, title: w === thisWeek ? "This week" : `Week ${w}`, upcoming: false, entries: past.filter((e) => e.week === w) });
  }
  const before = past.filter((e) => e.week < 1);
  if (before.length) groups.push({ key: "before-term", title: "Before term", upcoming: false, entries: before });
  return groups;
}

export type ThreadItem =
  | { type: "capture"; key: string; index: number; at: IsoTime; via: string; newMessages: number }
  | { type: "message"; key: string; message: ChatMessage };

/** A chat as the reader scrolls it: a marker for each capture ("Upload 2 · Tue 23 Feb · Collage Capture · 2 new messages"), then its messages. */
export function threadItems(t: Pick<ChatThread, "parts">): ThreadItem[] {
  return t.parts.flatMap((p, i): ThreadItem[] => [
    { type: "capture", key: `capture-${i + 1}`, index: i + 1, at: p.capturedAt, via: CAPTURE_SOURCE_LABEL[p.via], newMessages: p.messages.length },
    ...p.messages.map((m): ThreadItem => ({ type: "message", key: m.id, message: m })),
  ]);
}
