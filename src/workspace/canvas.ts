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

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2;

/** A new block's size, and the smallest it can be made. Within the bounds 0074 and 0080 check. */
export const SIZES: Record<BlockKind, { start: Size; least: Size }> = {
  chat: { start: { w: 420, h: 420 }, least: { w: 300, h: 220 } },
  tab: { start: { w: 420, h: 360 }, least: { w: 300, h: 220 } },
  doc: { start: { w: 480, h: 400 }, least: { w: 300, h: 220 } },
  note: { start: { w: 210, h: 190 }, least: { w: 160, h: 120 } },
  link: { start: { w: 400, h: 210 }, least: { w: 300, h: 180 } },
  // A stroke is as big as it was drawn, and is never resized.
  ink: { start: { w: 1, h: 1 }, least: { w: 1, h: 1 } },
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Zoom by `factor` with the canvas point under `at` (on screen) staying where it is. */
export function zoomAt(view: View, at: Point, factor: number): View {
  const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const by = zoom / view.zoom;
  return { zoom, x: at.x - (at.x - view.x) * by, y: at.y - (at.y - view.y) * by };
}

/** How much of each side of the screen is under a panel, and so not for blocks. */
export interface Pad {
  l: number;
  r: number;
  t: number;
  b: number;
}
const EDGE = 40;
export const NO_PAD: Pad = { l: EDGE, r: EDGE, t: EDGE, b: EDGE };

const bounds = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
};

/** Every block on screen, clear of the panels, no bigger than life. An empty canvas is centred on its middle. */
export function fit(boxes: Box[], screen: Size, pad: Pad = NO_PAD): View {
  if (boxes.length === 0) return { x: screen.w / 2, y: screen.h / 2, zoom: 1 };
  const all = bounds(boxes);
  const room = { w: Math.max(1, screen.w - pad.l - pad.r), h: Math.max(1, screen.h - pad.t - pad.b) };
  const zoom = clamp(Math.min(room.w / all.w, room.h / all.h), MIN_ZOOM, 1);
  return {
    zoom,
    x: pad.l + (room.w - all.w * zoom) / 2 - all.x * zoom,
    y: pad.t + (room.h - all.h * zoom) / 2 - all.y * zoom,
  };
}

export const GAP = 24;
const overlaps = (a: Box, b: Box, gap = 0) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

const STEP = 40;
const RINGS = 60;

/**
 * Where a new block goes: the middle of what is on screen, or the free place
 * nearest to it, a gap clear of everything else.
 */
export function place(size: Size, boxes: Box[], view: View, screen: Size, pad: Pad = { l: 0, r: 0, t: 0, b: 0 }): Box {
  const mid = {
    x: Math.round(((pad.l + screen.w - pad.r) / 2 - view.x) / view.zoom - size.w / 2),
    y: Math.round(((pad.t + screen.h - pad.b) / 2 - view.y) / view.zoom - size.h / 2),
  };
  const free = (x: number, y: number) => !boxes.some((b) => overlaps({ x, y, ...size }, b, GAP));
  let best: Point | null = null;
  let far = Infinity;
  for (let ring = 0; ring <= RINGS && !best; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        // Only the ring's edge: the inside was looked at before.
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const d = Math.hypot(i, j);
        if (d < far && free(mid.x + i * STEP, mid.y + j * STEP)) {
          far = d;
          best = { x: mid.x + i * STEP, y: mid.y + j * STEP };
        }
      }
    }
  }
  if (best) return { ...best, ...size };
  // Nowhere near: to the right of everything.
  const all = bounds(boxes);
  return { x: all.x + all.w + GAP, y: mid.y, ...size };
}

/**
 * The blocks in tidy rows, in the order given: as many columns, from one to
 * five, as shows them biggest on a screen of this shape. Where each one goes.
 */
export function tidy<T extends Box & { id: string }>(boxes: T[], screen: Size): Map<string, Point> {
  let best: { zoom: number; at: Map<string, Point> } | null = null;
  for (let cols = 1; cols <= Math.min(5, Math.max(1, boxes.length)); cols++) {
    const widths = Array.from({ length: cols }, (_, c) =>
      Math.max(0, ...boxes.filter((_b, i) => i % cols === c).map((b) => b.w)),
    );
    const at = new Map<string, Point>();
    let y = 0;
    for (let row = 0; row * cols < boxes.length; row++) {
      const line = boxes.slice(row * cols, row * cols + cols);
      let x = 0;
      line.forEach((b, c) => {
        at.set(b.id, { x, y });
        x += widths[c] + GAP;
      });
      y += Math.max(...line.map((b) => b.h)) + GAP;
    }
    const w = widths.reduce((sum, n) => sum + n + GAP, -GAP);
    const zoom = Math.min(screen.w / Math.max(1, w), screen.h / Math.max(1, y - GAP));
    if (!best || zoom > best.zoom) best = { zoom, at };
  }
  return best?.at ?? new Map();
}

/** A drawn line with the points that say nothing left out: none nearer than `near` to the one kept before it. */
export function thin(points: Point[], near: number): Point[] {
  const kept: Point[] = [];
  points.forEach((p, i) => {
    const last = kept[kept.length - 1];
    if (!last || i === points.length - 1 || Math.hypot(p.x - last.x, p.y - last.y) >= near) kept.push(p);
  });
  return kept;
}

/** The most a stroke's line may be, as 0080 checks. */
const MOST_PATH = 20_000;

/**
 * A stroke as the database keeps it: the box around it, and its line from that
 * box's top left corner in whole numbers. Null when it is only a dot.
 */
export function stroke(drawn: Point[]): { box: Box; path: string } | null {
  for (let near = 3; ; near *= 2) {
    const points = thin(drawn.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })), near);
    if (points.length < 2 || points.every((p) => p.x === points[0].x && p.y === points[0].y)) return null;
    const x = Math.min(...points.map((p) => p.x));
    const y = Math.min(...points.map((p) => p.y));
    const w = Math.min(4000, Math.max(1, Math.max(...points.map((p) => p.x)) - x));
    const h = Math.min(4000, Math.max(1, Math.max(...points.map((p) => p.y)) - y));
    const path = points.map((p, i) => `${i ? "L" : "M"}${Math.min(p.x - x, 4000)} ${Math.min(p.y - y, 4000)}`).join(" ");
    if (path.length <= MOST_PATH) return { box: { x, y, w, h }, path };
  }
}

/** The widest and tallest a stroke's box may be, as 0080 checks. */
const MOST_STROKE = 4000;

/**
 * What was drawn as the strokes the database keeps: one, unless it is wider or
 * taller than a stroke may be, when it is cut into several that meet end to end.
 */
export function strokes(drawn: Point[]): { box: Box; path: string }[] {
  // No step is longer than half a stroke, so a cut never lands inside one.
  const fine: Point[] = [];
  for (const p of drawn) {
    const last = fine[fine.length - 1];
    const parts = last ? Math.ceil(Math.max(Math.abs(p.x - last.x), Math.abs(p.y - last.y)) / (MOST_STROKE / 2)) : 1;
    for (let i = 1; i <= parts; i++) fine.push(last ? { x: last.x + ((p.x - last.x) * i) / parts, y: last.y + ((p.y - last.y) * i) / parts } : p);
  }
  const runs: Point[][] = [];
  let run: Point[] = [];
  let low = { x: 0, y: 0 };
  let high = { x: 0, y: 0 };
  for (const p of fine) {
    if (run.length && (Math.max(high.x, p.x) - Math.min(low.x, p.x) > MOST_STROKE - 2 || Math.max(high.y, p.y) - Math.min(low.y, p.y) > MOST_STROKE - 2)) {
      runs.push(run);
      run = [run[run.length - 1]];
      low = high = run[0];
    }
    if (!run.length) low = high = p;
    low = { x: Math.min(low.x, p.x), y: Math.min(low.y, p.y) };
    high = { x: Math.max(high.x, p.x), y: Math.max(high.y, p.y) };
    run.push(p);
  }
  if (run.length) runs.push(run);
  return runs.map(stroke).filter((s): s is { box: Box; path: string } => s !== null);
}

/** The view moved, no more than it takes, so all of `box` is on screen clear of the panels (its top left corner, if it's too big). */
export function reveal(view: View, box: Box, screen: Size, pad: Pad = NO_PAD): View {
  const shift = (start: number, length: number, room: number, near: number, far: number) => {
    const over = start + length + far - room;
    const by = over > 0 ? -over : 0;
    return start + by < near ? near - start : by;
  };
  const left = box.x * view.zoom + view.x;
  const top = box.y * view.zoom + view.y;
  return {
    ...view,
    x: view.x + shift(left, box.w * view.zoom, screen.w, pad.l, pad.r),
    y: view.y + shift(top, box.h * view.zoom, screen.h, pad.t, pad.b),
  };
}
