// The Progress screen: every student with what they've handed in, what's
// late and their grade so far, and a page per student listing each item.
// Drafts, notes and questions show only when their buckets are on.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_ACTIVE } from "@/buckets/active";
import type { BucketId } from "@/buckets/types";
import type { Activity } from "@/checkins/types";
import type { FacultyData } from "./FacultyApp";

const work = vi.hoisted(() => ({ loadWorkCounts: vi.fn() }));
vi.mock("@/work/data", () => work);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { ProgressScreen } = await import("./ProgressScreen");

// Long past and far off, so today's date doesn't matter.
const PAST = "2020-01-01T00:00:00Z";
const LATER = "2099-01-01T00:00:00Z";
const act_ = (id: string, over: Partial<Activity>): Activity =>
  ({
    id,
    course_id: "c1",
    type: "assignment",
    scope: null,
    title: id,
    position: 0,
    opens_at: null,
    due_at: PAST,
    ...over,
  }) as unknown as Activity;

const roster = [
  { id: "s1", name: "Ada", avatar_tint: null },
  { id: "s2", name: "Ben", avatar_tint: null },
];

function data(buckets: Iterable<BucketId> = ALL_ACTIVE, over: Partial<FacultyData> = {}): FacultyData {
  return {
    course: { id: "c1", live_week: null },
    weeks: [],
    stats: new Map(),
    activities: [
      act_("Essay", { week: 1 }),
      act_("Lab", { week: 2 }),
      act_("Poster", { week: 2, position: 1, scope: "team" }),
      act_("Final", { week: 3, due_at: LATER }),
    ],
    roster,
    teams: [{ id: "t1", name: "Owls", members: roster }],
    checkIns: [
      { id: "c-e", activity_id: "Essay", kind: "individual", max_points: 10 },
      { id: "c-l", activity_id: "Lab", kind: "individual", max_points: 20 },
      { id: "c-p", activity_id: "Poster", kind: "team", max_points: 5 },
      { id: "c-f", activity_id: "Final", kind: "individual", max_points: 10 },
    ],
    results: [
      { id: "r1", check_in_id: "c-e", student_id: "s1", team_id: null, status: "scored", score: 8, is_ci: false },
      { id: "r2", check_in_id: "c-l", student_id: "s1", team_id: null, status: "submitted", score: null, is_ci: false },
      { id: "r3", check_in_id: "c-p", student_id: null, team_id: "t1", status: "scored", score: 4, is_ci: false },
    ],
    buckets: new Set(buckets),
    rules: new Set(),
    ...over,
  } as unknown as FacultyData;
}

let host: HTMLDivElement;
let root: Root;
const onOpenActivity = vi.fn();

const buttons = (text: string) =>
  Array.from(host.querySelectorAll("button")).filter((b) => b.textContent?.trim() === text);
const click = (el: Element | undefined) =>
  act(async () => {
    (el as HTMLElement).click();
  });
const heads = () => Array.from(host.querySelectorAll("th")).map((th) => th.textContent);
/** Each row's cells as read, without the avatars' initials. */
const bodyRows = () =>
  Array.from(host.querySelectorAll("tbody tr")).map((tr) =>
    Array.from(tr.querySelectorAll("td")).map((td) => {
      const copy = td.cloneNode(true) as HTMLElement;
      copy.querySelectorAll(".fv-avatar").forEach((a) => a.remove());
      return copy.textContent?.trim();
    }),
  );
/** The button that opens a student's page, or an activity, by its name. */
const open = (name: string) =>
  Array.from(host.querySelectorAll(".fv-pg-who")).find(
    (b) => b.querySelector(".fv-pg-name")?.textContent === name,
  );

async function show(d: FacultyData) {
  await act(async () => {
    root.render(<ProgressScreen data={d} onOpenActivity={onOpenActivity} />);
  });
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  work.loadWorkCounts.mockReset();
  work.loadWorkCounts.mockResolvedValue([
    { activity_id: "Essay", student_id: "s1", drafts: 4, notes: 2, questions: 3 },
    { activity_id: "Lab", student_id: "s1", drafts: 1, notes: 0, questions: 0 },
  ]);
  onOpenActivity.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the class list", () => {
  it("shows each student's hand-ins, late, grade and work", async () => {
    await show(data());
    expect(work.loadWorkCounts).toHaveBeenCalledWith("c1");
    expect(heads()).toEqual(["Student", "Handed in", "Late", "Grade so far", "Drafts", "Notes", "Questions to the tutor"]);
    expect(bodyRows()).toEqual([
      ["Ada", "3 of 3", "0", "80%", "5", "2", "3"],
      ["BenFalling behind", "1 of 3", "2", "—", "0", "0", "0"],
    ]);
    expect(host.textContent).toContain("Falling behind means 2 or more late.");
  });

  it("without On-platform work or AI for students: no work columns, and nothing to read", async () => {
    const without = [...ALL_ACTIVE].filter((b) => b !== "on_platform_work" && b !== "ai_for_students");
    await show(data(without));
    expect(work.loadWorkCounts).not.toHaveBeenCalled();
    expect(heads()).toEqual(["Student", "Handed in", "Late", "Grade so far"]);
  });

  it("with On-platform work but no tutor: drafts and notes, no questions", async () => {
    await show(data([...ALL_ACTIVE].filter((b) => b !== "ai_for_students")));
    expect(heads()).toEqual(["Student", "Handed in", "Late", "Grade so far", "Drafts", "Notes"]);
  });

  it("when the counts can't be read, says so and shows the rest", async () => {
    work.loadWorkCounts.mockRejectedValue(new Error("no function"));
    await show(data());
    expect(host.querySelector('[role="status"]')?.textContent).toContain("couldn’t be read just now");
    expect(bodyRows()[0]).toEqual(["Ada", "3 of 3", "0", "80%", "0", "0", "0"]);
  });

  it("filters to who's falling behind, and back", async () => {
    await show(data());
    await click(buttons("Only falling behind (1)")[0]);
    expect(bodyRows().map((r) => r[0])).toEqual(["BenFalling behind"]);
    expect(buttons("Only falling behind (1)")[0].getAttribute("aria-pressed")).toBe("true");
    await click(buttons("Only falling behind (1)")[0]);
    expect(bodyRows()).toHaveLength(2);
  });

  it("sorts by most late and lowest grade", async () => {
    await show(data());
    await click(buttons("Most late")[0]);
    expect(bodyRows().map((r) => r[0])).toEqual(["BenFalling behind", "Ada"]);
    expect(buttons("Most late")[0].getAttribute("aria-pressed")).toBe("true");
    await click(buttons("Lowest grade")[0]);
    // Ben has no grade yet, so comes last.
    expect(bodyRows().map((r) => r[0])).toEqual(["Ada", "BenFalling behind"]);
  });

  it("says when nobody is falling behind", async () => {
    await show(data(ALL_ACTIVE, { roster: [roster[0]] } as Partial<FacultyData>));
    expect(buttons("Nobody falling behind")[0].disabled).toBe(true);
  });

  it("with no students, says where they come from", async () => {
    await show(data(ALL_ACTIVE, { roster: [] } as Partial<FacultyData>));
    expect(host.textContent).toContain("No students yet.");
    expect(host.querySelector("table")).toBeNull();
  });
});

describe("a student's page", () => {
  it("lists every item they can see, where it stands and how they worked", async () => {
    await show(data());
    await click(open("Ada"));
    expect(host.querySelector("h1")?.textContent).toBe("Ada");
    expect(host.textContent).toContain("3 of 3 handed in · 0 late · 80% so far · 1 still to come");
    expect(host.textContent).toContain("5 drafts · 2 notes · 3 questions to the tutor");
    expect(heads()).toEqual(["Week", "Activity", "Where it stands", "Drafts", "Notes", "Questions"]);
    expect(bodyRows()).toEqual([
      ["Week 3", "Final", "Not started", "—", "—", "—"],
      ["Week 2", "Lab", "Turned in · not graded", "1", "—", "—"],
      ["Week 2", "PosterTeam work · Owls", "Graded · 4 / 5", "—", "—", "—"],
      ["Week 1", "Essay", "Graded · 8 / 10", "4", "2", "3"],
    ]);
  });

  it("marks what's late, and the badge when falling behind", async () => {
    await show(data());
    await click(open("Ben"));
    expect(host.textContent).toContain("1 of 3 handed in · 2 late · no grade yet · 1 still to come");
    const late = Array.from(host.querySelectorAll("td.fv-pg-late")).map((td) => td.textContent);
    expect(late).toEqual(["Late", "Late"]);
    expect(host.querySelector(".fv-topbar .fv-pg-behind")).not.toBeNull();
  });

  it("opens an activity from its row", async () => {
    await show(data());
    await click(open("Ada"));
    await click(open("Essay"));
    expect(onOpenActivity).toHaveBeenCalledWith("Essay");
  });

  it("goes back to every student", async () => {
    await show(data());
    await click(open("Ada"));
    await click(host.querySelector('[aria-label="Back to every student"]')!);
    expect(host.querySelector("h1")?.textContent).toBe("Student progress");
  });

  it("without the work buckets, just where things stand", async () => {
    const without = [...ALL_ACTIVE].filter((b) => b !== "on_platform_work" && b !== "ai_for_students");
    await show(data(without));
    await click(open("Ada"));
    expect(heads()).toEqual(["Week", "Activity", "Where it stands"]);
    expect(host.textContent).not.toContain("drafts");
  });

  it("goes back to the list when another class opens", async () => {
    await show(data());
    await click(open("Ada"));
    await show(data(ALL_ACTIVE, { course: { id: "c2", live_week: null } } as Partial<FacultyData>));
    expect(host.querySelector("h1")?.textContent).toBe("Student progress");
    expect(work.loadWorkCounts).toHaveBeenLastCalledWith("c2");
  });
});
