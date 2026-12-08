// Modularity gate: screens depend on @/trace and nothing below it. If a screen
// imports Supabase, a fixture, an adapter or the engine directly, swapping the
// data source or the engine means editing screens. Those belong behind
// TraceData / model.ts / bibliography.ts.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// src/trace-ui: components shared by student and staff screens (e.g. the chat view).
const SCREEN_ROOTS = ["src/student/trace", "src/faculty/trace", "src/trace-ui", "app/trace-preview"];
const FORBIDDEN = [
  /from\s+["']@supabase\//,
  /from\s+["']@\/lib\/supabaseClient["']/,
  /from\s+["']@\/trace\/(fixture|fixtureAdapter|supabaseAdapter|supabase\/.*|engine\/.*|testing\/.*)["']/,
];

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p) ? [p] : [];
  });
}

describe("Trace module boundaries", () => {
  it("screens import only from @/trace (and React/Next/UI code)", () => {
    const hits = SCREEN_ROOTS.flatMap(files).flatMap((f) => {
      const src = readFileSync(f, "utf8");
      return FORBIDDEN.filter((re) => re.test(src)).map((re) => `${f} matches ${re}`);
    });
    expect(hits).toEqual([]);
  });

  // Accuracy gate: a milestone's status comes from the adapter, as of the
  // view's asOf. A screen that groups or labels by the browser clock instead
  // can show a "missed" milestone under "Coming up". Use view.asOf.
  it("screens take today from the view's asOf, not the browser clock", () => {
    const CLOCK = /\bDate\.now\(\)|\bnew Date\(\s*\)/;
    const hits = SCREEN_ROOTS.flatMap(files).filter((f) => CLOCK.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
