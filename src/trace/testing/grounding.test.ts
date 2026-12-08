import { describe, expect, it } from "vitest";
import { createFixtureTraceData } from "../fixtureAdapter";
import { SENTINEL_REDACTED_SOURCE, SENTINELS } from "../fixture";
import { groundingProblems } from "./contract";

describe("groundingProblems (assistant accuracy check)", () => {
  it("accepts an answer whose every ref is a visible entry", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    expect(groundingProblems({ text: "Fix the week 6 gap first.", refs: ["c5", "m3"] }, v.entries, SENTINELS)).toEqual([]);
  });
  it("flags made-up refs, redacted refs, empty answers and forbidden text", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    expect(groundingProblems({ text: "x", refs: ["nope"] }, v.entries, SENTINELS)).toEqual(["ref nope is not on the asker's timeline"]);
    expect(groundingProblems({ text: "x", refs: ["s8"] }, v.entries, SENTINELS)).toEqual(["ref s8 points at a redacted entry"]);
    expect(groundingProblems({ text: "  ", refs: [] }, v.entries, SENTINELS)).toEqual(["empty answer"]);
    expect(groundingProblems({ text: `It was ${SENTINEL_REDACTED_SOURCE}`, refs: [] }, v.entries, SENTINELS)).toHaveLength(1);
  });
});
