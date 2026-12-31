// A student's Projects tab (0063): their course's projects, and only once the
// instructor releases one, its rubric, their team's scores and every grader's
// reason, numbered rather than named. The data layer is mocked; what's pinned
// is what a student is and isn't shown.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Enrolment } from "@/checkins/studentData";
import type { ProjectCategory, ProjectResults, StudentProject } from "@/projects/types";

let projects: StudentProject[] = [];
let results: Record<string, ProjectResults> = {};

const listStudentProjects = vi.fn(async (_courseId: string) => structuredClone(projects));
const myProjectResults = vi.fn(async (id: string): Promise<ProjectResults> => {
  const r = results[id];
  if (!r) throw new Error("That project isn't available");
  return structuredClone(r);
});

vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return { ...real, listStudentProjects, myProjectResults };
});

/** The team a video project judges the student with (my_project_team). */
let projectTeam: string | null = "t1";
const myProjectTeam = vi.fn(async (_p: string) => projectTeam);

vi.mock("@/projects/videoData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/videoData")>();
  return {
    ...real,
    myProjectTeam,
    loadTeamVideo: vi.fn(async () => null),
    mayReplaceVideo: vi.fn(async () => true),
    videoUrl: vi.fn(async () => null),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { StudentProjects } = await import("./StudentProjects");
const { resetDraftsForTests } = await import("@/projects/drafts");

const levels = (name: string) => [1, 2, 3, 4, 5].map((n) => `${name} ${n}`);
const category = (id: string, name: string, position: number, extra: Partial<ProjectCategory> = {}): ProjectCategory => ({
  id,
  project_id: "p1",
  position,
  name,
  levels: levels(name),
  kind: "scale",
  unit: "",
  created_at: "",
  ...extra,
});

function fair(released_at: string | null, takes_video = false): StudentProject {
  return {
    project: {
      id: "p1",
      course_id: "c1",
      title: "Project fair",
      graders_per_team: 2,
      team_set_id: "set1",
      position: 0,
      released_at,
      takes_video,
      activity_id: null,
      individual: false,
      created_at: "",
      updated_at: "",
    },
    categories: [
      category("rob", "Robustness", 0),
      category("run", "Run", 1, { kind: "measured", unit: "seconds" }),
    ],
  };
}

const released: ProjectResults = {
  released: true,
  released_at: "2026-11-02T15:00:00Z",
  team: { id: "t1", name: "Team 1" },
  graders: 2,
  scores: [
    { grader: 1, category_id: "rob", score: 5, value: null, reason: "Held up" },
    { grader: 1, category_id: "run", score: 5, value: 18.4, reason: "" },
    { grader: 2, category_id: "rob", score: 2, value: null, reason: "Wobbled on the ramp" },
    { grader: 2, category_id: "run", score: 4, value: 18.9, reason: "Close call" },
  ],
};

const enrolment = {
  student: { id: "s1", name: "Ada", course_id: "c1" },
  course: { id: "c1", name: "AP 50" },
  team: { id: "t1", name: "Team 1" },
  teammates: [
    { id: "s1", name: "Ada" },
    { id: "s2", name: "Bo Chen" },
    { id: "s3", name: "Cy Diaz" },
  ],
  teams: [{ id: "t1", name: "Team 1", members: [] }],
} as unknown as Enrolment;

let route: ReturnType<typeof vi.fn>;

let host: HTMLDivElement;
let root: Root;
let openId: string | null = null;
const onOpen = vi.fn((id: string) => {
  openId = id;
  render();
});
const onBack = vi.fn(() => {
  openId = null;
  render();
});

/** The student signed in: Ada, unless a test says otherwise. */
let who: Enrolment = enrolment;
function render() {
  root.render(<StudentProjects enrolment={who} openId={openId} onOpen={onOpen} onBack={onBack} onWorkspace={() => undefined} />);
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });

async function mount(open: string | null = null, as: Enrolment = enrolment) {
  openId = open;
  who = as;
  await act(async () => render());
  await settle();
}

const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
const section = (name: string) => host.querySelector(`section[aria-label="${name}"]`) as HTMLElement;
/** The line under the project's title (and under the team, when it's named). */
const metaLine = () => {
  let el = host.querySelector(".sv-pj > h1")?.nextElementSibling;
  if (el?.classList.contains("sv-pjteam")) el = el.nextElementSibling;
  return el?.textContent ?? "";
};

beforeEach(() => {
  projects = [];
  results = {};
  projectTeam = "t1";
  resetDraftsForTests();
  route = vi.fn(async () => Response.json({ on: true }));
  vi.stubGlobal("fetch", route);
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

describe("the student's Projects tab", () => {
  it("says so when there are no projects", async () => {
    await mount();
    expect(listStudentProjects).toHaveBeenCalledWith("c1");
    expect(host.textContent).toContain("No projects yet");
  });

  // These hand the page an unreleased project WITH its categories, which the
  // database no longer sends before release: the page mustn't show them even
  // so — a database still on 0063's first version did send them.
  it("lists a project that isn't released with no score or rubric, and never asks for a score", async () => {
    projects = [fair(null)];
    await mount();
    const row = host.querySelector(".sv-row") as HTMLElement;
    expect(row.textContent).toContain("Project fair");
    expect(row.textContent).not.toContain("categor");
    expect(row.textContent).not.toContain("out of");
    expect(row.textContent).toContain("Not released yet");
    expect(row.querySelector(".sv-rowgrade")?.textContent).toBe("");
    expect(myProjectResults).not.toHaveBeenCalled();
  });

  it("opens to say the results aren't out, and shows nothing of the rubric", async () => {
    projects = [fair(null)];
    await mount();
    await click(host.querySelector(".sv-row") as Element);
    expect(onOpen).toHaveBeenCalledWith("p1");
    expect(host.textContent).toContain("hasn’t released the results yet");
    expect(host.textContent).not.toContain("How it’s graded");
    expect(host.textContent).not.toContain("Robustness");
    expect(host.textContent).not.toContain("Measured in");
    expect(host.textContent).not.toContain("Out of");
    expect(host.querySelector(".sv-pjcat, .sv-pjlevellist")).toBeNull();
    expect(host.textContent).not.toContain("Team score");
    expect(host.querySelector(".sv-pjcomments")).toBeNull();
    // A project with no video asks nothing about teams, videos or the AI.
    expect(host.querySelector(".sv-pjteam, .sv-pjvideo")).toBeNull();
    expect(myProjectTeam).not.toHaveBeenCalled();
    expect(route).not.toHaveBeenCalled();
  });

  it("names the team and who is on it under a video project's title", async () => {
    projects = [fair(null, true)];
    await mount("p1");
    expect(myProjectTeam).toHaveBeenCalledWith("p1");
    expect(host.querySelector(".sv-pjteam")?.textContent).toBe("Team 1 · Bo, Cy and you");
    expect(host.querySelector('section[aria-label="Your team\'s video"]')).toBeTruthy();
  });

  it("keeps the released line under the team, without the team twice", async () => {
    projects = [fair("2026-11-02T15:00:00Z", true)];
    results = { p1: released };
    await mount("p1");
    expect(host.querySelector(".sv-pjteam")?.textContent).toBe("Team 1 · Bo, Cy and you");
    const line = metaLine();
    expect(line).toMatch(/^Out of 10 · Results released /);
    expect(line).not.toContain("Team 1");
  });

  it("names the team made for this project alone, not the class's, with who is on it", async () => {
    projectTeam = "duo";
    projects = [fair(null, true)];
    await mount("p1", {
      ...enrolment,
      teams: [
        ...enrolment.teams,
        { id: "duo", team_set_id: "pitch", name: "Duo 1", members: [{ id: "s1", name: "Ada" }, { id: "s4", name: "Di Evans" }] },
      ],
    } as unknown as Enrolment);
    expect(host.querySelector(".sv-pjteam")?.textContent).toBe("Duo 1 · Di and you");
  });

  it("names no team on a video each student hands in alone: the team of one is just them", async () => {
    projectTeam = "me";
    const solo = fair(null, true);
    projects = [{ ...solo, project: { ...solo.project, individual: true } }];
    await mount("p1", {
      ...enrolment,
      teams: [
        ...enrolment.teams,
        { id: "me", team_set_id: "each", name: "Ada Lovelace", members: [{ id: "s1", name: "Ada Lovelace" }] },
      ],
    } as unknown as Enrolment);
    expect(host.querySelector('section[aria-label="Your video"]')).toBeTruthy();
    expect(host.querySelector(".sv-pjteam")).toBeNull();
  });

  it("doesn't name members when the project judges them with a team from another time", async () => {
    projectTeam = "t-old";
    projects = [fair("2026-11-02T15:00:00Z", true)];
    results = { p1: { ...released, team: { id: "t-old", name: "Team 7" } } };
    await mount("p1");
    expect(host.querySelector(".sv-pjteam")).toBeNull();
    expect(metaLine()).toMatch(/Out of 10 · Team 7 · Results released/);
  });

  it("shows the released score on the list", async () => {
    projects = [fair("2026-11-02T15:00:00Z")];
    results = { p1: released };
    await mount();
    const row = host.querySelector(".sv-row") as HTMLElement;
    expect(row.textContent).toContain("Results released");
    // (5 + 2) / 2 + (5 + 4) / 2
    expect(row.querySelector(".sv-rowgrade")?.textContent).toBe("8 / 10");
  });

  it("once released, shows the team's score and every grader's score and reason, numbered", async () => {
    projects = [fair("2026-11-02T15:00:00Z")];
    results = { p1: released };
    await mount("p1");
    expect(myProjectResults).toHaveBeenCalledWith("p1");
    expect(host.querySelector(".sv-pjtotal")?.textContent).toContain("8 / 10");
    expect(host.querySelector(".sv-pjtotal")?.textContent).toContain("Average of 2 graders");
    expect(metaLine()).toMatch(/Out of 10 · Team 1 · Results released/);

    const rob = section("Robustness");
    expect(rob.querySelector(".sv-pjcatscore")?.textContent).toBe("3.5 / 5");
    expect([...rob.querySelectorAll(".sv-pjcomments li")].map((li) => li.textContent)).toEqual([
      "Grader 15 / 5Held up",
      "Grader 22 / 5Wobbled on the ramp",
    ]);

    const run = section("Run");
    expect(run.querySelector(".sv-pjcatscore")?.textContent).toBe("4.5 / 5");
    expect(run.textContent).toContain("Average measurement: 18.65 seconds");
    // A number with no reason says so rather than leaving a gap.
    expect([...run.querySelectorAll(".sv-pjcomments li")].map((li) => li.textContent)).toEqual([
      "Grader 15 / 518.4 secondsNo comment",
      "Grader 24 / 518.9 secondsClose call",
    ]);
    // The rubric is there now, folded under each category: 5 down to 1, each
    // saying what it means.
    const summary = rob.querySelector("details summary") as HTMLElement;
    expect(summary.textContent).toBe("Show Rubric");
    // Open, it says how to fold it away again; closed, back to Show.
    const details = summary.parentElement as HTMLDetailsElement;
    const toggle = async (open: boolean) =>
      act(async () => {
        details.open = open;
        details.dispatchEvent(new Event("toggle"));
      });
    await toggle(true);
    expect(summary.textContent).toBe("Hide Rubric");
    await toggle(false);
    expect(summary.textContent).toBe("Show Rubric");
    expect([...rob.querySelectorAll(".sv-pjlevellist li")].map((li) => li.textContent)).toEqual([
      "5Robustness 5",
      "4Robustness 4",
      "3Robustness 3",
      "2Robustness 2",
      "1Robustness 1",
    ]);
  });

  it("says when the team hasn't been graded yet", async () => {
    projects = [fair("2026-11-02T15:00:00Z")];
    results = { p1: { ...released, graders: 0, scores: [] } };
    await mount("p1");
    expect(host.textContent).toContain("Team 1 hasn’t been graded yet");
    expect(host.textContent).not.toContain("Team score");
    // Released, so the rubric's theirs to read.
    expect(host.textContent).toContain("How it’s graded");
    expect(section("Run").textContent).toContain("Measured in seconds, then scored");
  });

  it("says when they weren't on a graded team", async () => {
    projects = [fair("2026-11-02T15:00:00Z")];
    results = { p1: { released: true, released_at: "2026-11-02T15:00:00Z", team: null } };
    await mount("p1");
    expect(host.textContent).toContain("weren’t on any of the teams graded.");
    expect(host.textContent).not.toContain("Team score");
  });

  it("shows nothing graded when the results were hidden again since the list loaded", async () => {
    projects = [fair("2026-11-02T15:00:00Z")];
    results = { p1: { released: false } };
    await mount("p1");
    expect(host.textContent).toContain("hasn’t released the results yet");
    expect(host.textContent).not.toContain("Team score");
  });

  it("says the results didn't load rather than loading for ever", async () => {
    projects = [fair("2026-11-02T15:00:00Z")];
    results = {};
    await mount("p1");
    expect(host.textContent).toContain("Your results didn’t load: That project isn't available");
    expect(host.textContent).not.toContain("Loading your results");
  });

  it("says so when a linked project isn't there, and goes back to the list", async () => {
    projects = [fair(null)];
    await mount("gone");
    expect(host.textContent).toContain("That project isn’t available");
    await click([...host.querySelectorAll("button")].find((b) => b.textContent?.includes("All projects"))!);
    expect(onBack).toHaveBeenCalled();
    expect(host.querySelector(".sv-row")).toBeTruthy();
  });

  it("picks up a release when the tab comes back to the front", async () => {
    projects = [fair(null)];
    await mount();
    expect(host.textContent).toContain("Not released yet");
    projects = [fair("2026-11-02T15:00:00Z")];
    results = { p1: released };
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await settle();
    expect(host.textContent).toContain("Results released");
    expect(host.querySelector(".sv-rowgrade")?.textContent).toBe("8 / 10");
  });
});
