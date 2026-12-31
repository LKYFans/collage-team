// The ledger's rows: who did what in a workspace, when (0074).
//
// One registry, KINDS, holds every kind of row there is: how to read its detail
// and how to say it. A row is read once, here, into a LedgerEvent whose detail
// is typed by its kind; nothing past this file looks at raw jsonb. The database
// has the same list as a check constraint, and ledger.test.ts fails when the
// two differ.

import { BLOCK_KINDS, type BlockKind } from "./types";

type None = Record<never, never>;
/** How much an edit added (or took away, below zero), and how long the text was after it. */
type Edited = { delta: number; chars: number };

interface Details {
  recording_acknowledged: None;
  session_started: None;
  session_ended: None;
  /** `path` is a stroke's line (0080): the only place a replay finds it. */
  block_added: { block: BlockKind; x: number; y: number; w: number; h: number; path?: string };
  /** `title` and `from` are the block's name and its student's when it was copied (0079). */
  block_copied: { block: BlockKind; x: number; y: number; w: number; h: number; title: string; source: string; from: string };
  block_removed: None;
  /** Put back after it was removed (0080), where and as it was. */
  block_restored: { block: BlockKind; x: number; y: number; w: number; h: number };
  block_moved: { x: number; y: number };
  block_resized: { w: number; h: number };
  block_renamed: { from: string; to: string };
  block_opened: None;
  block_closed: None;
  doc_edited: Edited;
  note_edited: Edited;
  link_set: { url: string };
  link_opened: { url: string };
  /** The opening of the message; the whole of it is in ai_messages. */
  prompt_sent: { excerpt: string; chars: number };
  ai_replied: { excerpt: string; chars: number; model: string };
  /** `share` finds its pictures in tab_shots (0078). */
  share_started: { share: string };
  share_stopped: { share: string; pictures: number; seconds: number };
  share_refused: { picked: string };
  canvas_shared: { student: string; name: string };
  canvas_unshared: { student: string; name: string };
}

export type LedgerKind = keyof Details;

interface Row {
  id: number;
  /** As the database wrote it, to the microsecond: it is half of the paging key. */
  at: string;
  studentId: string;
  teamId: string | null;
  teamName: string | null;
  blockId: string | null;
  blockTitle: string | null;
  sessionId: string;
  messageId: number | null;
}

export type LedgerEvent =
  | { [K in LedgerKind]: Row & { kind: K; detail: Details[K] } }[LedgerKind]
  /**
   * A row this build can't read: a kind added by a later migration, or a detail
   * in a shape it doesn't know. Kept, because a ledger that drops rows it
   * doesn't understand isn't one.
   */
  | (Row & { kind: "unrecognised"; detail: { kind: string } });

// ------------------------------------------------------------ reading

/** Reads named fields off a jsonb object, and throws on one that isn't what it should be. */
class Fields {
  constructor(private readonly raw: Record<string, unknown>) {}
  text(key: string): string {
    const v = this.raw[key];
    if (typeof v !== "string") throw new Error(`ledger detail: ${key} isn't text`);
    return v;
  }
  number(key: string): number {
    const v = this.raw[key];
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`ledger detail: ${key} isn't a number`);
    return v;
  }
  has(key: string): boolean {
    return this.raw[key] !== undefined;
  }
  block(key: string): BlockKind {
    const v = BLOCK_KINDS.find((k) => k === this.raw[key]);
    if (!v) throw new Error(`ledger detail: ${key} isn't a kind of block`);
    return v;
  }
}

const none = (): None => ({});
const edited = (f: Fields): Edited => ({ delta: f.number("delta"), chars: f.number("chars") });
const placed = (f: Fields) => ({ block: f.block("block"), x: f.number("x"), y: f.number("y"), w: f.number("w"), h: f.number("h") });
const classmate = (f: Fields) => ({ student: f.text("student"), name: f.text("name") });
const url = (f: Fields) => ({ url: f.text("url") });

// ------------------------------------------------------------- saying

const count = (n: number) => n.toLocaleString("en-US");

/** "45 s", "26 min" or "1 h 5 min". */
export function fmtLength(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
}

export const pictures = (n: number) => `${count(n)} ${n === 1 ? "picture" : "pictures"}`;

/** What was picked to share, when it wasn't a tab. */
export const sayPicked = (picked: string) =>
  picked === "monitor" ? "the whole screen" : picked === "window" ? "a whole window" : "something else";

const ADDED: Record<BlockKind, string> = {
  chat: "Added to canvas",
  tab: "Added to canvas",
  doc: "Added to canvas",
  link: "Added to canvas",
  note: "Added a note",
  ink: "Drew on the canvas",
};

// What each row says is the action alone, in a few words: the ledger's table
// puts what it was done to in the next column, and the same action several
// times running in one row with a count.
const KINDS: { [K in LedgerKind]: { read: (f: Fields) => Details[K]; say: (d: Details[K]) => string } } = {
  recording_acknowledged: { read: none, say: () => "Accepted the recording notice" },
  session_started: { read: none, say: () => "Opened the workspace" },
  session_ended: { read: none, say: () => "Left the workspace" },
  block_added: {
    read: (f) => ({ ...placed(f), ...(f.has("path") ? { path: f.text("path") } : {}) }),
    say: (d) => ADDED[d.block],
  },
  block_copied: {
    read: (f) => ({ ...placed(f), title: f.text("title"), source: f.text("source"), from: f.text("from") }),
    say: (d) => `Copied from ${d.from}`,
  },
  block_removed: { read: none, say: () => "Removed from canvas" },
  block_restored: { read: placed, say: () => "Put back on canvas" },
  block_moved: { read: (f) => ({ x: f.number("x"), y: f.number("y") }), say: () => "Moved on canvas" },
  block_resized: { read: (f) => ({ w: f.number("w"), h: f.number("h") }), say: () => "Resized" },
  block_renamed: {
    read: (f) => ({ from: f.text("from"), to: f.text("to") }),
    say: (d) => `Renamed from “${d.from}”`,
  },
  block_opened: { read: none, say: () => "Opened full screen" },
  block_closed: { read: none, say: () => "Went back to the canvas" },
  doc_edited: { read: edited, say: () => "Edited the doc" },
  note_edited: { read: edited, say: () => "Wrote on a note" },
  link_set: { read: url, say: (d) => (d.url ? "Set the link" : "Cleared the link") },
  link_opened: { read: url, say: () => "Opened the link" },
  prompt_sent: {
    read: (f) => ({ excerpt: f.text("excerpt"), chars: f.number("chars") }),
    say: () => "Sent a prompt",
  },
  ai_replied: {
    read: (f) => ({ excerpt: f.text("excerpt"), chars: f.number("chars"), model: f.text("model") }),
    say: () => "Claude replied",
  },
  share_started: { read: (f) => ({ share: f.text("share") }), say: () => "Shared a Claude tab" },
  share_stopped: {
    read: (f) => ({ share: f.text("share"), pictures: f.number("pictures"), seconds: f.number("seconds") }),
    say: () => "Stopped sharing the tab",
  },
  share_refused: {
    read: (f) => ({ picked: f.text("picked") }),
    say: (d) => `Picked ${sayPicked(d.picked)} to share, so nothing was shared`,
  },
  canvas_shared: { read: classmate, say: (d) => `Shared the canvas with ${d.name}` },
  canvas_unshared: { read: classmate, say: (d) => `Stopped sharing the canvas with ${d.name}` },
};

export const LEDGER_KINDS = Object.keys(KINDS) as LedgerKind[];

const isKind = (kind: string): kind is LedgerKind => Object.prototype.hasOwnProperty.call(KINDS, kind);

/** A row of ledger_events as PostgREST sends it. */
export interface LedgerRow {
  id: number;
  occurred_at: string;
  student_id: string;
  team_id: string | null;
  team_name: string | null;
  block_id: string | null;
  block_title: string | null;
  session_id: string;
  kind: string;
  detail: Record<string, unknown>;
  message_id: number | null;
}

export function readLedgerRow(raw: LedgerRow): LedgerEvent {
  const row: Row = {
    id: raw.id,
    at: raw.occurred_at,
    studentId: raw.student_id,
    teamId: raw.team_id,
    teamName: raw.team_name,
    blockId: raw.block_id,
    blockTitle: raw.block_title,
    sessionId: raw.session_id,
    messageId: raw.message_id,
  };
  if (isKind(raw.kind)) {
    try {
      // The registry pairs each kind with its own detail; TypeScript can't
      // follow that through a lookup by a union of keys.
      return { ...row, kind: raw.kind, detail: KINDS[raw.kind].read(new Fields(raw.detail)) } as LedgerEvent;
    } catch {
      // Falls through to a row that says it couldn't be read.
    }
  }
  return { ...row, kind: "unrecognised", detail: { kind: raw.kind } };
}

/** What happened, in a few words. */
export function sayEvent(event: LedgerEvent): string {
  if (event.kind === "unrecognised") return `Did something this page can't describe (${event.detail.kind})`;
  const say = KINDS[event.kind].say as (d: LedgerEvent["detail"]) => string;
  return say(event.detail);
}

/** A prompt or a reply: what the ledger counts as AI use. */
export const isAi = (event: LedgerEvent) => event.kind === "prompt_sent" || event.kind === "ai_replied";

/** The opening of a prompt or a reply, on one line, with "…" when there is more of it. */
export function sayExcerpt({ excerpt, chars }: { excerpt: string; chars: number }): string {
  const line = excerpt.replace(/\s+/g, " ").trim();
  // Postgres counts characters, where a JS string counts UTF-16 units.
  return `${line}${chars > Array.from(excerpt).length ? "…" : ""}`;
}

/** When it happened, to the second: a prompt and what came of it are often in the same minute. */
export const fmtAt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
