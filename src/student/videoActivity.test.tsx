// Opening a video activity from a student's Assignments (0066): the page the
// Projects tab already had for a video — the team's video to hand in — with
// the activity's due date and instructions, the team's results once the
// instructor releases them, and a way back to the list. The data layer is
// mocked; what's pinned is what the student is shown.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import type { Activity } from "@/checkins/types";
import type { Project, ProjectCategory, ProjectResults, ProjectSnapshot } from "@/projects/types";

const enrolment = {
  student: { id: "s1", user_id: "u1", name: "Ada Lovelace", course_id: "c1", avatar_tint: null },
  course: { id: "c1", name: "AP 50", code: "AP50", term: "Fall" },
  team: { id: "t1", name: "Team 1" },
  teammates: [
    { id: "s1", user_id: "u1", name: "Ada Lovelace" },
    { id: "s2", user_id: "u2", name: "Bo Chen" },
  ],
} as unknown as Enrolment;

const activity = {
  id: "v1",
  course_id: "c1",
  week: 5,
  title: "Bridge demo",
  type: "video",
  stage: 1,
  position: 0,
  opens_at: null,
  due_at: "2099-05-01T12:00:00Z",
  individual_due_at: null,
  team_due_at: null,
  dates_label: null,
  source_text: "Two minutes, every member on camera.\nShow the load test.",
  files: [],
} as unknown as Activity;

const assignment: Assignment = {
  activity,
  indivCheckIn: null,
  teamCheckIn: null,
  myResult: null,
  teamResult: null,
  teamId: "t1",
  status: "Not started",
  grade: "—",
  teamGrade: "—",
  submitted: null,
  reopened: false,
  video: { handedIn: false, released: false, individual: false },
};

vi.mock("@/checkins/studentData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/checkins/studentData")>();
  return {
    ...real,
    getEnrolment: vi.fn(async () => enrolment),
    listMyCourses: vi.fn(async () => [enrolment.course]),
    listAssignments: vi.fn(async () => [assignment]),
  };
});

const project = (released_at: string | null): Project => ({
  id: "p1",
  course_id: "c1",
  title: "Bridge demo",
  graders_per_team: 1,
  team_set_id: null,
  position: 0,
  released_at,
  takes_video: true,
  activity_id: "v1",
  individual: false,
  created_at: "",
  updated_at: "",
});
const category = (id: string, name: string, position: number): ProjectCategory => ({
  id,
  project_id: "p1",
  position,
  name,
  levels: ["", "", "", "", ""],
  kind: "scale",
  unit: "",
  created_at: "",
});

let snapshot: ProjectSnapshot | null;
let results: ProjectResults;
const loadVideoProject = vi.fn(async (_activityId: string) => structuredClone(snapshot));
const myProjectResults = vi.fn(async (_projectId: string) => structuredClone(results));
vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return { ...real, loadVideoProject, myProjectResults };
});

vi.mock("@/projects/videoData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/videoData")>();
  return {
    ...real,
    myProjectTeam: vi.fn(async () => "t1"),
    loadTeamVideo: vi.fn(async () => null),
    mayReplaceVideo: vi.fn(async () => true),
    videoUrl: vi.fn(async () => null),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { StudentApp } = await import("./StudentApp");
const { resetDraftsForTests } = await import("@/projects/drafts");

let host: HTMLDivElement;
let root: Root;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function mount() {
  await act(async () => {
    root.render(<StudentApp account="ada@example.edu" onSignOut={async () => undefined} />);
  });
  await settle();
}
const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
const button = (text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined;
const h1 = () => host.querySelector("h1")?.textContent;

beforeEach(() => {
  snapshot = { project: project(null), categories: [], gradings: [], scores: [] };
  results = { released: false };
  resetDraftsForTests();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ on: true })),
  );
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/ck");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("a video activity, opened from Assignments", () => {
  it("shows the team's hand-in with its due date and instructions, and Back returns to the list", async () => {
    await mount();
    await click(host.querySelector(".sv-row") as Element);

    expect(loadVideoProject).toHaveBeenCalledWith("v1");
    expect(h1()).toBe("Bridge demo");
    expect(host.querySelector(".sv-pj .sv-sub")?.textContent).toMatch(/^Due \w{3} May 1, \d/);
    expect(host.textContent).toContain("Two minutes, every member on camera.\nShow the load test.");
    expect(button("Upload your team's video")).toBeTruthy();
    expect(host.querySelector('input[type="file"]')).toBeTruthy();
    // Nothing graded before release, and nothing asked for.
    expect(host.textContent).toContain("hasn’t released the results yet");
    expect(host.textContent).not.toContain("Team score");
    expect(myProjectResults).not.toHaveBeenCalled();

    await click(button("All assignments")!);
    expect(h1()).toBe("Assignments");
    expect(host.querySelector(".sv-row")?.textContent).toContain("Hand in your team's video");
  });

  it("shows the team's score and the grader's reasons once released", async () => {
    snapshot = {
      project: project("2026-12-01T10:00:00Z"),
      categories: [category("c1", "Clarity", 0), category("c2", "Evidence", 1), category("c3", "Teamwork", 2)],
      gradings: [],
      scores: [],
    };
    results = {
      released: true,
      released_at: "2026-12-01T10:00:00Z",
      team: { id: "t1", name: "Team 1" },
      graders: 1,
      scores: [
        { grader: 1, category_id: "c1", score: 5, value: null, reason: "Easy to follow" },
        { grader: 1, category_id: "c2", score: 4, value: null, reason: "Showed the load test" },
        { grader: 1, category_id: "c3", score: 4, value: null, reason: "Everyone spoke" },
      ],
    };
    await mount();
    await click(host.querySelector(".sv-row") as Element);

    expect(myProjectResults).toHaveBeenCalledWith("p1");
    expect(host.querySelector(".sv-pjtotal")?.textContent).toContain("13 / 15");
    expect(host.querySelector(".sv-pjtotal")?.textContent).toContain("From 1 grader");
    expect(host.textContent).toContain("Showed the load test");
    // Results out: nothing more to hand in.
    expect(button("Upload your team's video")).toBeUndefined();
  });

  it("says so when it was hidden again since the list loaded", async () => {
    snapshot = null;
    await mount();
    await click(host.querySelector(".sv-row") as Element);
    expect(host.textContent).toContain("This assignment isn’t open right now");
    expect(button("Upload your team's video")).toBeUndefined();
  });

  it("opens to the video page from a link to its submit screen, not to a PDF hand-in", async () => {
    window.history.replaceState(null, "", "/ck?s=submit&a=v1");
    await mount();
    expect(h1()).toBe("Bridge demo");
    expect(button("Upload your team's video")).toBeTruthy();
  });
});
