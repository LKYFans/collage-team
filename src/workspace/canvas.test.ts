import { describe, expect, it } from "vitest";
import { MAX_ZOOM, MIN_ZOOM, SIZES, fit, place, reveal, zoomAt, type Box, type View } from "./canvas";

const screen = { w: 1000, h: 600 };
const onScreen = (v: View, p: { x: number; y: number }) => ({ x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y });

describe("zooming", () => {
  it("keeps what is under the pointer under the pointer", () => {
    const view = { x: 120, y: -40, zoom: 0.8 };
    const at = { x: 300, y: 200 };
    const under = { x: (at.x - view.x) / view.zoom, y: (at.y - view.y) / view.zoom };
    const next = onScreen(zoomAt(view, at, 1.5), under);
    expect(next.x).toBeCloseTo(at.x);
    expect(next.y).toBeCloseTo(at.y);
  });

  it("stops at both ends without sliding", () => {
    const view = { x: 10, y: 20, zoom: MAX_ZOOM };
    expect(zoomAt(view, { x: 500, y: 300 }, 4)).toEqual(view);
    expect(zoomAt(view, { x: 0, y: 0 }, 0.0001).zoom).toBe(MIN_ZOOM);
  });
});

describe("fitting", () => {
  it("puts every block on screen", () => {
    const boxes = [
      { x: -900, y: -200, w: 400, h: 300 },
      { x: 1200, y: 900, w: 500, h: 500 },
    ];
    const v = fit(boxes, screen);
    for (const b of boxes) {
      const a = onScreen(v, b);
      const z = onScreen(v, { x: b.x + b.w, y: b.y + b.h });
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(z.x).toBeLessThanOrEqual(screen.w);
      expect(z.y).toBeLessThanOrEqual(screen.h);
    }
  });

  it("doesn't blow one small note up to fill the screen", () => {
    expect(fit([{ x: 0, y: 0, w: 200, h: 140 }], screen).zoom).toBe(1);
  });
});

describe("a new block", () => {
  const view = { x: 500, y: 300, zoom: 1 };

  it("goes in the middle of the screen, and beside what is there", () => {
    const first = place(SIZES.doc.start, [], view, screen);
    expect(first).toEqual({ x: -260, y: -280, w: 520, h: 560 });
    const boxes: Box[] = [first];
    for (let i = 0; i < 5; i++) {
      const next = place(SIZES.note.start, boxes, view, screen);
      for (const b of boxes) {
        const apart = next.x >= b.x + b.w || b.x >= next.x + next.w || next.y >= b.y + b.h || b.y >= next.y + next.h;
        expect(apart).toBe(true);
      }
      boxes.push(next);
    }
  });

  it("is brought on screen when that is off it, and nothing moves when it isn't", () => {
    const off = { x: 900, y: 0, w: 260, h: 220 };
    const at = onScreen(reveal(view, off, screen), { x: off.x + off.w, y: off.y });
    expect(at.x).toBeLessThanOrEqual(screen.w);
    expect(reveal(view, { x: 0, y: 0, w: 260, h: 220 }, screen)).toEqual(view);
  });
});
