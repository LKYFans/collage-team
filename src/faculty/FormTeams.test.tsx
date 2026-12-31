// Form teams on Roster and teams: a draft that writes nothing until Apply.
//
// Pinned here: the draft's sizes read the way the page says them, "avoid
// repeat teammates" keeps apart everyone the team log says has worked
// together and marks who it could not, a student can be moved without a
// mouse, and Apply hands the whole draft — every student, and who it is for:
// the class, or the activities and projects ticked that are not locked — to
// the one write that makes a new set.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamStint } from "@/checkins/teammateHistory";
import type { Activity, Course, CourseSection, Student, TeamWithMembers } from "@/checkins/types";
import type { ProjectTeams } from "@/projects/types";

const applyNewSet = vi.fn(async () => ({
  moved: 0,
  created: 0,
  renamed: 0,
  setName: "New Set",
  record: { moved: [], created: [], renamed: [] },
}));
const applyIntoSet = vi.fn(async () => ({
  moved: 0,
  created: 0,
  renamed: 0,
  record: { moved: [], created: [], renamed: [] },
}));
vi.mock("./assistant/seating", () => ({ applyNewSet, applyIntoSet }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { FormTeams, layoutText } = await import("./FormTeams");
const { GRADED, ownTeamsChoices } = await import("./ownTeams");

const course: Course = {
  id: "c1",
  owner_id: "owner",
  name: "AP 50",
  code: "AP50A",
  term: "Fall",
  live_week: null,
  tf_can_grade: true,
  tf_can_checkin: false,
  created_at: "",
};

const student = (i: number): Student => ({
  id: `s${i}`,
  user_id: null,
  course_id: "c1",
  name: `Student ${String.fromCharCode(64 + i)}`,
  email: null,
  avatar_tint: null,
  position: i,
  created_at: "",
});

const together = (teamId: string, members: Student[]): TeamStint[] =>
  members.map((m) => ({
    studentId: m.id,
    teamId,
    teamName: teamId,
    setId: "old",
    setName: "Week 1 teams",
    joinedAt: new Date("2026-10-01T12:00:00Z"),
    leftAt: new Date("2026-10-03T12:00:00Z"),
  }));

const oct3 = new Date("2026-10-03T12:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric" });

const activity = (id: string, week: number | null, title: string, teamSetId: string | null): Activity =>
  ({ id, course_id: "c1", week, title, type: "challenge", team_set_id: teamSetId }) as Activity;
const challenge = activity("a2", 2, "Challenge 2", null);
const lab = activity("a1", 1, "Lab 1", "own1");
const quiz = activity("a3", 3, "Quiz 3", null);
const reading = activity("a0", null, "Reading", null);
const pitch = { ...activity("a4", 4, "Pitch", null), type: "video" } as Activity;
const project = (id: string, title: string, over: Partial<ProjectTeams> = {}): ProjectTeams => ({
  id,
  title,
  activity_id: null,
  team_set_id: null,
  graded: false,
  individual: false,
  ...over,
});

/**
 * What Roster and teams hands Form teams: these activities and projects, the
 * class on set "old" with `teams`, `locked` activities with marks on them, and
 * `ownSets` the projects with a set made for them.
 */
function offer(
  activities: Activity[],
  over: { locked?: string[]; projects?: ProjectTeams[]; ownSets?: string[]; teams?: TeamWithMembers[] } = {},
) {
  return {
    activities,
    teams: over.teams,
    choices: ownTeamsChoices({
      activities,
      teams: over.teams ?? [],
      teamSetId: "old",
      frozenTeams: new Map((over.locked ?? []).map((id) => [id, []])),
      projects: over.projects,
      projectTeams: new Map((over.ownSets ?? []).map((id) => [id, []])),
    }),
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  applyNewSet.mockClear();
  applyIntoSet.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function mount(roster: Student[], over: Partial<Parameters<typeof FormTeams>[0]> = {}) {
  const onApplied = vi.fn();
  await act(async () => {
    root.render(
      <FormTeams
        course={course}
        roster={roster}
        {...offer([challenge])}
        tfs={[]}
        currentSetId="old"
        inUseSize={null}
        log={{ stints: [], frozen: [] }}
        sections={[]}
        onApplied={onApplied}
        onDiscard={() => undefined}
        onError={() => undefined}
        {...over}
      />,
    );
  });
  return { onApplied };
}

const cards = () => Array.from(host.querySelectorAll<HTMLElement>("section.fv-tcard"));
const namesOn = (card: HTMLElement) =>
  Array.from(card.querySelectorAll("li")).map((li) => li.textContent?.trim() ?? "");
const sizes = () => cards().map((c) => namesOn(c).length);
const button = (text: string, within: ParentNode = host) => {
  const b = Array.from(within.querySelectorAll("button")).find((x) => x.textContent?.trim() === text);
  if (!b) throw new Error(`no button "${text}"`);
  return b as HTMLButtonElement;
};
/** The accessible name of the mark beside a student's name, or null when there is none. */
const markOn = (name: string) => {
  const li = Array.from(host.querySelectorAll("li")).find((x) => x.textContent?.trim() === name);
  if (!li) throw new Error(`no student "${name}"`);
  return li.querySelector('[role="img"]')?.getAttribute("aria-label") ?? null;
};
const marks = () => host.querySelectorAll('li [role="img"]').length;
const repeatsPill = () =>
  Array.from(host.querySelectorAll("span")).find((x) => /^\d+ repeats?$/.test(x.textContent?.trim() ?? "")) ?? null;
const switchFor = (labelId: string) => () => {
  const sw = host.querySelector<HTMLButtonElement>(`[role="switch"][aria-labelledby="${labelId}"]`);
  if (!sw) throw new Error(`no ${labelId} switch`);
  return sw;
};
const avoidSwitch = switchFor("fv-ft-avoid");
const ownSwitch = switchFor("fv-ft-own");
/** What is on offer under "Just for chosen activities and projects", as their rows read. */
const picks = () => Array.from(host.querySelectorAll<HTMLButtonElement>('[role="group"][aria-labelledby="fv-ft-own"] [role="checkbox"]'));
const pick = (label: string) => {
  const b = picks().find((x) => x.textContent?.startsWith(label));
  if (!b) throw new Error(`no activity "${label}"`);
  return b;
};
const draftTitle = () => host.querySelector(".fv-drafttitle")?.textContent;

describe("layoutText", () => {
  it("says the sizes the way the page does, bigger teams first", () => {
    expect(layoutText([3, 3, 2, 3, 3])).toBe("4 teams of 3, 1 team of 2");
    expect(layoutText([4])).toBe("1 team of 4");
    expect(layoutText([])).toBe("No teams");
  });
});

describe("the draft", () => {
  it("puts every student on a team, at the size picked", async () => {
    const roster = Array.from({ length: 14 }, (_, i) => student(i + 1));
    await mount(roster);
    await act(async () => button("3").click());

    expect(sizes().sort()).toEqual([2, 3, 3, 3, 3]);
    const placed = cards().flatMap(namesOn);
    expect(new Set(placed).size).toBe(14);
  });

  it("keeps apart everyone the team log says has worked together, and marks nobody", async () => {
    const roster = Array.from({ length: 12 }, (_, i) => student(i + 1));
    const stints = [
      ...together("t1", roster.slice(0, 4)),
      ...together("t2", roster.slice(4, 8)),
      ...together("t3", roster.slice(8, 12)),
    ];
    await mount(roster, { log: { stints, frozen: [] } });
    await act(async () => button("3").click());

    expect(host.textContent).toContain("18 past pairs");
    const before = (name: string) => Math.floor((roster.findIndex((s) => s.name === name)) / 4);
    for (const card of cards()) {
      const olds = namesOn(card).map(before);
      expect(new Set(olds).size).toBe(olds.length);
    }
    expect(marks()).toBe(0);
    expect(repeatsPill()).toBeNull();
  });

  it("marks both students of a pair who have worked together, with who it was", async () => {
    const roster = Array.from({ length: 4 }, (_, i) => student(i + 1));
    await mount(roster, { log: { stints: together("t1", roster.slice(0, 2)), frozen: [] } });
    await act(async () => button("4").click());

    expect(host.textContent).toContain("1 past pair");
    expect(markOn("Student A")).toBe("Worked with Student B before");
    expect(markOn("Student B")).toBe("Worked with Student A before");
    expect(markOn("Student C")).toBeNull();
    expect(markOn("Student D")).toBeNull();
    expect(repeatsPill()?.textContent?.trim()).toBe("1 repeat");
  });

  it("names every teammate a student has worked with, and counts each pair once", async () => {
    const roster = Array.from({ length: 3 }, (_, i) => student(i + 1));
    await mount(roster, { log: { stints: together("t1", roster), frozen: [] } });
    await act(async () => button("3").click());

    expect(markOn("Student A")).toBe("Worked with Student B and Student C before");
    expect(markOn("Student C")).toBe("Worked with Student A and Student B before");
    const pill = repeatsPill();
    expect(pill?.textContent?.trim()).toBe("3 repeats");
    expect(pill?.getAttribute("title")).toContain(`Student A and Student B (last ${oct3})`);

    await act(async () => avoidSwitch().click());
    expect(marks()).toBe(0);
    expect(repeatsPill()).toBeNull();
  });

  it("counts the pairs on a team an activity was recorded with, however briefly they shared it", async () => {
    const roster = Array.from({ length: 4 }, (_, i) => student(i + 1));
    const lab = {
      forId: "a1",
      forName: "Week 1 · Lab 1",
      teamId: "own1",
      teamName: "Team 1",
      studentIds: ["s1", "s2"],
      frozenAt: new Date("2026-10-03T12:00:00Z"),
    };
    await mount(roster, { log: { stints: [], frozen: [lab] } });
    await act(async () => button("4").click());

    expect(host.textContent).toContain("1 past pair");
    expect(markOn("Student A")).toBe("Worked with Student B before");
    expect(repeatsPill()?.getAttribute("title")).toContain(`Student A and Student B (last ${oct3})`);
  });

  it("shows no count and no marks when nobody has been on a team together yet", async () => {
    await mount(Array.from({ length: 6 }, (_, i) => student(i + 1)));

    expect(host.textContent).not.toContain("past pair");
    expect(marks()).toBe(0);
    expect(repeatsPill()).toBeNull();
  });

  it("draws without the log when it cannot be read, and the switch says why", async () => {
    await mount(Array.from({ length: 6 }, (_, i) => student(i + 1)), { log: null });

    expect(avoidSwitch().hasAttribute("disabled")).toBe(true);
    expect(avoidSwitch().title).toBe(
      "Earlier teams could not be read just now, so this draft does not know who has worked together.",
    );
    expect(host.textContent).not.toContain("past pair");
    expect(cards().flatMap(namesOn)).toHaveLength(6);
  });

  it("opens at the size of the set in use", async () => {
    await mount(Array.from({ length: 10 }, (_, i) => student(i + 1)), { inUseSize: 5 });
    expect(button("5").getAttribute("aria-checked")).toBe("true");
    expect(cards()).toHaveLength(2);
  });

  it("moves a student without a mouse: press the name, then Move here", async () => {
    const roster = Array.from({ length: 6 }, (_, i) => student(i + 1));
    await mount(roster);
    await act(async () => button("3").click());
    const [first, second] = cards();
    const who = namesOn(first)[0];
    const status = host.querySelector('[role="status"]');

    await act(async () => button(who, first).click());
    expect(button(who, first).getAttribute("aria-pressed")).toBe("true");
    expect(status?.textContent).toBe(`${who} picked up. Press Move here on another team.`);
    await act(async () => button("Move here", second).click());

    const [a, b] = cards();
    expect(namesOn(a)).not.toContain(who);
    expect(namesOn(b)).toContain(who);
    expect(sizes()).toEqual([2, 4]);
    expect(status?.textContent).toBe("");
  });

  it("shows a team everyone was moved off as Empty, and Apply leaves it out", async () => {
    const roster = Array.from({ length: 4 }, (_, i) => student(i + 1));
    await mount(roster);
    await act(async () => button("2").click());

    for (let i = 0; i < 2; i++) {
      const [first, second] = cards();
      await act(async () => button(namesOn(first)[0], first).click());
      await act(async () => button("Move here", second).click());
    }

    const [emptied, full] = cards();
    expect(namesOn(emptied)).toEqual([]);
    expect(emptied.textContent).toBe("Team 1Empty");
    expect(namesOn(full)).toHaveLength(4);

    await act(async () => button("Apply").click());
    const [, input] = applyNewSet.mock.calls[0] as unknown as [string, { groups: { studentIds: string[] }[] }];
    expect(input.groups).toHaveLength(1);
  });
});

describe("Apply", () => {
  it("writes the whole draft as a new set the class moves onto, by default", async () => {
    const roster = Array.from({ length: 9 }, (_, i) => student(i + 1));
    const { onApplied } = await mount(roster);
    await act(async () => button("3").click());

    expect(ownSwitch().getAttribute("aria-checked")).toBe("false");
    expect(picks()).toHaveLength(0);
    expect(draftTitle()).toBe("Draft for AP50A");
    expect(applyNewSet).not.toHaveBeenCalled();
    await act(async () => button("Apply").click());

    expect(applyNewSet).toHaveBeenCalledTimes(1);
    const [courseId, input] = applyNewSet.mock.calls[0] as unknown as [
      string,
      { size: number; target: unknown; baseName: string; groups: { name: string; studentIds: string[] }[] },
    ];
    expect(courseId).toBe("c1");
    expect(input.size).toBe(3);
    expect(input.target).toEqual({ kind: "class", currentSetId: "old" });
    expect(input.baseName).toBe("Whole session · teams of 3");
    expect(input.groups.map((g) => g.name)).toEqual(["Team 1", "Team 2", "Team 3"]);
    expect(input.groups.flatMap((g) => g.studentIds).sort()).toEqual(roster.map((s) => s.id).sort());
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(onApplied.mock.calls[0][0]).toContain("moved the class onto them");
  });
});

/** What Apply sent as who the teams are for. */
type Sent = {
  target: {
    kind: string;
    currentSetId?: string;
    work?: ({ kind: "activity"; activity: Activity } | { kind: "project"; project: ProjectTeams })[];
  };
  baseName: string;
  groups: { name: string; studentIds: string[] }[];
};
const sent = () => (applyNewSet.mock.calls[0] as unknown as [string, Sent])[1];
const workIds = () =>
  (sent().target.work ?? []).map((w) => (w.kind === "activity" ? `activity ${w.activity.id}` : `project ${w.project.id}`));

describe("Just for chosen activities and projects", () => {
  const roster = Array.from({ length: 6 }, (_, i) => student(i + 1));
  const four = offer([quiz, challenge, reading, lab], { locked: ["a3"] });

  it("offers every activity in week order, and says which already have teams of their own", async () => {
    await mount(roster, four);
    await act(async () => ownSwitch().click());

    expect(ownSwitch().getAttribute("aria-checked")).toBe("true");
    expect(picks().map((b) => b.textContent)).toEqual([
      "Week 1 · Lab 1Own teams",
      "Week 2 · Challenge 2",
      "Week 3 · Quiz 3",
      "Reading",
    ]);
  });

  it("greys out a locked activity with its lock, and it cannot be picked", async () => {
    await mount(roster, four);
    await act(async () => ownSwitch().click());

    const locked = pick("Week 3 · Quiz 3");
    expect(locked.disabled).toBe(true);
    expect(locked.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Locked");
    expect(locked.title).toContain("Marks are recorded on it");
    expect(pick("Week 2 · Challenge 2").disabled).toBe(false);
    expect(pick("Week 2 · Challenge 2").querySelector('[role="img"]')).toBeNull();

    await act(async () => locked.click());
    expect(locked.getAttribute("aria-checked")).toBe("false");
    expect(draftTitle()).toBe("Draft for chosen activities and projects");
    expect(button("Apply").disabled).toBe(true);
  });

  it("sends the activity picked as the target, and names it on the draft and after", async () => {
    const { onApplied } = await mount(roster, four);
    await act(async () => ownSwitch().click());
    await act(async () => pick("Week 1 · Lab 1").click());

    expect(pick("Week 1 · Lab 1").getAttribute("aria-checked")).toBe("true");
    expect(draftTitle()).toBe("Draft for Week 1 · Lab 1");
    await act(async () => button("Apply").click());

    expect(applyNewSet).toHaveBeenCalledTimes(1);
    const input = sent();
    // The activity, with the teams it had for Undo to go back to; nothing about the class's set.
    expect(input.target.kind).toBe("own");
    expect(workIds()).toEqual(["activity a1"]);
    const [work] = input.target.work ?? [];
    expect(work.kind === "activity" && work.activity.team_set_id).toBe("own1");
    expect(input.target.currentSetId).toBeUndefined();
    expect(input.baseName).toBe("Lab 1 teams");
    expect(onApplied.mock.calls[0][0]).toContain("for Week 1 · Lab 1");
  });

  it("ticks several, and unticks one again", async () => {
    await mount(roster, four);
    await act(async () => ownSwitch().click());
    await act(async () => pick("Reading").click());
    await act(async () => pick("Week 2 · Challenge 2").click());
    await act(async () => pick("Week 1 · Lab 1").click());
    await act(async () => pick("Reading").click());

    expect(picks().filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.textContent)).toEqual([
      "Week 1 · Lab 1Own teams",
      "Week 2 · Challenge 2",
    ]);
    expect(draftTitle()).toBe("Draft for 2 activities");
    await act(async () => button("Apply").click());
    // In the list's order, whatever order they were ticked in.
    expect(workIds()).toEqual(["activity a1", "activity a2"]);
    expect(sent().baseName).toBe("Lab 1 and Challenge 2 teams");
  });

  it("goes back to the class when switched off again", async () => {
    await mount(roster, four);
    await act(async () => ownSwitch().click());
    await act(async () => pick("Week 2 · Challenge 2").click());
    await act(async () => ownSwitch().click());

    expect(draftTitle()).toBe("Draft for AP50A");
    await act(async () => button("Apply").click());
    const [, input] = applyNewSet.mock.calls[0] as unknown as [string, { target: unknown }];
    expect(input.target).toEqual({ kind: "class", currentSetId: "old" });
  });

  it("cannot be switched on before the database has activity teams (0068)", async () => {
    const before = { ...challenge } as Partial<Activity>;
    delete before.team_set_id;
    await mount(roster, offer([before as Activity]));

    expect(ownSwitch().disabled).toBe(true);
    expect(ownSwitch().title).toContain("0068");
  });
});

describe("Just for chosen projects, with activities or without", () => {
  const roster = Array.from({ length: 6 }, (_, i) => student(i + 1));
  const fair = project("p1", "Robot fair");
  const bridge = project("p2", "Bridge build", { team_set_id: "old", graded: true });
  const pitchGrading = project("p3", "Pitch", { activity_id: "a4" });
  const some = offer([pitch, lab], { projects: [fair, bridge, pitchGrading] });

  it("offers every project after the activities, and a video activity under its own name", async () => {
    await mount(roster, some);
    await act(async () => ownSwitch().click());

    expect(picks().map((b) => b.textContent)).toEqual([
      "Week 1 · Lab 1Own teams",
      "Week 4 · Pitch",
      "Project · Robot fair",
      "Project · Bridge build",
    ]);
  });

  it("greys out a project with a grade on it, and it cannot be picked", async () => {
    await mount(roster, some);
    await act(async () => ownSwitch().click());

    const graded = pick("Project · Bridge build");
    expect(graded.disabled).toBe(true);
    expect(graded.title).toBe(GRADED);
    expect(graded.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Locked");
    expect(pick("Project · Robot fair").disabled).toBe(false);
  });

  it("sends the project picked as the target, its set named for it", async () => {
    const { onApplied } = await mount(roster, some);
    await act(async () => ownSwitch().click());
    await act(async () => pick("Project · Robot fair").click());

    expect(draftTitle()).toBe("Draft for Project · Robot fair");
    await act(async () => button("Apply").click());

    expect(sent().target.kind).toBe("own");
    expect(workIds()).toEqual(["project p1"]);
    expect(sent().baseName).toBe("Robot fair teams");
    expect(onApplied.mock.calls[0][0]).toContain("for Project · Robot fair");
  });

  it("makes ONE set for two activities and a project ticked together", async () => {
    const { onApplied } = await mount(roster, some);
    await act(async () => ownSwitch().click());
    await act(async () => pick("Project · Robot fair").click());
    await act(async () => pick("Week 1 · Lab 1").click());
    await act(async () => pick("Week 4 · Pitch").click());

    // A video activity is an activity to her, though its teams are its project's.
    expect(draftTitle()).toBe("Draft for 2 activities and 1 project");
    await act(async () => button("Apply").click());

    expect(applyNewSet).toHaveBeenCalledTimes(1);
    expect(workIds()).toEqual(["activity a1", "project p3", "project p1"]);
    expect(sent().baseName).toBe("Lab 1, Pitch and Robot fair teams");
    expect(onApplied.mock.calls[0][0]).toContain("for 2 activities and 1 project");
  });

  it("gives a video activity's teams to its project, which is what is graded", async () => {
    await mount(roster, some);
    await act(async () => ownSwitch().click());
    await act(async () => pick("Week 4 · Pitch").click());
    await act(async () => button("Apply").click());

    expect(workIds()).toEqual(["project p3"]);
    expect(sent().baseName).toBe("Pitch teams");
  });

  it("leaves out a video each student hands in alone: it has no teams to give", async () => {
    const reflection = { ...activity("a5", 5, "Reflection", null), type: "video" } as Activity;
    await mount(
      roster,
      offer([pitch, reflection], {
        projects: [pitchGrading, project("p5", "Reflection", { activity_id: "a5", team_set_id: "solo", individual: true })],
      }),
    );
    await act(async () => ownSwitch().click());

    expect(picks().map((b) => b.textContent)).toEqual(["Week 4 · Pitch"]);
  });

  it("marks a project that has teams of its own", async () => {
    await mount(roster, offer([], { projects: [project("p1", "Robot fair", { team_set_id: "robot" })], ownSets: ["p1"] }));
    await act(async () => ownSwitch().click());

    expect(picks().map((b) => b.textContent)).toEqual(["Project · Robot fairOwn teams"]);
  });
});

describe("sections", () => {
  const sec = (id: string, name: string, position: number): CourseSection => ({
    id,
    course_id: "c1",
    name,
    position,
    created_at: "",
  });
  const A = sec("secA", "Section A", 0);
  const B = sec("secB", "Section B", 1);
  /** Nine students: 1–4 in A, 5–9 in B. */
  const roster = Array.from({ length: 9 }, (_, i) => ({ ...student(i + 1), section_id: i < 4 ? A.id : B.id }));
  const inA = new Set(roster.slice(0, 4).map((s) => s.name));
  const team = (id: string, name: string, members: Student[], position: number): TeamWithMembers => ({
    id,
    team_set_id: "old",
    name,
    position,
    created_at: "",
    members,
  });
  /** The class as it is seated now: two teams in A, two in B. */
  const seated = [
    team("t1", "Team 1", roster.slice(0, 2), 0),
    team("t2", "Team 2", roster.slice(2, 4), 1),
    team("t3", "Team 3", roster.slice(4, 6), 2),
    team("t4", "Team 4", roster.slice(6, 9), 3),
  ];
  const scope = () => host.querySelector<HTMLSelectElement>("#fv-ft-section") as HTMLSelectElement;
  const pickScope = async (value: string) =>
    act(async () => {
      scope().value = value;
      scope().dispatchEvent(new Event("change", { bubbles: true }));
    });

  it("draws every section on its own, so no team holds two", async () => {
    await mount(roster, { sections: [A, B] });
    await act(async () => button("2").click());

    expect(Array.from(scope().options).map((o) => o.value)).toEqual(["all", "secA", "secB"]);
    expect(cards()).toHaveLength(4);
    for (const card of cards()) {
      const from = new Set(namesOn(card).map((n) => inA.has(n)));
      expect(from.size).toBe(1);
    }
    await act(async () => button("Apply").click());
    const [, input] = applyNewSet.mock.calls[0] as unknown as [string, { groups: { name: string }[] }];
    expect(input.groups.map((g) => g.name)).toEqual(["Team 1", "Team 2", "Team 3", "Team 4"]);
  });

  it("offers Move here only on teams of the picked student's own section", async () => {
    await mount(roster, { sections: [A, B] });
    await act(async () => button("2").click());
    const first = cards()[0];
    const who = namesOn(first)[0];
    await act(async () => button(who, first).click());

    const offering = cards().filter((c) => Array.from(c.querySelectorAll("button")).some((b) => b.textContent === "Move here"));
    expect(offering).toHaveLength(1);
    expect(namesOn(offering[0]).every((n) => inA.has(n))).toBe(inA.has(who));
  });

  it("draws one section alone and makes its teams beside the others, in the set in use", async () => {
    const { onApplied } = await mount(roster, { sections: [A, B], teams: seated, initialScope: "secB" });
    await act(async () => button("2").click());

    expect(scope().value).toBe("secB");
    expect(draftTitle()).toBe("Draft for Section B");
    expect(cards().flatMap(namesOn).sort()).toEqual(roster.slice(4).map((s) => s.name).sort());
    // Teams 1 to 4 are rows of the set already, so the new ones take 5 and 6.
    expect(cards().map((c) => c.getAttribute("aria-label"))).toEqual(["Team 5", "Team 6"]);

    await act(async () => button("Apply").click());
    expect(applyNewSet).not.toHaveBeenCalled();
    const [setId, now, groups] = applyIntoSet.mock.calls[0] as unknown as [
      string,
      TeamWithMembers[],
      { name: string; studentIds: string[] }[],
    ];
    expect(setId).toBe("old");
    expect(now).toBe(seated);
    expect(groups.map((g) => g.name)).toEqual(["Team 5", "Team 6"]);
    expect(groups.flatMap((g) => g.studentIds).sort()).toEqual(roster.slice(4).map((s) => s.id).sort());
    expect(onApplied.mock.calls[0][0]).toContain("Everyone in the other sections is on the team they were on");
  });

  it("makes a whole new set for one section when nobody else is on a team", async () => {
    await mount(roster, { sections: [A, B], teams: [seated[0], seated[1]] });
    await pickScope("secA");
    await act(async () => button("2").click());
    await act(async () => button("Apply").click());

    expect(applyIntoSet).not.toHaveBeenCalled();
    const [, input] = applyNewSet.mock.calls[0] as unknown as [string, { groups: { name: string; studentIds: string[] }[] }];
    expect(input.groups.map((g) => g.name)).toEqual(["Team 1", "Team 2"]);
  });

  it("carries the other sections' teams into the set of the work ticked", async () => {
    await mount(roster, { sections: [A, B], ...offer([challenge], { teams: seated }) });
    await pickScope("secA");
    await act(async () => button("2").click());
    await act(async () => ownSwitch().click());
    await act(async () => pick("Week 2 · Challenge 2").click());
    expect(draftTitle()).toBe("Draft for Week 2 · Challenge 2 · Section A");
    await act(async () => button("Apply").click());

    const [, input] = applyNewSet.mock.calls[0] as unknown as [string, { groups: { name: string; studentIds: string[] }[] }];
    // Section B's two teams as they are, and two new ones for A beside them.
    expect(input.groups.map((g) => g.name)).toEqual(["Team 1", "Team 2", "Team 3", "Team 4"]);
    expect(input.groups[2].studentIds).toEqual(["s5", "s6"]);
    expect(input.groups[3].studentIds).toEqual(["s7", "s8", "s9"]);
    expect(input.groups.slice(0, 2).flatMap((g) => g.studentIds).sort()).toEqual(["s1", "s2", "s3", "s4"]);
  });

  it("carries them for several ticked together when all of them run with the class's teams", async () => {
    await mount(roster, { sections: [A, B], ...offer([challenge, quiz], { teams: seated, projects: [project("p1", "Robot fair")] }) });
    await pickScope("secA");
    await act(async () => button("2").click());
    await act(async () => ownSwitch().click());
    await act(async () => pick("Week 2 · Challenge 2").click());
    await act(async () => pick("Week 3 · Quiz 3").click());
    await act(async () => pick("Project · Robot fair").click());
    expect(draftTitle()).toBe("Draft for 2 activities and 1 project · Section A");
    await act(async () => button("Apply").click());

    expect(workIds()).toEqual(["activity a2", "activity a3", "project p1"]);
    expect(sent().groups.map((g) => g.name)).toEqual(["Team 1", "Team 2", "Team 3", "Team 4"]);
    expect(sent().groups[2].studentIds).toEqual(["s5", "s6"]);
  });

  it("will not draw one section for work whose teams differ now, and says so", async () => {
    await mount(roster, { sections: [A, B], ...offer([lab, challenge], { teams: seated }) });
    await pickScope("secA");
    await act(async () => ownSwitch().click());
    await act(async () => pick("Week 1 · Lab 1").click());
    await act(async () => pick("Week 2 · Challenge 2").click());

    expect(host.querySelector('[role="alert"]')?.textContent).toContain("These have different teams now");
    expect(button("Apply").disabled).toBe(true);
    // All sections drawn leaves nobody's teams to keep.
    await pickScope("all");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(button("Apply").disabled).toBe(false);
  });

  it("counts each section on its own when students choose, and offers no one section", async () => {
    await mount(roster, { sections: [A, B], teams: seated, initialScope: B.id });
    await act(async () => button("Students choose").click());
    await act(async () => button("3").click());
    // Four in A is two teams, five in B is two more: three would leave a section short.
    expect(cards().map((c) => c.getAttribute("aria-label"))).toEqual(["Team 1", "Team 2", "Team 3", "Team 4"]);
    expect(host.querySelector("#fv-ft-section")).toBeNull();
  });
});

describe("Students choose", () => {
  const roster = Array.from({ length: 5 }, (_, i) => student(i + 1));
  const type = async (id: string, value: string) =>
    act(async () => {
      const input = host.querySelector<HTMLInputElement>(`#${id}`) as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const chosenSize = () => host.querySelector('[aria-labelledby="fv-ft-size"] [aria-checked="true"]')?.textContent;
  const teamCount = () => host.querySelector<HTMLInputElement>("#fv-ft-count")?.value;

  it("gives the seats for a number of teams, and the number for the seats", async () => {
    await mount(roster);
    await act(async () => button("Students choose").click());
    await type("fv-ft-count", "2");
    await type("fv-ft-count", "1");
    expect(chosenSize()).toBe("5");
    await type("fv-ft-count", "2");
    expect(chosenSize()).toBe("3");
    await act(async () => button("2").click());
    expect(teamCount()).toBe("3");
    expect(cards()).toHaveLength(3);
  });

  it("opens empty teams the class moves onto, with nobody put on them", async () => {
    const { onApplied } = await mount(roster);
    await act(async () => button("Students choose").click());
    await act(async () => button("2").click());
    await act(async () => button("Open to students").click());
    const [courseId, input] = applyNewSet.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(courseId).toBe("c1");
    expect(input).toEqual({
      size: 2,
      target: { kind: "class", currentSetId: "old" },
      groups: ["Team 1", "Team 2", "Team 3"].map((name) => ({ name, studentIds: [] })),
      baseName: "Chosen by students · teams of 2",
      picks: { closesAt: null },
    });
    expect(onApplied).toHaveBeenCalledTimes(1);
  });

  it("opens them for chosen work until a time, and not until one that has passed", async () => {
    await mount(roster, offer([challenge], { projects: [project("p1", "Robot fair")] }));
    await act(async () => button("Students choose").click());
    await act(async () => ownSwitch().click());
    expect(button("Open to students").disabled).toBe(true);
    await act(async () => pick("Project · Robot fair").click());
    await type("fv-ft-closes", "2020-01-05T17:00");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("already passed");
    expect(button("Open to students").disabled).toBe(true);
    await type("fv-ft-closes", "2099-01-05T17:00");
    await act(async () => button("Open to students").click());
    const input = (applyNewSet.mock.calls[0] as unknown as [string, Sent & { picks: { closesAt: string } }])[1];
    expect(workIds()).toEqual(["project p1"]);
    expect(input.baseName).toBe("Robot fair teams");
    expect(input.picks.closesAt).toBe(new Date("2099-01-05T17:00").toISOString());
  });
});
