// A student in more than one class. With one, nothing changes: straight into
// it, and no course list. With several, the course list until one is chosen,
// then that class — and "All courses" back out. A link that names a class
// opens it.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Enrolment } from "@/checkins/studentData";
import type { Course } from "@/checkins/types";

const course = (id: string, name: string) => ({ id, name, code: null, term: null }) as unknown as Course;
const chem = course("chem", "Chemistry");
const hist = course("hist", "History");
const enrolled = (c: Course) =>
  ({
    student: { id: `s-${c.id}`, name: "Ada", course_id: c.id, avatar_tint: null },
    course: c,
    team: null,
    teammates: [],
  }) as unknown as Enrolment;

let mine: Course[] = [];
const getEnrolment = vi.fn(async (id?: string | null) => {
  const c = mine.find((x) => x.id === id) ?? mine[0];
  return c ? enrolled(c) : null;
});

vi.mock("@/checkins/studentData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/checkins/studentData")>();
  return {
    ...real,
    getEnrolment,
    listMyCourses: vi.fn(async () => mine),
    listAssignments: vi.fn(async () => []),
  };
});
vi.mock("@/checkins/invites", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listMyTFInvitations: vi.fn(async () => []),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { StudentApp } = await import("./StudentApp");

let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error("nothing to click");
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const button = (t: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(t));
const card = (name: string) =>
  [...host.querySelectorAll(".sv-coursecard")].find((b) => b.textContent?.includes(name));
const title = () => host.querySelector(".sv-title")?.textContent;
const query = () => new URLSearchParams(window.location.search);

async function mount(url = "/ck") {
  window.history.replaceState(null, "", url);
  await act(async () => root.render(<StudentApp account="ada@example.edu" onSignOut={async () => undefined} />));
  await settle();
}

beforeEach(() => {
  getEnrolment.mockClear();
  window.sessionStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a student's classes", () => {
  it("goes straight into the only class, with no course list and a bare URL", async () => {
    mine = [chem];
    await mount();
    expect(title()).toBe("Chemistry");
    expect(button("All courses")).toBeUndefined();
    expect(host.textContent).not.toContain("Your courses");
    expect(query().get("c")).toBeNull();
  });

  it("lists several classes until one is chosen, then opens that one", async () => {
    mine = [chem, hist];
    await mount();
    expect(host.querySelector("h1")?.textContent).toBe("Your courses");
    expect(card("Chemistry")).toBeDefined();
    expect(query().get("s")).toBe("courses");

    await click(card("History"));
    expect(getEnrolment).toHaveBeenLastCalledWith("hist");
    expect(title()).toBe("History");
    expect(query().get("c")).toBe("hist");

    await click(button("All courses"));
    expect(host.querySelector("h1")?.textContent).toBe("Your courses");
    await click(card("Chemistry"));
    expect(title()).toBe("Chemistry");
  });

  it("opens the class a link names", async () => {
    mine = [chem, hist];
    await mount("/ck?c=hist");
    expect(title()).toBe("History");
    // Never the first-joined class on the way there.
    expect(getEnrolment).not.toHaveBeenCalledWith("chem");
  });

  it("lists the classes for a link to one they are not in", async () => {
    mine = [chem, hist];
    await mount("/ck?c=gone");
    expect(host.querySelector("h1")?.textContent).toBe("Your courses");
  });
});
