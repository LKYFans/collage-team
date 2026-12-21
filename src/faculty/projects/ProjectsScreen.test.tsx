// The Projects tab, walked the way a grader walks a project fair: the list of
// projects, a project's teams with a dot per grader, one team's graders, and
// one grader's sheet — score every category, say why, mark it done. The data
// layer is mocked; what's pinned is the flow and what gets written.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamWithMembers } from "@/checkins/types";
import type { GradingKey, ProjectGrading, ProjectScore, ProjectSnapshot, ProjectsOverview } from "@/projects/types";
import type { FacultyData } from "../FacultyApp";

let snapshot: ProjectSnapshot;
/** The project's live channel, captured so a test can play "someone else wrote". */
let live: (() => void) | null = null;

const listProjects = vi.fn(
  async (): Promise<ProjectsOverview> => ({
    projects: [snapshot.project],
    categoryCount: new Map([["p1", snapshot.categories.length]]),
    gradings: snapshot.gradings,
  }),
);
// A copy each time, as the real read is: handing back the same object would
// look to React like nothing changed.
const loadProject = vi.fn(async (): Promise<ProjectSnapshot | null> => structuredClone(snapshot));
const saveGraderName = vi.fn(
  async (k: GradingKey, name: string): Promise<ProjectGrading> => ({
    project_id: k.projectId,
    team_id: k.teamId,
    slot: k.slot,
    grader_name: name,
    done_at: null,
    updated_by: "u1",
    updated_at: "2026-11-01T10:00:00Z",
  }),
);
const saveScore = vi.fn(
  async (
    k: GradingKey,
    categoryId: string,
    v: { score: number | null; reason: string; value?: number | null },
  ): Promise<ProjectScore> => ({
    project_id: k.projectId,
    team_id: k.teamId,
    slot: k.slot,
    category_id: categoryId,
    score: v.score,
    reason: v.reason,
    value: v.value ?? null,
    updated_at: "2026-11-01T10:00:00Z",
  }),
);
const setGradingDone = vi.fn(
  async (k: GradingKey, done: boolean): Promise<ProjectGrading> => ({
    project_id: k.projectId,
    team_id: k.teamId,
    slot: k.slot,
    grader_name: "Will",
    done_at: done ? "2026-11-01T10:05:00Z" : null,
    updated_by: "u1",
    updated_at: "2026-11-01T10:05:00Z",
  }),
);
const clearGrading = vi.fn(async () => undefined);
const releaseGrading = vi.fn(async (_k: GradingKey, _name?: string) => true);
const saveCategories = vi.fn(async (_p: string, _drafts: unknown[], _existing: unknown[]) => undefined);
const updateProject = vi.fn(async () => undefined);
const setProjectReleased = vi.fn(async (_id: string, on: boolean) => ({
  ...snapshot.project,
  released_at: on ? "2026-11-02T15:00:00Z" : null,
  takes_video: false,
}));

const setProjectTeamSet = vi.fn(async (_id: string, setId: string | null) => {
  snapshot.project.team_set_id = setId;
});
const createProject = vi.fn(async () => snapshot.project);
const deleteProject = vi.fn(async () => undefined);

vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return {
    ...real,
    setProjectTeamSet,
    createProject,
    deleteProject,
    listProjects,
    loadProject,
    saveGraderName,
    saveScore,
    setGradingDone,
    watchProject: vi.fn((_: string, onChange: () => void) => {
      live = onChange;
      return () => {
        live = null;
      };
    }),
    clearGrading,
    releaseGrading,
    saveCategories,
    updateProject,
    setProjectReleased,
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProjectsScreen } = await import("./ProjectsScreen");
const { FRESH_MS } = await import("./Leaderboard");

const member = (id: string, name: string) =>
  ({ id, name, avatar_tint: null, course_id: "c1", position: 0, email: null }) as never;

const teams: TeamWithMembers[] = [
  { id: "t1", team_set_id: "set1", name: "Team 1", position: 0, created_at: "", members: [member("s1", "Ada"), member("s2", "Bo")] },
  { id: "t2", team_set_id: "set1", name: "Team 2", position: 1, created_at: "", members: [member("s3", "Cy")] },
];

const levels = (name: string) => [1, 2, 3, 4, 5].map((n) => `${name} ${n}`);

function freshSnapshot(): ProjectSnapshot {
  return {
    project: {
      id: "p1",
      course_id: "c1",
      title: "Project fair",
      graders_per_team: 2,
      team_set_id: null,
      position: 0,
      released_at: null,
      takes_video: false,
      activity_id: null,
      individual: false,
      created_at: "",
      updated_at: "",
    },
    categories: [
      { id: "rob", project_id: "p1", position: 0, name: "Robustness", levels: levels("Robust"), kind: "scale", unit: "", created_at: "" },
      { id: "time", project_id: "p1", position: 1, name: "Time", levels: levels("Time"), kind: "scale", unit: "", created_at: "" },
    ],
    gradings: [
      // Team 2 already has a done grader and one who's started.
      {
        project_id: "p1",
        team_id: "t2",
        slot: 1,
        grader_name: "Will",
        done_at: "2026-11-01T09:00:00Z",
        updated_by: null,
        updated_at: "2026-11-01T09:00:00Z",
      },
      {
        project_id: "p1",
        team_id: "t2",
        slot: 2,
        grader_name: "Kelly",
        done_at: null,
        updated_by: null,
        updated_at: "2026-11-01T09:00:00Z",
      },
    ],
    scores: [
      {
        project_id: "p1",
        team_id: "t2",
        slot: 1,
        category_id: "rob",
        score: 5,
        reason: "7 parts, cool pulley that actuates",
        value: null,
        updated_at: "2026-11-01T09:00:00Z",
      },
      {
        project_id: "p1",
        team_id: "t2",
        slot: 1,
        category_id: "time",
        score: 4,
        reason: "6:47",
        value: null,
        updated_at: "2026-11-01T09:00:00Z",
      },
    ],
  };
}

/** Another phone wrote: change what the server holds, and tell the open copy. */
async function elsewhere(change: (s: ProjectSnapshot) => void) {
  change(snapshot);
  await act(async () => {
    live?.();
    // The copy waits for a burst to settle before it re-reads.
    await new Promise((r) => setTimeout(r, 350));
  });
  await settle();
}

const row = (
  team: string,
  slot: number,
  category: string,
  score: number | null,
  reason: string,
  value: number | null = null,
): ProjectScore => ({
  project_id: "p1",
  team_id: team,
  slot,
  category_id: category,
  score,
  reason,
  value,
  updated_at: "2026-11-01T11:00:00Z",
});

function facultyData(grade = true, author = true): FacultyData {
  return {
    course: { id: "c1", name: "AP 50", code: "AP50" },
    weeks: [],
    roster: [],
    activities: [],
    questions: [],
    checkIns: [],
    results: [],
    teams,
    teamSetId: "set1",
    tfs: [],
    instructor: "Kelly",
    stats: new Map(),
    can: {
      isOwner: author,
      author,
      grade,
      release: true,
      rubric: true,
      runCheckIns: true,
      manageRoster: true,
      manageTFs: true,
    },
  } as unknown as FacultyData;
}

let host: HTMLDivElement;
let root: Root;
const onError = vi.fn();

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });

async function mount(data = facultyData()) {
  await act(async () => {
    root.render(<ProjectsScreen data={data} me="Will" home={0} onError={onError} />);
  });
  await settle();
}

const buttons = () => [...host.querySelectorAll("button")];
const button = (text: string | RegExp) => {
  const b = buttons().find((x) =>
    typeof text === "string" ? x.textContent?.trim() === text : text.test(x.textContent ?? ""),
  );
  if (!b) throw new Error(`No button ${text}: ${buttons().map((x) => x.textContent?.trim()).join(" | ")}`);
  return b;
};
const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const blur = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  await settle();
};
const section = (name: string) => host.querySelector(`section[aria-label="${name}"]`) as HTMLElement;

beforeEach(() => {
  snapshot = freshSnapshot();
  window.history.replaceState(null, "", "/ck?s=projects");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the Projects tab", () => {
  it("goes from the list to a project's teams, each with a dot per grader", async () => {
    await mount();
    expect(host.textContent).toContain("Projects");
    expect(host.textContent).toContain("0 of 2 teams done");

    await click(button(/Project fair/));
    expect(window.location.search).toBe("?s=projects&proj=p1");
    const rows = [...host.querySelectorAll(".pj-teamrow")];
    expect(rows.map((r) => r.querySelector(".pj-teamname")?.textContent)).toEqual(["Team 1", "Team 2"]);

    // Team 1: nobody yet. Team 2: Will done, Kelly with a slot open and nothing on it, and a score
    // from Will's done grading alone.
    const chips = (row: Element) => [...row.querySelectorAll(".pj-chip")].map((c) => c.getAttribute("aria-label"));
    expect(chips(rows[0])).toEqual(["Team 1, Grader 1: not started", "Team 1, Grader 2: not started"]);
    expect(chips(rows[1])).toEqual(["Team 2, Will: done", "Team 2, Kelly: not started"]);
    expect(rows[1].querySelector(".pj-teamscore")?.textContent).toBe("9 / 10");
    expect(rows[0].querySelector(".pj-teamscore")?.textContent).toBe("—");
  });

  it("opens a team's graders, then a grader's sheet with the rubric", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1");
    await mount();
    await click(host.querySelector(".pj-teamopen") as Element);
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t1");
    expect(host.textContent).toContain("Grader 1");
    expect(host.textContent).toContain("Grader 2");
    // An empty slot is an invitation, for someone who can grade.
    expect(host.querySelector(".pj-grader.empty")?.textContent).toContain("Grade");

    await click(button(/Grader 1/));
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t1&slot=1");
    expect(host.querySelector("h1")?.textContent).toBe("Team 1 — Grader 1");

    // Every category's rubric row, 5 down to 1, each saying what it means.
    const rob = section("Robustness");
    expect([...rob.querySelectorAll(".pj-opt")].map((o) => o.textContent)).toEqual([
      "5Robust 5",
      "4Robust 4",
      "3Robust 3",
      "2Robust 2",
      "1Robust 1",
    ]);
    expect(section("Time")).toBeTruthy();
    // The name is theirs, filled in, and not saved just for looking.
    expect((host.querySelector(".pj-namein") as HTMLInputElement).value).toBe("Will");
    expect(saveGraderName).not.toHaveBeenCalled();

    await click(rob.querySelector(".pj-opt.s4") as Element);
    expect(section("Robustness").querySelector(".pj-opt.s4")?.getAttribute("aria-checked")).toBe("true");
    expect(saveGraderName).toHaveBeenCalledTimes(1);
  });

  it("saves as they grade, needs a reason for every score, and marks it done", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();

    // A score: the name goes first, then the score.
    await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
    expect(saveGraderName).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", slot: 1 }, "Will");
    expect(saveScore).toHaveBeenLastCalledWith({ projectId: "p1", teamId: "t1", slot: 1 }, "rob", {
      score: 4,
      reason: "",
    });
    expect(saveGraderName.mock.invocationCallOrder[0]).toBeLessThan(saveScore.mock.invocationCallOrder[0]);

    // Mark done too early: nothing is sent, and the sheet says what's missing.
    expect(host.querySelector(".pj-left")?.textContent).toBe("0 of 2 categories complete");
    await click(button(/Mark done/));
    expect(setGradingDone).not.toHaveBeenCalled();
    expect(section("Robustness").textContent).toContain("Say why before marking it done.");
    expect(section("Time").textContent).toContain("Pick a score.");

    // Reasons other graders gave in this category are offered; one press uses it.
    const chip = section("Robustness").querySelector(".pj-reuse") as HTMLElement;
    expect(chip.textContent).toBe("Reuse:7 parts, cool pulley that actuates");
    await click(chip);
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "rob", {
      score: 4,
      reason: "7 parts, cool pulley that actuates",
    });
    // With a reason written, the earlier ones step aside.
    expect(section("Robustness").querySelector(".pj-reuse")).toBeNull();
    expect(host.querySelector(".pj-left")?.textContent).toBe("1 of 2 categories complete");

    // Typing saves when they move on.
    await click(section("Time").querySelector(".pj-opt.s3") as Element);
    const why = section("Time").querySelector("textarea") as HTMLTextAreaElement;
    await typeInto(why, "6:47, slow start");
    await blur(why);
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "time", { score: 3, reason: "6:47, slow start" });

    expect(host.querySelector(".pj-running")?.textContent).toBe("7 / 10");
    await click(button(/Mark done/));
    expect(setGradingDone).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", slot: 1 }, true);
    expect(onError).not.toHaveBeenCalled();

    // Done: locked, with a way back in.
    expect(host.textContent).toContain("Done at");
    expect(button("Edit")).toBeTruthy();
    expect((section("Time").querySelector(".pj-opt.s5") as HTMLButtonElement).disabled).toBe(true);

    // One press back to the team list, which says so.
    await click(button("Back to teams"));
    expect(window.location.search).toBe("?s=projects&proj=p1");
    const row = host.querySelector(".pj-teamrow") as HTMLElement;
    expect(row.querySelector(".pj-chip")?.getAttribute("aria-label")).toBe("Team 1, Will: done");
    expect(row.querySelector(".pj-teamscore")?.textContent).toBe("7 / 10");
  });

  it("pressing the picked score again unpicks it", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    const five = () => section("Robustness").querySelector(".pj-opt.s5") as Element;
    await click(five());
    await click(five());
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "rob", { score: null, reason: "" });
    expect(five().getAttribute("aria-checked")).toBe("false");
  });

  it("is read-only for someone who can't grade", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2&slot=1");
    await mount(facultyData(false));
    expect(host.textContent).toContain("read-only");
    expect(host.textContent).not.toContain("Mark done");
    expect(host.querySelector("textarea")).toBeNull();
    expect(section("Robustness").textContent).toContain("7 parts, cool pulley that actuates");
  });

  it("goes back to the project when a linked team isn't on it", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=gone");
    await mount();
    expect(window.location.search).toBe("?s=projects&proj=p1");
    expect(host.querySelectorAll(".pj-teamrow")).toHaveLength(2);
  });

  it("takes in what another device saves, and keeps what this grader hasn't saved yet", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
    const why = section("Time").querySelector("textarea") as HTMLTextAreaElement;
    await typeInto(why, "still typing");

    // The same grader, on their other phone, changes both categories.
    await elsewhere((s) => {
      s.gradings.push({ project_id: "p1", team_id: "t1", slot: 1, grader_name: "Will", done_at: null, updated_by: "u1", updated_at: "" });
      s.scores.push(row("t1", 1, "rob", 2, "Fell over"), row("t1", 1, "time", 3, "From the other phone"));
    });
    // Robustness had nothing unsaved here, so it follows; Time is mid-edit, so it stays.
    expect(section("Robustness").querySelector(".pj-opt.s2")?.getAttribute("aria-checked")).toBe("true");
    expect((section("Robustness").querySelector("textarea") as HTMLTextAreaElement).value).toBe("Fell over");
    expect((section("Time").querySelector("textarea") as HTMLTextAreaElement).value).toBe("still typing");
    // Same name, same person: no warning.
    expect(host.querySelector(".pj-clash")).toBeNull();
  });

  it("warns when someone else takes the same slot, and offers a free one", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    await elsewhere((s) => {
      s.gradings.push({ project_id: "p1", team_id: "t1", slot: 1, grader_name: "Bo", done_at: null, updated_by: "u2", updated_at: "" });
      s.scores.push(row("t1", 1, "rob", 2, "Bo's"));
    });
    const clash = host.querySelector(".pj-clash") as HTMLElement;
    expect(clash.textContent).toContain("Bo is grading this slot too");

    // Mark done does nothing while two people are on one slot.
    await click(button(/Mark done/));
    expect(setGradingDone).not.toHaveBeenCalled();

    await click(button("Use Grader 2"));
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t1&slot=2");
    expect(host.querySelector("h1")?.textContent).toBe("Team 1 — Grader 2");
  });

  it("offers no extra slot when the team's graders are all taken", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    await elsewhere((s) => {
      s.gradings.push({ project_id: "p1", team_id: "t1", slot: 1, grader_name: "Bo", done_at: null, updated_by: "u2", updated_at: "" });
      s.gradings.push({ project_id: "p1", team_id: "t1", slot: 2, grader_name: "Cy", done_at: null, updated_by: "u3", updated_at: "" });
    });
    expect(host.querySelector(".pj-clash")?.textContent).toContain("Bo is grading this slot too");
    expect(buttons().some((b) => b.textContent?.includes("Use Grader"))).toBe(false);
  });

  it("gives a team the graders the project asks for, with no way to add one", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1");
    await mount();
    expect(host.querySelectorAll(".pj-grader").length).toBe(2);
    expect(buttons().some((b) => b.textContent?.includes("Add a grader"))).toBe(false);
  });

  it("shows a read-only sheet as it's saved, even when it's saved after opening", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount(facultyData(false));
    expect(host.querySelector(".pj-running")?.textContent).toBe("0 / 10");
    await elsewhere((s) => {
      s.gradings.push({ project_id: "p1", team_id: "t1", slot: 1, grader_name: "Will", done_at: "2026-11-01T12:00:00Z", updated_by: "u1", updated_at: "" });
      s.scores.push(row("t1", 1, "rob", 5, "Solid"), row("t1", 1, "time", 3, "Slow"));
    });
    expect(host.querySelector(".pj-running")?.textContent).toBe("8 / 10");
    expect(section("Time").textContent).toContain("Slow");
    expect(host.querySelector(".pj-nameread")?.textContent).toBe("Will");
  });

  it("says Not saved until a failed save goes through, and tries it again", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    saveScore.mockRejectedValueOnce(new Error("Network down"));
    await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
    expect(host.querySelector(".pj-save")?.textContent).toContain("Not saved");

    // Retry sends it again.
    const before = saveScore.mock.calls.length;
    await click(button("Retry"));
    expect(saveScore.mock.calls.length).toBe(before + 1);
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "rob", { score: 4, reason: "" });
    expect(host.querySelector(".pj-save")?.textContent).toBe("Saved");
  });

  it("stops Mark done with the real reason when something won't save", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    for (const [cat, why] of [["Robustness", "Solid"], ["Time", "Fast"]] as const) {
      await click(section(cat).querySelector(".pj-opt.s5") as Element);
      const box = section(cat).querySelector("textarea") as HTMLTextAreaElement;
      await typeInto(box, why);
      await blur(box);
    }
    const real = saveScore.getMockImplementation()!;
    saveScore.mockImplementation(async () => {
      throw new Error("Network down");
    });
    try {
      await typeInto(section("Time").querySelector("textarea") as HTMLTextAreaElement, "Fast, twice");
      await click(button(/Mark done/));
      expect(setGradingDone).not.toHaveBeenCalled();
      expect(String(onError.mock.calls.at(-1)?.[0])).toContain("Network down");
    } finally {
      saveScore.mockImplementation(real);
    }
  });

  it("the running total counts only the rubric's categories", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    await click(section("Robustness").querySelector(".pj-opt.s5") as Element);
    await click(section("Time").querySelector(".pj-opt.s4") as Element);
    expect(host.querySelector(".pj-running")?.textContent).toBe("9 / 10");

    // The instructor takes Time out of the rubric while this sheet is open.
    await elsewhere((s) => {
      s.categories = s.categories.filter((c) => c.id !== "time");
    });
    expect(section("Time")).toBeNull();
    expect(host.querySelector(".pj-running")?.textContent).toBe("5 / 5");
  });

  it("sends a TF who opens the editor's link to the project instead", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&edit=edit");
    await mount(facultyData(true, false));
    expect(window.location.search).toBe("?s=projects&proj=p1");
    expect(host.querySelector(".pj-teamrow")).toBeTruthy();
    expect(buttons().some((b) => b.textContent?.trim() === "Edit")).toBe(false);
  });
});

// A grader at a fair on bad wifi: what they entered is never lost without
// them being told.
describe("a project with teams of its own (0073)", () => {
  const pairs: TeamWithMembers[] = [
    { id: "r1", team_set_id: "robot", name: "Pair 1", position: 0, created_at: "", members: [member("s1", "Ada"), member("s3", "Cy")] },
    { id: "r2", team_set_id: "robot", name: "Pair 2", position: 1, created_at: "", members: [member("s2", "Bo")] },
    { id: "r3", team_set_id: "robot", name: "Pair 3", position: 2, created_at: "", members: [member("s4", "Di")] },
  ];
  const ownData = (): FacultyData =>
    ({
      ...facultyData(),
      projects: [{ id: "p1", title: "Project fair", activity_id: null, team_set_id: "robot", graded: false, individual: false }],
      projectTeams: new Map([["p1", pairs]]),
      teamSets: [
        { id: "set1", course_id: "c1", activity_id: null, own: false, name: null, team_size: 2, locked: false, created_at: "" },
        { id: "robot", course_id: "c1", activity_id: null, own: true, name: "Robot fair teams", team_size: 2, locked: false, created_at: "" },
      ],
    }) as FacultyData;
  beforeEach(() => {
    snapshot.project.team_set_id = "robot";
    snapshot.gradings = [];
    snapshot.scores = [];
  });

  it("counts its own teams on the card, and grades those teams, not the class's", async () => {
    await mount(ownData());
    const card = host.querySelector(".pj-card") as HTMLElement;
    expect(card.textContent).toContain("Own teams");
    expect(card.textContent).toContain("0 of 3 teams done");

    await click(button(/Project fair/));
    expect(host.querySelector(".pj-note.pj-own")?.textContent).toBe("Own teams · Robot fair teams");
    const rows = [...host.querySelectorAll(".pj-teamrow")];
    expect(rows.map((r) => r.querySelector(".pj-teamname")?.textContent)).toEqual(["Pair 1", "Pair 2", "Pair 3"]);
  });

  const teamsHost = () => ({ form: vi.fn(), changed: vi.fn(async () => undefined) });
  async function mountWith(data: FacultyData, th: ReturnType<typeof teamsHost>) {
    await act(async () => {
      root.render(<ProjectsScreen data={data} me="Will" home={0} teamsHost={th} onError={onError} />);
    });
    await settle();
  }
  const note = () => host.querySelector(".pj-note.pj-own") as HTMLElement | null;
  const noteButtons = () => [...(note()?.querySelectorAll("button") ?? [])].map((b) => b.textContent?.trim());

  it("goes to Form teams with this project ticked, to change its own teams", async () => {
    const th = teamsHost();
    await mountWith(ownData(), th);
    await click(button(/Project fair/));

    expect(note()?.textContent).toContain("Own teams · Robot fair teams");
    expect(noteButtons()).toEqual(["Change teams", "Use class teams"]);
    await click(button("Change teams"));
    expect(th.form).toHaveBeenCalledWith("p1");
  });

  it("puts it on the class's teams, and one press gives it its own again", async () => {
    setProjectTeamSet.mockClear();
    const th = teamsHost();
    await mountWith(ownData(), th);
    await click(button(/Project fair/));

    await click(button("Use class teams"));
    expect(setProjectTeamSet.mock.calls).toEqual([["p1", null]]);
    expect(th.changed).toHaveBeenCalledTimes(1);
    expect(note()?.textContent).toContain("Class teams");
    expect(noteButtons()).toEqual(["Form teams", "Use Robot fair teams again"]);
    expect([...host.querySelectorAll(".pj-teamrow")].map((r) => r.querySelector(".pj-teamname")?.textContent)).toEqual([
      "Team 1",
      "Team 2",
    ]);

    await click(button("Use Robot fair teams again"));
    expect(setProjectTeamSet.mock.calls[1]).toEqual(["p1", "robot"]);
    expect(note()?.textContent).toContain("Own teams · Robot fair teams");
  });

  it("offers Form teams to a project on the class's teams", async () => {
    snapshot.project.team_set_id = null;
    const data = ownData();
    data.projects = [{ id: "p1", title: "Project fair", activity_id: null, team_set_id: null, graded: false, individual: false }];
    const th = teamsHost();
    await mountWith(data, th);
    await click(button(/Project fair/));

    expect(note()?.textContent).toBe("Class teamsForm teams");
    await click(button("Form teams"));
    expect(th.form).toHaveBeenCalledWith("p1");
  });

  it("offers nothing once a team is graded: its teams are fixed", async () => {
    snapshot.gradings = [
      { project_id: "p1", team_id: "r1", slot: 1, grader_name: "Will", done_at: null, updated_by: "u1", updated_at: "" },
    ];
    await mountWith(ownData(), teamsHost());
    await click(button(/Project fair/));

    expect(note()?.textContent).toBe("Own teams · Robot fair teams");
    expect(noteButtons()).toEqual([]);
  });

  it("offers nothing to someone who can't form teams", async () => {
    const data = ownData();
    data.can = { ...data.can, manageRoster: false };
    await mountWith(data, teamsHost());
    await click(button(/Project fair/));

    expect(noteButtons()).toEqual([]);
  });

  // The course's own read of its projects is what the page finds this
  // project's choice in, and what counts its teams as past teammates.
  it("has the course read a project it has just made, so its page can offer Form teams", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&edit=new");
    const th = teamsHost();
    await mountWith(facultyData(), th);
    await typeInto(host.querySelector('input[aria-label="Project title"]') as HTMLInputElement, "Robot fair");
    await click(button("Create"));

    expect(createProject).toHaveBeenCalledTimes(1);
    expect(th.changed).toHaveBeenCalledTimes(1);
  });

  it("has the course read its projects again once one is deleted", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&edit=edit");
    const th = teamsHost();
    await mountWith(ownData(), th);
    await click(button("Delete project"));
    // The dialog's, which comes after the editor's own.
    await click(buttons().filter((b) => b.textContent?.trim() === "Delete project").at(-1)!);

    expect(deleteProject).toHaveBeenCalledWith("p1");
    expect(th.changed).toHaveBeenCalledTimes(1);
  });

  it("is the class's again once it points back at the class's teams", async () => {
    snapshot.project.team_set_id = null;
    await mount(ownData());
    const card = host.querySelector(".pj-card") as HTMLElement;
    expect(card.textContent).not.toContain("Own teams");
    expect(card.textContent).toContain("0 of 2 teams done");
    await click(button(/Project fair/));
    expect(host.querySelector(".pj-note.pj-own")).toBeNull();
    const rows = [...host.querySelectorAll(".pj-teamrow")];
    expect(rows.map((r) => r.querySelector(".pj-teamname")?.textContent)).toEqual(["Team 1", "Team 2"]);
  });
});

describe("leaving a sheet that isn't saved", () => {
  const SHEET = "?s=projects&proj=p1&team=t1&slot=1";
  const backButton = () => host.querySelector('[aria-label="Back to Team 1"]') as Element;
  const dialog = () => host.querySelector(".fv-dialog") as HTMLElement | null;
  let real: NonNullable<ReturnType<typeof saveScore.getMockImplementation>>;

  beforeEach(async () => {
    window.history.replaceState(null, "", `/ck${SHEET}`);
    real = saveScore.getMockImplementation()!;
    await mount();
  });
  afterEach(() => {
    saveScore.mockImplementation(real);
  });
  const networkDown = () =>
    saveScore.mockImplementation(async () => {
      throw new Error("Network down");
    });

  it("stays on the sheet, with the score still there, and says what didn't save", async () => {
    networkDown();
    await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
    await click(backButton());

    expect(window.location.search).toBe(SHEET);
    expect(section("Robustness").querySelector(".pj-opt.s4")?.getAttribute("aria-checked")).toBe("true");
    expect(dialog()?.textContent).toContain("Robustness");
    expect(dialog()?.textContent).toContain("Network down");

    // Stay, the network comes back, Retry, and Back goes.
    await click(button("Stay"));
    expect(dialog()).toBeNull();
    saveScore.mockImplementation(real);
    await click(button("Retry"));
    expect(host.querySelector(".pj-save")?.textContent).toBe("Saved");
    await click(backButton());
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t1");
    expect(onError).not.toHaveBeenCalled();
  });

  it("leaves without it when they say so, and doesn't nag afterwards", async () => {
    networkDown();
    await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
    await click(backButton());
    const tries = saveScore.mock.calls.length;

    await click(button("Leave anyway"));
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t1");
    expect(saveScore.mock.calls.length).toBe(tries);
    expect(onError).not.toHaveBeenCalled();
  });

  it("says so when a save fails after the sheet is gone", async () => {
    networkDown();
    await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
    // The browser's own Back, which doesn't go through the sheet's button.
    await act(async () => {
      window.history.pushState(null, "", "/ck?s=projects&proj=p1&team=t1");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await settle();

    expect(host.querySelector("h1")?.textContent).toBe("Team 1");
    expect(onError).toHaveBeenCalledTimes(1);
    const message = String((onError.mock.calls.at(-1)?.[0] as Error | undefined)?.message);
    expect(message).toContain("Team 1");
    expect(message).toContain("Robustness");
    expect(message).toContain("Network down");
  });

  describe("when a save never answers", () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const hang = () => saveScore.mockImplementation(() => new Promise<ProjectScore>(() => undefined));

    it("waits a while, then goes", async () => {
      hang();
      await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
      await click(backButton());
      expect(window.location.search).toBe(SHEET);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      await settle();
      expect(window.location.search).toBe("?s=projects&proj=p1&team=t1");
      expect(dialog()).toBeNull();
    });

    it("still asks when something had already failed", async () => {
      networkDown();
      await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
      hang();
      await click(backButton());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      await settle();
      expect(window.location.search).toBe(SHEET);
      expect(dialog()?.textContent).toContain("Robustness");
    });
  });

  it("doesn't bring a removed grader back by saving on the way out", async () => {
    networkDown();
    await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
    await click(button("Remove grader"));
    const tries = saveScore.mock.calls.length;

    await click(dialog()!.querySelector(".fv-dialogbtns .danger") as Element);
    expect(clearGrading).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", slot: 1 });
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t1");
    expect(saveScore.mock.calls.length).toBe(tries);
  });
});

// A grader who taps a team by mistake isn't stuck grading it.
describe("giving a slot back", () => {
  const backTo = (team: string) => host.querySelector(`[aria-label="Back to ${team}"]`) as Element;
  const dialog = () => host.querySelector(".fv-dialog") as HTMLElement | null;
  const graderRows = () =>
    [...host.querySelectorAll(".pj-grader")].map((g) => g.className.replace(/.*pj-grader /, ""));

  beforeEach(() => {
    // A one-off answer a test didn't use up must not carry into the next.
    releaseGrading.mockReset();
    releaseGrading.mockImplementation(async () => true);
  });

  it("lets go of a slot when they tap a score, tap it back, and leave", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    const five = () => section("Robustness").querySelector(".pj-opt.s5") as Element;
    await click(five());
    await click(five());
    // While they're on it, it's theirs.
    expect(button("Remove grader")).toBeTruthy();

    await click(backTo("Team 1"));
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t1");
    // Only while it's still under their name and the database has nothing on it.
    expect(releaseGrading).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", slot: 1 }, "Will");
    expect(graderRows()).toEqual(["empty", "empty"]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("keeps the slot when something is still on the sheet", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    await click(section("Robustness").querySelector(".pj-opt.s4") as Element);
    await click(backTo("Team 1"));
    expect(releaseGrading).not.toHaveBeenCalled();
    expect(graderRows()).toEqual(["started", "empty"]);
  });

  it("keeps the slot when the database says something landed meanwhile", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    releaseGrading.mockResolvedValueOnce(false);
    const five = () => section("Robustness").querySelector(".pj-opt.s5") as Element;
    await click(five());
    await click(five());
    await click(backTo("Team 1"));
    expect(releaseGrading).toHaveBeenCalledTimes(1);
    // Kept, but with nothing on it it doesn't read as someone grading.
    expect(graderRows()).toEqual(["empty", "empty"]);
    expect(host.querySelector(".pj-gradername")?.textContent).toContain("Will");
  });

  it("never lets go of a slot that was open before they looked", async () => {
    // Kelly's slot on Team 2: open, nothing scored.
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2&slot=2");
    await mount();
    await click(backTo("Team 2"));
    expect(releaseGrading).not.toHaveBeenCalled();
    // Still Kelly's, though with nothing on it it isn't in progress.
    expect(graderRows()).toEqual(["done", "empty"]);
    expect(host.querySelectorAll(".pj-gradername")[1]?.textContent).toContain("Kelly");
  });

  it("removes a grader who hasn't scored anything without asking", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2&slot=2");
    await mount();
    await click(button("Remove grader"));
    expect(dialog()).toBeNull();
    expect(releaseGrading).toHaveBeenCalledWith({ projectId: "p1", teamId: "t2", slot: 2 });
    expect(clearGrading).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t2");
    expect(graderRows()).toEqual(["done", "empty"]);
  });

  it("asks before removing a grader with scores, and says whose", async () => {
    snapshot.scores.push(row("t2", 2, "rob", 3, "Wobbly"));
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2&slot=2");
    await mount();
    await click(button("Remove grader"));
    expect(dialog()?.textContent).toContain("Remove Kelly as Grader 2 for Team 2?");

    await click(button("Cancel"));
    expect(clearGrading).not.toHaveBeenCalled();

    await click(button("Remove grader"));
    await click(dialog()!.querySelector(".fv-dialogbtns .danger") as Element);
    expect(clearGrading).toHaveBeenCalledWith({ projectId: "p1", teamId: "t2", slot: 2 });
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t2");
    expect(graderRows()).toEqual(["done", "empty"]);
  });

  it("asks after all when an empty-looking sheet turns out not to be", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2&slot=2");
    await mount();
    releaseGrading.mockResolvedValueOnce(false);
    await click(button("Remove grader"));
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t2&slot=2");
    expect(dialog()?.textContent).toContain("Remove Kelly as Grader 2 for Team 2?");
  });

  it("can't remove a grader who's done", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2&slot=1");
    await mount();
    expect(buttons().some((b) => b.textContent?.includes("Remove grader"))).toBe(false);
  });
});

describe("a measured category", () => {
  // Time is timed: graders type the seconds, and pick the bucket it falls in.
  const measureTime = () => {
    snapshot.categories[1] = { ...snapshot.categories[1], kind: "measured", unit: "seconds" };
  };
  const number = () => section("Time").querySelector(".pj-measurein") as HTMLInputElement;
  const notes = () => section("Time").querySelector("textarea") as HTMLTextAreaElement;

  beforeEach(measureTime);

  it("takes the number with its unit already there, and lets it stand in for the reason", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    expect(section("Time").querySelector(".pj-unit")?.textContent).toBe("seconds");
    expect(number().getAttribute("aria-label")).toBe("Time in seconds");
    // Old reasons aren't offered: here the number is the point.
    expect(section("Time").querySelector(".pj-reuse")).toBeNull();

    await click(section("Time").querySelector(".pj-opt.s4") as Element);
    await typeInto(number(), "18.4");
    await blur(number());
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "time", { score: 4, reason: "", value: 18.4 });

    await click(section("Robustness").querySelector(".pj-opt.s5") as Element);
    // A scale's write still carries no number.
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "rob", { score: 5, reason: "" });
    const why = section("Robustness").querySelector("textarea") as HTMLTextAreaElement;
    await typeInto(why, "Solid");
    await blur(why);
    expect(host.querySelector(".pj-left")?.textContent).toBe("2 of 2 categories complete");

    await click(button(/Mark done/));
    expect(setGradingDone).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", slot: 1 }, true);
    expect(onError).not.toHaveBeenCalled();
    // Done: the number, as it's said.
    expect(section("Time").querySelector(".pj-measureread")?.textContent).toBe("18.4 seconds");
    expect(number()).toBeNull();
  });

  it("needs a number or a reason, and takes only a number", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    await click(section("Time").querySelector(".pj-opt.s1") as Element);
    await click(button(/Mark done/));
    expect(setGradingDone).not.toHaveBeenCalled();
    expect(section("Time").textContent).toContain("Type in the measurement, or say why there isn't one.");

    await typeInto(number(), "18a");
    expect(number().value).toBe("");
    await typeInto(number(), "18,4");
    expect(number().value).toBe("18.4");
    await typeInto(number(), "18.");
    expect(number().value).toBe("18.");
    await typeInto(number(), "");
    await blur(number());

    // The run never finished: no number, and the reason says so.
    await typeInto(notes(), "Stalled at the ramp");
    await blur(notes());
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "time", {
      score: 1,
      reason: "Stalled at the ramp",
      value: null,
    });
    expect(section("Time").textContent).not.toContain("Type in the measurement");
  });

  it("shows a number another phone saved", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    await elsewhere((s) => {
      s.gradings.push({ ...s.gradings[0], team_id: "t1", slot: 1, done_at: null, grader_name: "Will" });
      s.scores.push(row("t1", 1, "time", 4, "", 19.2));
    });
    expect(number().value).toBe("19.2");
  });

  it("shows the team's average number, and each done grader's", async () => {
    snapshot.scores[1] = { ...snapshot.scores[1], value: 18.4 };
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2");
    await mount();
    expect(host.querySelector(".pj-avgmeasure")?.textContent).toBe("18.4 seconds");
    expect(host.querySelector(".pj-grader.done")?.textContent).toContain("Done · 9 / 10 · 18.4 seconds");
  });
});

describe("making a category measured", () => {
  const card = (name: string) =>
    [...host.querySelectorAll(".te-catcard")].find(
      (c) => (c.querySelector(".te-catname") as HTMLTextAreaElement | null)?.value === name,
    ) as HTMLElement;
  const kind = (name: string, label: string) =>
    [...card(name).querySelectorAll(".pj-kindseg button")].find((b) => b.textContent === label) as HTMLElement;
  const dialog = () => host.querySelector(".fv-dialog") as HTMLElement | null;

  it("sets a unit for the graders, and saves it with the rubric", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&edit=edit");
    await mount();
    expect(kind("Time", "Score").getAttribute("aria-pressed")).toBe("true");
    expect(card("Time").querySelector(".pj-unitin")).toBeNull();

    await click(kind("Time", "Score + number"));
    const unit = card("Time").querySelector(".pj-unitin") as HTMLInputElement;
    await typeInto(unit, "seconds");
    await click(button("Save"));
    expect(saveCategories).toHaveBeenCalledWith(
      "p1",
      [
        expect.objectContaining({ id: "rob", kind: "scale" }),
        expect.objectContaining({ id: "time", kind: "measured", unit: "seconds" }),
      ],
      snapshot.categories,
    );
  });

  it("warns that turning it back needs reasons again, when a done grading gave only a number", async () => {
    snapshot.categories[1] = { ...snapshot.categories[1], kind: "measured", unit: "seconds" };
    snapshot.scores[1] = { ...snapshot.scores[1], reason: "", value: 18.4 };
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&edit=edit");
    await mount();
    expect((card("Time").querySelector(".pj-unitin") as HTMLInputElement).value).toBe("seconds");

    await click(kind("Time", "Score"));
    await click(button("Save"));
    expect(saveCategories).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain(
      "Time will need a reason again, not just a number. 1 done grading goes back to in progress until it has one.",
    );
    await click(dialog()!.querySelector(".fv-btn.primary") as Element);
    expect(saveCategories).toHaveBeenCalledWith(
      "p1",
      [expect.objectContaining({ id: "rob" }), expect.objectContaining({ id: "time", kind: "scale" })],
      snapshot.categories,
    );
  });
});

// "In progress" means someone is grading: it's what tells the room a team is covered.
describe("a grader in progress", () => {
  const dialog = () => host.querySelector(".fv-dialog") as HTMLElement | null;
  const graderRows = () =>
    [...host.querySelectorAll(".pj-grader")].map((g) => g.className.replace(/.*pj-grader /, ""));
  const reset = (slot: number) => host.querySelector(`[aria-label="Reset Grader ${slot}"]`);

  beforeEach(() => {
    clearGrading.mockClear();
  });

  it("isn't one who opened a slot and left nothing on it", async () => {
    // Kelly's slot on Team 2 is open, with a score tapped and tapped back.
    snapshot.scores.push(row("t2", 2, "rob", null, ""));
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2");
    await mount();
    expect(graderRows()).toEqual(["done", "empty"]);
    expect(reset(2)).toBeNull();

    await click(host.querySelector('[aria-label="Back to Project fair"]') as Element);
    expect(host.querySelector('[aria-label="Team 2, Kelly: not started"]')).toBeTruthy();
  });

  it("is one with a score or a reason, and can be reset after asking", async () => {
    snapshot.scores.push(row("t2", 2, "rob", 3, "Wobbly"));
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2");
    await mount();
    expect(graderRows()).toEqual(["done", "started"]);
    expect(reset(1)).toBeNull();

    await click(reset(2) as Element);
    expect(dialog()?.textContent).toContain("Reset Kelly's grading of Team 2?");
    await click(button("Cancel"));
    expect(clearGrading).not.toHaveBeenCalled();

    await click(reset(2) as Element);
    await click(dialog()!.querySelector(".fv-dialogbtns .danger") as Element);
    expect(clearGrading).toHaveBeenCalledWith({ projectId: "p1", teamId: "t2", slot: 2 });
    expect(dialog()).toBeNull();
    expect(graderRows()).toEqual(["done", "empty"]);
  });

  it("can't be reset by someone who can't grade", async () => {
    snapshot.scores.push(row("t2", 2, "rob", 3, "Wobbly"));
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t2");
    await mount(facultyData(false, false));
    expect(reset(2)).toBeNull();
  });
});

describe("the leaderboard", () => {
  const measureTime = () => {
    snapshot.categories[1] = { ...snapshot.categories[1], kind: "measured", unit: "seconds" };
  };
  /** Each row as [place, team, time]. */
  const board = () =>
    [...host.querySelectorAll(".pj-lbrow")].map((r) => [
      r.querySelector(".pj-lbpos")?.textContent,
      r.querySelector(".pj-lbname")?.textContent,
      r.querySelector(".pj-lbtime")?.textContent,
    ]);
  const tab = (name: string) =>
    [...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name) as HTMLElement | undefined;

  it("isn't there without a measured category to rank by", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&board=1");
    await mount();
    expect(tab("Leaderboard")).toBeUndefined();
    expect(host.querySelector(".pj-teams")).not.toBeNull();
  });

  it("ranks the teams by the average of their graders' numbers, with the unit, and nothing else on the page", async () => {
    measureTime();
    // Team 2: Will is done with 18.4; Kelly is still grading and has typed 18.6.
    snapshot.scores[1] = { ...snapshot.scores[1], value: 18.4 };
    snapshot.scores.push(row("t2", 2, "time", 4, "", 18.6));
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1");
    await mount();
    expect(tab("Teams")?.getAttribute("aria-selected")).toBe("true");

    await click(tab("Leaderboard")!);
    expect(window.location.search).toBe("?s=projects&proj=p1&board=1");
    expect(board()).toEqual([
      ["1", "Team 2", "18.5seconds"],
      ["", "Team 1", "–"],
    ]);
    expect(host.querySelector(".pj-lbrow")?.className).toContain("gold");
    // The title stays; the buttons and the "Out of" line are for the teams tab.
    expect(host.querySelector(".pj-h1")?.textContent).toBe("Project fair");
    expect(host.querySelector(".pj-sub")).toBeNull();
    expect(buttons().some((b) => /Download results|Edit/.test(b.textContent ?? ""))).toBe(false);

    await click(tab("Teams")!);
    expect(window.location.search).toBe("?s=projects&proj=p1");
    expect(host.querySelector(".pj-lb")).toBeNull();
    expect(button("Download results")).toBeTruthy();
  });

  it("opens straight to the board from its link, and says DNF for a team scored with no number", async () => {
    measureTime();
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&board=1");
    await mount();
    // Team 2's done grader scored Time with a reason and no number.
    expect(board()).toEqual([
      ["", "Team 2", "DNF"],
      ["", "Team 1", "–"],
    ]);
  });

  it("lights up a time as it comes in from a grader's phone, then lets it settle", async () => {
    measureTime();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      window.history.replaceState(null, "", "/ck?s=projects&proj=p1&board=1");
      await mount();
      expect(host.querySelector(".pj-lbrow.fresh")).toBeNull();

      await elsewhere((s) => {
        s.gradings.push({ ...s.gradings[1], team_id: "t1", slot: 1, grader_name: "Will" });
        s.scores.push(row("t1", 1, "time", 5, "", 21.07));
      });
      expect(board()[0]).toEqual(["1", "Team 1", "21.07seconds"]);
      const lit = host.querySelector(".pj-lbrow.fresh");
      expect(lit?.querySelector(".pj-lbname")?.textContent).toBe("Team 1");
      expect(lit?.querySelector(".pj-lbnew")?.textContent).toBe("NEW");

      await act(async () => {
        vi.advanceTimersByTime(FRESH_MS);
      });
      expect(host.querySelector(".pj-lbrow.fresh")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes full screen with a heading, and Escape brings it back", async () => {
    measureTime();
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&board=1");
    await mount();
    await click(host.querySelector('button[aria-label="Full screen"]')!);
    expect(host.querySelector(".pj-lbbox.full .pj-lbtitle")?.textContent).toBe("Project fair · Time");

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(host.querySelector(".pj-lbbox.full")).toBeNull();
    expect(host.querySelector(".pj-lb")).not.toBeNull();

    await click(host.querySelector('button[aria-label="Full screen"]')!);
    await click(host.querySelector('button[aria-label="Leave full screen"]')!);
    expect(host.querySelector(".pj-lbbox.full")).toBeNull();
  });

  it("ranks by one measured category at a time when there are several", async () => {
    measureTime();
    snapshot.categories[0] = { ...snapshot.categories[0], name: "Distance", kind: "measured", unit: "cm" };
    snapshot.scores[0] = { ...snapshot.scores[0], value: 140 };
    snapshot.scores[1] = { ...snapshot.scores[1], value: 18.4 };
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&board=1");
    await mount();
    const rankBy = host.querySelector('[aria-label="Rank by"]') as HTMLElement;
    expect([...rankBy.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Distance", "Time"]);
    expect(board()[0]).toEqual(["1", "Team 2", "140cm"]);

    await click(button("Time"));
    expect(board()[0]).toEqual(["1", "Team 2", "18.4seconds"]);
  });
});

describe("releasing results to students", () => {
  const dialog = () => host.querySelector('[role="alertdialog"]') as HTMLElement | null;
  const sub = () => host.querySelector(".pj-sub")?.textContent ?? "";

  it("asks first, says which teams have nothing done, then releases", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1");
    await mount();
    expect(sub()).toBe("Out of 10 · Results not released to students");

    await click(button("Release results"));
    expect(setProjectReleased).not.toHaveBeenCalled();
    // Team 2 has Will's done grading; Team 1 has nothing.
    expect(dialog()?.textContent).toContain("1 of 2 teams has no grading done yet");
    expect(dialog()?.textContent).toContain("not who gave it");
    // Releasing is also what shows students the rubric.
    expect(dialog()?.textContent).toContain("Students see the rubric");

    const confirm = [...dialog()!.querySelectorAll("button")].find((b) => b.textContent === "Release results")!;
    await click(confirm);
    expect(setProjectReleased).toHaveBeenCalledWith("p1", true);
    expect(dialog()).toBeNull();
    expect(sub()).toMatch(/^Out of 10 · Results released to students \S+/);
    expect(button("Hide results")).toBeTruthy();
  });

  it("hides them again without asking", async () => {
    snapshot.project.released_at = "2026-11-02T15:00:00Z";
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1");
    await mount();
    await click(button("Hide results"));
    expect(dialog()).toBeNull();
    expect(setProjectReleased).toHaveBeenCalledWith("p1", false);
    expect(sub()).toBe("Out of 10 · Results not released to students");
  });

  it("shows a TF whether they're out, with no button to change it", async () => {
    snapshot.project.released_at = "2026-11-02T15:00:00Z";
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1");
    await mount(facultyData(true, false));
    expect(sub()).toMatch(/Results released to students/);
    expect(buttons().some((b) => /Release results|Hide results/.test(b.textContent ?? ""))).toBe(false);
  });

  it("says so on the project's card in the list", async () => {
    snapshot.project.released_at = "2026-11-02T15:00:00Z";
    await mount();
    expect(button(/Project fair/).textContent).toContain("Results released");
  });

  it("passes on what the database says when it refuses", async () => {
    setProjectReleased.mockRejectedValueOnce(new Error("Only the instructor can release a project's results."));
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1");
    await mount();
    await click(button("Release results"));
    await click([...dialog()!.querySelectorAll("button")].find((b) => b.textContent === "Release results")!);
    expect(onError).toHaveBeenCalledWith(new Error("Only the instructor can release a project's results."));
    expect(sub()).toBe("Out of 10 · Results not released to students");
  });
});
