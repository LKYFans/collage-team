import { describe, expect, it } from "vitest";
import { GAP, MAX_ZOOM, MIN_ZOOM, SIZES, fit, place, reveal, stroke, strokes, tidy, zoomAt, type Box, type View } from "./canvas";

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

  it("keeps clear of the panels", () => {
    const pad = { l: 108, r: 24, t: 80, b: 80 };
    const v = fit([{ x: 0, y: 0, w: 1500, h: 1000 }], screen, pad);
    expect(onScreen(v, { x: 0, y: 0 }).x).toBeGreaterThanOrEqual(pad.l);
    expect(onScreen(v, { x: 1500, y: 1000 }).x).toBeLessThanOrEqual(screen.w - pad.r);
    expect(onScreen(v, { x: 0, y: 0 }).y).toBeGreaterThanOrEqual(pad.t);
    expect(onScreen(v, { x: 1500, y: 1000 }).y).toBeLessThanOrEqual(screen.h - pad.b);
  });

  it("doesn't blow one small note up to fill the screen", () => {
    expect(fit([{ x: 0, y: 0, w: 200, h: 140 }], screen).zoom).toBe(1);
  });
});

describe("a new block", () => {
  const view = { x: 500, y: 300, zoom: 1 };

  it("goes in the middle of the screen, and beside what is there", () => {
    const first = place(SIZES.doc.start, [], view, screen);
    expect(first).toEqual({ x: -240, y: -200, w: 480, h: 400 });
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

describe("tidying", () => {
  const boxes = [
    { id: "a", x: 900, y: -50, w: 480, h: 400 },
    { id: "b", x: 0, y: 0, w: 420, h: 420 },
    { id: "c", x: 30, y: 30, w: 210, h: 190 },
    { id: "d", x: -400, y: 700, w: 400, h: 210 },
  ];

  it("leaves nothing over anything else, a gap apart", () => {
    const at = tidy(boxes, screen);
    const tidied = boxes.map((b) => ({ ...b, ...at.get(b.id)! }));
    for (const a of tidied) {
      for (const b of tidied) {
        if (a === b) continue;
        const apart = a.x >= b.x + b.w + GAP || b.x >= a.x + a.w + GAP || a.y >= b.y + b.h + GAP || b.y >= a.y + a.h + GAP;
        expect(apart).toBe(true);
      }
    }
  });

  it("uses more columns on a wide screen than a tall one", () => {
    const across = (s: { w: number; h: number }) => new Set([...tidy(boxes, s).values()].map((p) => p.x)).size;
    expect(across({ w: 2000, h: 400 })).toBeGreaterThan(across({ w: 400, h: 2000 }));
  });
});

describe("a stroke of the pen", () => {
  it("is kept as its box and a line from the box's corner", () => {
    expect(stroke([{ x: 100.4, y: 50 }, { x: 120, y: 80.2 }, { x: 90, y: 110 }])).toEqual({
      box: { x: 90, y: 50, w: 30, h: 60 },
      path: "M10 0 L30 30 L0 60",
    });
  });

  it("is nothing when it is only a dot", () => {
    expect(stroke([{ x: 5, y: 5 }])).toBeNull();
    expect(stroke([{ x: 5, y: 5 }, { x: 5.2, y: 5.1 }])).toBeNull();
  });

  it("is what the database takes, however long", () => {
    const long = Array.from({ length: 30_000 }, (_, i) => ({ x: (i * 7) % 3900, y: (i * 13) % 3900 }));
    const made = stroke(long)!;
    expect(made.path.length).toBeLessThanOrEqual(20_000);
    expect(made.path).toMatch(/^M-?[0-9]{1,4} -?[0-9]{1,4}( L-?[0-9]{1,4} -?[0-9]{1,4})+$/);
  });
});

describe("strokes", () => {
  it("keeps a short stroke as one", () => {
    expect(strokes([{ x: 10, y: 10 }, { x: 40, y: 12 }])).toEqual([{ box: { x: 10, y: 10, w: 30, h: 2 }, path: "M0 0 L30 2" }]);
  });
  it("cuts a long one into strokes that fit and meet end to end", () => {
    const made = strokes([{ x: 0, y: 0 }, { x: 9000, y: 4500 }]);
    expect(made.length).toBeGreaterThan(1);
    for (const s of made) expect(Math.max(s.box.w, s.box.h)).toBeLessThanOrEqual(4000);
    const ends = made.map((s) => {
      const points = s.path.split(" L").map((p) => p.replace("M", "").split(" ").map(Number));
      return { from: { x: s.box.x + points[0][0], y: s.box.y + points[0][1] }, to: { x: s.box.x + points.at(-1)![0], y: s.box.y + points.at(-1)![1] } };
    });
    expect(ends[0].from).toEqual({ x: 0, y: 0 });
    expect(ends.at(-1)!.to).toEqual({ x: 9000, y: 4500 });
    ends.slice(1).forEach((e, i) => expect(e.from).toEqual(ends[i].to));
  });
});
