// Renaming a question while something else is still in the air.
//
// Criteria are filed under a question by NAME (0012), so a rename is two
// writes: the question, then every criterion under it. Three ways of racing
// that left criteria under the old name — "not on the rubric" — on screen and
// in the database:
//
//  - The page refreshing underneath the builder. After "Add question" the
//    faculty app refetches, which hands the builder a new activity object (and
//    a new error callback on every render). Each one re-read the rubric from
//    the database, and a read that left before a rename landed after it, so
//    the screen went back to the old name and the next criterion was filed
//    under it.
//  - A criterion still being written when its question is renamed.
//  - A second rename before the first has finished.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity, RubricItem } from "@/checkins/types";
import type { PointedQuestion } from "./model";

const ensureQuestions = vi.fn<(a: Activity) => Promise<PointedQuestion[]>>();
const ensureRubric = vi.fn<(a: Activity) => Promise<RubricItem[]>>();
const addQuestion = vi.fn<(...a: unknown[]) => Promise<PointedQuestion[]>>();
const addRubricItem = vi.fn<(id: string, rows: RubricItem[], label: string | null) => Promise<RubricItem>>();
const updateQuestion = vi.fn<(id: string, patch: { label?: string }) => Promise<void>>();
const setRubricQuestion = vi.fn<(id: string, label: string | null) => Promise<void>>();

vi.mock("@/checkins/data", () => ({ updateActivity: vi.fn(async () => undefined) }));
vi.mock("./facultyData", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ensureQuestions: (a: Activity) => ensureQuestions(a),
  ensureRubric: (a: Activity) => ensureRubric(a),
  seedComboIfBlank: vi.fn(async () => false),
  addQuestion: (...a: unknown[]) => addQuestion(...a),
  addRubricItem: (id: string, rows: RubricItem[], label: string | null) =>
    addRubricItem(id, rows, label),
  updateQuestion: (id: string, patch: { label?: string }) => updateQuestion(id, patch),
  setRubricQuestion: (id: string, label: string | null) => setRubricQuestion(id, label),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { RubricBuilder } = await import("./RubricBuilder");

const activity = {
  id: "act1",
  course_id: "c1",
  week: 3,
  title: "Problem set 3",
  type: "assignment",
  stage: 2,
  position: 0,
  completion: false,
  question_count: 0,
  points_total: 10,
  files: [],
} as unknown as Activity;

function question(id: string, label: string, position: number): PointedQuestion {
  return { id, activity_id: "act1", label, position, points: null, created_at: "" };
}

function criterion(id: string, label: string | null, row = 0): RubricItem {
  return {
    id,
    activity_id: "act1",
    row_index: row,
    description: `Criterion ${id}`,
    deduction: 1,
    is_custom: true,
    question_label: label,
    created_at: "",
  };
}

/** A promise the test settles by hand, to hold a write in the air. */
function held<T>(): { promise: Promise<T>; settle: (v: T) => void; fail: (e: unknown) => void } {
  let settle!: (v: T) => void;
  let fail!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    settle = res;
    fail = rej;
  });
  return { promise, settle, fail };
}

let host: HTMLDivElement;
let root: Root;
let onError: ReturnType<typeof vi.fn>;
let onChanged: ReturnType<typeof vi.fn>;

/**
 * Render the builder the way the faculty app does: a fresh activity object
 * after every refetch, and a fresh error callback on every render.
 */
async function render(a: Activity = activity): Promise<void> {
  await act(async () => {
    root.render(
      <RubricBuilder
        activity={{ ...a }}
        onDone={() => undefined}
        onChanged={onChanged}
        onError={(e) => onError(e)}
      />,
    );
  });
}

const names = () =>
  [...host.querySelectorAll<HTMLInputElement>('input[aria-label="Question name"]')].map(
    (i) => i.value,
  );

async function rename(from: string, to: string): Promise<void> {
  const input = [
    ...host.querySelectorAll<HTMLInputElement>('input[aria-label="Question name"]'),
  ].find((i) => i.value === from);
  if (!input) throw new Error(`No question called ${from}; on screen: ${names().join(", ")}`);
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, to);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    input.focus();
    input.blur();
  });
}

/** "Add criterion" under the question currently called `label`. */
async function addCriterionUnder(label: string): Promise<void> {
  const block = [...host.querySelectorAll<HTMLElement>(".fv-qblock")].find(
    (b) => b.querySelector<HTMLInputElement>('input[aria-label="Question name"]')?.value === label,
  );
  const button = [...(block?.querySelectorAll("button") ?? [])].find((b) =>
    b.textContent?.includes("Add criterion"),
  );
  if (!button) throw new Error(`No "Add criterion" under ${label}`);
  await act(async () => button.click());
}

const strays = () =>
  [...host.querySelectorAll(".fv-badge")].filter((b) => b.textContent === "not on the rubric");

/** The label each criterion was last moved to, by id. */
function lastMoves(): Map<string, string | null> {
  return new Map(setRubricQuestion.mock.calls.map(([id, label]) => [id, label]));
}

beforeEach(() => {
  vi.clearAllMocks();
  onError = vi.fn();
  onChanged = vi.fn(async () => undefined);
  updateQuestion.mockResolvedValue(undefined);
  setRubricQuestion.mockResolvedValue(undefined);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("renaming a question", () => {
  it("is not undone by the page refreshing after Add question", async () => {
    const one = question("q1", "1", 0);
    const two = question("q2", "2", 1);
    ensureQuestions.mockResolvedValueOnce([one]);
    ensureRubric.mockResolvedValue([]);
    // Any read after the first is the one that left before the rename landed.
    const stale = held<PointedQuestion[]>();
    ensureQuestions.mockReturnValue(stale.promise);
    addQuestion.mockResolvedValue([one, two]);
    addRubricItem.mockImplementation(async (_id, _rows, label) => criterion("ri1", label));

    await render();
    const addQ = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Add question"),
    )!;
    await act(async () => addQ.click());
    expect(names()).toEqual(["1", "2"]);

    // The refetch Add question asked for comes back, and the app re-renders.
    await render();
    await rename("2", "Teamwork");
    await act(async () => stale.settle([one, two]));

    expect(names()).toEqual(["1", "Teamwork"]);
    await addCriterionUnder("Teamwork");
    expect(addRubricItem).toHaveBeenLastCalledWith("act1", expect.anything(), "Teamwork");
    expect(strays()).toHaveLength(0);
    expect(onError).not.toHaveBeenCalled();
  });

  it("re-reads when it is pointed at a different activity", async () => {
    ensureQuestions.mockResolvedValue([question("q1", "1", 0)]);
    ensureRubric.mockResolvedValue([]);
    await render();
    await render();
    expect(ensureQuestions).toHaveBeenCalledTimes(1);

    ensureQuestions.mockResolvedValue([question("q9", "Only question", 0)]);
    await render({ ...activity, id: "act2" } as Activity);
    expect(ensureQuestions).toHaveBeenCalledTimes(2);
    expect(ensureQuestions.mock.calls[1][0].id).toBe("act2");
    expect(names()).toEqual(["Only question"]);
  });

  it("takes a criterion that was still being written with it", async () => {
    ensureQuestions.mockResolvedValue([question("q1", "1", 0)]);
    ensureRubric.mockResolvedValue([criterion("ri1", "1", 0)]);
    const writing = held<RubricItem>();
    addRubricItem.mockReturnValueOnce(writing.promise);

    await render();
    await addCriterionUnder("1");
    await rename("1", "Setup");
    await act(async () => writing.settle(criterion("ri2", "1", 1)));

    expect(updateQuestion).toHaveBeenCalledWith("q1", { label: "Setup" });
    expect(lastMoves()).toEqual(
      new Map([
        ["ri1", "Setup"],
        ["ri2", "Setup"],
      ]),
    );
    expect(strays()).toHaveLength(0);
    expect(host.textContent).toContain("Criterion ri2");
    expect(onError).not.toHaveBeenCalled();
  });

  it("files a criterion asked for mid-rename under the new name", async () => {
    ensureQuestions.mockResolvedValue([question("q1", "1", 0)]);
    ensureRubric.mockResolvedValue([]);
    const moving = held<void>();
    updateQuestion.mockReturnValueOnce(moving.promise);
    addRubricItem.mockImplementation(async (_id, _rows, label) => criterion("ri1", label));

    await render();
    await rename("1", "Setup");
    await addCriterionUnder("Setup");
    await act(async () => moving.settle());

    expect(addRubricItem).toHaveBeenCalledWith("act1", expect.anything(), "Setup");
    expect(names()).toEqual(["Setup"]);
    expect(strays()).toHaveLength(0);
  });

  it("files it under the old name when that rename is refused", async () => {
    ensureQuestions.mockResolvedValue([question("q1", "1", 0)]);
    ensureRubric.mockResolvedValue([]);
    const moving = held<void>();
    updateQuestion.mockReturnValueOnce(moving.promise);
    addRubricItem.mockImplementation(async (_id, _rows, label) => criterion("ri1", label));

    await render();
    await rename("1", "Setup");
    await addCriterionUnder("Setup");
    await act(async () => moving.fail(new Error("That question was not saved")));

    expect(addRubricItem).toHaveBeenCalledWith("act1", expect.anything(), "1");
    expect(names()).toEqual(["1"]);
    expect(strays()).toHaveLength(0);
    expect(host.textContent).toContain("Criterion ri1");
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("applies two quick renames in the order they were made", async () => {
    ensureQuestions.mockResolvedValue([question("q1", "1", 0)]);
    ensureRubric.mockResolvedValue([criterion("ri1", "1", 0)]);
    const first = held<void>();
    updateQuestion.mockReturnValueOnce(first.promise);

    await render();
    await rename("1", "A");
    await rename("A", "B");
    await act(async () => first.settle());

    expect(updateQuestion.mock.calls.map(([, p]) => p.label)).toEqual(["A", "B"]);
    expect(lastMoves()).toEqual(new Map([["ri1", "B"]]));
    expect(names()).toEqual(["B"]);
    expect(strays()).toHaveLength(0);
  });

  it("puts the name back, criteria and all, when the criteria cannot follow", async () => {
    ensureQuestions.mockResolvedValue([question("q1", "1", 0)]);
    ensureRubric.mockResolvedValue([criterion("ri1", "1", 0)]);
    setRubricQuestion.mockRejectedValueOnce(new Error("That criterion was not moved"));

    await render();
    await rename("1", "Setup");

    expect(updateQuestion.mock.calls.map(([, p]) => p.label)).toEqual(["Setup", "1"]);
    expect(lastMoves()).toEqual(new Map([["ri1", "1"]]));
    expect(names()).toEqual(["1"]);
    expect(strays()).toHaveLength(0);
    expect(host.textContent).toContain("Criterion ri1");
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
