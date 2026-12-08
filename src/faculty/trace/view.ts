// What the faculty Progress screens say, as pure functions of the Trace read
// model. Grouping, dates and thread order come from @/trace's shared helpers,
// so the teaching team and the students see the same timeline; these add only
// what staff see and students don't: who did what, what needs a look, and the
// export.

import {
  entryMeta,
  formatDay,
  type ChatSummary,
  type ChatThread,
  type CheckpointStatus,
  type MilestoneMark,
  type Person,
  type StaffTeamSummary,
  type ThreadItem,
  type TimelineEntry,
} from "@/trace";

/** Quiet this many days or more is worth a look. */
export const QUIET_DAYS = 7;

const TIME_FMT = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/London" });

/** "14:05", in London time. */
export function formatTime(at: string): string {
  return TIME_FMT.format(new Date(at));
}

export const plural = (n: number, word: string, many = `${word}s`): string => `${n} ${n === 1 ? word : many}`;

/**
 * What staff should look at first, in a few words, or null when nothing
 * stands out. A missed deadline outranks a quiet team; a team with nothing at
 * all says so rather than looking merely quiet.
 */
export function attentionOf(s: StaffTeamSummary): string | null {
  const missed = s.milestones.filter((m) => m.status === "missed");
  if (missed.length === 1) return `Missed: ${missed[0].title}`;
  if (missed.length > 1) return `Missed ${missed.length} milestones`;
  if (!s.lastActivityAt) return "Nothing recorded yet";
  if (s.quietDays !== null && s.quietDays >= QUIET_DAYS) return `Nothing new in ${s.quietDays} days`;
  return null;
}

const STATUS_WORDS: Record<CheckpointStatus, string> = {
  done: "Done",
  late: "Done late",
  missed: "Missed",
  due_soon: "Due soon",
  upcoming: "Coming up",
};

/** "Five sources: done late", for a milestone dot's tooltip. */
export function milestoneWords(m: MilestoneMark): string {
  const due = m.due ? `, due ${formatDay(m.due)}` : "";
  return `${m.title}: ${STATUS_WORDS[m.status].toLowerCase()}${m.status === "done" || m.status === "late" ? "" : due}`;
}

/** The overview's counts line: "5 chats · 22 messages · 2 redacted · 3 sources". */
export function countsLine(s: StaffTeamSummary): string {
  const c = s.counts;
  return [
    plural(c.chats, "chat"),
    plural(c.messages, "message"),
    c.redacted ? `${c.redacted} redacted` : null,
    plural(c.sources, "source"),
    c.evidence ? plural(c.evidence, "piece of own evidence", "pieces of own evidence") : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "Bilal A." for a person on the team, or a plain word when they've left it. */
export function nameIn(members: Person[], id: string | undefined): string {
  if (!id) return "The course";
  return members.find((p) => p.id === id)?.name ?? "A former member";
}

/** "6 messages · 1 redacted", for a chat on the timeline. */
export function chatCounts(c: Pick<ChatSummary, "messageCount" | "redactedCount">): string {
  return [plural(c.messageCount, "message"), c.redactedCount ? `${c.redactedCount} redacted` : null].filter(Boolean).join(" · ");
}

/**
 * The grey line under a timeline entry, for the teaching team: who, when, and
 * for a chat how long it is. Built on the students' own entryMeta so the dates
 * read the same on both sides.
 */
export function staffEntryMeta(e: TimelineEntry, members: Person[], chat?: Pick<ChatSummary, "messageCount" | "redactedCount">): string {
  const meta = entryMeta(e);
  if (e.kind === "milestone") {
    if (e.status === "done" || e.status === "late") return `Done ${meta}`;
    if (e.status === "missed") return `Missed · ${meta}`;
    return meta;
  }
  const parts = [nameIn(members, e.byId), meta];
  if (e.kind === "chat" && chat) parts.push(chatCounts(chat));
  return parts.join(" · ");
}

const DAY_MS = 86_400_000;
const SPAN_FMT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "9–15 Feb", or "26 Jan – 1 Feb" across a month: the dates of teaching week `n`. */
export function weekSpan(weekOneMonday: string, n: number): string {
  const start = Date.parse(`${weekOneMonday}T00:00:00Z`) + (n - 1) * 7 * DAY_MS;
  const [d1, m1] = SPAN_FMT.format(new Date(start)).split(" ");
  const [d2, m2] = SPAN_FMT.format(new Date(start + 6 * DAY_MS)).split(" ");
  return m1 === m2 ? `${d1}–${d2} ${m2}` : `${d1} ${m1} – ${d2} ${m2}`;
}

/** The line between uploads: "Upload 2 · Tue 23 Feb · Collage Capture · 2 new messages". */
export function captureLabel(item: Extract<ThreadItem, { type: "capture" }>): string {
  const what = item.index === 1 ? plural(item.newMessages, "message") : plural(item.newMessages, "new message");
  return `Upload ${item.index} · ${formatDay(item.at)} · ${item.via} · ${what}`;
}

/** "Redacted by student on Sun 8 Nov." */
export function redactedLine(at: string): string {
  return `Redacted by student on ${formatDay(at)}.`;
}

/**
 * How a chat came to be recorded, for when the record can't be checked
 * against a fingerprint ("unchecked"): the screen says this instead of
 * "Unchanged since recorded".
 */
export function provenanceOf(t: Pick<ChatThread, "parts">, viaLabel: (via: ChatThread["parts"][number]["via"]) => string): string | null {
  const first = t.parts[0];
  if (!first) return null;
  const head = `Recorded via ${viaLabel(first.via)} on ${formatDay(first.capturedAt)}`;
  const last = t.parts[t.parts.length - 1];
  return t.parts.length > 1 ? `${head}, last added to on ${formatDay(last.capturedAt)}` : head;
}

/**
 * The chat as Markdown, for the Export button: what is on screen and no more.
 * A redacted message is the same sentence staff see, never its text.
 */
export function chatMarkdown(opts: {
  thread: ChatThread;
  items: ThreadItem[];
  team: string;
  author: string;
  sources: string[];
}): string {
  const { thread, items, team, author, sources } = opts;
  const lines = [`# ${thread.title}`, "", `${team} · ${author} · started ${formatDay(thread.startedAt)}`];
  if (sources.length) lines.push("", `Sources: ${sources.join("; ")}`);
  for (const it of items) {
    if (it.type === "capture") {
      lines.push("", "---", "", `*${captureLabel(it)}*`);
      continue;
    }
    const m = it.message;
    const who = m.role === "student" ? author : "Claude";
    const text = m.redactedAt || m.text === null ? `_${redactedLine(m.redactedAt ?? thread.startedAt)}_` : m.text;
    lines.push("", `**${who}** · ${formatDay(m.at)} ${formatTime(m.at)}`, "", text);
  }
  lines.push("");
  return lines.join("\n");
}
