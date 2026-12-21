// Roster and teams, for activities (0068) and projects (0073) with teams of
// their own.
//
// Pinned here: the page lists the activities and projects running with their
// own teams under the class's, a locked one cannot be handed back, handing one
// back is a single write with an Undo, and undoing a Form teams Apply made for
// one activity says it was that activity, not the class, that went back.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamChangeRecord } from "@/checkins/teamUndo";
import type { Activity, Course, Student, TeamWithMembers } from "@/checkins/types";
import type { ProjectTeams } from "@/projects/types";
import type { FacultyData } from "./FacultyApp";

const setActivityTeamSet = vi.fn(async (_activityId: string, _setId: string | null) => undefined);
vi.mock("@/checkins/data", () => ({
  addStudents: vi.fn(async () => []),
  removeStudent: vi.fn(async () => undefined),
  setActivityTeamSet,
  setStudentEmail: vi.fn(async () => undefined),
  setStudentName: vi.fn(async () => undefined),
}));
const setProjectTeamSet = vi.fn(async (_projectId: string, _setId: string | null) => undefined);
vi.mock("@/projects/data", () => ({ setProjectTeamSet }));
vi.mock("@/checkins/purge", () => ({ deleteStudentStorage: vi.fn(async () => undefined) }));
vi.mock("@/faculty/facultyData", () => ({
  countWorkForStudent: vi.fn(async () => 0),
  courseMemberRoles: vi.fn(async () => new Map<string, string>()),
  setMemberRole: vi.fn(async () => undefined),
}));
vi.mock("@/checkins/TeamsPillar", () => ({ TeamsPillar: () => null }));
vi.mock("./FacultyApp", () => ({ FacultyError: () => null, capabilitiesFor: () => undefined }));

const madeForLab: TeamChangeRecord = {
  moved: [],
  created: [
    { teamId: "n1", name: "Team 1" },
    { teamId: "n2", name: "Team 2" },
  ],
  renamed: [],
  newSet: {
    setId: "new",
    name: "Lab 1 teams",
    replaced: { kind: "own", moves: [{ work: { kind: "activity", id: "a1" }, from: null, to: "new" }] },
  },
};
const applyNewSet = vi.fn(async () => ({ moved: 4, created: 2, renamed: 0, setName: "Lab 1 teams", record: madeForLab }));
vi.mock("./assistant/seating", () => ({ applyNewSet }));
const undoNewSet = vi.fn(async () => ({ restored: 0, renamedBack: 0, removed: 2, switchedBack: true, notes: [] }));
vi.mock("@/checkins/teamUndo", () => ({ undoNewSet }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { TeamsScreen } = await import("./TeamsScreen");

const course: Course = {
  id: "c1",
  owner_id: "owner",
  name: "AP 50",
  code: "AP50",
  term: "Fall",
  live_week: null,
  tf_can_grade: true,
  tf_can_checkin: false,
  created_at: "",
};

const student = (id: string, name: string, position: number): Student => ({
  id,
  user_id: null,
  course_id: "c1",
  name,
  email: null,
  avatar_tint: null,
  position,
  created_at: "",
});
const [ada, ben, cat, dee] = [
  student("ada", "Ada Lovelace", 1),
  student("ben", "Ben Okafor", 2),
  student("cat", "Cat Tanaka", 3),
  student("dee", "Dee Ruiz", 4),
];
const team = (id: string, setId: string, name: string, members: Student[]): TeamWithMembers =>
  ({ id, team_set_id: setId, name, position: 0, created_at: "", members }) as TeamWithMembers;
const activity = (id: string, week: number, title: string, teamSetId: string | null): Activity =>
  ({ id, course_id: "c1", week, title, team_set_id: teamSetId }) as Activity;

const CLASS = [team("t1", "class", "Team 1", [ada, ben, cat, dee])];
const lab = activity("a1", 1, "Lab 1", "own1");
const quiz = activity("a3", 3, "Quiz 3", "own3");
const plain = activity("a2", 2, "Challenge 2", null);
// Robot fair has teams made for it; Bridge build too, and a grade on them;
// Pitch is a video activity, graded on the class's teams; Poster follows the class.
const pitch = { ...activity("a4", 4, "Pitch", null), type: "video" } as Activity;
const PROJECTS: ProjectTeams[] = [
  { id: "p1", title: "Robot fair", activity_id: null, team_set_id: "robot", graded: false, individual: false },
  { id: "p2", title: "Bridge build", activity_id: null, team_set_id: "bridge", graded: true, individual: false },
  { id: "p3", title: "Pitch", activity_id: "a4", team_set_id: "class", graded: true, individual: false },
  { id: "p4", title: "Poster", activity_id: null, team_set_id: null, graded: false, individual: false },
];
const PROJECT_TEAMS = new Map([
  ["p1", [team("r1", "robot", "Team 1", [ada, cat]), team("r2", "robot", "Team 2", [ben, dee])]],
  ["p2", [team("b1", "bridge", "Team 1", [ada, ben, cat, dee])]],
]);
const OWN = new Map([
  ["a1", [team("o1", "own1", "Team 1", [ada, ben]), team("o2", "own1", "Team 2", [cat, dee])]],
  ["a3", [team("o3", "own3", "Team 1", [ada, cat, dee, ben])]],
]);

function facultyData(): FacultyData {
  return {
    course,
    weeks: [],
    roster: [ada, ben, cat, dee],
    activities: [quiz, plain, lab, pitch],
    questions: [],
    checkIns: [],
    results: [],
    teams: CLASS,
    teamSetId: "class",
    teamSetSize: 4,
    teamLog: { stints: [], frozen: [] },
    ownTeams: OWN,
    projects: PROJECTS,
    projectTeams: PROJECT_TEAMS,
    // Something is recorded on Quiz 3: its teams are the ones it was recorded with.
    frozenTeams: new Map([["a3", OWN.get("a3") ?? []]]),
    tfs: [],
    instructor: null,
    stats: new Map(),
    can: {
      isOwner: true,
      author: true,
      grade: true,
      rubric: true,
      release: true,
      runCheckIns: true,
      manageRoster: true,
      manageTFs: true,
    },
  };
}

let host: HTMLDivElement;
let root: Root;
const onChanged = vi.fn();

beforeEach(() => {
  setActivityTeamSet.mockClear();
  setProjectTeamSet.mockClear();
  applyNewSet.mockClear();
  undoNewSet.mockClear();
  onChanged.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function mount(data: FacultyData = facultyData()): Promise<void> {
  await act(async () => {
    root.render(<TeamsScreen data={data} onChanged={onChanged} onError={() => undefined} />);
  });
}

const rows = () => Array.from(host.querySelectorAll<HTMLElement>(".fv-ownrow"));
const row = (label: string) => {
  const r = rows().find((x) => x.textContent?.startsWith(label));
  if (!r) throw new Error(`no row for "${label}"`);
  return r;
};
const button = (text: string, within: ParentNode = host) => {
  const b = Array.from(within.querySelectorAll("button")).find((x) => x.textContent?.trim() === text);
  if (!b) throw new Error(`no button "${text}"`);
  return b as HTMLButtonElement;
};
const status = () =>
  Array.from(host.querySelectorAll('[role="status"].fv-statusbar')).map((s) => s.textContent ?? "");

describe("activities and projects with their own teams", () => {
  it("are listed under the class's teams, activities in week order then projects, with how they are split", async () => {
    await mount();

    expect(rows().map((r) => r.querySelector(".fv-ownrow-name")?.textContent)).toEqual([
      "Week 1 · Lab 1",
      "Week 3 · Quiz 3",
      "Project · Robot fair",
      "Project · Bridge build",
    ]);
    expect(row("Week 1 · Lab 1").textContent).toContain("2 teams of 2");
    expect(row("Project · Robot fair").textContent).toContain("2 teams of 2");
    expect(row("Project · Bridge build").textContent).toContain("1 team of 4");
  });

  it("cannot hand a graded project back to the class's teams", async () => {
    await mount();

    const bridge = row("Project · Bridge build");
    expect(bridge.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Locked");
    expect(button("Use class teams", bridge).disabled).toBe(true);
  });

  it("hands a project back to the class's teams, and Undo gives it its own again", async () => {
    await mount();

    await act(async () => button("Use class teams", row("Project · Robot fair")).click());
    expect(setProjectTeamSet.mock.calls).toEqual([["p1", null]]);
    expect(setActivityTeamSet).not.toHaveBeenCalled();
    expect(status()[0]).toContain("Project · Robot fair is back on the class's teams.");

    await act(async () => button("Undo").click());
    expect(setProjectTeamSet.mock.calls[1]).toEqual(["p1", "robot"]);
    expect(status()[0]).toContain("Project · Robot fair has its own teams again.");
  });

  it("cannot hand a locked one back to the class's teams", async () => {
    await mount();

    const quizRow = row("Week 3 · Quiz 3");
    expect(quizRow.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Locked");
    expect(button("Use class teams", quizRow).disabled).toBe(true);
    expect(row("Week 1 · Lab 1").querySelector('[role="img"]')).toBeNull();
  });

  it("hands one back to the class's teams, and Undo gives it its own again", async () => {
    await mount();

    await act(async () => button("Use class teams", row("Week 1 · Lab 1")).click());
    expect(setActivityTeamSet.mock.calls).toEqual([["a1", null]]);
    expect(status()[0]).toContain("Week 1 · Lab 1 is back on the class's teams.");
    expect(onChanged).toHaveBeenCalledTimes(1);

    await act(async () => button("Undo").click());
    expect(setActivityTeamSet.mock.calls[1]).toEqual(["a1", "own1"]);
    expect(status()[0]).toContain("Week 1 · Lab 1 has its own teams again.");
  });
});

describe("work that shares one set of its own", () => {
  it("names the set on each row, and the rows that share it sit together", async () => {
    const data = facultyData();
    data.activities = [quiz, plain, lab, pitch];
    data.projects = PROJECTS.map((p) => (p.id === "p1" ? { ...p, team_set_id: "own1" } : p));
    data.projectTeams = new Map([...PROJECT_TEAMS, ["p1", OWN.get("a1") ?? []]]);
    data.teamSets = [
      { id: "own1", course_id: "c1", activity_id: "a1", own: true, name: "Lab 1 and Robot fair teams", team_size: 2, locked: false, created_at: "" },
      { id: "own3", course_id: "c1", activity_id: "a3", own: true, name: "Quiz 3 teams", team_size: 4, locked: false, created_at: "" },
    ];
    await mount(data);

    expect(rows().map((r) => r.querySelector(".fv-ownrow-name")?.textContent)).toEqual([
      "Week 1 · Lab 1",
      "Project · Robot fair",
      "Week 3 · Quiz 3",
      "Project · Bridge build",
    ]);
    expect(row("Week 1 · Lab 1").querySelector(".fv-ownrow-set")?.textContent).toBe("Lab 1 and Robot fair teams");
    expect(row("Project · Robot fair").querySelector(".fv-ownrow-set")?.textContent).toBe("Lab 1 and Robot fair teams");
    expect(row("Week 3 · Quiz 3").querySelector(".fv-ownrow-set")?.textContent).toBe("Quiz 3 teams");
  });
});

/** Turn on "Just for chosen activities and projects" and tick each of these. */
async function tick(...labels: string[]) {
  const sw = host.querySelector<HTMLButtonElement>('[role="switch"][aria-labelledby="fv-ft-own"]');
  if (!sw) throw new Error("no Just for chosen activities and projects switch");
  await act(async () => sw.click());
  for (const label of labels) {
    const box = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')).find((b) =>
      b.textContent?.startsWith(label),
    );
    if (!box) throw new Error(`no ${label} to tick`);
    await act(async () => box.click());
  }
}

describe("arriving from a project page", () => {
  it("opens Form teams with that project ticked, once", async () => {
    const taken = vi.fn();
    await act(async () => {
      root.render(
        <TeamsScreen
          data={facultyData()}
          onChanged={onChanged}
          onError={() => undefined}
          formFor={{ key: "p4", at: 1 }}
          onFormForTaken={taken}
        />,
      );
    });

    expect(taken).toHaveBeenCalledTimes(1);
    const sw = host.querySelector('[role="switch"][aria-labelledby="fv-ft-own"]');
    expect(sw?.getAttribute("aria-checked")).toBe("true");
    const ticked = Array.from(host.querySelectorAll('[role="checkbox"][aria-checked="true"]')).map((b) => b.textContent);
    expect(ticked).toEqual(["Project · Poster"]);
    expect(host.querySelector(".fv-drafttitle")?.textContent).toBe("Draft for Project · Poster");
  });
});

describe("Form teams, just for chosen activities and projects", () => {
  it("applies for the activity, then Undo says that activity went back, not the class", async () => {
    await mount();
    await act(async () => button("Form teams").click());
    await tick("Week 1 · Lab 1");
    await act(async () => button("Apply").click());

    expect(status()[0]).toContain("for Week 1 · Lab 1");
    await act(async () => button("Undo").click());

    expect(undoNewSet).toHaveBeenCalledWith(madeForLab);
    expect(status()[0]).toContain("Week 1 · Lab 1 is back on the teams it had.");
    expect(status()[0]).not.toContain("The class");
  });

  it("applies for a project, then Undo says that project went back", async () => {
    const madeForPoster: TeamChangeRecord = {
      ...madeForLab,
      newSet: {
        setId: "new",
        name: "Poster teams",
        replaced: { kind: "own", moves: [{ work: { kind: "project", id: "p4" }, from: null, to: "new" }] },
      },
    };
    applyNewSet.mockResolvedValueOnce({ moved: 4, created: 2, renamed: 0, setName: "Poster teams", record: madeForPoster });
    await mount();
    await act(async () => button("Form teams").click());
    await tick("Project · Poster");
    await act(async () => button("Apply").click());

    expect(status()[0]).toContain('for Project · Poster, in "Poster teams"');
    await act(async () => button("Undo").click());

    expect(undoNewSet).toHaveBeenCalledWith(madeForPoster);
    expect(status()[0]).toContain("Project · Poster is back on the teams it had.");
  });

  it("applies for two activities and a project at once, and Undo names all three", async () => {
    const moves = [
      { work: { kind: "activity" as const, id: "a2" }, from: null, to: "new" },
      { work: { kind: "activity" as const, id: "a1" }, from: "own1", to: "new" },
      { work: { kind: "project" as const, id: "p4" }, from: null, to: "new" },
    ];
    const madeForThree: TeamChangeRecord = {
      ...madeForLab,
      newSet: { setId: "new", name: "Lab 1, Challenge 2 and Poster teams", replaced: { kind: "own", moves } },
    };
    applyNewSet.mockResolvedValueOnce({ moved: 4, created: 2, renamed: 0, setName: "Lab 1, Challenge 2 and Poster teams", record: madeForThree });
    await mount();
    await act(async () => button("Form teams").click());
    await tick("Week 1 · Lab 1", "Week 2 · Challenge 2", "Project · Poster");
    await act(async () => button("Apply").click());

    expect(applyNewSet).toHaveBeenCalledTimes(1);
    expect(status()[0]).toContain('for 2 activities and 1 project, in "Lab 1, Challenge 2 and Poster teams"');
    await act(async () => button("Undo").click());
    expect(status()[0]).toContain(
      "Week 2 · Challenge 2, Week 1 · Lab 1 and Project · Poster are back on the teams they had.",
    );
  });
});
