import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrozenTeam, TeamStint } from "@/checkins/teammateHistory";
import type { Course, Student } from "@/checkins/types";
import type { FacultyData } from "./FacultyApp";

vi.mock("@/checkins/data", () => ({
  addStudents: vi.fn(async () => []),
  removeStudent: vi.fn(async () => undefined),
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

const ROSTER = [
  student("ada", "Ada Lovelace", 1),
  student("ben", "Ben Okafor", 2),
  student("cat", "Cat Tanaka", 3),
  student("dee", "Dee Ruiz", 4),
];

const DAY = 24 * 60 * 60_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const day = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

function stint(studentId: string, teamName: string, setName: string, from: Date, to: Date | null): TeamStint {
  return { studentId, teamId: teamName, teamName, setId: setName, setName, joinedAt: from, leftAt: to };
}

const STINTS: TeamStint[] = [
  stint("ada", "Team 1", "Week 1 teams", daysAgo(40), daysAgo(33)),
  stint("ben", "Team 1", "Week 1 teams", daysAgo(40), daysAgo(33)),
  stint("ada", "Team 3", "Week 3 teams", daysAgo(33), null),
  stint("cat", "Team 3", "Week 3 teams", daysAgo(33), null),
  stint("ada", "Team 9", "Draft", daysAgo(50), new Date(daysAgo(50).getTime() + 60_000)),
  stint("dee", "Team 9", "Draft", daysAgo(50), new Date(daysAgo(50).getTime() + 60_000)),
];

function facultyData(stints: TeamStint[] | null, frozen: FrozenTeam[] = []): FacultyData {
  return {
    course,
    weeks: [],
    roster: ROSTER,
    activities: [],
    questions: [],
    checkIns: [],
    results: [],
    teams: [],
    teamLog: stints && { stints, frozen },
    tfs: [],
    instructor: null,
    stats: new Map(),
    can: {
      isOwner: true,
      author: true,
      grade: true, rubric: true, release: true,
      runCheckIns: true,
      manageRoster: true,
      manageTFs: true,
    },
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function mount(stints: TeamStint[] | null, frozen: FrozenTeam[] = []): Promise<void> {
  await act(async () => {
    root.render(<TeamsScreen data={facultyData(stints, frozen)} onChanged={() => undefined} onError={() => undefined} />);
  });
}

const opener = (name: string) =>
  host.querySelector<HTMLButtonElement>(`button[aria-label="Teammates so far for ${name}"]`);

async function open(name: string): Promise<string[]> {
  const b = opener(name);
  if (!b) throw new Error(`no Teammates so far for ${name}`);
  await act(async () => b.click());
  const list = host.querySelector(`#${b.getAttribute("aria-controls")}`);
  if (!list) throw new Error(`nothing opened for ${name}`);
  const lines = Array.from(list.querySelectorAll("li")).map((li) => li.textContent ?? "");
  return lines.length ? lines : [list.textContent ?? ""];
}

describe("Teammates so far", () => {
  it("lists a student's teams newest first: team, set, when, and with whom", async () => {
    await mount(STINTS);

    expect(await open("Ada Lovelace")).toEqual([
      `Team 3 · Week 3 teams · since ${day(daysAgo(33))} · with Cat Tanaka`,
      `Team 1 · Week 1 teams · ${day(daysAgo(40))} – ${day(daysAgo(33))} · with Ben Okafor`,
    ]);
    expect(opener("Ada Lovelace")?.getAttribute("aria-expanded")).toBe("true");
  });

  it("lists a team an activity was recorded with, by activity and team, where they had no stretch on it", async () => {
    // Made for Week 3 · Lab alone (0068), so nobody has a stretch on it; a
    // mark recorded on it froze it 20 days ago.
    const lab: FrozenTeam = {
      activityId: "lab",
      activityName: "Week 3 · Lab",
      teamId: "own2",
      teamName: "Team 2",
      studentIds: ["ada", "dee"],
      frozenAt: daysAgo(20),
    };
    await mount(STINTS, [lab]);

    // Newest first, by when each began.
    expect(await open("Ada Lovelace")).toEqual([
      `Team 2 · Week 3 · Lab · ${day(daysAgo(20))} · with Dee Ruiz`,
      `Team 3 · Week 3 teams · since ${day(daysAgo(33))} · with Cat Tanaka`,
      `Team 1 · Week 1 teams · ${day(daysAgo(40))} – ${day(daysAgo(33))} · with Ben Okafor`,
    ]);
    expect(await open("Dee Ruiz")).toEqual([`Team 2 · Week 3 · Lab · ${day(daysAgo(20))} · with Ada Lovelace`]);
  });

  it("says so for a student who has not been anyone's teammate", async () => {
    await mount(STINTS);

    expect(await open("Dee Ruiz")).toEqual(["No teams yet."]);
  });

  it("closes again", async () => {
    await mount(STINTS);
    await open("Ben Okafor");
    await act(async () => opener("Ben Okafor")?.click());

    expect(opener("Ben Okafor")?.getAttribute("aria-expanded")).toBe("false");
    expect(host.textContent).not.toContain("with Ada Lovelace");
  });

  it("counts time up to when the list is opened, not when the page loaded", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const loaded = new Date("2026-10-05T15:00:00Z");
      vi.setSystemTime(loaded);
      const since = new Date(loaded.getTime() - 60_000);
      await mount([
        stint("ben", "Team 4", "Set B", since, null),
        stint("cat", "Team 4", "Set B", since, null),
        stint("dee", "Team 4", "Set B", since, null),
      ]);
      vi.setSystemTime(loaded.getTime() + 11 * 60_000);

      expect(await open("Ben Okafor")).toEqual([`Team 4 · Set B · since ${day(since)} · with Cat Tanaka, Dee Ruiz`]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers nothing to open when the log could not be read", async () => {
    await mount(null);

    expect(opener("Ada Lovelace")).toBeNull();
  });
});
