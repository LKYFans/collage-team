// The Projects tab in the student app's sidebar (0063), and where it puts
// itself on the URL: ?s=projects for the list, &proj=<id> for one project —
// the faculty app's own spelling, so one link opens the project for staff and
// students alike. Back and forward walk it like any other page.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Enrolment } from "@/checkins/studentData";
import type { StudentProject } from "@/projects/types";

const enrolment = {
  student: { id: "s1", name: "Ada", course_id: "c1", avatar_tint: null },
  course: { id: "c1", name: "AP 50", code: "AP50", term: "Fall" },
  team: { id: "t1", name: "Team 1" },
  teammates: [],
  teams: [{ id: "t1", name: "Team 1", members: [] }],
} as unknown as Enrolment;

vi.mock("@/checkins/studentData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/checkins/studentData")>();
  return {
    ...real,
    getEnrolment: vi.fn(async () => enrolment),
    listMyCourses: vi.fn(async () => [enrolment.course]),
    listAssignments: vi.fn(async () => []),
  };
});

const project: StudentProject = {
  project: {
    id: "p1",
    course_id: "c1",
    title: "Project fair",
    graders_per_team: 2,
    team_set_id: null,
    position: 0,
    released_at: null,
    takes_video: false,
    activity_id: null,
    individual: false,
    created_at: "",
    updated_at: "",
  },
  categories: [],
};
const listStudentProjects = vi.fn(async () => [structuredClone(project)]);
vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return { ...real, listStudentProjects, myProjectResults: vi.fn(async () => ({ released: false })) };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { StudentApp } = await import("./StudentApp");

let host: HTMLDivElement;
let root: Root;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });

async function mount() {
  await act(async () => {
    root.render(<StudentApp account="ada@example.edu" onSignOut={async () => undefined} />);
  });
  await settle();
}

const nav = (label: string) =>
  [...host.querySelectorAll(".sv-navbtn")].find((b) => b.textContent?.includes(label)) as HTMLElement;
const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
const back = async () => {
  await act(async () => {
    window.history.back();
    await new Promise((r) => setTimeout(r, 30));
  });
  await settle();
};

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/ck");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the student app's Projects tab", () => {
  it("opens from the sidebar, lists the course's projects, and opens one", async () => {
    await mount();
    expect(nav("Assignments").className).toContain("on");

    await click(nav("Projects"));
    expect(nav("Projects").className).toContain("on");
    expect(nav("Assignments").className).not.toContain("on");
    expect(window.location.search).toBe("?s=projects");
    expect(host.querySelector("h1")?.textContent).toBe("Projects");

    await click(host.querySelector(".sv-row") as Element);
    expect(window.location.search).toBe("?s=projects&proj=p1");
    expect(host.querySelector("h1")?.textContent).toBe("Project fair");

    // Back is the list; back again is where they came from.
    await back();
    expect(window.location.search).toBe("?s=projects");
    expect(host.querySelector("h1")?.textContent).toBe("Projects");
    await back();
    expect(window.location.search).toBe("");
    expect(nav("Assignments").className).toContain("on");
  });

  it("opens straight to a project from its link", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1");
    await mount();
    expect(host.querySelector("h1")?.textContent).toBe("Project fair");
    expect(window.location.search).toBe("?s=projects&proj=p1");
    expect(nav("Projects").className).toContain("on");
  });

  it("goes back to the list when the tab is pressed again", async () => {
    window.history.replaceState(null, "", "/ck?s=projects&proj=p1");
    await mount();
    await click(nav("Projects"));
    expect(window.location.search).toBe("?s=projects");
    expect(host.querySelector("h1")?.textContent).toBe("Projects");
  });
});
