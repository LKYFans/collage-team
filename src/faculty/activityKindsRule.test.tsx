// The activity page's kind picker, with and without AP 50's activity kinds
// (class rule ap50.activity_kinds, 0068). With it, the four AP 50 kinds, each
// with its scope fixed. Without it, one kind, Assignment, and a choice of who
// hands it in.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity } from "@/checkins/types";
import type { FacultyData } from "./FacultyApp";
import { ALL_RULES, type ClassRules } from "@/classRules/active";

const updateActivity = vi.fn(async () => undefined);
const ensureCheckIn = vi.fn(async () => undefined);
const seedRubricTemplate = vi.fn(async () => true);

vi.mock("@/checkins/data", () => ({
  deleteActivity: vi.fn(async () => undefined),
  tintFor: () => null,
  updateActivity: (...a: unknown[]) => updateActivity(...(a as [])),
}));
vi.mock("@/checkins/audio", () => ({ deleteActivityRecordings: vi.fn(async () => undefined) }));
vi.mock("@/checkins/purge", () => ({ purgeActivityStorage: vi.fn(async () => undefined) }));
vi.mock("./useSignedActivityFiles", () => ({
  useSignedActivityFiles: () => ({ urls: new Map(), refresh: vi.fn() }),
}));
vi.mock("./FacultyApp", () => ({ linkToActivity: () => "https://example.test/a" }));
vi.mock("./ActivityTeamPanel", () => ({ ActivityTeamPanel: () => null }));
vi.mock("./facultyData", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listReopens: vi.fn(async () => []),
  listUploads: vi.fn(async () => new Map()),
  ensureCheckIn: (...a: unknown[]) => ensureCheckIn(...(a as [])),
  seedRubricTemplate: (...a: unknown[]) => seedRubricTemplate(...(a as [])),
  setActivityPoints: vi.fn(async () => undefined),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ActivityDetail } = await import("./ActivityDetail");

const base = {
  id: "a1", course_id: "c1", week: 1, title: "Problem set 1", stage: 1, position: 0,
  completion: false, question_count: 0, points_total: 10, files: [], due_at: null,
  individual_due_at: null, team_due_at: null,
};
const assignment = { ...base, type: "assignment", scope: "indiv" } as unknown as Activity;
const combo = { ...base, type: "combo", scope: null } as unknown as Activity;

function data(rules: ClassRules | undefined, activity: Activity): FacultyData {
  return {
    activities: [activity],
    weeks: [],
    roster: [],
    teams: [],
    questions: [],
    checkIns: [{ id: "ci", activity_id: "a1", kind: "individual", max_points: 10 }],
    results: [],
    stats: new Map(),
    rules,
    can: { isOwner: true, grade: true, author: true, rubric: true, release: true, runCheckIns: true },
  } as unknown as FacultyData;
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function openEditor(rules: ClassRules | undefined, activity: Activity) {
  await act(async () => {
    root.render(
      <ActivityDetail
        data={data(rules, activity)}
        activity={activity}
        onBack={vi.fn()}
        onRubric={vi.fn()}
        onGrade={vi.fn()}
        onCheckIn={vi.fn()}
        onDuplicate={vi.fn()}
        onChanged={vi.fn(async () => undefined)}
        onError={vi.fn()}
      />,
    );
  });
  await act(async () => host.querySelector<HTMLButtonElement>(".fv-titlebtn")!.click());
}

const kinds = () => [...host.querySelectorAll<HTMLOptionElement>("#fv-ed-type option")].map((o) => o.textContent);
const scopeSelect = () => host.querySelector<HTMLSelectElement>("#fv-ed-scope");
async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    set.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const save = () =>
  act(async () =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Save changes")!.click(),
  );

describe("the kind picker without AP 50's kinds", () => {
  const NONE: ClassRules = new Set();

  it("offers Assignment, and asks who hands it in", async () => {
    await openEditor(NONE, assignment);
    expect(kinds()).toEqual(["Assignment"]);
    expect(scopeSelect()?.value).toBe("indiv");
  });

  it("saves a change to teams, and makes the team's check-in", async () => {
    await openEditor(NONE, assignment);
    await choose(scopeSelect()!, "team");
    expect(host.textContent).toContain("This becomes team.");
    await save();

    expect(updateActivity).toHaveBeenCalledWith("a1", expect.objectContaining({ scope: "team" }));
    expect(ensureCheckIn).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" }), "team", expect.anything());
    expect(ensureCheckIn).not.toHaveBeenCalledWith(expect.anything(), "individual", expect.anything());
  });

  it("writes no scope and makes no check-in when nothing about it changed", async () => {
    await openEditor(NONE, assignment);
    await save();
    expect(updateActivity).toHaveBeenCalledWith("a1", expect.not.objectContaining({ scope: expect.anything() }));
    expect(ensureCheckIn).not.toHaveBeenCalled();
  });

  it("keeps an AP 50 kind an activity already has, and asks nothing about scope", async () => {
    await openEditor(NONE, combo);
    expect(kinds()).toEqual(["Combo · Individual", "Assignment"]);
    expect(scopeSelect()).toBeNull();
  });
});

describe("the kind picker with AP 50's kinds", () => {
  it("offers the four AP 50 kinds, each with its scope", async () => {
    await openEditor(ALL_RULES, combo);
    expect(kinds()).toEqual([
      "Challenge · Individual + team",
      "Combo · Individual",
      "Skills · Individual",
      "Amplify · Individual + team",
    ]);
    expect(scopeSelect()).toBeNull();
  });

  it("is the same before rules were read", async () => {
    await openEditor(undefined, combo);
    expect(kinds()).toHaveLength(4);
  });

  it("turning an Assignment into a Challenge clears its scope and adds the team half", async () => {
    await openEditor(ALL_RULES, assignment);
    await choose(host.querySelector<HTMLSelectElement>("#fv-ed-type")!, "challenge");
    await save();
    expect(updateActivity).toHaveBeenCalledWith("a1", expect.objectContaining({ type: "challenge", scope: null }));
    expect(ensureCheckIn).toHaveBeenCalledWith(expect.anything(), "team", expect.anything());
  });
});
