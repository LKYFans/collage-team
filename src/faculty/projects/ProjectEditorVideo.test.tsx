// The project editor's part in videos (0065): the setting that makes a
// project take one, the rubric of a project that does (kept on its own
// Rubric page, RubricPage.test.tsx), and, for one that doesn't, a rubric
// started from a PDF. The data layer and the rubric import are mocked; what's
// pinned is what's saved, where the editor goes next, and that an import
// saves nothing by itself.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamWithMembers } from "@/checkins/types";
import type { CategoryDraft } from "@/projects/defaults";
import type { RubricDraft } from "@/projects/rubricDraft";
import type { ProjectSnapshot } from "@/projects/types";
import type { FacultyData } from "../FacultyApp";
import { resetDraftsForTests } from "@/projects/drafts";

let snapshot: ProjectSnapshot;

const loadProject = vi.fn(async (): Promise<ProjectSnapshot | null> => structuredClone(snapshot));
const updateProject = vi.fn(async (_id: string, _patch: Record<string, unknown>) => undefined);
const saveCategories = vi.fn(async (_p: string, _drafts: CategoryDraft[], _existing: unknown[]) => undefined);
const createProject = vi.fn(
  async (_input: { title: string; takesVideo?: boolean }, _categories: CategoryDraft[]) => snapshot.project,
);

vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return {
    ...real,
    loadProject,
    watchProject: vi.fn(() => () => undefined),
    updateProject,
    saveCategories,
    createProject,
  };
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

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProjectsScreen } = await import("./ProjectsScreen");

const member = (id: string, name: string) =>
  ({ id, name, avatar_tint: null, course_id: "c1", position: 0, email: null }) as never;
const teams: TeamWithMembers[] = [
  { id: "t1", team_set_id: "set1", name: "Team 1", position: 0, created_at: "", members: [member("s1", "Ada"), member("s2", "Bo")] },
];
const levels = (name: string) => [1, 2, 3, 4, 5].map((n) => `${name} ${n}`);

function freshSnapshot(takesVideo = true, withCategories = true): ProjectSnapshot {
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
      created_at: "",
      updated_at: "",
    },
    categories: withCategories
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
async function mount(where: string) {
  window.history.replaceState(null, "", `/ck?s=projects&${where === "edit=new" ? "" : "proj=p1&"}${where}`);
  await act(async () => {
    root.render(<ProjectsScreen data={facultyData()} me="Will" home={0} onError={onError} />);
  });
  await settle();
}
const buttons = () => [...host.querySelectorAll("button")];
const button = (text: string) => {
  const b = buttons().find((x) => x.textContent?.trim() === text);
  if (!b) throw new Error(`No button ${text}: ${buttons().map((x) => x.textContent?.trim()).join(" | ")}`);
  return b;
};
const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
/** Types into a React-controlled input. */
const type = async (el: Element, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  await act(async () => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const titleBox = () => host.querySelector('input[aria-label="Project title"]') as HTMLInputElement;
const categoryNames = () => [...host.querySelectorAll("textarea.te-catname")].map((t) => (t as HTMLTextAreaElement).value);

beforeEach(() => {
  snapshot = freshSnapshot();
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

const box = () => host.querySelector('.pj-videoopt input[type="checkbox"]') as HTMLInputElement;

describe("the editor, for a project that takes a video", () => {
  it("switches videos on with the project's other settings, and says what that means", async () => {
    const fetchAiOn = vi.fn(async () => new Response(JSON.stringify({ on: true })));
    vi.stubGlobal("fetch", fetchAiOn);
    resetDraftsForTests();
    snapshot = freshSnapshot(false);
    await mount("edit=edit");
    expect(box().checked).toBe(false);
    // Unticked, the editor asks nothing about the AI.
    expect(fetchAiOn).not.toHaveBeenCalled();
    await click(box());
    expect(host.querySelector(".pj-videoopt")?.textContent).toContain("a grader still gives every score");
    await click(button("Save"));
    expect(updateProject).toHaveBeenCalledWith("p1", { title: "Final project", graders_per_team: 2, takes_video: true });
  });

  it("says nothing about the AI when it is off", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ on: false }))));
    resetDraftsForTests();
    snapshot = freshSnapshot(false);
    await mount("edit=edit");
    await click(box());
    expect(host.querySelector(".pj-videoopt")?.textContent).not.toMatch(/\bAI\b/);
  });

  it("leaves the setting out of a save that didn't change it, so a project fair saves as it always did", async () => {
    snapshot = freshSnapshot(false);
    await mount("edit=edit");
    await click(button("Save"));
    expect(updateProject).toHaveBeenCalledWith("p1", { title: "Final project", graders_per_team: 2 });
  });

  it("keeps the rubric on its own page: one line here, and a way there", async () => {
    await mount("edit=edit");
    expect(categoryNames()).toEqual([]);
    expect(host.querySelector('input[aria-label="Rubric PDF"]')).toBeNull();
    expect(host.textContent).toContain("2 categories · 10 points in all, kept on a page of its own.");

    await click(button("Open the rubric"));
    // What the editor holds is saved on the way; the rubric isn't touched.
    expect(updateProject).toHaveBeenCalledWith("p1", { title: "Final project", graders_per_team: 2 });
    expect(saveCategories).not.toHaveBeenCalled();
    expect(window.location.search).toContain("edit=rubric");
    expect(host.querySelector("h1")?.textContent).toBe("Rubric");
  });

  it("saves a changed title before it opens the rubric", async () => {
    await mount("edit=edit");
    await type(titleBox(), "Final project, spring");
    await click(button("Open the rubric"));
    expect(updateProject).toHaveBeenCalledWith("p1", { title: "Final project, spring", graders_per_team: 2 });
    expect(window.location.search).toContain("edit=rubric");
  });

  it("saves its other settings with no categories yet", async () => {
    snapshot = freshSnapshot(true, false);
    await mount("edit=edit");
    expect(host.textContent).toContain("No rubric yet.");
    expect(host.textContent).not.toContain("Add a category");
    await type(titleBox(), "Final project, spring");
    await click(button("Save"));
    expect(updateProject).toHaveBeenCalledWith("p1", { title: "Final project, spring", graders_per_team: 2 });
    expect(saveCategories).not.toHaveBeenCalled();
  });

  it("makes a new one with no categories and goes on to its Rubric page", async () => {
    snapshot = freshSnapshot(true, false);
    await mount("edit=new");
    await type(titleBox(), "Final project");
    await click(box());
    expect(categoryNames()).toEqual([]);
    expect(host.textContent).toContain("Once the project is made, you add its rubric on a page of its own");
    expect(button("Create").disabled).toBe(false);

    await click(button("Create"));
    expect(createProject).toHaveBeenCalledTimes(1);
    const [input, categories] = createProject.mock.calls[0];
    expect([input.title, input.takesVideo]).toEqual(["Final project", true]);
    expect(categories).toEqual([]);
    expect(window.location.search).toContain("proj=p1");
    expect(window.location.search).toContain("edit=rubric");
    expect(host.textContent).toContain("Upload your rubric");
  });
});

describe("the editor, for a project without a video", () => {
  it("makes a new one with the usual four categories, edited here", async () => {
    snapshot = freshSnapshot(false);
    await mount("edit=new");
    await type(titleBox(), "Project fair");
    expect(categoryNames()).toEqual(["Robustness", "Design", "Physics", "Presentation"]);
    await click(button("Create"));
    const [input, categories] = createProject.mock.calls[0];
    expect(input.takesVideo).toBe(false);
    expect(categories.map((c) => c.name)).toEqual(["Robustness", "Design", "Physics", "Presentation"]);
    expect(window.location.search).not.toContain("edit=");
  });

  it("starts the rubric from a PDF: in the editor, unsaved, with what to check", async () => {
    snapshot = freshSnapshot(false);
    await mount("edit=edit");
    const input = host.querySelector('input[aria-label="Rubric PDF"]') as HTMLInputElement;
    const file = new File(["%PDF-1.7"], "ES55-rubric.pdf", { type: "application/pdf" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();

    expect(importRubricPdf.mock.calls[0][0]).toEqual({ courseId: "c1", file });
    expect(categoryNames()).toEqual(["Design process", "Run time"]);
    expect(host.textContent).toContain("Drafted from ES55-rubric.pdf");
    expect(host.textContent).toContain("it is your rubric, and the draft can be wrong");
    expect(host.textContent).toContain("The PDF's scale had 3 levels; they are at 1, 3 and 5.");
    // The project already had a title: the PDF's doesn't replace it.
    expect(titleBox().value).toBe("Final project");
    // Nothing is saved by importing.
    expect(saveCategories).not.toHaveBeenCalled();

    await click(button("Save"));
    const saved = saveCategories.mock.calls[0][1];
    expect(saved.map((c) => [c.name, c.kind, c.unit, c.levels[4]])).toEqual([
      ["Design process", "scale", "", "Iterated with evidence."],
      ["Run time", "measured", "seconds", "Under 20 s"],
    ]);
  });

  it("says why when the PDF couldn't be read, and leaves the rubric as it was", async () => {
    importRubricPdf.mockRejectedValueOnce(new Error("No rubric was found in that PDF."));
    snapshot = freshSnapshot(false);
    await mount("edit=edit");
    const input = host.querySelector('input[aria-label="Rubric PDF"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "syllabus.pdf", { type: "application/pdf" })] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("No rubric was found in that PDF.");
    expect(categoryNames()).toEqual(["Robustness", "Physics"]);
  });
});
