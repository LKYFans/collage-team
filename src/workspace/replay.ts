// A canvas rebuilt from the ledger's rows (0074), for watching how somebody
// worked. No video is stored: a canvas at any moment is an earlier canvas with
// the rows since then done to it, in the order they happened. Pure;
// SessionReplay.tsx draws what this returns.
//
// Two things a row doesn't say:
//
//   - Typing is logged in stretches of about half a minute (0074), so a doc's
//     words arrive a stretch at a time, as its rows do.
//   - Bringing a block to the front is never logged. The student works on what
//     is in front, so the block they last did something to is put there.
//
// A shared tab's pictures (0078) have no rows, because there can be hundreds.
// They are stops of their own between the rows: see `stops`.

import type { Box } from "./canvas";
import type { LedgerEvent } from "./ledger";
import type { Drawn, Shot } from "./types";

/** A row, and on an edit's or a copy's row what the block said after it: null when that wasn't kept (logged before 0076). */
export interface Step {
  event: LedgerEvent;
  text: string | null;
}

export interface ReplayBlock extends Drawn {
  /** Its words at this moment weren't kept, so `body` isn't what it said. */
  textLost: boolean;
  /** A chat's messages so far, oldest first. */
  messages: number[];
}

export const EMPTY: ReplayBlock[] = [];

/** A canvas, and the blocks taken off it, as each was when it went: one can be put back (0080). */
interface Desk {
  canvas: ReplayBlock[];
  gone: Map<string, ReplayBlock>;
}

/** The desk with one row done to it. Only a removal or a putting back touches what is gone. */
function step(desk: Desk, s: Step): Desk {
  const id = s.event.blockId;
  if (id !== null && s.event.kind === "block_removed") {
    const was = desk.canvas.find((b) => b.id === id);
    if (!was) return desk;
    return { canvas: desk.canvas.filter((b) => b.id !== id), gone: new Map(desk.gone).set(id, was) };
  }
  if (id !== null && s.event.kind === "block_restored") {
    if (desk.canvas.some((b) => b.id === id)) return desk;
    const { block: kind, ...box } = s.event.detail;
    const z = desk.canvas.reduce((n, b) => Math.max(n, b.z), 0) + 1;
    // One removed before the rows read began comes back empty: what it said then isn't in them.
    const was = desk.gone.get(id) ?? { id, kind, title: s.event.blockTitle ?? "", body: "", textLost: kind === "doc" || kind === "note", messages: [] };
    const gone = new Map(desk.gone);
    gone.delete(id);
    return { canvas: [...desk.canvas, { ...was, ...box, z }], gone };
  }
  const canvas = apply(desk.canvas, s);
  return canvas === desk.canvas ? desk : { canvas, gone: desk.gone };
}

/** The canvas with one row done to it. A row about a block that isn't there changes nothing. */
function apply(canvas: ReplayBlock[], { event, text }: Step): ReplayBlock[] {
  const id = event.blockId;
  if (id === null) return canvas;
  /** In front of everything: where the student's own hand puts a block, and a reply arriving doesn't. */
  const z = canvas.reduce((n, b) => Math.max(n, b.z), 0) + 1;
  const change = (to: (b: ReplayBlock) => Partial<ReplayBlock>) =>
    canvas.map((b) => (b.id === id ? { ...b, ...to(b) } : b));
  const said = (b: ReplayBlock) => (event.messageId === null ? b.messages : [...b.messages, event.messageId]);

  switch (event.kind) {
    case "block_added": {
      const { block: kind, path, ...box } = event.detail;
      // A stroke's line is on its own row, and nowhere else.
      return [...canvas, { id, kind, ...box, z, title: event.blockTitle ?? "", body: path ?? "", textLost: false, messages: [] }];
    }
    case "block_copied": {
      const { block: kind, x, y, w, h, title, from } = event.detail;
      return [...canvas, { id, kind, x, y, w, h, z, title, copied_from_name: from, body: text ?? "", textLost: text === null, messages: [] }];
    }
    // Both are `step`'s: they need what was taken off.
    case "block_removed":
    case "block_restored":
      return canvas;
    case "block_moved":
    case "block_resized":
      return change(() => ({ ...event.detail, z }));
    case "block_renamed":
      return change(() => ({ title: event.detail.to, z }));
    case "doc_edited":
    case "note_edited":
      return change(() => ({ body: text ?? "", textLost: text === null, z }));
    case "link_set":
      return change(() => ({ body: event.detail.url, z }));
    case "block_opened":
    case "block_closed":
    case "link_opened":
    case "share_started":
    case "share_stopped":
    case "share_refused":
      return change(() => ({ z }));
    case "prompt_sent":
      return change((b) => ({ messages: said(b), z }));
    case "ai_replied":
      return change((b) => ({ messages: said(b) }));
    case "recording_acknowledged":
    case "session_started":
    case "session_ended":
    case "canvas_shared":
    case "canvas_unshared":
    case "unrecognised":
      return canvas;
  }
}

/** The canvas `from` becomes once these rows, oldest first, have happened to it. */
export const rebuild = (from: ReplayBlock[], steps: Step[]): ReplayBlock[] =>
  steps.reduce(step, { canvas: from, gone: new Map() }).canvas;

export interface Replay {
  /** The session's rows, oldest first. */
  rows: LedgerEvent[];
  /** The canvas just after each of them. */
  canvases: ReplayBlock[][];
}

/**
 * One session's rows, each with the canvas it left, out of everything the
 * student has done on the project up to its end. What came before is where it
 * starts from. A second tab's rows, in between, change the canvas too, but are
 * not this session's to step through.
 */
export function replay(steps: Step[], session: string): Replay {
  const rows: LedgerEvent[] = [];
  const canvases: ReplayBlock[][] = [];
  const at = steps.findIndex((s) => s.event.sessionId === session);
  if (at < 0) return { rows, canvases };
  let desk = steps.slice(0, at).reduce(step, { canvas: EMPTY, gone: new Map() });
  for (const s of steps.slice(at)) {
    desk = step(desk, s);
    if (s.event.sessionId !== session) continue;
    rows.push(s.event);
    canvases.push(desk.canvas);
  }
  return { rows, canvases };
}

/** Somewhere a replay can be at: a row, or a picture taken while a row was the last thing done. */
export interface Stop {
  at: string;
  /** Which of the session's rows it is, or follows. */
  row: number;
  shot: Shot | null;
}

/** A session's rows and the pictures taken during it, in the order they happened. */
export function stops(rows: LedgerEvent[], shots: Shot[]): Stop[] {
  const all: Stop[] = [
    ...rows.map((r, row) => ({ at: r.at, row, shot: null })),
    ...shots.map((shot) => ({ at: shot.taken_at, row: -1, shot })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let row = -1;
  for (const s of all) row = s.row = s.shot ? row : s.row;
  // What was taken before the first row was already on screen when it began.
  return all.filter((s) => s.row >= 0);
}

/** Whether the words the block had after this row were kept with it. */
const hasText = (e: LedgerEvent) => e.kind === "doc_edited" || e.kind === "note_edited" || e.kind === "block_copied";

/**
 * The rows whose words `replay` shows: every edit and copy from the session's
 * first row on, and before that only the last on each block.
 */
export function textsToRead(events: LedgerEvent[], session: string): number[] {
  const at = events.findIndex((e) => e.sessionId === session);
  const before = new Map(events.slice(0, at).filter(hasText).map((e) => [e.blockId, e.id]));
  return [...before.values(), ...events.slice(at).filter(hasText).map((e) => e.id)];
}

/** Everywhere a block is at any point, so the whole replay fits on screen without the view moving. */
export const everywhere = (canvases: ReplayBlock[][]): Box[] => canvases.flat();

const SHORTEST_MS = 400;
const LONGEST_MS = 3000;

/** How long to stay on a stop before the next, at normal speed: as long as the student did, within reason. */
export function waitAfter(row: { at: string }, next: { at: string }): number {
  return Math.min(LONGEST_MS, Math.max(SHORTEST_MS, Date.parse(next.at) - Date.parse(row.at)));
}
