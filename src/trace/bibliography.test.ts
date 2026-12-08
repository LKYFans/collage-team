import { describe, expect, it } from "vitest";
import { traceBibliography, sourceShortName, sourceTitle } from "./bibliography";
import { SENTINELS } from "./fixture";
import { createFixtureTraceData } from "./fixtureAdapter";

describe("traceBibliography", () => {
  it("lists every visible source, in both styles, and never a redacted one", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    for (const style of ["apa", "harvard"] as const) {
      const bib = traceBibliography(v.entries, style);
      expect(bib.entries).toHaveLength(7);
      const text = JSON.stringify(bib);
      for (const s of SENTINELS) expect(text).not.toContain(s);
    }
  });

  it("labels a source the way the design does", () => {
    const r = { recorded: "Goldfarb & Tucker (2019). Digital economics. Journal of Economic Literature 57(1), 3–43." };
    expect(sourceShortName(r)).toBe("Goldfarb & Tucker (2019)");
    expect(sourceTitle(r)).toBe("Goldfarb & Tucker (2019). Digital economics");
  });
});
