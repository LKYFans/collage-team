import { describe, expect, it } from "vitest";
import { SAMPLE, brightness, changed, shotAt, shotSize } from "./picture";

const white = () => new Uint8Array(SAMPLE.w * SAMPLE.h).fill(255);
/** White, with this many cells of a row darker by `by`. */
const marked = (cells: number, by: number) => white().map((v, i) => (i < cells ? v - by : v));

describe("whether to keep a picture", () => {
  it("keeps the first, and none after it while nothing changes", () => {
    expect(changed(null, white())).toBe(true);
    expect(changed(white(), white())).toBe(false);
  });
  it("keeps one when a line of text is added", () => {
    expect(changed(white(), marked(30, 40))).toBe(true);
    expect(changed(marked(30, 40), white())).toBe(true);
  });
  it("doesn't for a blinking cursor, or a faint shift all over", () => {
    expect(changed(white(), marked(2, 200))).toBe(false);
    expect(changed(white(), marked(SAMPLE.w * SAMPLE.h, 6))).toBe(false);
  });
  it("keeps one when the tab has another shape", () => {
    expect(changed(new Uint8Array(4), white())).toBe(true);
  });
});

describe("a picture", () => {
  it("is weighed by how bright it looks", () => {
    expect([...brightness(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 0, 255, 0, 255]))]).toEqual([255, 0, 149]);
  });
  it("is kept at 1280 wide at most, in its own shape, and never made bigger", () => {
    expect(shotSize({ w: 2560, h: 1440 })).toEqual({ w: 1280, h: 720 });
    expect(shotSize({ w: 1000, h: 700 })).toEqual({ w: 1000, h: 700 });
  });
});

describe("the picture current at a moment", () => {
  const shot = (id: string, block_id: string, taken_at: string) => ({ id, block_id, taken_at, path: "", width: 1, height: 1 });
  const shots = [
    shot("a", "t", "2026-10-05T14:00:03+00:00"),
    shot("other", "u", "2026-10-05T14:00:05+00:00"),
    shot("b", "t", "2026-10-05T14:00:06.5+00:00"),
  ];
  const at = (time: string) => shotAt(shots, "t", `2026-10-05T14:00:${time}+00:00`)?.id ?? null;
  it("is the block's last one by then, from the moment it was taken", () => {
    expect([at("02"), at("03"), at("06.4"), at("06.5"), at("59")]).toEqual([null, "a", "a", "b", "b"]);
  });
});
