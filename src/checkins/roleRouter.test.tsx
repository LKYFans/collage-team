// Which app an account opens (app/ck/page.tsx), now that classes are made by
// a platform admin and claimed on sign-in (0069): a class claimed this sign-in
// counts at once, an account with nothing to teach is asked rather than handed
// a course, and an account that teaches and is a student has a way to each.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  claimMyClasses: vi.fn(),
  listCourses: vi.fn(),
  getRole: vi.fn(),
  getEnrolment: vi.fn(),
  myTFCourses: vi.fn(),
  faculty: vi.fn(),
  student: vi.fn(),
}));

vi.mock("@/lib/supabaseClient", () => ({ isSupabaseConfigured: true, requireSupabase: () => ({}) }));
vi.mock("@/lib/UpdateBar", () => ({ UpdateBar: () => null }));
vi.mock("@/checkins/AuthGate", () => ({
  AuthGate: ({ children }: { children: (s: unknown, out: () => Promise<void>) => React.ReactNode }) =>
    children({ user: { id: "me", email: "me@college.edu" } }, async () => undefined),
}));
vi.mock("@/checkins/data", () => ({ claimMyClasses: m.claimMyClasses, listCourses: m.listCourses }));
vi.mock("@/checkins/studentData", () => ({ getRole: m.getRole, getEnrolment: m.getEnrolment }));
vi.mock("@/faculty/facultyData", () => ({ myTFCourses: m.myTFCourses }));
vi.mock("@/faculty/FacultyApp", () => ({
  FacultyApp: (p: { mode: string; onStudentView?: () => void }) => {
    m.faculty(p);
    return (
      <div id="app">
        faculty:{p.mode}
        {p.onStudentView ? <button id="to-student" onClick={p.onStudentView} /> : null}
      </div>
    );
  },
}));
vi.mock("@/student/StudentApp", () => ({
  StudentApp: (p: { teaches?: boolean; onTeachInstead?: () => void }) => {
    m.student(p);
    return (
      <div id="app">
        student:{p.teaches ? "teaches" : "only"}
        <button id="to-faculty" onClick={p.onTeachInstead} />
      </div>
    );
  },
  JoinScreen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  JoinPanel: ({ footer }: { footer: React.ReactNode }) => <div id="join">{footer}</div>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { default: Page } = await import("../../app/ck/page");

let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
const app = () => host.querySelector("#app")?.textContent ?? host.textContent ?? "";

const mine = { id: "c1", owner_id: "me" };
const theirs = { id: "c9", owner_id: "kelly" };
const enrolledIn = (course: { id: string; owner_id: string }) => ({ course });

async function mount() {
  await act(async () => root.render(<Page />));
  await settle();
}

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.claimMyClasses.mockResolvedValue(0);
  m.listCourses.mockResolvedValue([]);
  m.getRole.mockResolvedValue("faculty");
  m.getEnrolment.mockResolvedValue(null);
  m.myTFCourses.mockResolvedValue([]);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a class an admin made for this account", () => {
  it("opens the instructor app on the sign-in that claims it", async () => {
    m.claimMyClasses.mockResolvedValue(1);
    m.listCourses.mockResolvedValueOnce([]).mockResolvedValueOnce([mine]);
    await mount();
    expect(app()).toBe("faculty:owner");
    expect(m.listCourses).toHaveBeenCalledTimes(2);
  });

  it("reads the classes once when nothing was claimed", async () => {
    m.listCourses.mockResolvedValue([mine]);
    await mount();
    expect(app()).toBe("faculty:owner");
    expect(m.listCourses).toHaveBeenCalledTimes(1);
  });
});

describe("an account with nothing to teach yet", () => {
  it("is asked, with no course made, and “I’m teaching” goes to the instructor app", async () => {
    await mount();
    expect(host.textContent).toContain("You don’t have a class yet");
    expect(host.textContent).toContain("your platform admin sets your class up");
    const teach = [...host.querySelectorAll("button")].find((b) => b.textContent === "I’m teaching")!;
    await act(async () => teach.click());
    expect(app()).toBe("faculty:owner");
  });
});

describe("an account that teaches and is a student", () => {
  it("a student account that owns a class and is on no roster teaches", async () => {
    m.getRole.mockResolvedValue("student");
    m.listCourses.mockResolvedValue([mine]);
    await mount();
    expect(app()).toBe("faculty:owner");
  });

  it("one on a roster too starts as a student, with a way to the class they teach", async () => {
    m.getRole.mockResolvedValue("student");
    m.listCourses.mockResolvedValue([mine, theirs]);
    m.getEnrolment.mockResolvedValue(enrolledIn(theirs));
    await mount();
    expect(app()).toBe("student:teaches");
    await act(async () => (host.querySelector("#to-faculty") as HTMLButtonElement).click());
    expect(app()).toBe("faculty:owner");
    // And back.
    await act(async () => (host.querySelector("#to-student") as HTMLButtonElement).click());
    expect(app()).toBe("student:teaches");
  });

  it("an instructor on only their own roster has no student view to go to", async () => {
    m.listCourses.mockResolvedValue([mine]);
    m.getEnrolment.mockResolvedValue(enrolledIn(mine));
    await mount();
    expect(app()).toBe("faculty:owner");
    expect(host.querySelector("#to-student")).toBeNull();
  });
});
