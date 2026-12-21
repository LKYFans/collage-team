// Team history: every arrangement of teams in its own labelled box, each
// opened alone, and the class switched to one only after being asked.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Student, TeamSet, TeamWithMembers } from "@/checkins/types";

const setCurrentTeamSet = vi.fn(async () => undefined);
const robot: TeamSet = { id: "robot", course_id: "c", activity_id: null, project_id: "p1", name: "Robot fair teams", team_size: 2, locked: false, created_at: "2026-02-20T00:00:00Z" };
let sets: TeamSet[] = [];
const classSets: TeamSet[] = [
  { id: "old", course_id: "c", activity_id: null, name: "Weeks 1 to 4", team_size: 2, locked: false, created_at: "2026-01-10T00:00:00Z" },
  { id: "now", course_id: "c", activity_id: null, name: null, team_size: 2, locked: false, created_at: "2026-02-10T00:00:00Z" },
  { id: "empty", course_id: "c", activity_id: null, name: "Never used", team_size: 2, locked: false, created_at: "2026-03-01T00:00:00Z" },
];
const st = (id: string, name: string): Student =>
  ({ id, course_id: "c", name, email: null, user_id: null, position: 0, created_at: "" }) as Student;
const roster = [st("a", "Ada"), st("b", "Ben"), st("c", "Cy"), st("d", "Di")];
const team = (id: string, setId: string, name: string, members: Student[]): TeamWithMembers => ({
  id, team_set_id: setId, name, position: 0, created_at: "", members,
});
const teamsOf: Record<string, TeamWithMembers[]> = {
  old: [team("o1", "old", "Team 1", [roster[0], roster[2]]), team("o2", "old", "Team 2", [roster[1], roster[3]])],
  now: [team("n1", "now", "Team 1", [roster[0], roster[1]]), team("n2", "now", "Team 2", [roster[2], roster[3]])],
  empty: [],
  robot: [team("r1", "robot", "Pair 1", [roster[0], roster[3]]), team("r2", "robot", "Pair 2", [roster[1], roster[2]])],
};

vi.mock("@/checkins/data", () => ({
  listTeamSets: vi.fn(async () => sets),
  listTeams: vi.fn(async (id: string) => teamsOf[id]),
  setCurrentTeamSet: (...a: unknown[]) => setCurrentTeamSet(...(a as [])),
  currentSetOf: (c: { current_team_set_id: string | null }, ss: TeamSet[]) =>
    ss.find((s) => s.id === c.current_team_set_id) ?? null,
  isClassSet: (s: TeamSet) => s.activity_id == null && s.project_id == null,
}));

import { TeamHistory } from "./TeamHistory";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  sets = classSets;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const button = (name: string) => {
  const b = [...host.querySelectorAll("button")].find(
    (x) => (x.getAttribute("aria-label") ?? x.textContent?.trim()) === name,
  );
  if (!b) throw new Error(`no button ${name}`);
  return b;
};
const hasButton = (name: string) =>
  [...host.querySelectorAll("button")].some((x) => (x.getAttribute("aria-label") ?? x.textContent?.trim()) === name);
const boxes = () => [...host.querySelectorAll("li.fv-version")];

async function show(over: Partial<Parameters<typeof TeamHistory>[0]> = {}) {
  const props = {
    courseId: "c",
    currentSetId: "now",
    roster,
    activities: [],
    section: "all",
    knownSections: new Set<string>(),
    sectionNames: new Map<string, string>(),
    canEdit: true,
    onBack: vi.fn(),
    onEdit: vi.fn(),
    onChanged: vi.fn(),
    ...over,
  };
  await act(async () => root.render(<TeamHistory {...props} />));
  await flush();
  return props;
}

describe("TeamHistory", () => {
  it("lists each arrangement in its own labelled box, the one in use first, with all its teams inside", async () => {
    await show();
    const [first, second] = boxes();
    expect(boxes()).toHaveLength(2); // the set with no teams is not an arrangement
    expect(first.textContent).toContain("Class teams");
    expect(first.textContent).toContain("In use now");
    expect(second.querySelector(".fv-version-label")?.textContent).toContain("Weeks 1 to 4");
    expect(second.textContent).toContain("2 teams · 4 students");
    expect(second.textContent).toContain("Cy");
    expect(second.querySelectorAll(".fv-tcard")).toHaveLength(2);
  });

  it("opens one arrangement alone, and switches the class to it only after asking", async () => {
    const props = await show();
    await act(async () => button("Open Weeks 1 to 4").click());
    expect(boxes()).toHaveLength(0);
    expect(host.querySelector("h2")?.textContent).toContain("Weeks 1 to 4");
    await act(async () => button("Use these teams now").click());
    expect(setCurrentTeamSet).not.toHaveBeenCalled();
    await act(async () => button("Switch the class").click());
    await flush();
    expect(setCurrentTeamSet).toHaveBeenCalledWith("c", "old");
    expect(props.onChanged).toHaveBeenCalled();
    expect(host.querySelector("h2")?.textContent).toContain("In use now");
    // Back goes to the list first, not out of history.
    await act(async () => button("Back to team history").click());
    expect(props.onBack).not.toHaveBeenCalled();
    expect(boxes()).toHaveLength(2);
    expect(boxes()[0].textContent).toContain("Weeks 1 to 4");
  });

  it("marks teams made for one project, and never offers them to the class", async () => {
    sets = [...classSets, robot];
    await show();
    const box = boxes().find((b) => b.textContent?.includes("Robot fair teams"));
    expect(box?.textContent).toContain("One project");
    expect(box?.textContent).not.toContain("In use now");
    await act(async () => button("Open Robot fair teams").click());
    expect(host.querySelector("h2")?.textContent).toContain("Robot fair teams");
    expect(hasButton("Use these teams now")).toBe(false);
  });

  it("gives someone who cannot edit nothing to change", async () => {
    await show({ canEdit: false });
    await act(async () => button("Open Weeks 1 to 4").click());
    expect(hasButton("Use these teams now")).toBe(false);
    expect(hasButton("Edit these teams")).toBe(false);
  });
});
