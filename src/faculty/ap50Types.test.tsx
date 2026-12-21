// Combo, Challenge, Skills and Amplify are AP 50's own types (0071). A course
// offers them only when its instructor ticks "AP 50 course" — on the new-course
// form, or later at the foot of "+ Activity" — and any other course hands work
// in as an Assignment. These drive the form, the menu, the Activities screen's
// own "+ Activity" and the activity page's Type picker the way an instructor
// does, and check what each one makes or sends.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { offeredTypes, type Activity, type ActivityType, type Course } from "@/checkins/types";
import type { FacultyData } from "./FacultyApp";

const createCourse = vi.fn(async (input: { name: string }) => ({ id: "new", name: input.name }) as Course);
const createActivity = vi.fn(async (input: { courseId: string; week: number; title: string }) => ({
  id: "made",
  course_id: input.courseId,
  week: input.week,
  title: input.title,
  type: "upload",
}) as unknown as Activity);
const updateActivity = vi.fn(async () => undefined);
const setAP50Course = vi.fn(async () => undefined);
vi.mock("@/checkins/data", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createCourse: (i: { name: string }) => createCourse(i),
  countStudents: vi.fn(async () => new Map()),
  createActivity: (i: { courseId: string; week: number; title: string }) => createActivity(i),
  updateActivity: (...a: unknown[]) => updateActivity(...(a as [])),
  setAP50Course: (...a: unknown[]) => setAP50Course(...(a as [])),
  deleteActivity: vi.fn(async () => undefined),
}));
const ensureCheckIn = vi.fn(async () => undefined);
vi.mock("./facultyData", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ensureCheckIn: (...a: unknown[]) => ensureCheckIn(...(a as [])),
  listReopens: vi.fn(async () => []),
  listUploads: vi.fn(async () => new Map()),
}));
vi.mock("@/checkins/audio", () => ({ deleteActivityRecordings: vi.fn(async () => undefined) }));
vi.mock("@/checkins/purge", () => ({ purgeActivityStorage: vi.fn(async () => undefined) }));
vi.mock("./useSignedActivityFiles", () => ({
  useSignedActivityFiles: () => ({ urls: new Map(), refresh: vi.fn() }),
}));
vi.mock("./ActivityTeamPanel", () => ({ ActivityTeamPanel: () => null }));
vi.mock("./ClearArtifacts", () => ({ ClearArtifacts: () => null }));
vi.mock("./FacultyApp", () => ({ linkToActivity: () => "https://example.test/a" }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { CoursesScreen } = await import("./CoursesScreen");
const { ActivitiesScreen } = await import("./ActivitiesScreen");
const { ActivityDetail } = await import("./ActivityDetail");

const GATED = ["combo", "challenge", "skills", "amplify"];

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
const click = async (el: Element | null | undefined) => {
  if (!el) throw new Error("nothing to click");
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const button = (t: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.includes(t));
const menuItems = () =>
  [...host.querySelectorAll<HTMLElement>("[role=menu] [role=menuitem]")].map((b) => b.textContent ?? "");

function typeInto(el: HTMLInputElement | null | undefined, value: string) {
  if (!el) throw new Error("no such field");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

// ------------------------------------------------------------ the new course

describe("the new-course form's AP 50 box", () => {
  const box = () => host.querySelector<HTMLInputElement>(".fv-newcourse-check input[type=checkbox]");

  async function form() {
    await act(async () =>
      root.render(<CoursesScreen courses={[]} onOpen={vi.fn()} onCreated={vi.fn(async () => undefined)} />),
    );
    await act(async () =>
      typeInto(host.querySelector<HTMLInputElement>(".fv-newcourse-field input"), "Thermodynamics"),
    );
  }

  it("is unticked, and says what ticking it adds", async () => {
    await form();
    expect(box()?.checked).toBe(false);
    const label = host.querySelector(".fv-newcourse-check")?.textContent;
    expect(label).toContain("AP 50 course");
    expect(label).toContain("Adds the Combo, Challenge, Skills and Amplify activity types");
  });

  it("left alone, makes an ordinary course and sends no flag at all", async () => {
    await form();
    await click(button("Create course"));
    expect(createCourse).toHaveBeenCalledWith({ name: "Thermodynamics", code: "", term: "" });
  });

  it("ticked, makes an AP 50 course", async () => {
    await form();
    await click(box());
    expect(box()?.checked).toBe(true);
    await click(button("Create course"));
    expect(createCourse).toHaveBeenCalledWith({ name: "Thermodynamics", code: "", term: "", legacyTypes: true });
  });
});

// ------------------------------------------------------- the Activities screen

const course = (legacy: boolean): Course =>
  ({ id: "c1", name: "C", owner_id: "me", legacy_types: legacy }) as unknown as Course;

function screenData(legacy: boolean, over: Partial<FacultyData> = {}): FacultyData {
  return {
    course: course(legacy),
    activities: [],
    weeks: [{ id: "w1", course_id: "c1", week: 1, starts_on: null, ends_on: null, name: null }],
    roster: [],
    teams: [],
    questions: [],
    checkIns: [],
    results: [],
    stats: new Map(),
    can: { grade: true, author: true, rubric: true, release: true, runCheckIns: true, isOwner: true },
    ...over,
  } as unknown as FacultyData;
}

async function activities(d: FacultyData) {
  await act(async () =>
    root.render(
      <ActivitiesScreen
        data={d}
        view="rows"
        onView={vi.fn()}
        onOpen={vi.fn()}
        onChanged={vi.fn(async () => undefined)}
        onError={(e) => {
          throw e;
        }}
      />,
    ),
  );
  await settle();
}

const openMenu = () => click(host.querySelector<HTMLElement>("[aria-haspopup=menu]"));
const ap50Box = () => host.querySelector<HTMLButtonElement>("[role=menuitemcheckbox]");

describe("+ Activity in an ordinary course", () => {
  it("offers an Assignment and none of AP 50's types", async () => {
    await activities(screenData(false));
    await openMenu();
    const items = menuItems();
    expect(items.some((t) => t.startsWith("Assignment"))).toBe(true);
    // The AP 50 course's first entry, which makes a Combo, is not here.
    expect(items.some((t) => t.startsWith("Activity"))).toBe(false);
    for (const word of ["Combo", "Challenge", "Skills", "Amplify"]) {
      expect(items.join(" ")).not.toContain(word);
    }
    // Live questions, a team evaluation and a video are every course's.
    expect(items.map((t) => t.split(/On |Rate |One /)[0])).toEqual(
      expect.arrayContaining(["Live questions", "Team evaluation", "Video submission"]),
    );
  });

  it("makes an Assignment, with its individual check-in", async () => {
    await activities(screenData(false));
    await openMenu();
    await click([...host.querySelectorAll("[role=menuitem]")].find((b) => b.textContent?.startsWith("Assignment")));
    expect(createActivity).toHaveBeenCalledTimes(1);
    expect(updateActivity).toHaveBeenCalledWith("made", { type: "upload", question_count: 0, points_total: 0 });
    expect(ensureCheckIn).toHaveBeenCalledTimes(1);
    expect(ensureCheckIn).toHaveBeenCalledWith(expect.objectContaining({ type: "upload" }), "individual", []);
  });

  it("an add with no type named makes an Assignment too", async () => {
    await activities(screenData(false));
    // The empty week's own button.
    await click(button("Add the first activity"));
    expect(updateActivity).toHaveBeenCalledWith("made", { type: "upload", question_count: 0, points_total: 0 });
  });

  it("lets the owner tick AP 50 course from the menu, and the menu stays open", async () => {
    await activities(screenData(false));
    await openMenu();
    expect(ap50Box()?.getAttribute("aria-checked")).toBe("false");
    expect(ap50Box()?.disabled).toBe(false);
    expect(ap50Box()?.textContent).toContain("Adds the Combo, Challenge, Skills and Amplify activity types");
    await click(ap50Box());
    expect(setAP50Course).toHaveBeenCalledWith("c1", true);
    expect(host.querySelector("[role=menu]")).not.toBeNull();
  });

  it("shows a TF no box at all", async () => {
    await activities(
      screenData(false, {
        can: { grade: true, author: true, rubric: true, release: true, runCheckIns: true, isOwner: false },
      } as Partial<FacultyData>),
    );
    await openMenu();
    expect(ap50Box()).toBeNull();
  });
});

describe("+ Activity in an AP 50 course", () => {
  it("makes a Combo from its first entry, as it always has, and offers an Assignment beside it", async () => {
    await activities(screenData(true));
    await openMenu();
    const items = menuItems();
    expect(items[0]).toMatch(/^Activity\s*Work they hand in/);
    expect(items[1]).toMatch(/^Assignment/);
    await click(host.querySelector("[role=menuitem]"));
    expect(updateActivity).toHaveBeenCalledWith("made", { type: "combo", question_count: 0, points_total: 0 });
  });

  it("cannot be unticked while it holds a Combo, and says why", async () => {
    const combo = { id: "k", course_id: "c1", week: 1, title: "Combo 1", type: "combo", position: 0 } as unknown as Activity;
    await activities(screenData(true, { activities: [combo] }));
    await openMenu();
    expect(ap50Box()?.getAttribute("aria-checked")).toBe("true");
    expect(ap50Box()?.disabled).toBe(true);
    expect(ap50Box()?.textContent).toContain(
      "This course has Combo, Challenge, Skills or Amplify activities, so it stays an AP 50 course.",
    );
  });

  it("can be unticked while it holds none of them", async () => {
    await activities(screenData(true));
    await openMenu();
    expect(ap50Box()?.disabled).toBe(false);
    await click(ap50Box());
    expect(setAP50Course).toHaveBeenCalledWith("c1", false);
  });
});

// ------------------------------------------------------------ the Type picker

describe("the activity page's Type picker", () => {
  const options = () =>
    [...host.querySelectorAll<HTMLOptionElement>("#fv-ed-type option")].map((o) => o.value as ActivityType);

  async function detail(legacy: boolean | undefined, type: ActivityType) {
    const a = {
      id: "a", course_id: "c1", week: 1, title: "Essay", type, stage: 2, position: 0,
      completion: false, question_count: 0, points_total: 10, files: [],
    } as unknown as Activity;
    const d = screenData(legacy ?? true, {
      activities: [a],
      ...(legacy === undefined ? { course: { id: "c1", name: "C" } as Course } : {}),
    });
    await act(async () =>
      root.render(
        <ActivityDetail
          data={d}
          activity={a}
          onBack={vi.fn()}
          onRubric={vi.fn()}
          onGrade={vi.fn()}
          onCheckIn={vi.fn()}
          onDuplicate={vi.fn()}
          onChanged={vi.fn()}
          onError={vi.fn()}
        />,
      ),
    );
    await settle();
    await click(button("Edit activity"));
  }

  it("offers an ordinary course only the Assignment", async () => {
    await detail(false, "upload");
    expect(options()).toEqual(["upload"]);
    expect(options().some((t) => GATED.includes(t))).toBe(false);
  });

  it("offers an AP 50 course every rubric-graded type, as before", async () => {
    await detail(true, "combo");
    expect(options()).toEqual(["challenge", "combo", "skills", "amplify", "upload"]);
  });

  it("reads a database without 0071 as an AP 50 course", async () => {
    await detail(undefined, "combo");
    expect(options()).toEqual(["challenge", "combo", "skills", "amplify", "upload"]);
  });

  it("still shows an activity's own type when the course does not offer it", async () => {
    await detail(false, "combo");
    expect(options()).toEqual(["upload", "combo"]);
    expect(host.querySelector<HTMLSelectElement>("#fv-ed-type")?.value).toBe("combo");
  });
});

describe("offeredTypes", () => {
  it("is every type for an AP 50 course and all but the four for any other", () => {
    expect(offeredTypes({ legacy_types: true })).toEqual(
      ["challenge", "combo", "skills", "amplify", "upload", "live", "teameval", "video"],
    );
    expect(offeredTypes({ legacy_types: false })).toEqual(["upload", "live", "teameval", "video"]);
  });
});
