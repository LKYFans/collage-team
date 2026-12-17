// The admin page as an admin uses it: only for platform admins, a class list
// that searches, a new class that takes what its buckets need, switches that
// say nothing is deleted, rules that wait for the rules they need, and the
// platform's own settings.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RULES } from "@/classRules/registry";
import type { AdminClass } from "./model";

const ap50: AdminClass = {
  id: "c1",
  name: "Applied Physics 50",
  code: "AP50A",
  term: "Fall 2026",
  created_at: "2026-09-01",
  instructor_email: "kelly@college.edu",
  instructor_name: "Kelly Miller",
  waiting_for_instructor: false,
  students: 64,
  tfs: 4,
  buckets: ["assignments", "teams", "projects"],
  rules: RULES.map((r) => r.id),
  student_code: "7KQ4MP2X",
};
const bio: AdminClass = {
  ...ap50,
  id: "c2",
  name: "Biology",
  code: null,
  term: "Spring 2027",
  instructor_email: "mark@college.edu",
  instructor_name: null,
  waiting_for_instructor: true,
  students: 0,
  tfs: 0,
  buckets: ["assignments"],
  rules: [],
  student_code: "ZZZZ2222",
};

const state = { admin: true, classes: [ap50, bio] as AdminClass[] };

const data = vi.hoisted(() => ({
  amPlatformAdmin: vi.fn(),
  listClasses: vi.fn(),
  createClass: vi.fn(),
  classStaff: vi.fn(),
  classChanges: vi.fn(),
  setBucket: vi.fn(),
  setRule: vi.fn(),
  listAdmins: vi.fn(),
  addAdmin: vi.fn(),
  removeAdmin: vi.fn(),
  aiSettings: vi.fn(),
  setAi: vi.fn(),
  allowAi: vi.fn(),
  disallowAi: vi.fn(),
}));
vi.mock("./data", () => data);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { AdminApp } = await import("./AdminApp");

let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  });
const click = async (el: Element | null | undefined) => {
  if (!el) throw new Error("nothing to click");
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const button = (text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null;
const type = async (sel: string, value: string) => {
  const el = host.querySelector(sel) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const sw = (label: string) => host.querySelector(`[role="switch"][aria-label="${label}"]`) as HTMLButtonElement;

async function mount() {
  await act(async () =>
    root.render(<AdminApp uid="admin" account="admin@platform.test" onSignOut={async () => undefined} />),
  );
  await settle();
}

beforeEach(() => {
  state.admin = true;
  state.classes = [ap50, bio];
  for (const f of Object.values(data)) f.mockReset();
  data.amPlatformAdmin.mockImplementation(async () => state.admin);
  data.listClasses.mockImplementation(async () => state.classes);
  data.createClass.mockImplementation(async () => "c3");
  data.classStaff.mockImplementation(async () => [
    { role: "instructor", name: "Kelly Miller", email: "kelly@college.edu", signed_in: true },
    { role: "tf", name: "Tess", email: "tess@college.edu", signed_in: false },
  ]);
  data.classChanges.mockImplementation(async () => [
    { changed_at: "2026-09-02T10:00:00Z", kind: "bucket", item_id: "projects", enabled: true, changed_by: "admin@platform.test" },
  ]);
  data.setBucket.mockImplementation(async () => undefined);
  data.setRule.mockImplementation(async () => undefined);
  data.listAdmins.mockImplementation(async () => [{ user_id: "admin", email: "admin@platform.test", added_at: "2026-01-01" }]);
  data.aiSettings.mockImplementation(async () => ({ enabled: true, entries: ["@college.edu"] }));
  data.setAi.mockImplementation(async () => undefined);
  data.allowAi.mockImplementation(async () => undefined);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("who gets the admin page", () => {
  it("an account that isn't a platform admin is told so, and reads nothing", async () => {
    state.admin = false;
    await mount();
    expect(host.querySelector("#ad-notadmin")?.textContent).toContain("for platform admins");
    expect(data.listClasses).not.toHaveBeenCalled();
  });
});

describe("the class list", () => {
  it("shows every class with its instructor, students, buckets and rules", async () => {
    await mount();
    const rows = [...host.querySelectorAll("#ad-classes tbody tr")].map((r) => r.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Applied Physics 50");
    expect(rows[0]).toContain("Kelly Miller");
    expect(rows[0]).toContain("64");
    expect(rows[0]).toContain("AP 50 · 7");
    expect(rows[1]).toContain("mark@college.edu");
    expect(rows[1]).toContain("Hasn't signed in yet");
  });

  it("searches", async () => {
    await mount();
    await type(".ad-search", "kelly");
    const rows = [...host.querySelectorAll("#ad-classes tbody tr")];
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Applied Physics 50");
  });
});

describe("a new class", () => {
  it("picks what a bucket needs, and sends it all with the class", async () => {
    await mount();
    await click(host.querySelector("#ad-new"));
    await click(host.querySelector('[data-bucket="projects"] input'));
    expect((host.querySelector('[data-bucket="teams"] input') as HTMLInputElement).checked).toBe(true);
    expect(host.querySelector('[data-bucket="teams"]')?.textContent).toContain("Added for Project grading");
    expect(host.querySelector(".ad-summary")?.textContent).toContain("3 buckets");

    await type("#ad-name", "Mark's class");
    await type("#ad-term", "Spring 2027");
    await type("#ad-email", "mark@college.edu");
    await act(async () => (host.querySelector("#ad-newclass") as HTMLFormElement).requestSubmit());
    await settle();

    expect(data.createClass).toHaveBeenCalledWith({
      name: "Mark's class",
      term: "Spring 2027",
      code: "",
      instructorEmail: "mark@college.edu",
      buckets: ["assignments", "teams", "projects"],
      rules: [],
    });
  });

  it("asks for a name and an email before sending anything", async () => {
    await mount();
    await click(host.querySelector("#ad-new"));
    await type("#ad-email", "not an email");
    await act(async () => (host.querySelector("#ad-newclass") as HTMLFormElement).requestSubmit());
    await settle();
    expect(host.textContent).toContain("A class needs a name.");
    expect(host.textContent).toContain("doesn’t look right");
    expect(data.createClass).not.toHaveBeenCalled();
  });

  it("shows the database's refusal and stays on the form", async () => {
    data.createClass.mockImplementation(async () => {
      throw new Error("That instructor already has a class with the code BIO.");
    });
    await mount();
    await click(host.querySelector("#ad-new"));
    await type("#ad-name", "Bio");
    await type("#ad-email", "mark@college.edu");
    await act(async () => (host.querySelector("#ad-newclass") as HTMLFormElement).requestSubmit());
    await settle();
    expect(host.querySelector(".ad-error")?.textContent).toContain("already has a class");
    expect(host.querySelector("#ad-newclass")).not.toBeNull();
  });
});

describe("one class", () => {
  async function openAp50() {
    await mount();
    await click(host.querySelector("#ad-classes .ad-rowlink"));
  }

  it("says switching off deletes nothing, and asks first", async () => {
    await openAp50();
    expect(host.textContent).toContain("It never deletes anything.");
    await click(sw("Teams in this class"));
    const dialog = host.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("Turn off Teams for this class?");
    expect(dialog?.textContent).toContain("Nothing is deleted");
    // Project grading needs Teams.
    expect(dialog?.textContent).toContain("Project grading needs it");
    expect(data.setBucket).not.toHaveBeenCalled();
    await click(button("Turn off"));
    expect(data.setBucket).toHaveBeenCalledWith("c1", "teams", false);
    expect(data.listClasses).toHaveBeenCalledTimes(2);
  });

  it("switching a bucket on switches on what it needs first", async () => {
    await openAp50();
    await click(sw("Live discussion grading in this class"));
    expect(data.setBucket.mock.calls).toEqual([["c1", "live_discussion", true]]);

    data.setBucket.mockClear();
    state.classes = [{ ...ap50, buckets: ["assignments"] }, bio];
    await act(async () => root.unmount());
    root = createRoot(host);
    await openAp50();
    await click(sw("Peer evaluation in this class"));
    expect(data.setBucket.mock.calls).toEqual([
      ["c1", "teams", true],
      ["c1", "peer_eval", true],
    ]);
  });

  it("a rule waits for the rules it needs, and can't go off while one needs it", async () => {
    state.classes = [{ ...ap50, rules: ["ap50.activity_kinds", "ap50.amplify_elsewhere"] }, bio];
    await openAp50();
    await click(host.querySelector("#ad-tab-rules"));
    expect(sw(`${RULES.find((r) => r.id === "ap50.activity_kinds")!.label} in this class`).disabled).toBe(true);
    await click(sw(`${RULES.find((r) => r.id === "common.handins_close")!.label} in this class`));
    expect(data.setRule).toHaveBeenCalledWith("c1", "common.handins_close", true);

    state.classes = [{ ...ap50, rules: [] }, bio];
    await act(async () => root.unmount());
    root = createRoot(host);
    await openAp50();
    await click(host.querySelector("#ad-tab-rules"));
    expect(sw(`${RULES.find((r) => r.id === "ap50.amplify_elsewhere")!.label} in this class`).disabled).toBe(true);
  });

  it("lists the staff and counts the students, without naming them", async () => {
    await openAp50();
    await click(host.querySelector("#ad-tab-people"));
    const staff = host.querySelector("#ad-staff")?.textContent ?? "";
    expect(staff).toContain("Kelly Miller");
    expect(staff).toContain("Teaching fellow");
    expect(staff).toContain("hasn't signed in yet");
    expect(host.textContent).toContain("64 students");
  });

  it("shows the change log with who made each change", async () => {
    await openAp50();
    await click(host.querySelector("#ad-tab-log"));
    const log = host.querySelector("#ad-log")?.textContent ?? "";
    expect(log).toContain("Project grading");
    expect(log).toContain("Switched on");
    expect(log).toContain("admin@platform.test");
  });
});

describe("the platform", () => {
  it("won't let the last admin go, and switches the AI helper", async () => {
    await mount();
    await click(button("Platform"));
    expect(button("Step down")?.disabled).toBe(true);
    expect(host.querySelector("#ad-ai-list")?.textContent).toContain("@college.edu");
    await click(host.querySelector("#ad-ai-switch"));
    expect(data.setAi).toHaveBeenCalledWith(false);
  });

  it("adds a domain to the AI list, and refuses something that isn't one", async () => {
    await mount();
    await click(button("Platform"));
    await type("#ad-ai-entry", "school.edu");
    await act(async () => (host.querySelector("#ad-ai-entry")!.closest("form") as HTMLFormElement).requestSubmit());
    await settle();
    expect(data.allowAi).not.toHaveBeenCalled();
    expect(host.querySelector(".ad-error")?.textContent).toContain("@ and a domain");
    await type("#ad-ai-entry", "@school.edu");
    await act(async () => (host.querySelector("#ad-ai-entry")!.closest("form") as HTMLFormElement).requestSubmit());
    await settle();
    expect(data.allowAi).toHaveBeenCalledWith("@school.edu");
  });
});
