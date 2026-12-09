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

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { StudentProjects } = await import("./StudentProjects");

const levels = (name: string) => [1, 2, 3, 4, 5].map((n) => `${name} ${n}`);
const category = (id: string, name: string, position: number, extra: Partial<ProjectCategory> = {}): ProjectCategory => ({
  id,
  project_id: "p1",
  position,
  name,
  levels: levels(name),
  kind: "scale",
  unit: "",
  guidance: "",
  weight: null,
  staff_only: false,
  caps_category: null,
  cap_score: null,
  created_at: "",
  ...extra,
});

function fair(released_at: string | null): StudentProject {
  return {
    project: {
      id: "p1",
      course_id: "c1",
      title: "Project fair",
      description: "",
      graders_per_team: 2,
      team_set_id: "set1",
      position: 0,
      released_at,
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
    { grader: 1, category_id: "rob", score: 5, value: null, met: null, reason: "Held up" },
    { grader: 1, category_id: "run", score: 5, value: 18.4, met: null, reason: "" },
    { grader: 2, category_id: "rob", score: 2, value: null, met: null, reason: "Wobbled on the ramp" },
    { grader: 2, category_id: "run", score: 4, value: 18.9, met: null, reason: "Close call" },
  ],
};

const enrolment = {
  student: { id: "s1", name: "Ada", course_id: "c1" },
  course: { id: "c1", name: "AP 50" },
  team: { id: "t1", name: "Team 1" },
  teammates: [],
} as unknown as Enrolment;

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

function render() {
  root.render(<StudentProjects enrolment={enrolment} openId={openId} onOpen={onOpen} onBack={onBack} />);
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });

async function mount(open: string | null = null) {
  openId = open;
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

beforeEach(() => {
  projects = [];
  results = {};
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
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
    expect(host.textContent).toContain("hasn’t released this project’s results yet");
    expect(host.textContent).not.toContain("How it’s graded");
    expect(host.textContent).not.toContain("Robustness");
    expect(host.textContent).not.toContain("Measured in");
    expect(host.textContent).not.toContain("Out of");
    expect(host.querySelector(".sv-pjcat, .sv-pjlevellist")).toBeNull();
    expect(host.textContent).not.toContain("Team score");
    expect(host.querySelector(".sv-pjcomments")).toBeNull();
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
    expect(host.querySelector(".sv-pj .sv-sub")?.textContent).toMatch(/Out of 10 · Team 1 · Results released/);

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
    expect(host.textContent).toContain("weren’t on any of the teams graded for this project");
    expect(host.textContent).not.toContain("Team score");
  });

  it("shows nothing graded when the results were hidden again since the list loaded", async () => {
    projects = [fair("2026-11-02T15:00:00Z")];
    results = { p1: { released: false } };
    await mount("p1");
    expect(host.textContent).toContain("hasn’t released this project’s results yet");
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

// A panel's rubric (0067), released: a weighted percentage, each requirement's
// verdicts, the judges' comments for the team — and nothing judges-only, even
// if the database sent it.
describe("a panel's results", () => {
  function panel(): StudentProject {
    const p = fair("2026-11-02T15:00:00Z");
    return {
      ...p,
      categories: [
        category("g", "Grounding", 0, { weight: 60, guidance: "Cites the dossier" }),
        category("d", "Design", 1, { weight: 40 }),
        category("cite", "No fabricated citation", 2, { kind: "check", levels: ["", "", "", "", ""] }),
        category("qs", "Questions asked", 3, { kind: "note", staff_only: true, levels: ["", "", "", "", ""] }),
        category("fb", "Comments for the team", 4, { kind: "note", levels: ["", "", "", "", ""] }),
      ],
    };
  }
  const results1: ProjectResults = {
    released: true,
    released_at: "2026-11-02T15:00:00Z",
    team: { id: "t1", name: "Team 1" },
    graders: 2,
    scores: [
      { grader: 1, category_id: "g", score: 2, value: null, met: null, reason: "Loose" },
      { grader: 1, category_id: "d", score: 5, value: null, met: null, reason: "Clear" },
      { grader: 1, category_id: "cite", score: null, value: null, met: false, reason: "Source 12 doesn't say that" },
      { grader: 1, category_id: "qs", score: null, value: null, met: null, reason: "Q1 to Ada" },
      { grader: 1, category_id: "fb", score: null, value: null, met: null, reason: "Strong defence" },
      { grader: 2, category_id: "g", score: 2, value: null, met: null, reason: "Thin" },
      { grader: 2, category_id: "d", score: 5, value: null, met: null, reason: "Good" },
      { grader: 2, category_id: "cite", score: null, value: null, met: true, reason: "" },
    ],
  };

  it("shows the percentage, each requirement and the team's comments, and nothing judges-only", async () => {
    projects = [panel()];
    results = { p1: results1 };
    await mount();
    // 60% × 2/5 + 40% × 5/5.
    expect(host.querySelector(".sv-rowgrade")?.textContent).toBe("64%");
    expect(host.querySelector(".sv-row")?.textContent).toContain("weighted");

    await click(host.querySelector(".sv-row") as Element);
    expect(host.querySelector(".sv-pjtotal")?.textContent).toContain("64%");
    expect(section("Grounding").textContent).toContain("2 / 5 · 60%");
    expect(section("Grounding").textContent).toContain("Cites the dossier");
    const cite = section("No fabricated citation");
    expect(cite.querySelector(".sv-badge")?.textContent).toBe("Met by 1 of 2");
    expect([...cite.querySelectorAll(".sv-pjcomments li")].map((li) => li.textContent)).toEqual([
      "Grader 1Not metSource 12 doesn't say that",
      "Grader 2Met",
    ]);
    expect(section("Comments for the team").textContent).toContain("Strong defence");
    expect(section("Questions asked")).toBeNull();
    expect(host.textContent).not.toContain("Q1 to Ada");
  });
});
