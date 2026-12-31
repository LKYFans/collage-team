// What the ledger's screens show, worked out from its rows (ledger.ts). Pure:
// the table, the recordings list, a prompt's page and the export all read
// this, so they can't disagree about what happened.
//
// A prompt and its reply are one row. A shared tab is one row from when it
// started, with how long it ran and how many pictures it kept. The same small
// action several times running is one row with a count.

import { pictures, sayEvent, sayExcerpt, type LedgerEvent } from "./ledger";
import type { AiMessage } from "./types";

// ---------------------------------------------------------------- time

const pad = (n: number) => String(n).padStart(2, "0");

/** The local day a moment falls on, as a number that sorts. */
export const dayKey = (iso: string) => new Date(iso).setHours(0, 0, 0, 0);

/** "3:04 PM". */
export const clock = (iso: string | number) =>
  new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** "Today", "Yesterday" or "Dec 12". */
export function sayDay(iso: string | number, now = Date.now()): string {
  const d = new Date(iso);
  const n = new Date(now);
  const ago = (days: number) => new Date(n.getFullYear(), n.getMonth(), n.getDate() - days).getTime();
  if (d.getTime() >= ago(0)) return "Today";
  if (d.getTime() >= ago(1)) return "Yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const sayDate = (iso: string | number) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** A day's heading in a table: "Today, Dec 31, 2026", or the date alone further back. */
export function sayDayHead(iso: string | number, now = Date.now()): string {
  const day = sayDay(iso, now);
  return /day$/.test(day) ? `${day}, ${sayDate(iso)}` : sayDate(iso);
}

/** "Today, 3:04 PM". */
export const sayWhen = (iso: string | number, now = Date.now()) => `${sayDay(iso, now)}, ${clock(iso)}`;

/** "2:10 to 3:04 PM", "11:50 AM to 12:10 PM", or one time when both ends are in the same minute. */
export function saySpan(from: string, to: string): string {
  const a = clock(from);
  const b = clock(to);
  if (a === b) return a;
  return `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a} to ${b}`;
}

/** "45 min" or "1 hr 5 min". */
export const sayMinutes = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}`);

const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- rows

interface Base {
  /** The id of the row's first ledger event. */
  id: number;
  at: string;
  studentId: string;
  teamName: string | null;
  sessionId: string;
  blockId: string | null;
  /** What it was done to, by the name it had then. */
  item: string;
  /** The action, in a few words. */
  say: string;
}

export type ViewRow =
  /** A prompt, with its reply once there is one. */
  | (Base & { k: "prompt"; prompt: string; reply: string | null })
  /** A reply whose prompt isn't among the rows read. */
  | (Base & { k: "reply"; reply: string })
  /** A shared tab. `pictures` is null while it is still being shared. */
  | (Base & { k: "tab"; share: string; pictures: number | null; seconds: number | null })
  /** Anything else, `n` times running. */
  | (Base & { k: "act"; n: number });

/** What isn't on a block was done to the workspace. */
const itemOf = (e: LedgerEvent) => e.blockTitle ?? "Workspace";

const base = (e: LedgerEvent): Base => ({
  id: e.id,
  at: e.at,
  studentId: e.studentId,
  teamName: e.teamName,
  sessionId: e.sessionId,
  blockId: e.blockId,
  item: itemOf(e),
  say: sayEvent(e),
});

/**
 * The ledger's rows, oldest first, out of its events, oldest first. `messages`
 * has the whole of each prompt and reply; without one, the row's own opening
 * stands in.
 */
export function buildRows(events: LedgerEvent[], messages: Map<number, AiMessage> = new Map()): ViewRow[] {
  const rows: ViewRow[] = [];
  /** The prompt each chat is waiting on a reply to. */
  const asked = new Map<string, Extract<ViewRow, { k: "prompt" }>>();
  const shares = new Map<string, Extract<ViewRow, { k: "tab" }>>();
  const whole = (e: LedgerEvent & { detail: { excerpt: string; chars: number } }) =>
    (e.messageId !== null ? messages.get(e.messageId)?.content : undefined) ?? sayExcerpt(e.detail);

  for (const e of events) {
    const chat = `${e.studentId}|${e.blockId}`;
    if (e.kind === "prompt_sent") {
      const row = { ...base(e), k: "prompt" as const, prompt: whole(e), reply: null };
      asked.set(chat, row);
      rows.push(row);
    } else if (e.kind === "ai_replied") {
      const to = asked.get(chat);
      if (to) {
        to.reply = whole(e);
        asked.delete(chat);
      } else rows.push({ ...base(e), k: "reply", reply: whole(e) });
    } else if (e.kind === "share_started") {
      const row = { ...base(e), k: "tab" as const, share: e.detail.share, pictures: null, seconds: null };
      shares.set(e.detail.share, row);
      rows.push(row);
    } else if (e.kind === "share_stopped") {
      const { share, pictures: n, seconds } = e.detail;
      const row = shares.get(share);
      if (row) Object.assign(row, { pictures: n, seconds });
      // Its start is older than what was read: the stop stands for the whole share.
      else rows.push({ ...base(e), say: "Shared a Claude tab", k: "tab", share, pictures: n, seconds });
    } else rows.push({ ...base(e), k: "act", n: 1 });
  }
  return rows;
}

export const isAiRow = (row: ViewRow) => row.k !== "act";

/** What a row says after its action: the prompt, the reply, or how much a share kept. */
export function said(row: ViewRow): string {
  if (row.k === "prompt") return row.prompt;
  if (row.k === "reply") return row.reply;
  if (row.k === "tab") {
    if (row.pictures === null || row.seconds === null) return "sharing now";
    return `${pictures(row.pictures)} over ${Math.max(1, Math.round(row.seconds / 60))} min`;
  }
  return row.item;
}

export interface Shown {
  /** What was typed in the search box. */
  find: string;
  /** Only prompts, replies and shared tabs. */
  aiOnly: boolean;
  nameOf: (studentId: string) => string;
}

function found(row: ViewRow, { find, nameOf }: Shown): boolean {
  const q = find.trim().toLowerCase();
  if (!q) return true;
  const text = [row.say, row.k === "prompt" ? `${row.prompt} ${row.reply ?? ""}` : row.k === "reply" ? row.reply : "", row.item, nameOf(row.studentId)];
  return text.join(" ").toLowerCase().includes(q);
}

/** The same action on the same thing by the same student, straight after, on the same day. */
function merged(rows: ViewRow[]): ViewRow[] {
  const out: ViewRow[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (
      last?.k === "act" &&
      row.k === "act" &&
      last.studentId === row.studentId &&
      last.say === row.say &&
      last.item === row.item &&
      dayKey(last.at) === dayKey(row.at)
    ) {
      last.n += row.n;
    } else out.push({ ...row });
  }
  return out;
}

/** The table: what matches, the newest day first, and within a day the oldest row first. */
export function tableRows(rows: ViewRow[], shown: Shown): ViewRow[] {
  const kept = rows.filter((r) => (!shown.aiOnly || isAiRow(r)) && found(r, shown));
  return merged(kept.sort((a, b) => dayKey(b.at) - dayKey(a.at) || Date.parse(a.at) - Date.parse(b.at) || a.id - b.id));
}

/** A row's action as the table says it: "Moved on canvas, 3 times". */
export const sayAct = (row: ViewRow) => (row.k === "act" && row.n > 1 ? `${row.say}, ${row.n} times` : row.say);

// ------------------------------------------------------------- summary

export interface Summary {
  prompts: number;
  /** How many days had a prompt. */
  days: number;
  tabs: number;
  /** Null when nothing is recorded. */
  lastAt: string | null;
}

/** The short answer first: how much AI was used, and when. */
export function summarise(events: LedgerEvent[]): Summary {
  const prompts = events.filter((e) => e.kind === "prompt_sent");
  return {
    prompts: prompts.length,
    days: new Set(prompts.map((e) => dayKey(e.at))).size,
    tabs: events.filter((e) => e.kind === "share_started").length,
    lastAt: events.reduce<string | null>((last, e) => (last === null || Date.parse(e.at) > Date.parse(last) ? e.at : last), null),
  };
}

/** The summary in parts, the ones in `bold` to be set so. */
export function saySummary(s: Summary, now = Date.now()): { bold: boolean; text: string }[] {
  if (s.lastAt === null) return [{ bold: false, text: "Nothing recorded yet." }];
  const last = sayWhen(s.lastAt, now).replace("Today", "today").replace("Yesterday", "yesterday");
  return [
    ...(s.prompts
      ? [{ bold: true, text: count(s.prompts, "prompt") }, { bold: false, text: ` on ${count(s.days, "day")}` }]
      : [{ bold: true, text: "No prompts yet" }]),
    ...(s.tabs ? [{ bold: false, text: " and " }, { bold: true, text: count(s.tabs, "shared tab") }] : []),
    { bold: false, text: `. Last active ${last}.` },
  ];
}

// ---------------------------------------------------------- recordings

/** One sitting in a workspace: everything one of a student's sessions left in the ledger. */
export interface Recording {
  /** The session's id. */
  id: string;
  studentId: string;
  startedAt: string;
  endedAt: string;
  events: LedgerEvent[];
  /** What was worked on, by its latest name, in the order it was first touched. */
  items: string[];
  prompts: number;
}

/** Every recording in these events (oldest first), the newest first. */
export function recordings(events: LedgerEvent[]): Recording[] {
  const by = new Map<string, LedgerEvent[]>();
  for (const e of events) {
    const list = by.get(e.sessionId);
    if (list) list.push(e);
    else by.set(e.sessionId, [e]);
  }
  // Accepting the notice is a row with a session of its own, and nothing to play: the database (0076) says the same.
  const sittings = [...by].filter(([, list]) => list.some((e) => e.kind !== "recording_acknowledged"));
  return sittings.map(([id, list]) => {
    const names = new Map<string, string>();
    for (const e of list) if (e.blockId && e.blockTitle) names.set(e.blockId, e.kind === "block_renamed" ? e.detail.to : e.blockTitle);
    return {
      id,
      studentId: list[0].studentId,
      startedAt: list[0].at,
      endedAt: list[list.length - 1].at,
      events: list,
      items: [...new Set(names.values())],
      prompts: list.filter((e) => e.kind === "prompt_sent").length,
    };
  }).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt) || b.events[0].id - a.events[0].id);
}

/** How long a recording runs, in whole minutes, and never none. */
export const minutes = (r: Pick<Recording, "startedAt" | "endedAt">) =>
  Math.max(1, Math.round((Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 60_000));

/** "3 prompts, 41 actions". */
export const holds = (r: { prompts: number; events: unknown[] }) =>
  `${r.prompts ? count(r.prompts, "prompt") : "No prompts"}, ${count(r.events.length, "action")}`;

/** "4 recordings, 2 hr 10 min in total." in parts, as saySummary. */
export function sayRecordings(all: Recording[]): { bold: boolean; text: string }[] {
  if (!all.length) return [{ bold: false, text: "No recordings yet." }];
  return [
    { bold: true, text: count(all.length, "recording") },
    { bold: false, text: `, ${sayMinutes(all.reduce((n, r) => n + minutes(r), 0))} in total.` },
  ];
}

/** The recordings that match: with a prompt in them, when asked, and with what was searched for. */
export function recordingsShown(all: Recording[], { find, aiOnly, nameOf }: Shown): Recording[] {
  const q = find.trim().toLowerCase();
  const has = (e: LedgerEvent) =>
    [sayEvent(e), e.kind === "prompt_sent" || e.kind === "ai_replied" ? e.detail.excerpt : "", itemOf(e), nameOf(e.studentId)]
      .join(" ")
      .toLowerCase()
      .includes(q);
  return all.filter((r) => (!aiOnly || r.prompts > 0) && (!q || r.events.some(has)));
}

// ------------------------------------------------------- one prompt

/**
 * What the student did next, the same day: up to three rows after the prompt,
 * out of all of their rows, oldest first.
 */
export function nextAfter(rows: ViewRow[], prompt: ViewRow): ViewRow[] {
  const at = Date.parse(prompt.at);
  return merged(
    rows.filter(
      (r) =>
        r.id !== prompt.id &&
        r.studentId === prompt.studentId &&
        dayKey(r.at) === dayKey(prompt.at) &&
        (Date.parse(r.at) > at || (Date.parse(r.at) === at && r.id > prompt.id)),
    ),
  ).slice(0, 3);
}

// -------------------------------------------------------------- export

export interface Exported {
  /** Everything, not only AI use. */
  all: boolean;
  /** How many days back, today included; 0 for all time. */
  days: number;
}

/** The rows an export holds, oldest first. */
export function exportRows(rows: ViewRow[], { all, days }: Exported, now = Date.now()): ViewRow[] {
  const from = days ? new Date(now).setHours(0, 0, 0, 0) - (days - 1) * 86_400_000 : 0;
  return rows
    .filter((r) => Date.parse(r.at) >= from && (all || isAiRow(r)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id - b.id);
}

/** What an export is about to hold: "12 prompts, 2 shared tabs, 40 other actions". */
export function sayExport(rows: ViewRow[]): { what: string; students: number } {
  const n = (k: ViewRow["k"]) => rows.filter((r) => r.k === k).length;
  const prompts = n("prompt") + n("reply");
  const parts = [count(prompts, "prompt"), n("tab") ? count(n("tab"), "shared tab") : "", n("act") ? count(n("act"), "other action") : ""];
  return { what: parts.filter(Boolean).join(", "), students: new Set(rows.map((r) => r.studentId)).size };
}

/** ["2026-12-31", "15:04"], in local time. */
export function stamp(at: string | number): [string, string] {
  const d = new Date(at);
  return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, `${pad(d.getHours())}:${pad(d.getMinutes())}`];
}

/**
 * One cell of a CSV file. Text a student wrote must never run as a formula when
 * the file is opened, so anything a spreadsheet would read as one is quoted off.
 */
export function csvCell(value: string | number | null): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const HEAD = ["Date", "Time", "Team", "Student", "Action", "Item", "Prompt", "Claude’s reply", "Pictures"];

/** The rows as a spreadsheet file, with the mark that tells Excel it is UTF-8. */
export function toCsv(rows: ViewRow[], nameOf: (studentId: string) => string): string {
  const lines = rows.map((r) => [
    ...stamp(r.at),
    r.teamName ?? "",
    nameOf(r.studentId),
    sayAct(r),
    r.item,
    r.k === "prompt" ? r.prompt : "",
    r.k === "prompt" ? (r.reply ?? "") : r.k === "reply" ? r.reply : "",
    r.k === "tab" ? (r.pictures ?? "") : "",
  ]);
  return `\ufeff${[HEAD, ...lines].map((line) => line.map(csvCell).join(",")).join("\r\n")}`;
}

/** "AI use - Team 2 - 2026-12-31.csv". A name can't hold what a file name can't. */
export function csvName(all: boolean, who: string, now = Date.now()): string {
  const safe = who.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "Ledger";
  return `${all ? "Ledger" : "AI use"} - ${safe} - ${stamp(now)[0]}.csv`;
}
