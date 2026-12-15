// The idea board: a team's sticky notes in columns, with three votes each.
//
// The board is never stored as a picture of itself. What is stored is every
// step anyone took (added a note, moved one, voted), in order, and the board
// is those steps played back. That is what lets the teaching team replay how a
// team got to its board, one person at a time, and it means two teammates
// working at once can't overwrite each other: each only ever adds a step.
//
// Playing the steps back is deterministic and forgiving. A step that no longer
// makes sense (a fourth vote, an edit to someone else's note, a move of a note
// that is gone) changes nothing, so every screen that plays the same steps
// shows the same board.

export const VOTES = 3;
/** Every board starts with these two columns. Parked is always last. */
export const IDEAS = "ideas";
export const PARKED = "parked";

export const NOTE_MAX = 280;
export const NAME_MAX = 40;
export const WHY_MAX = 200;

export type BoardEvent =
  | { kind: "add"; note: string; col: string; text: string }
  | { kind: "edit"; note: string; text: string }
  | { kind: "remove"; note: string }
  | { kind: "move"; note: string; col: string; index: number }
  | { kind: "column"; col: string; name: string }
  | { kind: "rename"; col: string; name: string }
  | { kind: "vote"; note: string; on: boolean }
  | { kind: "why"; note: string; text: string };

export type BoardEventKind = BoardEvent["kind"];
export const EVENT_KINDS: readonly BoardEventKind[] = ["add", "edit", "remove", "move", "column", "rename", "vote", "why"];

/** One step someone took, as recorded. `by` is a roster id; null when that student has since left the course. */
export interface BoardStep {
  id: string;
  seq: number;
  at: string;
  by: string | null;
  event: BoardEvent;
}

export interface Note {
  id: string;
  by: string | null;
  text: string;
  /** Who voted for it (roster ids). */
  votes: string[];
  /** Why it was parked. Kept if it is brought back, shown only in Parked. */
  why: string;
}

export interface Column {
  id: string;
  name: string;
  notes: string[];
}

export interface Board {
  columns: Column[];
  notes: Record<string, Note>;
}

export function emptyBoard(): Board {
  return {
    columns: [
      { id: IDEAS, name: "Ideas", notes: [] },
      { id: PARKED, name: "Parked", notes: [] },
    ],
    notes: {},
  };
}

const clean = (s: unknown, max: number): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

export const cleanNote = (s: string): string => clean(s, NOTE_MAX);
export const cleanName = (s: string): string => clean(s, NAME_MAX);
export const cleanWhy = (s: string): string => clean(s, WHY_MAX);

/** The column a note is in, or null. */
export function columnOf(b: Board, note: string): Column | null {
  return b.columns.find((c) => c.notes.includes(note)) ?? null;
}

export function isParked(b: Board, note: string): boolean {
  return columnOf(b, note)?.id === PARKED;
}

/** Votes this person has placed. */
export function votesUsed(b: Board, person: string | null): number {
  if (!person) return 0;
  let n = 0;
  for (const id in b.notes) if (b.notes[id].votes.includes(person)) n++;
  return n;
}

export function votesLeft(b: Board, person: string | null): number {
  return Math.max(0, VOTES - votesUsed(b, person));
}

/**
 * The three most-voted notes still in play, 1 to 3. A tie goes to the note
 * that is higher on the board (left column first, then top), which is where
 * the team put it.
 */
export function ranks(b: Board): Map<string, number> {
  const order: string[] = b.columns.filter((c) => c.id !== PARKED).flatMap((c) => c.notes);
  const voted = order
    .map((id, i) => ({ id, i, n: b.notes[id]?.votes.length ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b2) => b2.n - a.n || a.i - b2.i)
    .slice(0, 3);
  return new Map(voted.map((x, i) => [x.id, i + 1]));
}

/** `b` with one step played. Returns `b` itself when the step changes nothing. */
export function apply(b: Board, step: Pick<BoardStep, "by" | "event">): Board {
  const e = step.event;
  const by = step.by;
  const note = "note" in e ? b.notes[e.note] : undefined;
  const withCols = (columns: Column[]): Board => ({ ...b, columns });
  const withNote = (n: Note): Board => ({ ...b, notes: { ...b.notes, [n.id]: n } });

  switch (e.kind) {
    case "add": {
      const text = cleanNote(e.text);
      if (!text || note || !e.note) return b;
      const target = b.columns.some((c) => c.id === e.col) ? e.col : IDEAS;
      const next = withCols(b.columns.map((c) => (c.id === target ? { ...c, notes: [...c.notes, e.note] } : c)));
      return { ...next, notes: { ...b.notes, [e.note]: { id: e.note, by, text, votes: [], why: "" } } };
    }
    case "edit": {
      const text = cleanNote(e.text);
      if (!note || !text || note.by !== by || text === note.text) return b;
      return withNote({ ...note, text });
    }
    case "remove": {
      if (!note || note.by !== by) return b;
      const notes = { ...b.notes };
      delete notes[e.note];
      return { columns: b.columns.map((c) => ({ ...c, notes: c.notes.filter((n) => n !== e.note) })), notes };
    }
    case "move": {
      const to = b.columns.find((c) => c.id === e.col);
      if (!note || !to) return b;
      const from = columnOf(b, e.note);
      const without = b.columns.map((c) => ({ ...c, notes: c.notes.filter((n) => n !== e.note) }));
      const dest = without.find((c) => c.id === to.id)!;
      const at = Math.max(0, Math.min(Number.isFinite(e.index) ? Math.floor(e.index) : dest.notes.length, dest.notes.length));
      if (from?.id === to.id && from.notes.indexOf(e.note) === at) return b;
      const columns = without.map((c) => (c.id === to.id ? { ...c, notes: [...c.notes.slice(0, at), e.note, ...c.notes.slice(at)] } : c));
      // Parking a note hands its votes back: they are for what is still in play.
      const parked = to.id === PARKED && from?.id !== PARKED && note.votes.length > 0;
      return { columns, notes: parked ? { ...b.notes, [note.id]: { ...note, votes: [] } } : b.notes };
    }
    case "column": {
      const name = cleanName(e.name);
      if (!name || !e.col || b.columns.some((c) => c.id === e.col)) return b;
      const cols = [...b.columns];
      cols.splice(cols.length - 1, 0, { id: e.col, name, notes: [] });
      return withCols(cols);
    }
    case "rename": {
      const name = cleanName(e.name);
      if (!name || e.col === PARKED) return b;
      if (!b.columns.some((c) => c.id === e.col && c.name !== name)) return b;
      return withCols(b.columns.map((c) => (c.id === e.col ? { ...c, name } : c)));
    }
    case "vote": {
      if (!note || !by) return b;
      const has = note.votes.includes(by);
      if (e.on) {
        if (has || isParked(b, note.id) || votesLeft(b, by) === 0) return b;
        return withNote({ ...note, votes: [...note.votes, by] });
      }
      if (!has) return b;
      return withNote({ ...note, votes: note.votes.filter((v) => v !== by) });
    }
    case "why": {
      const text = cleanWhy(e.text);
      if (!note || !isParked(b, note.id) || text === note.why) return b;
      return withNote({ ...note, why: text });
    }
  }
}

/** The board after the first `upto` steps (all of them by default). */
export function fold(steps: readonly Pick<BoardStep, "by" | "event">[], upto = steps.length): Board {
  let b = emptyBoard();
  for (let i = 0; i < Math.min(upto, steps.length); i++) b = apply(b, steps[i]);
  return b;
}

/** The steps that changed the board: what a replay walks through. */
export function effectiveSteps<T extends Pick<BoardStep, "by" | "event">>(steps: readonly T[]): T[] {
  const out: T[] = [];
  let b = emptyBoard();
  for (const s of steps) {
    const next = apply(b, s);
    if (next !== b) out.push(s);
    b = next;
  }
  return out;
}

/** The note a step was about, if it was about one. */
export function noteOf(e: BoardEvent): string | null {
  return "note" in e ? e.note : null;
}

/** What one person did, counted for the teaching team. */
export interface Tally {
  notes: number;
  moves: number;
  votes: number;
  other: number;
}

export function tally(steps: readonly Pick<BoardStep, "by" | "event">[], person: string): Tally {
  const t: Tally = { notes: 0, moves: 0, votes: 0, other: 0 };
  for (const s of effectiveSteps(steps)) {
    if (s.by !== person) continue;
    const k = s.event.kind;
    if (k === "add") t.notes++;
    else if (k === "move") t.moves++;
    else if (k === "vote" && s.event.on) t.votes++;
    else if (k !== "vote") t.other++;
  }
  return t;
}

const quote = (s: string, n = 60) => `“${s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s}”`;

/**
 * A step in words, for the replay's caption: "added “…”", "moved “…” to
 * Market". `before` is the board just before the step.
 */
export function describe(e: BoardEvent, before: Board): string {
  const text = (id: string) => before.notes[id]?.text ?? "";
  const colName = (id: string) => before.columns.find((c) => c.id === id)?.name ?? "a column";
  switch (e.kind) {
    case "add":
      return `added ${quote(cleanNote(e.text))}`;
    case "edit":
      return `reworded ${quote(text(e.note))} to ${quote(cleanNote(e.text))}`;
    case "remove":
      return `took down ${quote(text(e.note))}`;
    case "move": {
      const from = columnOf(before, e.note)?.id;
      if (from === e.col) return `reordered ${quote(text(e.note))}`;
      if (e.col === PARKED) return `parked ${quote(text(e.note))}`;
      if (from === PARKED) return `brought back ${quote(text(e.note))} to ${colName(e.col)}`;
      return `moved ${quote(text(e.note))} to ${colName(e.col)}`;
    }
    case "column":
      return `made a column, ${quote(cleanName(e.name))}`;
    case "rename":
      return `renamed ${colName(e.col)} to ${quote(cleanName(e.name))}`;
    case "vote":
      return e.on ? `voted for ${quote(text(e.note))}` : `took back a vote on ${quote(text(e.note))}`;
    case "why":
      return cleanWhy(e.text) ? `said why ${quote(text(e.note), 40)} was parked: ${quote(cleanWhy(e.text))}` : `cleared why ${quote(text(e.note), 40)} was parked`;
  }
}

/** A recorded body, checked: anything malformed is not a step at all. */
export function eventOf(kind: string, body: unknown): BoardEvent | null {
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : null);
  switch (kind) {
    case "add":
      return s("note") && s("col") && s("text") !== null ? { kind, note: s("note")!, col: s("col")!, text: s("text")! } : null;
    case "edit":
      return s("note") && s("text") !== null ? { kind, note: s("note")!, text: s("text")! } : null;
    case "remove":
      return s("note") ? { kind, note: s("note")! } : null;
    case "move":
      return s("note") && s("col") && typeof o.index === "number" ? { kind, note: s("note")!, col: s("col")!, index: o.index } : null;
    case "column":
    case "rename":
      return s("col") && s("name") !== null ? { kind, col: s("col")!, name: s("name")! } : null;
    case "vote":
      return s("note") && typeof o.on === "boolean" ? { kind, note: s("note")!, on: o.on } : null;
    case "why":
      return s("note") && s("text") !== null ? { kind, note: s("note")!, text: s("text")! } : null;
    default:
      return null;
  }
}

/** The body to record for an event: everything but its kind. */
export function bodyOf(e: BoardEvent): Record<string, unknown> {
  const { kind: _kind, ...rest } = e;
  return rest;
}
