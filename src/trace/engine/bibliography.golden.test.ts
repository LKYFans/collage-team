// Accuracy gate: the synced engine against collage-trace's hand-checked
// references (APA 7 and Harvard: reference, in-text citation and the gaps it
// flags). Threshold 100%, as in collage-trace's evals/student. A miss here means
// the sync brought a regression, or this repo's facts shim drifted.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bibliography } from "./bibliography";
import type { SourceFact } from "./facts";

interface Golden {
  id: string;
  title: string;
  doi: string | null;
  url: string | null;
  apa: string;
  harvard: string;
  apa_in_text: string;
  harvard_in_text: string;
  problems_apa: string[];
  problems_harvard: string[];
}

const golden: Golden[] = readFileSync(join("src/trace/engine/__golden__/bibliography.golden.jsonl"), "utf8")
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l));

describe("bibliography engine, golden references", () => {
  it("has the full golden set", () => expect(golden.length).toBeGreaterThanOrEqual(15));
  for (const [i, g] of golden.entries()) {
    it(`${g.id}: APA 7 and Harvard match exactly`, () => {
      const source: SourceFact = { ref: `E${i + 1}`, id: i + 1, type: "source_added", userId: "u", by: "A", at: "2027-01-20T10:00:00Z", week: 2, redacted: false, title: g.title, url: g.url, doi: g.doi, kind: "published", note: null };
      for (const style of ["apa", "harvard"] as const) {
        const e = bibliography([source], style).entries[0];
        expect(e.markdown, `${style} reference`).toBe(g[style]);
        expect(e.inText, `${style} in-text`).toBe(style === "apa" ? g.apa_in_text : g.harvard_in_text);
        expect(e.problems.map((p) => p.code), `${style} problems`).toEqual(style === "apa" ? g.problems_apa : g.problems_harvard);
      }
    });
  }
});
