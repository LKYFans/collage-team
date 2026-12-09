// The course plan, on the fixture adapter: the instructor sets week 1, the
// own-evidence target and the milestones; a TF reads them; a milestone a team
// has handed in for stays. What changes here shows on the students' timelines.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecordError } from "@/trace";
import { fixtureStore } from "@/trace/fixture";
import { createFixtureTraceData } from "@/trace/fixtureAdapter";
import { createFixtureCoursePlanning } from "@/trace/fixtureRecord";
import { CoursePlanPage } from "./CoursePlan";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function click(el: Element) {
  await act(async () => (el as HTMLElement).click());
  await settle();
}
const byLabel = (name: string) => {
  const b = host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  expect(b, `button ${name}`).toBeTruthy();
  return b!;
};
const button = (label: string) => {
  const b = [...host.querySelectorAll<HTMLButtonElement>("button")].find((x) => x.textContent?.trim() === label);
  expect(b, `button ${label}`).toBeTruthy();
  return b!;
};
async function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const field = (scope: Element, label: string) => {
  const l = [...scope.querySelectorAll("label")].find((x) => x.textContent?.trim().startsWith(label));
  expect(l, `field ${label}`).toBeTruthy();
  return l!.querySelector<HTMLInputElement | HTMLSelectElement>("input, select")!;
};
const text = () => host.textContent ?? "";
const status = () => host.querySelector('[role="status"]')?.textContent ?? "";
const titles = () => [...host.querySelectorAll(".fp-mstitle")].map((t) => t.textContent);

function world() {
  const store = fixtureStore();
  store.staff.push({ id: "tf1", name: "Dan (TF)", initials: "DT", courseIds: ["mg486"] });
  return {
    store,
    planning: (personId = "staff1") => createFixtureCoursePlanning({ role: "staff", personId }, { store }),
    bilal: createFixtureTraceData({ role: "student", personId: "ba" }, { store }),
  };
}
async function open(planning: Parameters<typeof CoursePlanPage>[0]["planning"], onBack = vi.fn()) {
  await act(async () => root.render(<CoursePlanPage planning={planning} courseId="mg486" onBack={onBack} />));
  await settle();
}

describe("[A8-ui] Course plan", () => {
  it("lists the milestones by deadline, with how many teams have handed in", async () => {
    const w = world();
    await open(w.planning());
    expect(titles()).toEqual(["Claim registered", "Dossier started", "Artifact v0", "Red-team findings", "Red-team fixes", "Demo Day"]);
    const claim = host.querySelector(".fp-ms")!;
    expect(claim.textContent).toContain("1 team has handed in");
    expect(byLabel("Delete Claim registered").disabled).toBe(true);
    expect(byLabel("Delete Dossier started").disabled).toBe(false);
  });

  it("saves week 1 and the own-evidence target", async () => {
    const w = world();
    await open(w.planning());
    const save = button("Save the term");
    expect(save.disabled, "nothing to save yet").toBe(true);
    await type(field(host, "Own evidence") as HTMLInputElement, "30");
    expect(save.disabled).toBe(false);
    await click(save);
    expect(status()).toBe("Saved week 1 and the own-evidence target.");
    expect((await w.planning().coursePlan("mg486")).ownEvidenceShare).toBe(0.3);
  });

  it("refuses a week 1 that isn't a Monday, in the plan's own words", async () => {
    const w = world();
    await open(w.planning());
    await type(field(host, "Week 1 starts on") as HTMLInputElement, "2027-01-12");
    await click(button("Save the term"));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Week 1 starts on a Monday.");
  });

  it("adds a milestone, and it shows on a team's timeline", async () => {
    const w = world();
    await open(w.planning());
    await click(button("+ Add a milestone"));
    const form = host.querySelector('form[aria-label="New milestone"]')!;
    await type(field(form, "Title") as HTMLInputElement, "Interview plan");
    await type(field(form, "Deadline") as HTMLInputElement, "2027-02-19T17:00");
    await type(field(form, "What it asks") as HTMLInputElement, "Who you will interview, and three questions.");
    await click(button("Add milestone"));
    expect(status()).toBe("Added Interview plan.");
    expect(titles()).toContain("Interview plan");
    const v = await w.bilal.studentProgress();
    const added = v.entries.find((e) => e.kind === "milestone" && e.title === "Interview plan");
    expect(added).toBeTruthy();
  });

  it("changes a milestone in place", async () => {
    const w = world();
    await open(w.planning());
    await click(byLabel("Change Dossier started"));
    const form = host.querySelector('form[aria-label="Change Dossier started"]')!;
    await type(field(form, "Title") as HTMLInputElement, "Dossier: first draft");
    await click(button("Save"));
    expect(status()).toBe("Saved Dossier: first draft.");
    expect(titles()).toContain("Dossier: first draft");
    expect(titles()).not.toContain("Dossier started");
  });

  it("deletes a milestone only after asking", async () => {
    const w = world();
    await open(w.planning());
    await click(byLabel("Delete Dossier started"));
    const confirm = host.querySelector('[role="alertdialog"]')!;
    expect(confirm.textContent).toContain("It comes off every team's timeline.");
    expect(titles()).toContain("Dossier started");
    await click(button("Delete milestone"));
    expect(status()).toBe("Deleted Dossier started.");
    expect(titles()).not.toContain("Dossier started");
  });

  it("keeps a refusal next to the milestone", async () => {
    const w = world();
    const planning = w.planning();
    vi.spyOn(planning, "deleteMilestone").mockRejectedValue(new RecordError("Teams have handed work in for it, so it stays."));
    await open(planning);
    await click(byLabel("Delete Dossier started"));
    await click(button("Delete milestone"));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Teams have handed work in for it, so it stays.");
    expect(titles()).toContain("Dossier started");
  });

  it("a TF reads the plan and can change nothing", async () => {
    const w = world();
    await open(w.planning("tf1"));
    expect(text()).toContain("Only the course's instructor can change the plan.");
    expect(titles()).toHaveLength(6);
    const writes = [...host.querySelectorAll("button")].map((b) => b.textContent?.trim()).filter((t) => t !== "← Teams");
    expect(writes).toEqual([]);
    for (const i of host.querySelectorAll("input")) expect(i.disabled).toBe(true);
  });

  it("goes back to the teams", async () => {
    const onBack = vi.fn();
    await open(world().planning(), onBack);
    await click(button("← Teams"));
    expect(onBack).toHaveBeenCalledOnce();
  });
});
