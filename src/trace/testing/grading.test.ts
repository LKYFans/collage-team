import { describe, expect, it } from "vitest";
import { createFixtureTraceData } from "../fixtureAdapter";
import { FIXTURE_STUDENT } from "../index";
import { admitsGap, inventedCitations, isActionable } from "./grading";

describe("collage-trace's answer checks over the Trace read model", async () => {
  const { entries } = await createFixtureTraceData(FIXTURE_STUDENT).studentProgress();

  it("a citation of a source on the timeline is fine; one that isn't is invented", () => {
    expect(inventedCitations("Eloundou et al. (2024) is your newest source.", entries)).toEqual([]);
    expect(inventedCitations("Jacobides et al. (2018) would strengthen it.", entries)).toEqual(["Jacobides et al. (2018)"]);
  });

  it("a redacted source doesn't count as on the record", () => {
    const redacted = entries.filter((e) => e.kind === "source" && e.redacted);
    expect(redacted.length).toBeGreaterThan(0);
    expect(inventedCitations("(Sentinel, 2020)", entries)).toEqual(["Sentinel, 2020"]);
  });

  it("reads Trace's word 'timeline' where collage-trace says 'trail'", () => {
    expect(admitsGap("Your timeline doesn't show a second interview yet.")).toBe(true);
    expect(admitsGap("You have seven sources.")).toBe(false);
    expect(isActionable("Record the fix before Friday.")).toBe(true);
  });
});
