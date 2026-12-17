// Building a quiz: what Finish saves (questions, keys, settings, and how it
// counts), what stops it, and what can't change once students have handed it in.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity } from "@/checkins/types";
import type { QuizSnapshot } from "@/quiz/types";
import type { FacultyData } from "../FacultyApp";

const quizData = vi.hoisted(() => ({
  saveQuiz: vi.fn(),
  saveQuizSettings: vi.fn(),
}));
const checkins = vi.hoisted(() => ({ updateActivity: vi.fn() }));
vi.mock("@/quiz/data", () => quizData);
vi.mock("@/checkins/data", () => checkins);
vi.mock("@/live/figure", () => ({ Figure: () => null, uploadFigure: vi.fn() }));
vi.mock("../live/ImportCard", () => ({
  ImportCard: () => <div>Start from a PDF</div>,
}));
vi.mock("../DescriptionEditor", () => ({ DescriptionEditor: () => null }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { QuizBuilder } = await import("./QuizBuilder");

const activity = {
  id: "A",
  course_id: "C",
  title: "Forces check",
  week: 1,
  due_at: null,
  individual_due_at: null,
  completion: true,
  source_text: null,
} as Activity;
const data = {
  weeks: [{ id: "w1", week: 1, title: "Week 1" }],
  can: { author: true, grade: true },
  buckets: new Set(["formative_checks", "instructor_ai"]),
  roster: [],
} as unknown as FacultyData;
const empty: QuizSnapshot = {
  settings: {
    activity_id: "A",
    show_answers: "submit",
    retakes: true,
    scored_at: null,
  },
  questions: [],
  keys: [],
  attempts: [],
  answers: [],
};
const handedIn: QuizSnapshot = {
  ...empty,
  questions: [
    {
      id: "q1",
      activity_id: "A",
      position: 0,
      kind: "mc",
      prompt: "Unit of force?",
      options: ["Joule", "Newton"],
      points: 1,
      unit: null,
      figure_path: null,
      created_at: "",
    },
  ],
  keys: [
    {
      question_id: "q1",
      correct: [1],
      answer: null,
      tolerance: null,
      accept: [],
      explanation: "",
    },
  ],
  attempts: [
    {
      id: "t1",
      activity_id: "A",
      student_id: "s1",
      n: 1,
      score: 1,
      out_of: 1,
      submitted_at: "",
    },
  ],
};

let host: HTMLDivElement;
let root: Root;
let done: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  quizData.saveQuiz.mockResolvedValue(undefined);
  quizData.saveQuizSettings.mockResolvedValue(undefined);
  checkins.updateActivity.mockResolvedValue(undefined);
  done = vi.fn();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function open(snapshot: QuizSnapshot, act0: Activity = activity) {
  await act(async () =>
    root.render(
      <QuizBuilder
        data={data}
        activity={act0}
        snapshot={snapshot}
        startStep={1}
        onLeave={vi.fn()}
        onDone={done}
        onError={(e) => {
          throw e;
        }}
      />,
    ),
  );
}
const button = (text: string) =>
  Array.from(host.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement | undefined;
const el = <T extends Element>(sel: string) => host.querySelector(sel) as T;
async function typeInto(
  node: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  const proto =
    node instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(node, value);
  await act(async () =>
    node.dispatchEvent(new Event("input", { bubbles: true })),
  );
}
async function pick(select: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    "value",
  )?.set?.call(select, value);
  await act(async () =>
    select.dispatchEvent(new Event("change", { bubbles: true })),
  );
}
const click = async (node: Element | undefined | null) => {
  expect(node).toBeTruthy();
  await act(async () => (node as HTMLElement).click());
};

describe("building a quiz", () => {
  it("won't finish until each question is complete, and says what's missing", async () => {
    await open(empty);
    expect(button("Finish")?.disabled).toBe(true);
    expect(host.textContent).toContain("Q1 needs a question");
    await typeInto(el('textarea[aria-label="Question 1"]'), "Unit of force?");
    expect(host.textContent).toContain("Q1 has an empty option");
  });

  it("saves the questions and keys, and puts a new quiz in front of the class", async () => {
    await open(empty);
    await typeInto(el('textarea[aria-label="Question 1"]'), "Unit of force?");
    await typeInto(el('input[aria-label="Question 1, option A"]'), "Joule");
    await typeInto(el('input[aria-label="Question 1, option B"]'), "Newton");
    await click(el('[aria-label="Option B is right"]'));
    await typeInto(
      el('textarea[aria-label="Question 1 explanation"]'),
      "F = ma, in newtons.",
    );

    await click(button("Add a question"));
    await pick(el('select[aria-label="Question 2 type"]'), "number");
    await typeInto(el('textarea[aria-label="Question 2"]'), "g?");
    await typeInto(el('input[aria-label="Question 2 answer"]'), "9.8");
    await typeInto(el('input[aria-label="Question 2 tolerance"]'), "0.1");
    await typeInto(el('input[aria-label="Question 2 points"]'), "2");

    await click(button("Add a question"));
    await pick(el('select[aria-label="Question 3 type"]'), "paragraph");
    await typeInto(el('textarea[aria-label="Question 3"]'), "What was hard?");

    expect(host.textContent).toContain(
      "3 questions · out of 3 points · 1 not marked",
    );
    await click(button("Finish"));

    const [aid, rows, saved] = quizData.saveQuiz.mock.calls[0];
    expect(aid).toBe("A");
    expect(saved).toEqual([]);
    expect(
      rows.questions.map(
        (q: { kind: string; prompt: string; points: number }) => [
          q.kind,
          q.prompt,
          q.points,
        ],
      ),
    ).toEqual([
      ["mc", "Unit of force?", 1],
      ["number", "g?", 2],
      ["paragraph", "What was hard?", 1],
    ]);
    expect(
      rows.keys.map(
        (k: {
          correct: number[];
          answer: number | null;
          tolerance: number | null;
          explanation: string;
        }) => [k.correct, k.answer, k.tolerance, k.explanation],
      ),
    ).toEqual([
      [[1], null, null, "F = ma, in newtons."],
      [[], 9.8, 0.1, ""],
    ]);
    // Unchanged settings aren't written; the activity is published, counting for completion.
    expect(quizData.saveQuizSettings).not.toHaveBeenCalled();
    expect(checkins.updateActivity).toHaveBeenCalledWith("A", {
      title: "Forces check",
      question_count: 3,
      completion: true,
      opens_at: null,
    });
    expect(done).toHaveBeenCalledWith(true);
  });

  it("still says Finish while the saved quiz reloads under it", async () => {
    await open(empty);
    await typeInto(el('textarea[aria-label="Question 1"]'), "Unit of force?");
    await typeInto(el('input[aria-label="Question 1, option A"]'), "Joule");
    await typeInto(el('input[aria-label="Question 1, option B"]'), "Newton");
    await click(el('[aria-label="Option B is right"]'));
    await click(button("Finish"));
    expect(done).toHaveBeenCalledWith(true);
    // The quiz page reloads the quiz, now with its questions, before it closes the builder.
    await open({ ...handedIn, attempts: [] });
    expect(button("Finish")).toBeTruthy();
    expect(button("Save")).toBeUndefined();
  });

  it("saves how it counts, when answers show and whether it can be retaken", async () => {
    await open(handedIn, { ...activity, completion: true });
    await click(button("Its score"));
    await click(button("After the due date"));
    await click(button("One try"));
    await click(button("Save"));
    expect(quizData.saveQuizSettings).toHaveBeenCalledWith("A", {
      show_answers: "due",
      retakes: false,
    });
    expect(checkins.updateActivity).toHaveBeenCalledWith("A", {
      title: "Forces check",
      question_count: 1,
      completion: false,
    });
    expect(done).toHaveBeenCalledWith(false);
  });

  it("once students have handed it in, fixes its shape but not its key", async () => {
    await open(handedIn);
    expect(host.textContent).toContain("Students have handed this in.");
    expect(button("Add a question")).toBeUndefined();
    expect(
      el<HTMLSelectElement>('select[aria-label="Question 1 type"]').disabled,
    ).toBe(true);
    expect(el('[aria-label="Remove question 1"]')).toBeNull();
    expect(button("+ Add option")).toBeUndefined();

    await click(el('[aria-label="Option A is right"]'));
    await click(button("Save"));
    expect(quizData.saveQuiz.mock.calls[0][1].keys[0].correct).toEqual([0]);
    expect(quizData.saveQuiz.mock.calls[0][2]).toEqual(["q1"]);
  });
});
