// An instructor with no class yet (0069). Classes are set up by a platform
// admin now, so the faculty app makes nothing: it says the class is being set
// up, for which email, and looks again when asked. Before, it made two
// Applied Physics 50 courses for every new account.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const course = {
  id: "c1",
  owner_id: "owner",
  name: "Physics 12",
  code: "PH12",
  term: "Fall",
  live_week: null,
  tf_can_grade: true,
  tf_can_checkin: true,
  created_at: "",
};
const live = {
  id: "l1",
  course_id: "c1",
  week: 1,
  title: "Forces quiz",
  type: "live",
  points_total: 10,
  opens_at: null,
  created_at: "",
};

const state: { owned: unknown[] } = { owned: [] };

vi.mock("@/lib/supabaseClient", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  isSupabaseConfigured: true,
}));
vi.mock("@/checkins/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  loadOwnedClasses: vi.fn(async () => state.owned),
  listCourses: vi.fn(async () => state.owned),
  listStudents: vi.fn(async () => []),
  listActivities: vi.fn(async () => [live]),
  listTeamSets: vi.fn(async () => []),
  listCheckIns: vi.fn(async () => []),
  listResults: vi.fn(async () => []),
  listTeams: vi.fn(async () => []),
}));
vi.mock("@/checkins/rosters", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  listRosters: vi.fn(async () => []),
  listTeamsByIds: vi.fn(async () => []),
}));
vi.mock("@/faculty/facultyData", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  myTFCourses: vi.fn(async () => []),
  listWeeks: vi.fn(async () => []),
  listTFs: vi.fn(async () => []),
  canWriteRubric: vi.fn(async () => true),
  getInstructorName: vi.fn(async () => "Kelly"),
  listQuestionsFor: vi.fn(async () => []),
}));
vi.mock("@/faculty/ActivitiesScreen", () => ({ ActivitiesScreen: () => <div>ACTIVITIES</div> }));
vi.mock("@/faculty/TeamsScreen", () => ({ TeamsScreen: () => <div>TEAMS</div> }));
vi.mock("@/faculty/live/LiveDetail", () => ({ LiveDetail: () => <div>LIVE BUILDER</div> }));
vi.mock("@/faculty/projects/ProjectsScreen", () => ({ ProjectsScreen: () => <div>PROJECTS</div> }));
vi.mock("@/faculty/assistant/AssistantPanel", () => ({ AssistantPanel: () => <div>ASSISTANT</div>, SHEET_QUERY: "(max-width: 1px)" }));
vi.mock("@/faculty/assistant/AssistantLauncher", () => ({ AssistantLauncher: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { FacultyApp } = await import("./FacultyApp");
const data = await import("@/checkins/data");

let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  });
const button = (text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null;

beforeEach(() => {
  state.owned = [];
  vi.mocked(data.loadOwnedClasses).mockClear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/ck");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("an instructor with no class yet", () => {
  it("is told the class is being set up, for their email, and nothing is made", async () => {
    await act(async () =>
      root.render(<FacultyApp uid="owner" mode="owner" account="mark@college.edu" onSignOut={async () => undefined} />),
    );
    await settle();
    const page = host.querySelector("#fv-waiting")?.textContent ?? "";
    expect(page).toContain("Your class is being set up");
    expect(page).toContain("mark@college.edu");
    expect(button("Sign out")).not.toBeNull();
    // No student view to offer: they're on no roster.
    expect(button("Open my student view")).toBeNull();
  });

  it("looks again when asked, and opens the class once it's there", async () => {
    await act(async () => root.render(<FacultyApp uid="owner" mode="owner" account="mark@college.edu" />));
    await settle();
    expect(vi.mocked(data.loadOwnedClasses)).toHaveBeenCalledTimes(1);
    state.owned = [course];
    await act(async () => button("Check again")!.click());
    await settle();
    expect(vi.mocked(data.loadOwnedClasses)).toHaveBeenCalledTimes(2);
    expect(host.querySelector("#fv-waiting")).toBeNull();
    expect(host.textContent).toContain("ACTIVITIES");
  });

  it("offers the student view to an account that is a student somewhere", async () => {
    const toStudent = vi.fn();
    await act(async () =>
      root.render(<FacultyApp uid="owner" mode="owner" account="mark@college.edu" onStudentView={toStudent} />),
    );
    await settle();
    await act(async () => button("Open my student view")!.click());
    expect(toStudent).toHaveBeenCalled();
  });
});

describe("an instructor with a class", () => {
  it("opens it, with a link to the student view only when they are a student too", async () => {
    state.owned = [course];
    const toStudent = vi.fn();
    await act(async () => root.render(<FacultyApp uid="owner" mode="owner" onStudentView={toStudent} />));
    await settle();
    expect(host.querySelector("#fv-waiting")).toBeNull();
    await act(async () => (host.querySelector(".fv-otherapp") as HTMLButtonElement).click());
    expect(toStudent).toHaveBeenCalled();

    await act(async () => root.render(<FacultyApp uid="owner" mode="owner" />));
    await settle();
    expect(host.querySelector(".fv-otherapp")).toBeNull();
  });
});
