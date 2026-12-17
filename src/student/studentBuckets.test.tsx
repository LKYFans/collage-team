// A class's buckets in the student app (0067): only the tabs the class has,
// only the activities it has, and grades already given kept, read-only.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeFrom } from "@/buckets/active";
import { BUCKETS } from "@/buckets/registry";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import { forClassBuckets } from "@/checkins/studentData";
import type { Activity, ActivityType } from "@/checkins/types";

const without = (...off: string[]) =>
  activeFrom(BUCKETS.map((b) => ({ bucket_id: b.id, enabled: !off.includes(b.id) })));

const enrolment = {
  student: { id: "s1", name: "Ada", course_id: "c1", avatar_tint: null },
  course: { id: "c1", name: "Physics 12", code: "PH12", term: "Fall" },
  team: null,
  teammates: [],
  buckets: without("projects", "team_files", "live_questions"),
} as unknown as Enrolment;

function assignment(id: string, type: ActivityType, status: Assignment["status"], grade = "—"): Assignment {
  return {
    activity: { id, course_id: "c1", title: `Activity ${id}`, type, week: 1 } as Activity,
    indivCheckIn: null,
    teamCheckIn: null,
    myResult: null,
    teamResult: null,
    status,
    grade,
    teamGrade: "—",
    submitted: null,
    reopened: false,
  };
}

const LIST = [
  assignment("a1", "challenge", "Not started"),
  assignment("l1", "live", "Not started"),
  assignment("l2", "live", "Graded", "8/10"),
];

vi.mock("@/checkins/studentData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/checkins/studentData")>();
  return {
    ...real,
    getEnrolment: vi.fn(async () => enrolment),
    listAssignments: vi.fn(async () => structuredClone(LIST)),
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

async function mount() {
  await act(async () => {
    root.render(<StudentApp account="ada@example.edu" onSignOut={async () => undefined} />);
  });
  await settle();
}

const navLabels = () => [...host.querySelectorAll(".sv-navbtn .lbl")].map((b) => b.textContent);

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

describe("what a student sees of the class's activities", () => {
  it("drops an activity whose bucket is off, unless it was graded", () => {
    const shown = forClassBuckets(LIST, enrolment.buckets);
    expect(shown.map((a) => [a.activity.id, Boolean(a.bucketOff)])).toEqual([
      ["a1", false],
      ["l2", true],
    ]);
  });

  it("keeps everything when every bucket is on, or none were read", () => {
    expect(forClassBuckets(LIST, without()).map((a) => a.activity.id)).toEqual(["a1", "l1", "l2"]);
    expect(forClassBuckets(LIST, undefined).map((a) => a.activity.id)).toEqual(["a1", "l1", "l2"]);
  });
});

describe("the student app in a class without some buckets", () => {
  it("shows only the tabs the class has", async () => {
    await mount();
    expect(navLabels()).toEqual(["Assignments"]);
  });

  it("sends a link to a tab the class doesn't have to the list", async () => {
    window.history.replaceState(null, "", "/ck?s=projects");
    await mount();
    expect(window.location.search).toBe("");
    expect(host.querySelector(".sv-navbtn")?.className).toContain("on");
  });

  it("opens graded work from a bucket that is off as a closed page with the grade", async () => {
    window.history.replaceState(null, "", "/ck?s=detail&a=l2");
    await mount();
    expect(host.querySelector("h1")?.textContent).toBe("Activity l2");
    expect(host.textContent).toContain("This activity is closed. Your grade is kept and still counts.");
    expect(host.textContent).toContain("Your grade: 8/10");
  });

  it("doesn't open ungraded work from a bucket that is off", async () => {
    window.history.replaceState(null, "", "/ck?s=detail&a=l1");
    await mount();
    expect(host.textContent).not.toContain("This activity is closed");
    expect(window.location.search).toBe("");
  });
});
