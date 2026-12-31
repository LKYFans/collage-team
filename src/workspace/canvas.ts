// Where things are on a canvas: panning, zooming, fitting and finding room.
// Pure arithmetic; Canvas.tsx draws with it.

import type { BlockKind } from "./types";

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  w: number;
  h: number;
}
export type Box = Point & Size;

/** What part of the canvas is on screen: a canvas point p is drawn at p × zoom + (x, y). */
export interface View extends Point {
  zoom: number;
}

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 2;

/** A new block's size, and the smallest it can be made. Within the bounds 0074 checks. */
export const SIZES: Record<BlockKind, { start: Size; least: Size }> = {
  chat: { start: { w: 420, h: 520 }, least: { w: 300, h: 280 } },
  tab: { start: { w: 640, h: 480 }, least: { w: 320, h: 260 } },
  doc: { start: { w: 520, h: 560 }, least: { w: 260, h: 200 } },
  note: { start: { w: 260, h: 220 }, least: { w: 200, h: 140 } },
  link: { start: { w: 360, h: 170 }, least: { w: 260, h: 150 } },
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Zoom by `factor` with the canvas point under `at` (on screen) staying where it is. */
export function zoomAt(view: View, at: Point, factor: number): View {
  const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const by = zoom / view.zoom;
  return { zoom, x: at.x - (at.x - view.x) * by, y: at.y - (at.y - view.y) * by };
}

const EDGE = 40;

/** Every block on screen, no bigger than life. An empty canvas is centred on its middle. */
export function fit(boxes: Box[], screen: Size): View {
  if (boxes.length === 0) return { x: screen.w / 2, y: screen.h / 2, zoom: 1 };
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const w = Math.max(...boxes.map((b) => b.x + b.w)) - left;
  const h = Math.max(...boxes.map((b) => b.y + b.h)) - top;
  const zoom = clamp(Math.min((screen.w - EDGE * 2) / w, (screen.h - EDGE * 2) / h), MIN_ZOOM, 1);
  return { zoom, x: (screen.w - w * zoom) / 2 - left * zoom, y: (screen.h - h * zoom) / 2 - top * zoom };
}

const GAP = 24;
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where a new block goes: the middle of what is on screen, or the nearest free
 * place to the right of what is already there.
 */
export function place(size: Size, boxes: Box[], view: View, screen: Size): Box {
  const box = {
    x: Math.round((screen.w / 2 - view.x) / view.zoom - size.w / 2),
    y: Math.round((screen.h / 2 - view.y) / view.zoom - size.h / 2),
    w: size.w,
    h: size.h,
  };
  for (;;) {
    const hit = boxes.filter((b) => overlaps(box, b));
    if (hit.length === 0) return box;
    // Strictly to the right each time, so this ends.
    box.x = Math.max(...hit.map((b) => b.x + b.w)) + GAP;
  }
}

/** The view moved, no more than it takes, so all of `box` is on screen (its top left corner, if it's too big). */
export function reveal(view: View, box: Box, screen: Size): View {
  const shift = (start: number, length: number, room: number) => {
    const over = start + length + EDGE - room;
    const by = over > 0 ? -over : 0;
    return start + by < EDGE ? EDGE - start : by;
  };
  const left = box.x * view.zoom + view.x;
  const top = box.y * view.zoom + view.y;
  return {
    ...view,
    x: view.x + shift(left, box.w * view.zoom, screen.w),
    y: view.y + shift(top, box.h * view.zoom, screen.h),
  };
}
