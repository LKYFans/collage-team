// UX gate: no system jargon on Trace screens. Scans every .tsx under the
// Trace folders (student and faculty screens included, once they exist) and
// every label in the registries.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { CAPTURE_SOURCE_LABEL, DELIVERABLE_INFO, ENTRY_KIND_INFO } from "./registry";
import { jargonIn, screenText } from "./testing/copy";

const ROOTS = ["src/trace", "src/student/trace", "src/faculty/trace", "src/trace-ui"];

function tsxFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "testing" ? [] : tsxFiles(p);
    return p.endsWith(".tsx") && !p.endsWith(".test.tsx") ? [p] : [];
  });
}

describe("plain language on Trace screens", () => {
  it("screenText finds JSX text and spoken props, not code", () => {
    const t = screenText(`// a ledger comment\n<button aria-label="Redact this message">Redact</button><p>{x}</p>`);
    expect(t).toEqual(["Redact", "Redact this message"]);
  });

  it("jargonIn catches system words", () => {
    expect(jargonIn("Snapshot appended to the ledger")).toHaveLength(3);
    expect(jargonIn("Unchanged since recorded")).toEqual([]);
  });

  it("registry labels are plain", () => {
    const labels = [
      ...Object.values(ENTRY_KIND_INFO).map((i) => i.label),
      ...Object.values(DELIVERABLE_INFO).map((i) => i.label),
      ...Object.values(CAPTURE_SOURCE_LABEL),
    ];
    expect(labels.flatMap(jargonIn)).toEqual([]);
  });

  it("no Trace screen shows jargon", () => {
    const hits = ROOTS.flatMap(tsxFiles).flatMap((f) =>
      screenText(readFileSync(f, "utf8")).flatMap(jargonIn).map((h) => `${f}: "${h.text}" (say ${h.instead})`),
    );
    expect(hits).toEqual([]);
  });
});
