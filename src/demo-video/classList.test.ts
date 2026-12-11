// The team scene and every later screen show the same teams: what the real
// planner forms on camera from the class list, under the syllabus's rule, is
// Team Alpha to Team Epsilon, in that order.

import { describe, expect, it } from "vitest";
import { planForm } from "@/faculty/assistant/formPlan";
import { parseTable } from "@/faculty/assistant/table";
import { FORM } from "./assistantStandIn";
import { teamsInUse } from "./checkinsStandIn";
import { CLASS, CLASS_CSV, CLASS_FILE_NAME } from "./classList";
import { TEAMS } from "./course";

describe("the demo's class list", () => {
  // The card's first draft: seed 1, into a new set (the icebreaker groups are in use).
  const plan = planForm(FORM, parseTable(CLASS_CSV, CLASS_FILE_NAME), CLASS, teamsInUse(CLASS), 1, true);

  it("forms the course's five teams, every rule met", () => {
    expect(plan.problems).toEqual([]);
    expect(plan.notes).toEqual([]);
    expect(plan.result?.checks.every((c) => c.ok)).toBe(true);
    const formed = plan.result!.teams.map((t) => [...t.members].sort());
    expect(formed).toEqual(TEAMS.map((t) => t.members.map((m) => m.id).sort()));
  });

  it("makes teams of five or six", () => {
    expect(plan.result!.teams.map((t) => t.members.length)).toEqual([6, 5, 5, 6, 5]);
    expect(plan.targets.map((t) => t.name)).toEqual(["Team 1", "Team 2", "Team 3", "Team 4", "Team 5"]);
  });
});
