// The real rubric builder and the real assistant panel, side by side as
// FacultyApp puts them: a draft is written through the builder's own edits
// when she presses Apply, lands in the builder's own inputs, and Undo takes it
// back. Only the database is stubbed — as a rubric in memory, so every check
// reads the rubric back rather than counting calls.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantReply, CriteriaProposal } from "@/assistant/types";
import type { Activity, RubricItem } from "@/checkins/types";
import type { FacultyData } from "./FacultyApp";
import type { PointedQuestion } from "./model";

const askAssistant = vi.fn<(...a: unknown[]) => Promise<AssistantReply>>();
vi.mock("./assistant/client", () => ({ askAssistant }));

const question = (id: string, label: string, position: number, points: number | null): PointedQuestion => ({
  id,
  activity_id: "a1",
  label,
  position,
  created_at: "",
  points,
});
const criterion = (id: string, label: string | null, description: string, deduction: number, row: number): RubricItem => ({
  id,
  activity_id: "a1",
  row_index: row,
  description,
  deduction,
  is_custom: true,
  question_label: label,
  created_at: "",
});

const EFFORT = "Challenge Problem 1: At Home Effort";

/** The rubric as the database holds it. */
let store: { questions: PointedQuestion[]; items: RubricItem[] };
let made = 0;
const rowAfter = (rows: RubricItem[]) => rows.reduce((n, r) => Math.max(n, r.row_index), -1) + 1;

const addRubricItem = vi.fn(
  async (
    _activity: string,
    rows: RubricItem[],
    label: string | null = null,
    fields: { description: string; deduction: number } = { description: "New criterion", deduction: 1 },
  ) => {
    const row = criterion(`made-${++made}`, label, fields.description, fields.deduction, rowAfter(rows));
    store.items = [...store.items, row];
    return { ...row };
  },
);
const updateRubricItem = vi.fn(async (id: string, patch: { description?: string; deduction?: number }) => {
  store.items = store.items.map((it) => (it.id === id ? { ...it, ...patch } : it));
});
const deleteRubricItem = vi.fn(async (id: string) => {
  store.items = store.items.filter((it) => it.id !== id);
});
const addQuestion = vi.fn(async (_activity: string, rows: PointedQuestion[], label: string) => {
  const q = question(`made-${++made}`, label, rows.length, null);
  store.questions = [...store.questions, q];
  return [...rows, q];
});
const updateQuestion = vi.fn(async (id: string, patch: { label?: string }) => {
  store.questions = store.questions.map((q) => (q.id === id ? { ...q, ...patch } : q));
});
const setRubricQuestion = vi.fn(async (id: string, label: string | null) => {
  store.items = store.items.map((it) => (it.id === id ? { ...it, question_label: label } : it));
});
const setQuestionPoints = vi.fn(async (id: string, points: number | null) => {
  store.questions = store.questions.map((q) => (q.id === id ? { ...q, points } : q));
});
const setActivityPoints = vi.fn(async () => undefined);
vi.mock("./facultyData", () => ({
  ensureRubric: vi.fn(async () => store.items.map((it) => ({ ...it }))),
  ensureQuestions: vi.fn(async () => store.questions.map((q) => ({ ...q }))),
  seedComboIfBlank: vi.fn(async () => false),
  seedRubricTemplate: vi.fn(async () => false),
  addRubricItem,
  updateRubricItem,
  deleteRubricItem,
  addQuestion,
  updateQuestion,
  setRubricQuestion,
  setQuestionPoints,
  deleteQuestion: vi.fn(),
  countMarksForRubricItem: vi.fn(async (id: string) => (id === "i-most" ? 4 : 0)),
  countMarksForQuestion: vi.fn(async () => 0),
  setActivityPoints,
  restampReleased: vi.fn(async () => undefined),
  activityFileUrls: vi.fn(async () => new Map()),
  addActivityFile: vi.fn(),
  removeActivityFileAt: vi.fn(),
}));
vi.mock("@/checkins/data", () => ({
  updateActivity: vi.fn(async () => undefined),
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

const { RubricBuilder } = await import("./RubricBuilder");
const { AssistantPanel } = await import("./assistant/AssistantPanel");
const { createFormBridge, FormBridgeContext } = await import("./assistant/formBridge");

const data = {
  course: { id: "c1", name: "AP 50", code: null, term: null },
  roster: [],
  teams: [],
} as unknown as FacultyData;

const activity = {
  id: "a1",
  title: "Week 3 Skills",
  week: 3,
  type: "skills",
  completion: false,
  points_total: 20,
  question_count: 0,
  points_per_question: 0,
  files: [],
} as unknown as Activity;

let host: HTMLDivElement;
let root: Root;
const onPanelChanged = vi.fn();

async function mount(canEdit = true) {
  const bridge = createFormBridge();
  await act(async () => {
    root.render(
      <FormBridgeContext.Provider value={bridge}>
        <RubricBuilder
          activity={activity}
          canEdit={canEdit}
          canAuthor={canEdit}
          onDone={() => undefined}
          onChanged={() => undefined}
          onError={(e) => {
            throw e;
          }}
        />
        <AssistantPanel data={data} hidden={false} onClose={() => undefined} onChanged={onPanelChanged} onImport={() => undefined} />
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
/** What the builder's award box for a criterion says. */
const awardBox = (description: string) =>
  (host.querySelector(`input[aria-label="Points awarded for “${description}”"]`) as HTMLInputElement | null)?.value;
const questionNames = () =>
  [...host.querySelectorAll<HTMLInputElement>('input[aria-label="Question name"]')].map((i) => i.value);
const criteria = () =>
  [...host.querySelectorAll<HTMLTextAreaElement>('textarea[aria-label="What earns these points"]')].map((t) => t.value);

const answer = (proposal: CriteriaProposal) => ({ kind: "proposal" as const, text: proposal.summary, proposals: [proposal] as [CriteriaProposal] });
const nothingElse = { edits: [], adds: [], questions: [], newQuestions: [], total: null, notApplied: [] };

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
  made = 0;
  store = {
    questions: [question("qa", EFFORT, 0, 3), question("qb", "2", 1, null)],
    items: [
      criterion("i-full", EFFORT, "Work is complete", 0, 0),
      criterion("i-most", EFFORT, "Mostly complete", 2, 1),
      criterion("i-q2", "2", "Correct", 0, 2),
    ],
  };
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("RubricBuilder with the assistant", () => {
  it("drafts against the builder's rubric, writes through its edits on Apply, and Undo puts them back", async () => {
    askAssistant.mockResolvedValue(
      answer({
        ...nothingElse,
        kind: "criteria",
        summary: "Mostly complete earns 2, and question 2 gets a line for a blank answer.",
        edits: [{ item: "r2", description: null, award: 2 }],
        adds: [{ question: { kind: "existing", ref: "q2" }, description: "Blank answer", award: 0 }],
      }),
    );
    await mount();
    expect(awardBox("Mostly complete")).toBe("1");
    expect(host.textContent).toContain("Make question 2 out of 5");

    await ask("mostly complete is worth 2, and add a blank answer line to question 2");
    const [req] = askAssistant.mock.calls[0] as [{ form: { items: { ref: string; description: string; award: number }[] } }];
    expect(req.form.items.map((it) => [it.ref, it.description, it.award])).toEqual([
      ["r1", "Work is complete", 3],
      ["r2", "Mostly complete", 1],
      ["r3", "Correct", 20],
    ]);
    await act(async () => undefined);
    expect(host.textContent).toContain(`“Mostly complete” · ${EFFORT} · +1 → +2 · 4 submissions are marked with it`);
    // Nothing written until she presses Apply.
    expect(updateRubricItem).not.toHaveBeenCalled();
    expect(addRubricItem).not.toHaveBeenCalled();

    await act(async () => button("Apply").click());
    expect(store.items.find((it) => it.id === "i-most")?.deduction).toBe(1);
    expect(store.items.find((it) => it.description === "Blank answer")).toMatchObject({ question_label: "2", deduction: 20 });
    // In the builder's own inputs.
    expect(awardBox("Mostly complete")).toBe("2");
    expect(awardBox("Blank answer")).toBe("0");
    expect(criteria()).toContain("Blank answer");
    expect(host.textContent).toContain("Applied — changed 1 criterion, added 1 criterion. Nothing was deleted.");
    expect(onPanelChanged).toHaveBeenCalledTimes(1);

    await act(async () => button("Undo").click());
    expect(store.items.map((it) => [it.description, it.deduction])).toEqual([
      ["Work is complete", 0],
      ["Mostly complete", 2],
      ["Correct", 0],
    ]);
    expect(awardBox("Mostly complete")).toBe("1");
    expect(criteria()).not.toContain("Blank answer");
    expect(host.textContent).toContain("Undone — put back 1 criterion, removed 1 criterion it added.");
  });

  // The edits run one after another, each from the rows the last one left:
  // a criterion added under a question renamed in the same draft is filed
  // under the new name, not the old one.
  it("files a new criterion under the name its question is given in the same draft", async () => {
    askAssistant.mockResolvedValue(
      answer({
        ...nothingElse,
        kind: "criteria",
        summary: "Renames question 2 and gives it a line for a blank answer.",
        questions: [{ question: "q2", label: "Free response", points: 5 }],
        adds: [{ question: { kind: "existing", ref: "q2" }, description: "Blank answer", award: 0 }],
      }),
    );
    await mount();
    await ask("call question 2 Free response, out of 5, with a blank answer line");
    expect(host.textContent).toContain("2 → Free response · no points of its own → out of 5");
    expect(host.textContent).toContain("+0 “Blank answer” · Free response");

    await act(async () => button("Apply").click());
    expect(store.questions.find((q) => q.id === "qb")).toMatchObject({ label: "Free response", points: 5 });
    expect(store.items.filter((it) => it.question_label === "Free response").map((it) => [it.description, it.deduction])).toEqual([
      ["Correct", 0],
      ["Blank answer", 5],
    ]);
    expect(questionNames()).toEqual([EFFORT, "Free response"]);
    expect(awardBox("Blank answer")).toBe("0");
    // Re-pointed from the 20 to 5, "Correct" keeps taking off nothing: still full marks.
    expect(awardBox("Correct")).toBe("5");
  });

  it("is not offered a rubric its viewer may not edit", async () => {
    await mount(false);
    expect(host.textContent).not.toContain("Make question 2 out of 5");
    expect(host.textContent).toContain("Who isn't on a team yet?");
  });
});
