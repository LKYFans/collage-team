import { describe, expect, it } from "vitest";
import { hasWork, workParts, workPhrase } from "./teamWork";

describe("teamWork", () => {
  it("names nothing when nothing is recorded", () => {
    expect(hasWork([])).toBe(false);
    expect(hasWork([{ source: "tutorial_marks", n: 0 }])).toBe(false);
    expect(workPhrase([])).toBe("");
  });

  it("counts what a teacher would count, and names the rest once", () => {
    const work = [
      { source: "live_votes", n: 40 },
      { source: "tutorial_marks", n: 12 },
      { source: "live_locks", n: 6 },
      { source: "check_in_results", n: 1 },
      { source: "activity_rosters", n: 24 },
    ];
    expect(hasWork(work)).toBe(true);
    expect(workParts(work)).toEqual([
      "1 team score",
      "12 check-in marks",
      "who was on each team for past activities",
      "their answers to live questions",
    ]);
    expect(workPhrase(work)).toBe(
      "1 team score, 12 check-in marks, who was on each team for past activities and their answers to live questions",
    );
  });

  it("still counts a table it has no words for", () => {
    expect(workPhrase([{ source: "team_whiteboards", n: 2 }])).toBe("2 team whiteboards rows");
  });

  it("joins two parts with and", () => {
    expect(
      workPhrase([
        { source: "project_gradings", n: 3 },
        { source: "team_resources", n: 1 },
      ]),
    ).toBe("3 project grades and 1 team file");
  });
});
