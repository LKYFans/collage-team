// The trail as a timeline a student can scan: one entry per chat, source, piece
// of own evidence and milestone, grouped by teaching week, newest first, with
// the milestones still to come on top. Pure: the screen and the assistant both
// read from what this returns, so they describe each entry the same way.

import { bibliography, shortName } from "./bibliography";
import type { Chat, Milestone, MilestoneMark, Source, Trail } from "./types";

export type EntryKind = "chat" | "source" | "evidence" | "milestone";

export interface ChatStats {
  messages: number;
  uploads: number;
  redacted: number;
}

export interface Entry {
  /** "chat:<id>", "source:<id>", "milestone:<id>": unique across kinds. */
  key: string;
  kind: EntryKind;
  id: string;
  title: string;
  /** What a chip pointing at this entry says. */
  short: string;
  /** The instant it sits at: when a chat started, a source was added, a milestone was reached (or is due). */
  at: string;
  /** Teaching week, or null when the course has no term set. */
  week: number | null;
  meta: string;
  /** A milestone not reached yet. */
  upcoming: boolean;
  /** A milestone not reached whose deadline has passed. */
  overdue: boolean;
  claim: string;
  summary: string;
  /** Keys of the entries this one points at. */
  links: string[];
  linksLabel: string;
  /** A chat of the signed-in student's own: the only kind they can redact in. */
  mine: boolean;
  /** Whose chat, for a teammate's; empty for your own. */
  by: string;
  claudeUrl: string;
  stats: ChatStats | null;
  /** For a milestone that's done: how it went against the deadline. */
  timing: "on time" | "late" | null;
  dueAt: string | null;
}

export interface Group {
  key: string;
  title: string;
  /** The milestones still to come: drawn with a dashed line, like a road not yet taken. */
  ahead: boolean;
  entries: Entry[];
}

export interface Timeline {
  groups: Group[];
  byKey: Map<string, Entry>;
  /** The teaching week today falls in, or null without a term. */
  currentWeek: number | null;
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86_400_000;

/** "Thu 14 Jan", in the reader's own time zone. */
export function fmtDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
}

/** "09:41". */
export function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export const plural = (n: number, word: string, many = `${word}s`): string => `${n} ${n === 1 ? word : many}`;

/** Days since an epoch for the local calendar date of an instant: immune to a clock change mid-term. */
function dayNumber(d: Date): number {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

function dayNumberOfDate(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / DAY_MS);
}

/** The teaching week an instant falls in: 1 for the week starting week1, 0 or less before it. */
export function weekOf(iso: string | Date, week1StartsOn: string): number {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return Math.floor((dayNumber(d) - dayNumberOfDate(week1StartsOn)) / 7) + 1;
}

/** Whole calendar days from `now` to `iso`: 0 today, 1 tomorrow, -1 yesterday. */
export function daysFrom(now: Date, iso: string): number {
  return dayNumber(new Date(iso)) - dayNumber(now);
}

/** "today", "tomorrow", "in 3 days", "yesterday", "4 days ago". */
export function relDays(n: number): string {
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

const key = {
  chat: (id: string) => `chat:${id}`,
  source: (s: Source) => `${s.kind === "evidence" ? "evidence" : "source"}:${s.id}`,
  milestone: (id: string) => `milestone:${id}`,
};

export function chatStats(trail: Trail, chatId: string): ChatStats {
  const msgs = trail.messages.filter((m) => m.chat_id === chatId);
  return {
    messages: msgs.length,
    uploads: trail.uploads.filter((u) => u.chat_id === chatId).length,
    redacted: msgs.filter((m) => m.redacted_at).length,
  };
}

export function statsLine(st: ChatStats): string {
  return [
    plural(st.messages, "message"),
    plural(st.uploads, "upload"),
    st.redacted ? `${st.redacted} redacted` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface Who {
  /** The signed-in student's roster id. */
  me: string;
  /** Roster id → first name, for teammates' chats. */
  names: Map<string, string>;
}

function chatEntry(trail: Trail, c: Chat, who: Who, week1: string | null): Entry {
  const stats = chatStats(trail, c.id);
  const mine = c.student_id === who.me;
  const by = mine ? "" : who.names.get(c.student_id) ?? "A teammate";
  const sources = trail.links
    .filter((l) => l.chat_id === c.id)
    .map((l) => trail.sources.find((s) => s.id === l.source_id))
    .filter((s): s is Source => Boolean(s));
  return {
    key: key.chat(c.id),
    kind: "chat",
    id: c.id,
    title: c.title,
    short: c.title.length > 34 ? `${c.title.slice(0, 33).trimEnd()}…` : c.title,
    at: c.started_at,
    week: week1 ? weekOf(c.started_at, week1) : null,
    meta: by ? `${fmtDay(c.started_at)} · ${by}` : fmtDay(c.started_at),
    upcoming: false,
    overdue: false,
    claim: "",
    summary: statsLine(stats),
    links: sources.map(key.source),
    linksLabel: "Sources",
    mine,
    by,
    claudeUrl: c.claude_url,
    stats,
    timing: null,
    dueAt: null,
  };
}

function sourceEntry(trail: Trail, s: Source, week1: string | null, apa: Map<string, string>): Entry {
  const usedIn = trail.links.filter((l) => l.source_id === s.id).map((l) => key.chat(l.chat_id));
  const evidence = s.kind === "evidence";
  return {
    key: key.source(s),
    kind: evidence ? "evidence" : "source",
    id: s.id,
    title: evidence ? s.title : `${shortName(s)}. ${s.title}`,
    short: shortName(s),
    at: s.added_at,
    week: week1 ? weekOf(s.added_at, week1) : null,
    meta: evidence ? `${fmtDay(s.added_at)} · Own evidence` : fmtDay(s.added_at),
    upcoming: false,
    overdue: false,
    claim: "",
    summary: evidence ? s.note : apa.get(s.id) ?? "",
    links: usedIn,
    linksLabel: "Used in",
    mine: false,
    by: "",
    claudeUrl: "",
    stats: null,
    timing: null,
    dueAt: null,
  };
}

function milestoneEntry(m: Milestone, mark: MilestoneMark | undefined, now: Date, week1: string | null): Entry {
  const done = Boolean(mark);
  const at = mark ? mark.done_at : m.due_at;
  const overdue = !done && new Date(m.due_at).getTime() < now.getTime();
  const late = mark ? daysFrom(new Date(m.due_at), mark.done_at) > 0 : false;
  return {
    key: key.milestone(m.id),
    kind: "milestone",
    id: m.id,
    title: m.title,
    short: m.title,
    at,
    week: week1 ? weekOf(at, week1) : null,
    meta: done ? fmtDay(at) : overdue ? `Was due ${fmtDay(m.due_at)}` : `Due ${fmtDay(m.due_at)}`,
    upcoming: !done,
    overdue,
    claim: mark?.claim ?? "",
    summary: done ? mark?.note ?? "" : m.asks,
    links: [],
    linksLabel: "Linked",
    mine: false,
    by: "",
    claudeUrl: "",
    stats: null,
    timing: done ? (late ? "late" : "on time") : null,
    dueAt: m.due_at,
  };
}

const newestFirst = (a: Entry, b: Entry) => b.at.localeCompare(a.at);

export function buildTimeline(trail: Trail, who: Who, now: Date): Timeline {
  const week1 = trail.term?.week1_starts_on ?? null;
  const apa = new Map(bibliography(trail.sources, "apa").references.map((r) => [r.source.id, r.plain]));

  const entries: Entry[] = [
    ...trail.chats.map((c) => chatEntry(trail, c, who, week1)),
    ...trail.sources.map((s) => sourceEntry(trail, s, week1, apa)),
    ...trail.milestones.map((m) =>
      milestoneEntry(m, trail.marks.find((k) => k.milestone_id === m.id), now, week1),
    ),
  ];
  const byKey = new Map(entries.map((e) => [e.key, e]));

  const groups: Group[] = [];
  // Overdue first, then the soonest due: what to do next reads top down.
  const ahead = entries
    .filter((e) => e.upcoming)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.at.localeCompare(b.at));
  if (ahead.length) groups.push({ key: "ahead", title: "Coming up", ahead: true, entries: ahead });

  const past = entries.filter((e) => !e.upcoming).sort(newestFirst);
  const currentWeek = week1 ? weekOf(now, week1) : null;
  if (currentWeek === null) {
    if (past.length) groups.push({ key: "all", title: "So far", ahead: false, entries: past });
    return { groups, byKey, currentWeek };
  }
  const byWeek = new Map<number, Entry[]>();
  for (const e of past) {
    // Before term is one group, whatever week number it works out to.
    const w = Math.max(e.week ?? 0, 0);
    byWeek.set(w, [...(byWeek.get(w) ?? []), e]);
  }
  for (const w of [...byWeek.keys()].sort((a, b) => b - a)) {
    groups.push({
      key: `w${w}`,
      title: w === 0 ? "Before term" : w === currentWeek ? "This week" : `Week ${w}`,
      ahead: false,
      entries: byWeek.get(w) ?? [],
    });
  }
  return { groups, byKey, currentWeek };
}
