// A class's buckets in the whole faculty app (0067): the sidebar shows only
// what the class has, a link to a screen it doesn't have lands on Activities
// with a note, an activity whose bucket is off opens read-only, and the
// instructor's AI helper goes with its bucket.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeFrom, type ActiveBuckets } from "@/buckets/active";
import { BUCKETS } from "@/buckets/registry";

const without = (...off: string[]) =>
  activeFrom(BUCKETS.map((b) => ({ bucket_id: b.id, enabled: !off.includes(b.id) })));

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

const state: { buckets: ActiveBuckets } = { buckets: without() };

vi.mock("@/lib/supabaseClient", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  isSupabaseConfigured: true,
}));
vi.mock("@/buckets/data", () => ({ loadActiveBuckets: vi.fn(async () => state.buckets) }));
vi.mock("@/checkins/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  loadOwnedClasses: vi.fn(async () => [course]),
  listCourses: vi.fn(async () => [course]),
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
vi.mock("@/faculty/ProgressScreen", () => ({ ProgressScreen: () => <div>PROGRESS</div> }));
vi.mock("@/faculty/assistant/AssistantPanel", () => ({ AssistantPanel: () => <div>ASSISTANT</div>, SHEET_QUERY: "(max-width: 1px)" }));
vi.mock("@/faculty/assistant/AssistantLauncher", () => ({ AssistantLauncher: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { FacultyApp } = await import("./FacultyApp");

let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  });
const labels = () => [...host.querySelectorAll(".fv-navbtn .fv-navlbl")].map((b) => b.textContent);

async function open(path: string, buckets: ActiveBuckets) {
  state.buckets = buckets;
  window.history.replaceState(null, "", path);
  await act(async () => root.render(<FacultyApp uid="owner" mode="owner" />));
  await settle();
}

beforeEach(() => {
  window.sessionStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the faculty app in a class with every bucket", () => {
  it("shows every tab", async () => {
    await open("/ck", without());
    expect(labels()).toEqual(["Activities", "Projects", "Check-in", "Review", "Progress", "Teams", "TFs"]);
    expect(host.textContent).toContain("ASSISTANT");
  });

  it("opens a live questions activity on its own page", async () => {
    await open("/ck?s=detail&a=l1", without());
    expect(host.textContent).toContain("LIVE BUILDER");
  });
});

describe("the faculty app in a class without some buckets", () => {
  it("leaves out the tabs of buckets that are off", async () => {
    await open("/ck", without("projects", "live_discussion", "student_progress"));
    expect(labels()).toEqual(["Activities", "Review", "Teams", "TFs"]);
  });

  it("calls the Teams tab Students without Teams, and drops what needs Teams", async () => {
    await open("/ck", without("teams"));
    expect(labels()).toEqual(["Activities", "Review", "Progress", "Students", "TFs"]);
  });

  it("sends a link to a screen the class doesn't have to Activities, and says why", async () => {
    await open("/ck?s=projects", without("projects"));
    expect(host.textContent).toContain("ACTIVITIES");
    expect(host.textContent).not.toContain("PROJECTS");
    expect(host.textContent).toContain("Project grading isn't part of this class, so that link has nothing to open.");
  });

  it("opens Student progress when it's on", async () => {
    await open("/ck?s=progress", without());
    expect(host.textContent).toContain("PROGRESS");
  });

  it("sends a link to Student progress to Activities when it's off", async () => {
    await open("/ck?s=progress", without("student_progress"));
    expect(host.textContent).not.toContain("PROGRESS");
    expect(host.textContent).toContain("Student progress isn't part of this class, so that link has nothing to open.");
  });

  it("opens an activity whose bucket is off read-only, with its work kept", async () => {
    await open("/ck?s=detail&a=l1", without("live_questions"));
    expect(host.textContent).not.toContain("LIVE BUILDER");
    expect(host.textContent).toContain("Live questions is off for this class");
    expect(host.textContent).toContain("Nothing has been deleted.");
  });

  it("has no AI helper without its bucket", async () => {
    await open("/ck", without("instructor_ai"));
    expect(host.textContent).not.toContain("ASSISTANT");
  });
});
