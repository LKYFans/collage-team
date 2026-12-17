// A student in more than one class switches between them in the sidebar, and
// the class they pick is the one a reload opens. An account that also teaches
// gets a link to the instructor view.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Enrolment } from "@/checkins/studentData";

const bio = { id: "c1", name: "Biology", code: "BIO", term: "Fall" };
const chem = { id: "c2", name: "Chemistry", code: null, term: "Fall" };
const enrolled = (course: typeof bio | typeof chem, classes: unknown[]) =>
  ({
    student: { id: `s-${course.id}`, name: "Ada", course_id: course.id, avatar_tint: null },
    course,
    team: null,
    teammates: [],
    classes,
  }) as unknown as Enrolment;

const getEnrolment = vi.hoisted(() => vi.fn());

vi.mock("@/checkins/studentData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/checkins/studentData")>();
  return {
    ...real,
    getEnrolment,
    listAssignments: vi.fn(async () => []),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { StudentApp } = await import("./StudentApp");

let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });

async function mount(props: { teaches?: boolean; onTeachInstead?: () => void } = {}) {
  await act(async () => {
    root.render(<StudentApp account="ada@example.edu" onSignOut={async () => undefined} {...props} />);
  });
  await settle();
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/ck");
  getEnrolment.mockReset();
  getEnrolment.mockImplementation(async (preferred?: string | null) =>
    enrolled(preferred === "c2" ? chem : bio, [bio, chem]),
  );
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a student in two classes", () => {
  it("picks a class in the sidebar, and a reload opens that one", async () => {
    await mount();
    const pick = host.querySelector("#sv-class") as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(["Biology · BIO", "Chemistry"]);
    expect(host.querySelector(".sv-title")?.textContent).toBe("Biology");

    await act(async () => {
      pick.value = "c2";
      pick.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(getEnrolment).toHaveBeenLastCalledWith("c2");
    expect(host.querySelector(".sv-title")?.textContent).toBe("Chemistry");
    expect(window.localStorage.getItem("sv-class")).toBe("c2");

    // A reload.
    act(() => root.unmount());
    root = createRoot(host);
    getEnrolment.mockClear();
    await mount();
    expect(getEnrolment).toHaveBeenCalledWith("c2");
    expect(host.querySelector(".sv-title")?.textContent).toBe("Chemistry");
  });
});

describe("a student in one class", () => {
  it("has no class picker", async () => {
    getEnrolment.mockImplementation(async () => enrolled(bio, [bio]));
    await mount();
    expect(host.querySelector("#sv-class")).toBeNull();
  });
});

describe("a student who also teaches", () => {
  it("gets a link to the instructor view; one who doesn't, doesn't", async () => {
    const toTeach = vi.fn();
    await mount({ teaches: true, onTeachInstead: toTeach });
    await act(async () => (host.querySelector("#sv-teach") as HTMLButtonElement).click());
    expect(toTeach).toHaveBeenCalled();

    await mount({ teaches: false, onTeachInstead: toTeach });
    expect(host.querySelector("#sv-teach")).toBeNull();
  });
});
