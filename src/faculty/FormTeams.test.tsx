// Form teams on Roster and teams: a draft that writes nothing until Apply.
//
// Pinned here: the draft's sizes read the way the page says them, "avoid
// repeat teammates" keeps apart everyone the team log says has worked
// together and marks who it could not, a student can be moved without a
// mouse, and Apply hands the whole draft — every student, the activity it is
// for — to the one write that makes a new set.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamStint } from "@/checkins/teammateHistory";
import type { Activity, Course, Student } from "@/checkins/types";

const applyNewSet = vi.fn(async () => ({
  moved: 0,
  created: 0,
  renamed: 0,
  setName: "New Set",
  record: { moved: [], created: [], renamed: [] },
}));
vi.mock("./assistant/seating", () => ({ applyNewSet }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { FormTeams, layoutText } = await import("./FormTeams");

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

const challenge = { id: "a2", course_id: "c1", week: 2, title: "Challenge 2" } as Activity;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  applyNewSet.mockClear();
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
        activities={[challenge]}
        tfs={[]}
        currentSetId="old"
        inUseSize={null}
        stints={[]}
        sections={[course]}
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
const avoidSwitch = () => {
  const sw = host.querySelector<HTMLButtonElement>('[role="switch"]');
  if (!sw) throw new Error("no Avoid repeat teammates switch");
  return sw;
};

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
    await mount(roster, { stints });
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
    await mount(roster, { stints: together("t1", roster.slice(0, 2)) });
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
    await mount(roster, { stints: together("t1", roster) });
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

  it("shows no count and no marks when nobody has been on a team together yet", async () => {
    await mount(Array.from({ length: 6 }, (_, i) => student(i + 1)));

    expect(host.textContent).not.toContain("past pair");
    expect(marks()).toBe(0);
    expect(repeatsPill()).toBeNull();
  });

  it("draws without the log when it cannot be read, and the switch says why", async () => {
    await mount(Array.from({ length: 6 }, (_, i) => student(i + 1)), { stints: null });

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
  it("writes the whole draft as a new set, for the activity picked", async () => {
    const roster = Array.from({ length: 9 }, (_, i) => student(i + 1));
    const { onApplied } = await mount(roster);
    await act(async () => button("3").click());
    const select = host.querySelector<HTMLSelectElement>("#fv-ft-for");
    if (!select) throw new Error("no Teams for field");
    await act(async () => {
      select.value = "a2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(applyNewSet).not.toHaveBeenCalled();
    await act(async () => button("Apply").click());

    expect(applyNewSet).toHaveBeenCalledTimes(1);
    const [courseId, input] = applyNewSet.mock.calls[0] as unknown as [
      string,
      { size: number; previousSetId: string; activityId: string; baseName: string; groups: { name: string; studentIds: string[] }[] },
    ];
    expect(courseId).toBe("c1");
    expect(input.size).toBe(3);
    expect(input.previousSetId).toBe("old");
    expect(input.activityId).toBe("a2");
    expect(input.baseName).toBe("Challenge 2 teams");
    expect(input.groups.map((g) => g.name)).toEqual(["Team 1", "Team 2", "Team 3"]);
    expect(input.groups.flatMap((g) => g.studentIds).sort()).toEqual(roster.map((s) => s.id).sort());
    expect(onApplied).toHaveBeenCalledTimes(1);
  });
});
