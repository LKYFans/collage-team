// The Courses page: the faculty app's home. A new account is given nothing —
// it names its own first course — and every course is a card that enters
// that class. Inside one, "All courses" is the way back out.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "@/checkins/types";

const mk = (id: string, name: string, owner = "owner", extra: Partial<Course> = {}): Course => ({
  id,
  owner_id: owner,
  name,
  code: null,
  term: null,
  live_week: null,
  tf_can_grade: true,
  tf_can_checkin: true,
  created_at: `2026-01-0${id.length}`,
  ...extra,
});

let all: Course[] = [];
let helping: Course[] = [];

const createCourse = vi.fn(async (input: { name: string; code?: string | null; term?: string | null }) => {
  const made = mk(`new${all.length}`, input.name.trim(), "owner", {
    code: input.code?.trim() || null,
    term: input.term?.trim() || null,
  });
  all = [...all, made];
  return made;
});

vi.mock("@/lib/supabaseClient", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  isSupabaseConfigured: true,
}));
vi.mock("@/checkins/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  listCourses: vi.fn(async () => [...all, ...helping]),
  createCourse,
  countStudents: vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, id === "chem" ? 12 : 0]))),
  listStudents: vi.fn(async () => []),
  listActivities: vi.fn(async () => []),
  listTeamSets: vi.fn(async () => []),
  listCheckIns: vi.fn(async () => []),
  listResults: vi.fn(async () => []),
  listTeams: vi.fn(async () => []),
}));
vi.mock("@/checkins/rosters", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  listRosters: vi.fn(async () => []),
  listTeamsByIds: vi.fn(async () => []),
}));
vi.mock("@/faculty/facultyData", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  myTFCourses: vi.fn(async () => helping),
  listWeeks: vi.fn(async () => []),
  listTFs: vi.fn(async () => []),
  canWriteRubric: vi.fn(async () => true),
  getInstructorName: vi.fn(async () => null),
  listQuestionsFor: vi.fn(async () => []),
}));
vi.mock("@/faculty/ActivitiesScreen", () => ({ ActivitiesScreen: () => <div>ACTIVITIES</div> }));
vi.mock("@/faculty/assistant/AssistantPanel", () => ({ AssistantPanel: () => null, SHEET_QUERY: "(max-width: 1px)" }));
vi.mock("@/faculty/assistant/AssistantLauncher", () => ({ AssistantLauncher: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { FacultyApp } = await import("./FacultyApp");

let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  });
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error("nothing to click");
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const button = (t: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(t));
const card = (name: string) =>
  [...host.querySelectorAll(".fv-coursecard")].find((b) => b.textContent?.includes(name));
const h1 = () => host.querySelector("h1")?.textContent;
const query = () => new URLSearchParams(window.location.search);
function typeInto(el: HTMLInputElement | null | undefined, value: string) {
  if (!el) throw new Error("no such field");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
const field = (label: string) =>
  [...host.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label))?.querySelector("input");

async function mount(url = "/ck") {
  window.history.replaceState(null, "", url);
  await act(async () => root.render(<FacultyApp uid="owner" mode="owner" />));
  await settle();
}

beforeEach(() => {
  all = [];
  helping = [];
  createCourse.mockClear();
  window.sessionStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the Courses page", () => {
  it("gives a new account no course, and asks it to name its first", async () => {
    await mount();
    expect(h1()).toBe("Courses");
    expect(host.textContent).toContain("Create your first course");
    // In the same popup a later course gets, open already.
    expect(host.querySelector("[role=dialog]")?.textContent).toContain("Create your first course");
    expect(host.textContent).not.toContain("Applied Physics 50");
    expect(createCourse).not.toHaveBeenCalled();
    // Not inside a class: none of a class's tabs.
    expect(button("Activities")).toBeUndefined();
  });

  it("creates a course with the name it was given, and lists it", async () => {
    await mount();
    const create = button("Create course") as HTMLButtonElement;
    expect(create.disabled).toBe(true);

    await act(async () => {
      typeInto(field("Course name"), "  Introduction to Chemistry ");
      typeInto(field("Section or code"), "CHEM 101-A");
      typeInto(field("Term"), "Spring 2027");
    });
    expect(create.disabled).toBe(false);
    await click(create);

    expect(createCourse).toHaveBeenCalledWith({
      name: "  Introduction to Chemistry ",
      code: "CHEM 101-A",
      term: "Spring 2027",
    });
    const made = card("Introduction to Chemistry");
    expect(made?.textContent).toContain("CHEM 101-A · Spring 2027");
    expect(host.textContent).toContain("Created “Introduction to Chemistry”");
    // Still on the list: opening it is the next press, not this one.
    expect(h1()).toBe("Courses");
    expect(document.activeElement).toBe(made);
  });

  it("asks for another course in a popup over the list, closed by Cancel or Escape", async () => {
    all = [mk("chem", "Chemistry")];
    await mount();
    expect(host.querySelector("[role=dialog]")).toBeNull();

    await click(button("New course"));
    const dialog = host.querySelector<HTMLElement>("[role=dialog]");
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.textContent).toContain("New course");
    expect(document.activeElement).toBe(field("Course name"));
    // The list is still there behind it.
    expect(card("Chemistry")).toBeDefined();

    await click(button("Cancel"));
    expect(host.querySelector("[role=dialog]")).toBeNull();

    await click(button("New course"));
    await act(async () => {
      field("Course name")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(host.querySelector("[role=dialog]")).toBeNull();
  });

  it("enters a class from its card, and leaves it by All courses", async () => {
    all = [mk("chem", "Chemistry", "owner", { code: "CHEM 1" }), mk("hist", "History")];
    await mount();
    expect(card("Chemistry")?.textContent).toContain("12 students");
    expect(card("History")?.textContent).toContain("No students yet");

    await click(card("History"));
    expect(host.textContent).toContain("ACTIVITIES");
    expect(host.querySelector(".fv-coursetitle")?.textContent).toBe("History");
    // No section/code: the sidebar's line starts at the headcount.
    expect(host.querySelector(".fv-coursehome .fv-meta")?.textContent).toMatch(/^0 students/);
    expect(query().get("c")).toBe("hist");
    expect(button("Activities")).toBeDefined();

    await click(button("All courses"));
    expect(h1()).toBe("Courses");
    expect(query().get("c")).toBeNull();

    await click(card("Chemistry"));
    expect(host.querySelector(".fv-coursetitle")?.textContent).toBe("Chemistry");
    // The section/code says which run of the course this is.
    expect(host.querySelector(".fv-coursehome .fv-meta")?.textContent).toMatch(/^CHEM 1 ·\s*0 students/);
    expect(query().get("c")).toBe("chem");
  });

  it("opens the class a link names", async () => {
    all = [mk("chem", "Chemistry"), mk("hist", "History")];
    await mount("/ck?c=hist");
    expect(host.textContent).toContain("ACTIVITIES");
    expect(host.querySelector(".fv-coursetitle")?.textContent).toBe("History");
  });

  it("sends a link to a course that is not on the list home, and says so", async () => {
    all = [mk("chem", "Chemistry")];
    await mount("/ck?c=someone-elses");
    expect(h1()).toBe("Courses");
    expect(host.textContent).toContain("That link is for a course that isn't on your list");
    expect(query().get("c")).toBeNull();
  });

  it("lists courses it helps teach apart from its own", async () => {
    all = [mk("chem", "Chemistry")];
    helping = [mk("bio", "Biology", "colleague")];
    await mount();
    const groups = [...host.querySelectorAll(".fv-coursegroup")].map((g) => g.getAttribute("aria-label"));
    expect(groups).toEqual(["Your courses", "Courses you help teach"]);
    expect(card("Biology")?.textContent).toContain("Teaching fellow");
    expect(card("Chemistry")?.textContent).not.toContain("Teaching fellow");
  });
});
