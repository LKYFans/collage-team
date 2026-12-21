import { describe, expect, it } from "vitest";
// @ts-expect-error a plain Node script, shared with the command line
import { over } from "../scripts/small-print.mjs";

describe("small print", () => {
  it("no file holds more small gray or orange text than it did", () => {
    const grown = (over() as { file: string; now: number; allowed: number }[]).map(
      (o) =>
        `${o.file}: ${o.now} pieces of small print, ${o.allowed} allowed. ` +
        `Do not add small gray text (fv-sub, fv-eyebrow, a 12px-or-smaller font with a muted colour) ` +
        `or orange text. Make the control say what it does: a clear label, a button, a selected state, ` +
        `a number. If words are needed they are body text at --fv-sm or larger in the normal colour. ` +
        `See scripts/small-print.mjs.`,
    );
    expect(grown).toEqual([]);
  });
});
