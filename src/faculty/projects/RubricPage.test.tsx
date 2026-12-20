// A project's Rubric page: uploaded as a PDF or written, checked one category
// at a time, saved only by "Save rubric". Rendered through ProjectsScreen at
// ?edit=rubric, with the data layer, the PDF import and the AI switch's route
// mocked; what's pinned is what the instructor sees and what gets saved.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamWithMembers } from "@/checkins/types";
import type { CategoryDraft } from "@/projects/defaults";
import { resetDraftsForTests } from "@/projects/drafts";
import type { RubricDraft } from "@/projects/rubricDraft";
import type { ProjectSnapshot } from "@/projects/types";
import type { FacultyData } from "../FacultyApp";

let snapshot: ProjectSnapshot;

const loadProject = vi.fn(async (): Promise<ProjectSnapshot | null> => structuredClone(snapshot));
const saveCategories = vi.fn(async (_p: string, _drafts: CategoryDraft[], _existing: unknown[]) => undefined);

vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return { ...real, loadProject, watchProject: vi.fn(() => () => undefined), saveCategories };
});

const importRubricPdf = vi.fn(async (_o: { courseId: string; file: File }, _s?: AbortSignal): Promise<RubricDraft> => ({
  title: "ES 55 final project",
  categories: [
    { name: "Design process", levels: ["No process.", "", "Some iteration.", "", "Iterated with evidence."], kind: "scale", unit: "" },
    { name: "Run time", levels: ["Over 60 s", "", "", "", "Under 20 s"], kind: "measured", unit: "seconds" },
  ],
  notes: ["The PDF's scale had 3 levels; they are at 1, 3 and 5."],
}));
vi.mock("./rubricImportClient", () => ({ importRubricPdf }));

/** What GET /api/project-review answers. */
let aiOn = true;
const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ on: aiOn }), { status: 200 }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProjectsScreen } = await import("./ProjectsScreen");

const member = (id: string, name: string) =>
  ({ id, name, avatar_tint: null, course_id: "c1", position: 0, email: null }) as never;
const teams: TeamWithMembers[] = [
  { id: "t1", team_set_id: "set1", name: "Team 1", position: 0, created_at: "", members: [member("s1", "Ada"), member("s2", "Bo")] },
];
const levels = (name: string) => [1, 2, 3, 4, 5].map((n) => `${name} ${n}`);

function freshSnapshot({ takesVideo = true, categories = true } = {}): ProjectSnapshot {
  return {
    project: {
      id: "p1",
      course_id: "c1",
      title: "Final project",
      graders_per_team: 2,
      team_set_id: null,
      position: 0,
      released_at: null,
      takes_video: takesVideo,
      activity_id: null,
      created_at: "",
      updated_at: "",
    },
    categories: categories
      ? [
          { id: "rob", project_id: "p1", position: 0, name: "Robustness", levels: levels("Robust"), kind: "scale", unit: "", created_at: "" },
          { id: "phys", project_id: "p1", position: 1, name: "Physics", levels: levels("Physics"), kind: "scale", unit: "", created_at: "" },
        ]
      : [],
    gradings: [],
    scores: [],
  };
}

function facultyData(): FacultyData {
  return {
    course: { id: "c1", name: "ES 55", code: "ES55" },
    weeks: [],
    roster: [],
    activities: [],
    questions: [],
    checkIns: [],
    results: [],
    teams,
    teamSetId: "set1",
    tfs: [],
    instructor: "Mark",
    stats: new Map(),
    can: { isOwner: true, author: true, grade: true, release: true, rubric: true, runCheckIns: true, manageRoster: true, manageTFs: true },
  } as unknown as FacultyData;
}

let host: HTMLDivElement;
let root: Root;
const onError = vi.fn();

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function mount() {
  window.history.replaceState(null, "", "/ck?s=projects&proj=p1&edit=rubric");
  await act(async () => {
    root.render(<ProjectsScreen data={facultyData()} me="Will" home={0} onError={onError} />);
  });
  await settle();
}

/** A button by its accessible name: its aria-label, else its text. */
const named = (el: Element) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
const buttons = () => [...host.querySelectorAll("button")];
const button = (name: string) => {
  const b = buttons().find((x) => named(x) === name);
  if (!b) throw new Error(`No button ${name}: ${buttons().map(named).join(" | ")}`);
  return b;
};
const hasButton = (name: string) => buttons().some((x) => named(x) === name);
const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
/** Types into a React-controlled input or textarea. */
const type = async (el: Element, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  await act(async () => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const picker = () => host.querySelector('input[aria-label="Rubric PDF"]') as HTMLInputElement;
async function choose(file: File) {
  const input = picker();
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}
const pdf = (name: string) => new File(["%PDF-1.7"], name, { type: "application/pdf" });
/** The open category's name box; there is at most one. */
const nameBoxes = () => [...host.querySelectorAll("label")].filter((l) => l.textContent?.startsWith("Category")).map((l) => l.querySelector("input")!);
const levelBox = (category: string, score: number) =>
  host.querySelector(`textarea[aria-label="${category}, what earns a ${score}"]`) as HTMLTextAreaElement;
const text = () => host.textContent ?? "";

beforeEach(() => {
  snapshot = freshSnapshot();
  aiOn = true;
  resetDraftsForTests();
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the Rubric page", () => {
  it("starts empty with an upload for a PDF and a way to write it instead", async () => {
    snapshot = freshSnapshot({ categories: false });
    await mount();
    expect(host.querySelector("h1")?.textContent).toBe("Rubric");
    expect(hasButton("Back to Final project")).toBe(true);
    expect(text()).toContain("Upload your rubric");
    expect(text()).toContain("A PDF of your rubric. It is read into categories you can edit.");
    expect(picker().accept).toBe("application/pdf,.pdf");
    // Nothing to save yet.
    expect(hasButton("Save rubric")).toBe(false);

    await click(button("Or write it here"));
    const [name] = nameBoxes();
    expect(nameBoxes()).toHaveLength(1);
    expect(name.value).toBe("");
    expect(document.activeElement).toBe(name);
    expect(text()).not.toContain("Upload your rubric");
    expect(text()).toContain("1 category · 5 points in all");
    expect(button("Save rubric").disabled).toBe(true);
    expect(text()).toContain("Category 1 needs a name");

    await type(name, "Teamwork");
    await type(levelBox("Teamwork", 5), "Each member can explain every part.");
    expect(button("Save rubric").disabled).toBe(false);
    await click(button("Save rubric"));
    expect(saveCategories).toHaveBeenCalledTimes(1);
    const [projectId, drafts, existing] = saveCategories.mock.calls[0];
    expect(projectId).toBe("p1");
    expect(drafts.map((c) => [c.name, c.levels[4], c.kind])).toEqual([["Teamwork", "Each member can explain every part.", "scale"]]);
    expect(existing).toEqual([]);
  });

  it("reads an upload into categories without saving them, and Replace file reads another", async () => {
    snapshot = freshSnapshot({ categories: false });
    await mount();
    const first = pdf("ES55 final project rubric.pdf");
    await choose(first);

    expect(importRubricPdf.mock.calls[0][0]).toEqual({ courseId: "c1", file: first });
    expect(text()).toContain("ES55 final project rubric.pdf");
    expect(text()).toContain("Read into 2 categories. Check the wording before you save.");
    expect(text()).toContain("The PDF's scale had 3 levels; they are at 1, 3 and 5.");
    // The first is open to check, the other closed.
    expect(nameBoxes().map((b) => b.value)).toEqual(["Design process"]);
    expect(levelBox("Design process", 5).value).toBe("Iterated with evidence.");
    expect(hasButton("Edit Run time")).toBe(true);
    expect(text()).toContain("5: Under 20 s");
    expect(text()).toContain("2 categories · 10 points in all");
    expect(saveCategories).not.toHaveBeenCalled();

    const opened = vi.spyOn(picker(), "click").mockImplementation(() => undefined);
    await click(button("Replace file"));
    expect(opened).toHaveBeenCalledTimes(1);
    importRubricPdf.mockResolvedValueOnce({
      categories: [
        { name: "Robustness", levels: ["Breaks.", "", "", "", "Works every time."], kind: "scale", unit: "" },
        { name: "Physics", levels: ["", "", "", "", "Predicted and tested."], kind: "scale", unit: "" },
        { name: "Teamwork", levels: ["", "", "", "", "Everyone can explain it."], kind: "scale", unit: "" },
      ],
      notes: [],
    });
    const second = pdf("rubric v2.pdf");
    await choose(second);
    expect(importRubricPdf.mock.calls[1][0]).toEqual({ courseId: "c1", file: second });
    expect(text()).toContain("rubric v2.pdf");
    expect(text()).toContain("Read into 3 categories.");
    expect(text()).not.toContain("Design process");
    expect(saveCategories).not.toHaveBeenCalled();

    await click(button("Save rubric"));
    expect(saveCategories.mock.calls[0][1].map((c) => c.name)).toEqual(["Robustness", "Physics", "Teamwork"]);
  });

  it("says why when the PDF couldn't be read, and keeps the categories it had", async () => {
    importRubricPdf.mockRejectedValueOnce(new Error("No rubric was found in that PDF."));
    await mount();
    vi.spyOn(picker(), "click").mockImplementation(() => undefined);
    await click(button("Upload a PDF"));
    await choose(pdf("syllabus.pdf"));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("No rubric was found in that PDF.");
    expect(hasButton("Edit Robustness")).toBe(true);
    expect(hasButton("Edit Physics")).toBe(true);
  });

  it("opens one category at a time, with Edit and Done", async () => {
    await mount();
    // A saved rubric opens closed: each category's name and what a 5 is.
    expect(nameBoxes()).toHaveLength(0);
    expect(text()).toContain("5: Robust 5");
    expect(text()).toContain("5: Physics 5");
    expect(text()).toContain("2 categories · 10 points in all");

    await click(button("Edit Robustness"));
    expect(nameBoxes().map((b) => b.value)).toEqual(["Robustness"]);
    expect([5, 4, 3, 2, 1].map((n) => levelBox("Robustness", n).value)).toEqual([5, 4, 3, 2, 1].map((n) => `Robust ${n}`));

    await click(button("Edit Physics"));
    expect(nameBoxes().map((b) => b.value)).toEqual(["Physics"]);
    expect(hasButton("Edit Robustness")).toBe(true);

    await click(button("Done"));
    expect(nameBoxes()).toHaveLength(0);
    expect(document.activeElement).toBe(button("Edit Physics"));
  });

  it("adds and removes categories, and saves what is shown, only on Save rubric", async () => {
    await mount();
    await click(button("Edit Robustness"));
    await type(nameBoxes()[0], "Robust build");
    await type(levelBox("Robust build", 3), "Works, with a failure or two.");

    await click(button("+ Add a category"));
    expect(nameBoxes().map((b) => b.value)).toEqual([""]);
    await type(nameBoxes()[0], "Teamwork");

    await click(button("Edit Physics"));
    await click(button("Remove category"));
    expect(hasButton("Edit Physics")).toBe(false);
    expect(document.activeElement).toBe(button("+ Add a category"));
    expect(text()).toContain("2 categories · 10 points in all");
    expect(saveCategories).not.toHaveBeenCalled();

    await click(button("Save rubric"));
    // Nothing had been scored: no question first.
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    const [projectId, drafts, existing] = saveCategories.mock.calls[0];
    expect(projectId).toBe("p1");
    expect(drafts.map((c) => [c.name, c.levels[2]])).toEqual([
      ["Robust build", "Works, with a failure or two."],
      ["Teamwork", ""],
    ]);
    expect(drafts[0].id).toBe("rob");
    expect(existing.map((c) => (c as { id: string }).id)).toEqual(["rob", "phys"]);
    // Saved: back to the project, which is read again.
    expect(window.location.search).not.toContain("edit=rubric");
  });

  it("keeps Score + number and its unit inside the open category", async () => {
    await mount();
    await click(button("Edit Robustness"));
    expect(host.querySelector('input[aria-label="Robustness: unit"]')).toBeNull();
    await click(button("Score + number"));
    expect(button("Score + number").getAttribute("aria-pressed")).toBe("true");
    await type(host.querySelector('input[aria-label="Robustness: unit"]')!, "seconds");
    expect(text()).toContain("Graders type the number as well as picking a score.");

    await click(button("Save rubric"));
    const saved = saveCategories.mock.calls[0][1][0];
    expect([saved.kind, saved.unit]).toEqual(["measured", "seconds"]);
  });

  it("asks first when removing a category deletes scores already given", async () => {
    snapshot.gradings = [
      { project_id: "p1", team_id: "t1", slot: 1, grader_name: "Will", done_at: null, updated_by: null, updated_at: "" },
    ];
    snapshot.scores = [
      { project_id: "p1", team_id: "t1", slot: 1, category_id: "phys", score: 4, reason: "Tested it.", value: null, updated_at: "" },
    ];
    await mount();
    expect(text()).toContain("Teams have been graded. Removing a category deletes its scores.");
    await click(button("Edit Physics"));
    await click(button("Remove category"));
    await click(button("Save rubric"));

    const dialog = host.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("Save these changes?");
    expect(dialog?.textContent).toContain("Removing Physics deletes 1 score already given.");
    expect(saveCategories).not.toHaveBeenCalled();

    await click([...dialog!.querySelectorAll("button")].find((b) => b.textContent === "Save")!);
    expect(saveCategories.mock.calls[0][1].map((c) => c.id)).toEqual(["rob"]);
  });

  it("names the AI first pass only when it is on for the site", async () => {
    await mount();
    expect(fetchMock).toHaveBeenCalledWith("/api/project-review", expect.anything());
    expect(text()).toContain("Graders and the AI first pass both score against this. Each category is scored 1 to 5.");

    act(() => root.unmount());
    root = createRoot(host);
    resetDraftsForTests();
    aiOn = false;
    await mount();
    expect(text()).toContain("Graders score against this. Each category is scored 1 to 5.");
    expect(text()).not.toContain("AI");
  });

  it("doesn't ask about the AI for a project without a video", async () => {
    snapshot = freshSnapshot({ takesVideo: false });
    await mount();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(text()).toContain("Graders score against this.");
  });
});
