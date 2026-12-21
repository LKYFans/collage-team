// The real Rubric page and the real assistant panel, side by side as
// FacultyApp puts them: a draft lands in the page's own categories, Save
// rubric is still what writes, and Undo takes it back. Only the network is
// stubbed.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantReply, RubricProposal, TeamEvalProposal } from "@/assistant/types";
import type { CategoryDraft } from "@/projects/defaults";
import type { ProjectSnapshot } from "@/projects/types";
import type { FacultyData } from "../FacultyApp";

const askAssistant = vi.fn<(...a: unknown[]) => Promise<AssistantReply>>();
vi.mock("../assistant/client", () => ({ askAssistant }));

const saveCategories = vi.fn(async (_p: string, _drafts: CategoryDraft[], _existing: unknown[]) => undefined);
vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return { ...real, saveCategories };
});
vi.mock("./rubricImportClient", () => ({ importRubricPdf: vi.fn() }));
vi.mock("@/checkins/data", () => ({
  moveStudents: vi.fn(),
  renameTeam: vi.fn(),
  createTeam: vi.fn(),
  deleteTeam: vi.fn(),
  createTeamSet: vi.fn(),
  listTeamSets: vi.fn(),
  countOneTeamResults: vi.fn(async () => 0),
  countOneTeamMarks: vi.fn(async () => 0),
}));
vi.mock("@/checkins/resources", () => ({ countResourcesForTeams: vi.fn(async () => 0) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { RubricPage } = await import("./RubricPage");
const { AssistantPanel } = await import("../assistant/AssistantPanel");
const { createFormBridge, FormBridgeContext } = await import("../assistant/formBridge");

const data = {
  course: { id: "c1", name: "AP 50", code: null, term: null },
  roster: [],
  teams: [],
} as unknown as FacultyData;

const levels = (name: string) => [1, 2, 3, 4, 5].map((n) => `${name} ${n}`);
const category = (id: string, name: string, position: number) => ({
  id,
  project_id: "p1",
  position,
  name,
  levels: levels(name),
  kind: "scale" as const,
  unit: "",
  created_at: "",
});

function snapshot(graded = false): ProjectSnapshot {
  return {
    project: {
      id: "p1",
      course_id: "c1",
      title: "Final project",
      graders_per_team: 2,
      team_set_id: null,
      position: 0,
      released_at: null,
      takes_video: true,
      activity_id: null,
      individual: false,
      created_at: "",
      updated_at: "",
    },
    categories: [category("k1", "Robustness", 0), category("k2", "Design", 1)],
    gradings: [],
    scores: graded
      ? [{ project_id: "p1", team_id: "t1", slot: 1, category_id: "k1", score: 4, reason: "Solid.", value: null, updated_at: "" }]
      : [],
  };
}

const teamwork: RubricProposal = {
  kind: "rubric",
  summary: "Adds a Teamwork category and removes Robustness.",
  categories: null,
  categoryEdits: [{ position: 3, name: "Teamwork", levels: levels("Teamwork"), measured: null, unit: null }],
  removes: [1],
  notApplied: ["Weighting Teamwork double"],
};

let host: HTMLDivElement;
let root: Root;
const saved = vi.fn();

function mount(snap: ProjectSnapshot) {
  const bridge = createFormBridge();
  act(() => {
    root.render(
      <FormBridgeContext.Provider value={bridge}>
        <RubricPage
          data={data}
          snap={snap}
          onBack={() => undefined}
          onSaved={saved}
          onError={(e) => {
            throw e;
          }}
        />
        <AssistantPanel data={data} hidden={false} onClose={() => undefined} onChanged={() => undefined} onImport={() => undefined} />
      </FormBridgeContext.Provider>,
    );
  });
}

async function ask(text: string) {
  const box = host.querySelector("textarea[aria-label='Ask the assistant']") as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

const button = (label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
const names = () => [...host.querySelectorAll(".rb-closedname")].map((n) => n.textContent);

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("RubricPage with the assistant", () => {
  it("puts a draft into the page, saves it only on Save rubric, and warns about grades first", async () => {
    askAssistant.mockResolvedValue({ kind: "proposal", text: teamwork.summary, proposals: [teamwork] });
    mount(snapshot(true));
    expect(host.textContent).toContain("Add a category for teamwork");

    await ask("add a teamwork category and drop robustness");

    // What the panel sent is the page's own rubric, and that it has been graded.
    const [req] = askAssistant.mock.calls[0] as [{ form: { kind: string; project: string; graded: boolean; categories: { name: string }[] } }];
    expect(req.form).toMatchObject({ kind: "rubric", project: "Final project", graded: true });
    expect(req.form.categories.map((c) => c.name)).toEqual(["Robustness", "Design"]);

    // In the page now: the new category open, the removed one gone.
    expect(names()).toEqual(["Design"]);
    expect((host.querySelector(".rb-name") as HTMLInputElement).value).toBe("Teamwork");
    expect((host.querySelector('[aria-label="Teamwork, what earns a 5"]') as HTMLTextAreaElement).value).toBe("Teamwork 5");
    expect(host.textContent).toContain("Filled in · press Save rubric to keep it");
    expect(host.textContent).toContain("Removed Robustness");
    expect(host.textContent).toContain("Added Teamwork");
    expect(host.textContent).toContain("Weighting Teamwork double");
    expect(saveCategories).not.toHaveBeenCalled();

    // Her Save still asks what the page always asks.
    await act(async () => button("Save rubric").click());
    expect(host.textContent).toContain("Removing Robustness deletes 1 score already given.");
    expect(saveCategories).not.toHaveBeenCalled();
    await act(async () => button("Save").click());
    const [, drafts] = saveCategories.mock.calls[0];
    // Design keeps its row; Teamwork is a new one.
    expect(drafts.map((c) => c.name)).toEqual(["Design", "Teamwork"]);
    expect(drafts[0].id).toBe("k2");
    expect(drafts[1].id).not.toBe("k1");
    expect(saved).toHaveBeenCalled();
  });

  it("fills the rubric draft of an answer that carries two, and leaves the other for its own builder", async () => {
    const penalty: TeamEvalProposal = {
      kind: "teameval",
      summary: "Sets the late penalty to 3 points.",
      title: null,
      instructions: null,
      due: null,
      categories: null,
      categoryEdits: null,
      questions: null,
      peerComments: null,
      releaseComments: null,
      anonymize: null,
      lateOn: null,
      latePoints: 3,
      notApplied: [],
    };
    askAssistant.mockResolvedValue({ kind: "proposal", text: teamwork.summary, proposals: [teamwork, penalty] });
    mount(snapshot());
    await ask("add a teamwork category, drop robustness, and make the late penalty 3");

    expect(names()).toEqual(["Design"]);
    expect(host.textContent).toContain("Filled in · press Save rubric to keep it");
    // The team evaluation's draft waits for its own builder: nothing of it went into the rubric.
    expect(host.textContent).toContain("Open the evaluation and press Edit to fill this in.");
    const fillIn = [...host.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Fill in");
    expect(fillIn).toHaveLength(1);
    expect(fillIn[0].disabled).toBe(true);
    expect(saveCategories).not.toHaveBeenCalled();
  });

  it("Undo puts the rubric back as it was", async () => {
    askAssistant.mockResolvedValue({ kind: "proposal", text: teamwork.summary, proposals: [teamwork] });
    mount(snapshot());
    await ask("add a teamwork category and drop robustness");
    expect(names()).toEqual(["Design"]);

    await act(async () => button("Undo").click());
    expect(names()).toEqual(["Robustness", "Design"]);
    expect(host.textContent).toContain("Undone.");
    expect(saveCategories).not.toHaveBeenCalled();
  });
});
