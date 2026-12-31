// Which pictures of a shared tab are worth keeping, and which one was current
// at a moment. Pure; useTabShare.ts takes them.

import type { Size } from "./canvas";
import type { Shot } from "./types";

/** A picture is taken no sooner than this after the last one kept. */
export const SHOT_EVERY_MS = 3000;
/** The widest one is kept. 0078 checks it. */
export const SHOT_WIDTH = 1280;
export const SHOT_QUALITY = 0.6;

/** The tiny copy two pictures are compared by. */
export const SAMPLE: Size = { w: 96, h: 54 };
/** A cell of it has changed when its brightness has moved by more than this, out of 255. */
const CELL_BY = 12;
/**
 * How many cells have to. A blinking cursor or a small spinner is a cell or
 * two, a line of text a dozen or more.
 */
const CELLS = 6;

/** The brightness of each cell, from the tiny copy's RGBA. */
export function brightness(rgba: Uint8ClampedArray): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    out[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  return out;
}

/** Whether what is on the tab looks different from the last picture kept. There is always something new in the first. */
export function changed(kept: Uint8Array | null, now: Uint8Array): boolean {
  if (!kept || kept.length !== now.length) return true;
  let cells = 0;
  for (let i = 0; i < now.length; i++) {
    if (Math.abs(now[i] - kept[i]) > CELL_BY && ++cells >= CELLS) return true;
  }
  return false;
}

/** The size to keep a picture at: no wider than SHOT_WIDTH, in its own shape. */
export function shotSize({ w, h }: Size): Size {
  const by = Math.min(1, SHOT_WIDTH / w);
  return { w: Math.max(1, Math.round(w * by)), h: Math.max(1, Math.round(h * by)) };
}

/** A block's picture as it was at a moment: the last one taken by then. */
export function shotAt<S extends Shot>(shots: S[], blockId: string, at: string): S | null {
  const when = Date.parse(at);
  let found: S | null = null;
  for (const s of shots) {
    if (s.block_id !== blockId || Date.parse(s.taken_at) > when) continue;
    if (!found || Date.parse(s.taken_at) >= Date.parse(found.taken_at)) found = s;
  }
  return found;
}
