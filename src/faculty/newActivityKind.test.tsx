// "+ Activity → Activity" makes a Combo in an AP 50 class and an Assignment
// each student hands in everywhere else (class rule ap50.activity_kinds, 0068).

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FacultyData } from "./FacultyApp";
import { ALL_RULES, type ClassRules } from "@/classRules/active";

const createActivity = vi.fn(async () => ({
  id: "new", course_id: "c1", week: 1, title: "Untitled activity", type: "challenge", scope: null,
}));
const updateActivity = vi.fn(async () => undefined);
const ensureCheckIn = vi.fn(async () => undefined);

vi.mock("@/checkins/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  createActivity: (...a: unknown[]) => createActivity(...(a as [])),
  updateActivity: (...a: unknown[]) => updateActivity(...(a as [])),
}));
vi.mock("./facultyData", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  ensureCheckIn: (...a: unknown[]) => ensureCheckIn(...(a as [])),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { ActivitiesScreen } = await import("./ActivitiesScreen");

function data(rules: ClassRules | undefined): FacultyData {
  return {
    course: { id: "c1", name: "Physics 12", live_week: null },
    activities: [],
    weeks: [{ id: "w1", course_id: "c1", week: 1, title: null, dates_label: null, created_at: "" }],
    roster: [],
    teams: [],
    questions: [],
    checkIns: [],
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

async function addActivity(rules: ClassRules | undefined) {
  const onOpen = vi.fn();
  await act(async () => {
    root.render(
      <ActivitiesScreen
        data={data(rules)}
        view="rows"
        onView={vi.fn()}
        onOpen={onOpen}
        onChanged={vi.fn(async () => undefined)}
        onError={(e) => {
          throw e;
        }}
      />,
    );
  });
  const menu = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-haspopup") === "menu")!;
  await act(async () => menu.click());
  const item = [...host.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes("Work they hand in"))!;
  await act(async () => (item as HTMLElement).click());
  await act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
  return onOpen;
}

describe("a new activity", () => {
  it("is a Combo, for each student, in a class with AP 50's kinds", async () => {
    const onOpen = await addActivity(ALL_RULES);
    expect(updateActivity).toHaveBeenCalledWith("new", expect.objectContaining({ type: "combo" }));
    expect(updateActivity).toHaveBeenCalledWith("new", expect.not.objectContaining({ scope: expect.anything() }));
    expect(ensureCheckIn).toHaveBeenCalledTimes(1);
    expect(ensureCheckIn).toHaveBeenCalledWith(expect.anything(), "individual", expect.anything());
    expect(onOpen).toHaveBeenCalledWith("new", { fresh: true });
  });

  it("is an Assignment each student hands in, in a class without them", async () => {
    const onOpen = await addActivity(new Set());
    expect(updateActivity).toHaveBeenCalledWith(
      "new",
      expect.objectContaining({ type: "assignment", scope: "indiv" }),
    );
    expect(ensureCheckIn).toHaveBeenCalledTimes(1);
    expect(ensureCheckIn).toHaveBeenCalledWith(expect.anything(), "individual", expect.anything());
    expect(onOpen).toHaveBeenCalledWith("new", { fresh: true });
  });
});
