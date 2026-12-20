// Roster and teams, for activities with teams of their own (0066).
//
// Pinned here: the page lists the activities running with their own teams
// under the class's, a locked one cannot be handed back, handing one back is a
// single write with an Undo, and undoing a Form teams Apply made for one
// activity says it was that activity, not the class, that went back.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamChangeRecord } from "@/checkins/teamUndo";
import type { Activity, Course, Student, TeamWithMembers } from "@/checkins/types";
import type { FacultyData } from "./FacultyApp";

const setActivityTeamSet = vi.fn(async (_activityId: string, _setId: string | null) => undefined);
vi.mock("@/checkins/data", () => ({
  addStudents: vi.fn(async () => []),
  removeStudent: vi.fn(async () => undefined),
  setActivityTeamSet,
  setStudentEmail: vi.fn(async () => undefined),
  setStudentName: vi.fn(async () => undefined),
}));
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
  newSet: { setId: "new", name: "Lab 1 teams", replaced: { kind: "activity", activityId: "a1", previousSetId: null } },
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
const OWN = new Map([
  ["a1", [team("o1", "own1", "Team 1", [ada, ben]), team("o2", "own1", "Team 2", [cat, dee])]],
  ["a3", [team("o3", "own3", "Team 1", [ada, cat, dee, ben])]],
]);

function facultyData(): FacultyData {
  return {
    course,
    weeks: [],
    roster: [ada, ben, cat, dee],
    activities: [quiz, plain, lab],
    questions: [],
    checkIns: [],
    results: [],
    teams: CLASS,
    teamSetId: "class",
    teamSetSize: 4,
    teamLog: { stints: [], frozen: [] },
    ownTeams: OWN,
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

async function mount(): Promise<void> {
  await act(async () => {
    root.render(<TeamsScreen data={facultyData()} onChanged={onChanged} onError={() => undefined} />);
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

describe("activities with their own teams", () => {
  it("are listed under the class's teams, in week order, with how they are split", async () => {
    await mount();

    expect(rows().map((r) => r.querySelector(".fv-ownrow-name")?.textContent)).toEqual([
      "Week 1 · Lab 1",
      "Week 3 · Quiz 3",
    ]);
    expect(row("Week 1 · Lab 1").textContent).toContain("2 teams of 2");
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

describe("Form teams, just for one activity", () => {
  it("applies for the activity, then Undo says that activity went back, not the class", async () => {
    await mount();
    await act(async () => button("Form teams").click());
    const one = host.querySelector<HTMLButtonElement>('[role="switch"][aria-labelledby="fv-ft-one"]');
    if (!one) throw new Error("no Just for one activity switch");
    await act(async () => one.click());
    const radio = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find((b) =>
      b.textContent?.startsWith("Week 1 · Lab 1"),
    );
    if (!radio) throw new Error("no Lab 1 to pick");
    await act(async () => radio.click());
    await act(async () => button("Apply").click());

    expect(status()[0]).toContain("for Week 1 · Lab 1");
    await act(async () => button("Undo").click());

    expect(undoNewSet).toHaveBeenCalledWith(madeForLab);
    expect(status()[0]).toContain("Week 1 · Lab 1 is back on the teams it had.");
    expect(status()[0]).not.toContain("The class");
  });
});
