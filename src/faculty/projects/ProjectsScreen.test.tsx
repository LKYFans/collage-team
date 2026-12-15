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
/** The same channel saying changes now flow to it, so a test can play a slow join. */
let listening: (() => void) | null = null;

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
    v: { score: number | null; reason: string; value?: number | null; met?: boolean | null },
  ): Promise<ProjectScore> => ({
    project_id: k.projectId,
    team_id: k.teamId,
    slot: k.slot,
    category_id: categoryId,
    score: v.score,
    reason: v.reason,
    value: v.value ?? null,
    met: v.met ?? null,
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
const createProject = vi.fn(async (input: { title: string }, _categories: unknown[]) => ({
  ...snapshot.project,
  id: "p2",
  title: input.title,
}));
const updateProject = vi.fn(async () => undefined);
const setProjectReleased = vi.fn(async (_id: string, on: boolean) => ({
  ...snapshot.project,
  released_at: on ? "2026-11-02T15:00:00Z" : null,
}));

vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return {
    ...real,
    listProjects,
    loadProject,
    saveGraderName,
    saveScore,
    setGradingDone,
    watchProject: vi.fn((_: string, onChange: () => void, onLive?: () => void) => {
      live = onChange;
      listening = onLive ?? null;
      return () => {
        live = null;
        listening = null;
      };
    }),
    clearGrading,
    releaseGrading,
    saveCategories,
    createProject,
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
      description: "",
      graders_per_team: 2,
      team_set_id: null,
      position: 0,
      released_at: null,
      created_at: "",
      updated_at: "",
    },
    categories: [
      { id: "rob", project_id: "p1", position: 0, name: "Robustness", levels: levels("Robust"), kind: "scale", unit: "", guidance: "", weight: null, staff_only: false, caps_category: null, cap_score: null, created_at: "" },
      { id: "time", project_id: "p1", position: 1, name: "Time", levels: levels("Time"), kind: "scale", unit: "", guidance: "", weight: null, staff_only: false, caps_category: null, cap_score: null, created_at: "" },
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
        met: null,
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
        met: null,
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
  met: null,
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

  it("catches up on a write made while its channel was still joining, once the channel hears changes", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    // Another phone saves before this copy's channel is listening: no change arrives for it.
    snapshot.gradings.push({ project_id: "p1", team_id: "t1", slot: 1, grader_name: "Will", done_at: null, updated_by: "u1", updated_at: "" });
    snapshot.scores.push(row("t1", 1, "rob", 2, "Saved while this copy joined"));
    expect(section("Robustness").querySelector(".pj-opt.s2")?.getAttribute("aria-checked")).not.toBe("true");

    await act(async () => {
      listening?.();
      await new Promise((r) => setTimeout(r, 350));
    });
    await settle();
    expect(section("Robustness").querySelector(".pj-opt.s2")?.getAttribute("aria-checked")).toBe("true");
    expect((section("Robustness").querySelector("textarea") as HTMLTextAreaElement).value).toBe("Saved while this copy joined");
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
    expect(dialog()?.textContent).toContain("Each student will see the rubric");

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

// A panel of judges (0067): requirements met or not, a box for notes, what to
// look for, weights, and a requirement that caps a score while it isn't met.
describe("a panel's rubric", () => {
  const PLAIN = { guidance: "", weight: null, staff_only: false, caps_category: null, cap_score: null };
  const panel = () => {
    snapshot.categories = [
      { ...snapshot.categories[0], ...PLAIN, id: "rob", name: "Grounding", weight: 60, guidance: "Cites the dossier." },
      { ...snapshot.categories[1], ...PLAIN, id: "time", name: "Design", weight: 40 },
      {
        ...snapshot.categories[1],
        ...PLAIN,
        id: "cite",
        position: 2,
        name: "No fabricated citation",
        kind: "check",
        levels: ["", "", "", "", ""],
        caps_category: "rob",
        cap_score: 2,
      },
      {
        ...snapshot.categories[1],
        ...PLAIN,
        id: "qs",
        position: 3,
        name: "Questions asked",
        kind: "note",
        levels: ["", "", "", "", ""],
        staff_only: true,
      },
    ];
  };
  beforeEach(panel);

  it("takes met or not met, needs a reason when it isn't, and holds a capped score down", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&team=t1&slot=1");
    await mount();
    // What to look for, under the name; a judges-only box says so.
    expect(section("Grounding").querySelector(".pj-guidance")?.textContent).toBe("Cites the dossier.");
    expect(section("Questions asked").querySelector(".pj-staffonlytag")?.textContent).toBe("Judges only");
    // The notes box asks for nothing: three to complete, not four.
    expect(host.querySelector(".pj-left")?.textContent).toBe("0 of 3 categories complete");

    await click(section("Grounding").querySelector(".pj-opt.s4") as Element);
    await click(section("Design").querySelector(".pj-opt.s5") as Element);
    for (const name of ["Grounding", "Design"]) {
      const why = section(name).querySelector("textarea") as HTMLTextAreaElement;
      await typeInto(why, "Fine");
      await blur(why);
    }
    // Weighted: 60% at 4/5 and 40% at 5/5.
    expect(host.querySelector(".pj-running")?.textContent).toBe("9 / 10 · 88%");

    // Not met: saved as a verdict, no score.
    const verdict = (label: string) =>
      [...section("No fabricated citation").querySelectorAll(".pj-verdictbtn")].find(
        (b) => b.textContent?.trim() === label,
      ) as HTMLButtonElement;
    await click(verdict("Not met"));
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "cite", { score: null, reason: "", met: false });
    // Grounding's 4 is now above the cap: 3 to 5 can't be picked, the 4 can only come down.
    expect(section("Grounding").textContent).toContain("Lower this to 2 or less: “No fabricated citation” isn't met.");
    expect((section("Grounding").querySelector(".pj-opt.s5") as HTMLButtonElement).disabled).toBe(true);
    expect((section("Grounding").querySelector(".pj-opt.s3") as HTMLButtonElement).disabled).toBe(true);
    expect((section("Grounding").querySelector(".pj-opt.s4") as HTMLButtonElement).disabled).toBe(false);

    await click(button(/Mark done/));
    expect(setGradingDone).not.toHaveBeenCalled();
    expect(section("No fabricated citation").textContent).toContain("Say why it isn’t met before marking it done.");

    const why = section("No fabricated citation").querySelector("textarea") as HTMLTextAreaElement;
    await typeInto(why, "Source 12 doesn't say that");
    await blur(why);
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "cite", {
      score: null,
      reason: "Source 12 doesn't say that",
      met: false,
    });
    await click(section("Grounding").querySelector(".pj-opt.s2") as Element);
    expect(section("Grounding").textContent).toContain("At most 2 while “No fabricated citation” isn't met.");

    // The notes box: free text, saved like a reason.
    const box = section("Questions asked").querySelector("textarea") as HTMLTextAreaElement;
    await typeInto(box, "Q1 to Ada, Q2 to Bo");
    await blur(box);
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "qs", { score: null, reason: "Q1 to Ada, Q2 to Bo" });

    await click(button(/Mark done/));
    expect(setGradingDone).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", slot: 1 }, true);
    expect(onError).not.toHaveBeenCalled();
  });

  it("shows a team's percentage, each requirement's verdicts and the judges' notes", async () => {
    snapshot.scores = [
      row("t2", 1, "rob", 2, "Loose"),
      row("t2", 1, "time", 5, "Clear"),
      { ...row("t2", 1, "cite", null, "Source 12"), met: false },
      row("t2", 1, "qs", null, "Q1 to Cy"),
    ];
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1");
    await mount();
    const team2 = host.querySelectorAll(".pj-teamrow")[1] as HTMLElement;
    // 60% × 2/5 + 40% × 5/5.
    expect(team2.querySelector(".pj-teamscore")?.textContent).toBe("64%1 not met");
    expect(host.querySelector(".pj-topbar, h1")?.closest(".pj")?.textContent).toContain(
      "Weighted percentage (out of 10 points)",
    );

    await click(team2.querySelector(".pj-teamopen") as Element);
    expect(host.querySelector(".pj-big")?.textContent).toBe("64%");
    expect(host.querySelector(".pj-checks li")?.textContent).toBe("No fabricated citationNot met");
    expect(host.querySelector(".pj-grader.done")?.textContent).toContain("Done · 7 / 10 · 64% · 1 not met");
    const notes = section("Questions asked");
    expect(notes.textContent).toContain("Judges only");
    expect(notes.textContent).toContain("Will");
    expect(notes.textContent).toContain("Q1 to Cy");
  });

  it("warns that a new cap reopens a done grading scored above it", async () => {
    snapshot.categories[2] = { ...snapshot.categories[2], caps_category: null, cap_score: null };
    snapshot.scores = [
      row("t2", 1, "rob", 5, "Great"),
      row("t2", 1, "time", 4, "Good"),
      { ...row("t2", 1, "cite", null, "Made up"), met: false },
    ];
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&edit=edit");
    await mount();
    const card = [...host.querySelectorAll(".te-catcard")].find(
      (c) => (c.querySelector(".te-catname") as HTMLTextAreaElement).value === "No fabricated citation",
    ) as HTMLElement;
    // A requirement has no levels and no weight; it can cap a score.
    expect(card.querySelector(".te-levels")).toBeNull();
    expect(card.querySelector(".pj-weightin")).toBeNull();
    const target = card.querySelector(".pj-capsel") as HTMLSelectElement;
    expect([...target.options].map((o) => o.textContent)).toEqual([
      "no cap on any score",
      "cap Grounding",
      "cap Design",
    ]);
    await act(async () => {
      target.value = "rob";
      target.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(button("Save"));
    expect(saveCategories).not.toHaveBeenCalled();
    expect(host.querySelector(".fv-dialog")?.textContent).toContain(
      "1 done grading goes back to in progress: with these changes it isn't complete",
    );
    await click(host.querySelector(".fv-dialog .fv-btn.primary") as Element);
    expect(saveCategories).toHaveBeenCalledWith(
      "p1",
      expect.arrayContaining([expect.objectContaining({ id: "cite", caps_category: "rob", cap_score: 2 })]),
      snapshot.categories,
    );
  });

  it("adds a notes box without reopening anything", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&edit=edit");
    await mount();
    await click(button(/Notes for judges/));
    const cards = [...host.querySelectorAll(".te-catcard")];
    const last = cards[cards.length - 1] as HTMLElement;
    expect(last.classList.contains("note")).toBe(true);
    await typeInto(last.querySelector(".te-catname") as HTMLTextAreaElement, "Live news item");
    await click(last.querySelector(".pj-staffonly input") as Element);
    await click(button("Save"));
    // Team 2's done grading stays done: nothing to ask about.
    expect(host.querySelector(".fv-dialog")).toBeNull();
    expect(saveCategories).toHaveBeenCalledWith(
      "p1",
      expect.arrayContaining([expect.objectContaining({ name: "Live news item", kind: "note", staff_only: true })]),
      snapshot.categories,
    );
  });
});

describe("what the project is about (0073)", () => {
  const about = () => host.querySelector('textarea[aria-label="What the project is about"]') as HTMLTextAreaElement;

  it("a new project saves what it's about, and says what it's for", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&edit=new");
    await mount();
    expect(host.textContent).toContain("Collage adds a student’s chats that match this to their record");
    await typeInto(host.querySelector('input[aria-label="Project title"]') as HTMLInputElement, "Demo Day");
    await typeInto(about(), "Teams advise a software company on pricing generative AI.");
    await click(button("Create"));
    expect(createProject.mock.calls[0][0]).toMatchObject({
      title: "Demo Day",
      description: "Teams advise a software company on pricing generative AI.",
    });
  });

  it("editing writes it only when it changed", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&edit=edit");
    await mount();
    expect(about().value).toBe("");
    await click(button("Save"));
    expect(updateProject).toHaveBeenCalledTimes(1);
    expect(Object.keys((updateProject.mock.calls[0] as unknown[])[1] as object)).not.toContain("description");

    act(() => root.unmount());
    root = createRoot(host);
    vi.clearAllMocks();
    // Saving went back to the project; open the editor again.
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1&edit=edit");
    await mount();
    await typeInto(about(), "Seats or resolutions?");
    await click(button("Save"));
    expect((updateProject.mock.calls[0] as unknown[])[1]).toMatchObject({ description: "Seats or resolutions?" });
  });
});

describe("starting a new project", () => {
  it("starts from a project fair, or from MG486's panel of judges", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&edit=new");
    await mount();
    const pick = (name: string) =>
      [...host.querySelectorAll(".pj-template")].find((b) => b.querySelector(".pj-templatename")?.textContent === name) as HTMLElement;
    expect(pick("Project fair").getAttribute("aria-checked")).toBe("true");
    expect(host.querySelectorAll(".te-catcard")).toHaveLength(4);

    await click(pick("Panel of judges (MG486)"));
    expect(host.querySelectorAll(".te-catcard.scale")).toHaveLength(5);
    expect(host.querySelectorAll(".te-catcard.check")).toHaveLength(7);
    expect(host.querySelectorAll(".te-catcard.note")).toHaveLength(5);
    expect((host.querySelector('input[aria-label="Graders per team"]') as HTMLInputElement).value).toBe("3");
    expect(host.textContent).toContain("Out of 25 · weighted, adding up to 100%");

    // Written on: changing the template now asks first.
    await typeInto(host.querySelector('input[aria-label="Project title"]') as HTMLInputElement, "Demo Day");
    const first = host.querySelector(".te-catcard .te-catname") as HTMLTextAreaElement;
    await typeInto(first, "Frameworks");
    await click(pick("Project fair"));
    expect(host.querySelector(".fv-dialog")?.textContent).toContain("Start from Project fair?");
    await click(host.querySelector(".fv-dialog .fv-btn.ghost, .fv-dialog .fv-btn.outline") as Element);
    expect(host.querySelectorAll(".te-catcard")).toHaveLength(17);

    await click(button("Create"));
    expect(createProject).toHaveBeenCalledTimes(1);
    const [input, cats] = createProject.mock.calls[0] as unknown as [
      { title: string; gradersPerTeam: number },
      { id: string; name: string; kind: string; caps_category: string | null; cap_score: number | null }[],
    ];
    expect(input).toMatchObject({ title: "Demo Day", gradersPerTeam: 3 });
    const grounding = cats.find((c) => c.name === "Grounding and provenance");
    expect(cats.find((c) => c.name === "No fabricated or misattributed citation")).toMatchObject({
      kind: "check",
      caps_category: grounding?.id,
      cap_score: 2,
    });
  });
});
