// The team set builder: a new set is a new arrangement.
//
// Kelly's feedback, in order: "+ New set" re-copied set 1 (it auto-formed the
// roster into teams of 4, which looked exactly like the set she had) and then
// everything else carried on editing set 1. A new set now starts blank — or, on
// purpose, as a copy — is called New Set, can be renamed, and the class moves
// onto it only when she says so.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Student, TeamSet, TeamWithMembers } from "./types";

const set = (id: string, name: string | null, created: string): TeamSet => ({
  id,
  course_id: "c1",
  activity_id: null,
  name,
  team_size: 4,
  locked: false,
  created_at: created,
});
const student = (n: number): Student => ({
  id: `s${n}`,
  course_id: "c1",
  name: `Student ${n}`,
  email: null,
  avatar_tint: null,
  position: n,
  created_at: "",
});
const roster = [1, 2, 3, 4].map(student);

let sets: TeamSet[] = [];
const teamsOf: Record<string, TeamWithMembers[]> = {};
const listTeamSets = vi.fn(async () => sets);
const listTeams = vi.fn(async (id: string) => teamsOf[id] ?? []);
const createTeamSet = vi.fn(async (input: { name?: string }) => {
  const made = set("made", input.name ?? null, "2026-10-09");
  sets = [...sets, made];
  return made;
});
const createTeam = vi.fn(async (setId: string, name: string, position: number) => ({
  id: `${setId}-${name}`,
  team_set_id: setId,
  name,
  position,
  created_at: "",
}));
const moveStudents = vi.fn(async () => undefined);
const autoFormTeams = vi.fn(async () => undefined);
const setCurrentTeamSet = vi.fn(async () => undefined);
const renameTeamSet = vi.fn(async () => undefined);
const setActivityTeamSet = vi.fn(async () => undefined);
const setProjectTeamSet = vi.fn(async () => undefined);
vi.mock("@/projects/data", () => ({ setProjectTeamSet }));

vi.mock("./data", async (importOriginal) => {
  const real = await importOriginal<typeof import("./data")>();
  return {
    ...real,
    listTeamSets,
    listTeams,
    createTeamSet,
    createTeam,
    moveStudents,
    autoFormTeams,
    setCurrentTeamSet,
    renameTeamSet,
    setActivityTeamSet,
    countOneTeamResults: vi.fn(async () => 0),
    countTeamResults: vi.fn(async () => 0),
    deleteTeam: vi.fn(async () => undefined),
    deleteTeamSet: vi.fn(async () => undefined),
    renameTeam: vi.fn(async () => undefined),
    setTeamSetLocked: vi.fn(async () => undefined),
    setTeamSetSize: vi.fn(async () => undefined),
  };
});
vi.mock("./purge", () => ({
  deleteTeamResourceObjects: vi.fn(async () => undefined),
  deleteTeamStorage: vi.fn(async () => undefined),
}));
vi.mock("./resources", () => ({ countResourcesForTeams: vi.fn(async () => 0) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { TeamsPillar } = await import("./TeamsPillar");

let host: HTMLDivElement;
let root: Root;
const refresh = vi.fn(async () => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  sets = [set("fall", "Fall teams", "2026-09-01")];
  teamsOf.fall = [
    { id: "t1", team_set_id: "fall", name: "Team 1", position: 0, created_at: "", members: [roster[0], roster[1]] },
    { id: "t2", team_set_id: "fall", name: "Team 2", position: 1, created_at: "", members: [roster[2], roster[3]] },
  ];
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function mount(currentSetId: string | null = "fall") {
  await act(async () => {
    root.render(
      <TeamsPillar courseId="c1" roster={roster} activities={[]} refresh={refresh} currentSetId={currentSetId} />,
    );
  });
}

const button = (text: string) =>
  Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === text)!;
const pills = () => Array.from(host.querySelectorAll(".t-pill")).map((p) => p.textContent);
const click = (el: HTMLElement) => act(async () => el.click());

describe("TeamsPillar · sets", () => {
  it("opens on the set in use, and says it is the one in use", async () => {
    await mount();
    expect(pills()).toEqual(["Fall teams · in use", "+ New set"]);
    expect(host.textContent).toContain("In use.");
  });

  it("makes a new set blank by default, called New Set, without forming any teams or moving the class", async () => {
    await mount();
    await click(button("+ New set"));
    const name = host.querySelector<HTMLInputElement>('input[aria-label="New set name"]')!;
    expect(name.value).toBe("New Set");
    await click(button("Create set"));
    expect(createTeamSet).toHaveBeenCalledWith(expect.objectContaining({ name: "New Set" }));
    expect(autoFormTeams).not.toHaveBeenCalled();
    expect(createTeam).not.toHaveBeenCalled();
    expect(setCurrentTeamSet).not.toHaveBeenCalled();
    // On screen now, and plainly not the one in use.
    expect(pills()).toContain("New Set");
    expect(host.textContent).toContain("Not in use — the class is on Fall teams.");
  });

  it("can start as a copy — new team rows with the same people, never the old rows", async () => {
    await mount();
    await click(button("+ New set"));
    const copy = host.querySelectorAll<HTMLInputElement>('input[name="new-set-start"]')[1];
    await click(copy);
    await click(button("Create set"));
    expect(createTeam).toHaveBeenCalledWith("made", "Team 1", 0);
    expect(createTeam).toHaveBeenCalledWith("made", "Team 2", 1);
    expect(moveStudents).toHaveBeenCalledWith(["s1", "s2"], "made-Team 1", []);
    expect(moveStudents).toHaveBeenCalledWith(["s3", "s4"], "made-Team 2", []);
  });

  it("moves the class onto another set only once asked twice", async () => {
    sets = [...sets, set("spring", "Spring teams", "2026-10-01")];
    await mount();
    await click(Array.from(host.querySelectorAll<HTMLButtonElement>(".t-pill"))[1]);
    await click(button("Use these teams now"));
    expect(setCurrentTeamSet).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Check-ins already marked keep their teams");
    await click(button("Switch the class"));
    expect(setCurrentTeamSet).toHaveBeenCalledWith("c1", "spring");
    expect(refresh).toHaveBeenCalled();
    expect(pills()).toEqual(["Fall teams", "Spring teams · in use", "+ New set"]);
  });

  it("renames the set on screen", async () => {
    await mount();
    const name = host.querySelector<HTMLInputElement>('input[aria-label="Set name"]')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(name, "Weeks 1–5");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      name.focus();
      name.blur();
    });
    expect(renameTeamSet).toHaveBeenCalledWith("fall", "Weeks 1–5");
    expect(pills()[0]).toBe("Weeks 1–5 · in use");
  });

  it("will not delete the set in use while there is another", async () => {
    sets = [...sets, set("spring", "Spring teams", "2026-10-01")];
    await mount();
    await click(button("Delete set"));
    expect(host.textContent).toContain("This is the set the class is using. Use another set first");
  });
});

describe("TeamsPillar · a set for several activities", () => {
  const activity = (id: string, week: number, title: string) =>
    ({ id, course_id: "c1", week, title, position: week, created_at: "" }) as never;
  const acts = [activity("a1", 1, "Report"), activity("a2", 2, "Build"), activity("a3", 3, "Lecture")];
  const tick = (label: string) =>
    Array.from(host.querySelectorAll<HTMLLabelElement>(".t-multi-list label"))
      .find((l) => l.textContent?.includes(label))!
      .querySelector("input")!;

  it("ties one new set to every activity ticked, in week order", async () => {
    sets = [];
    await act(async () => {
      root.render(<TeamsPillar courseId="c1" roster={roster} activities={acts} refresh={refresh} currentSetId={null} />);
    });
    expect(host.querySelector(".t-multi summary")?.textContent).toBe("Whole class");
    await click(tick("Build"));
    await click(tick("Report"));
    expect(host.querySelector(".t-multi summary")?.textContent).toBe("2 activities");
    await click(button("Create team set"));
    expect(createTeamSet).toHaveBeenCalledTimes(1);
    expect(createTeamSet).toHaveBeenCalledWith(expect.objectContaining({ activityId: "a1" }));
    expect(setActivityTeamSet.mock.calls).toEqual([["a1", "made"], ["a2", "made"]]);
  });

  it("ties it to none when nothing is ticked, and Whole class clears the ticks", async () => {
    sets = [];
    await act(async () => {
      root.render(<TeamsPillar courseId="c1" roster={roster} activities={acts} refresh={refresh} currentSetId={null} />);
    });
    await click(tick("Build"));
    await click(tick("Whole class"));
    await click(button("Create team set"));
    expect(createTeamSet).toHaveBeenCalledWith(expect.objectContaining({ activityId: null }));
    expect(setActivityTeamSet).not.toHaveBeenCalled();
  });

  const fair = { id: "p1", title: "Robot fair", activity_id: null, team_set_id: null, graded: false, individual: false };
  const bridge = { id: "p2", title: "Bridge build", activity_id: null, team_set_id: "fall", graded: true, individual: false };
  const pitch = { id: "p3", title: "Pitch", activity_id: "a3", team_set_id: null, graded: false, individual: false };

  it("offers project fairs beside the activities, and ties the one set to both", async () => {
    sets = [];
    await act(async () => {
      root.render(
        <TeamsPillar
          courseId="c1"
          roster={roster}
          activities={acts}
          projects={[fair, bridge, pitch]}
          refresh={refresh}
          currentSetId={null}
        />,
      );
    });
    const labels = Array.from(host.querySelectorAll(".t-multi-list label")).map((l) => l.textContent);
    // A video activity is ticked as the activity; it is not offered twice.
    expect(labels).toEqual([
      "Whole class",
      "Week 1 · Report",
      "Week 2 · Build",
      "Week 3 · Lecture",
      "Project · Robot fair",
      "Project · Bridge build",
    ]);
    expect(tick("Bridge build").disabled).toBe(true);
    await click(tick("Build"));
    await click(tick("Robot fair"));
    expect(host.querySelector(".t-multi summary")?.textContent).toBe("1 activity and 1 project");
    await click(button("Create team set"));

    expect(createTeamSet).toHaveBeenCalledTimes(1);
    expect(createTeamSet).toHaveBeenCalledWith(expect.objectContaining({ activityId: "a2", own: true }));
    expect(setProjectTeamSet.mock.calls).toEqual([["p1", "made"]]);
    expect(setActivityTeamSet.mock.calls).toEqual([["a2", "made"]]);
  });

  // A video activity's hand-in and grading read its project's set (0066), so
  // that is the one its tick points.
  it("gives a ticked video activity's teams to its project", async () => {
    sets = [];
    await act(async () => {
      root.render(
        <TeamsPillar courseId="c1" roster={roster} activities={acts} projects={[fair, pitch]} refresh={refresh} currentSetId={null} />,
      );
    });
    await click(tick("Lecture"));
    expect(host.querySelector(".t-multi summary")?.textContent).toBe("Week 3 · Lecture");
    await click(button("Create team set"));

    expect(createTeamSet).toHaveBeenCalledWith(expect.objectContaining({ activityId: "a3", own: true }));
    expect(setProjectTeamSet.mock.calls).toEqual([["p3", "made"]]);
    expect(setActivityTeamSet).not.toHaveBeenCalled();
  });

  it("does not offer a video each student hands in alone, and locks a graded one", async () => {
    sets = [];
    const solo = { ...pitch, individual: true };
    const gradedVideo = { id: "p4", title: "Build video", activity_id: "a2", team_set_id: "fall", graded: true, individual: false };
    await act(async () => {
      root.render(
        <TeamsPillar
          courseId="c1"
          roster={roster}
          activities={acts}
          projects={[solo, gradedVideo]}
          refresh={refresh}
          currentSetId={null}
        />,
      );
    });
    const labels = Array.from(host.querySelectorAll(".t-multi-list label")).map((l) => l.textContent);
    expect(labels).toEqual(["Whole class", "Week 1 · Report", "Week 2 · Build"]);
    expect(tick("Build").disabled).toBe(true);
  });

  it("names a video activity among the users of the set its project grades", async () => {
    sets = [set("fall", "Fall teams", "2026-09-01"), { ...set("own1", "Pitch teams", "2026-10-01"), own: true }];
    teamsOf.own1 = [];
    await act(async () => {
      root.render(
        <TeamsPillar
          courseId="c1"
          roster={roster}
          activities={acts}
          projects={[{ ...pitch, team_set_id: "own1" }]}
          refresh={refresh}
          currentSetId="fall"
          initialSetId="own1"
        />,
      );
    });
    expect(host.textContent).toContain("Used by Week 3 · Lecture");
  });

  it("leaves Whole class unticked while a project alone is ticked", async () => {
    sets = [];
    await act(async () => {
      root.render(
        <TeamsPillar courseId="c1" roster={roster} activities={acts} projects={[fair]} refresh={refresh} currentSetId={null} />,
      );
    });
    expect(tick("Whole class").checked).toBe(true);
    await click(tick("Robot fair"));
    expect(tick("Whole class").checked).toBe(false);
  });

  it("makes a set for a project alone its own, never the class's", async () => {
    sets = [];
    await act(async () => {
      root.render(
        <TeamsPillar courseId="c1" roster={roster} activities={acts} projects={[fair]} refresh={refresh} currentSetId={null} />,
      );
    });
    await click(tick("Robot fair"));
    expect(host.querySelector(".t-multi summary")?.textContent).toBe("Project · Robot fair");
    await click(button("Create team set"));

    expect(createTeamSet).toHaveBeenCalledWith(expect.objectContaining({ activityId: null, own: true }));
    expect(setProjectTeamSet.mock.calls).toEqual([["p1", "made"]]);
    expect(setActivityTeamSet).not.toHaveBeenCalled();
  });
});
