// A quiz as a student takes it: the form, what is sent when they hand it in,
// what stops a hand-in (a number that isn't one), how they did afterwards,
// taking it again, and a quiz that has closed.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import type { Activity } from "@/checkins/types";
import type { QuizQuestion, StudentQuiz } from "@/quiz/types";

const quizData = vi.hoisted(() => ({
  loadStudentQuiz: vi.fn(),
  submitQuiz: vi.fn(),
}));
vi.mock("@/quiz/data", () => quizData);
vi.mock("@/live/figure", () => ({ Figure: () => null }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { QuizAssignment } = await import("./QuizAssignment");

const q = (
  id: string,
  kind: QuizQuestion["kind"],
  position: number,
  extra: Partial<QuizQuestion> = {},
): QuizQuestion => ({
  id,
  activity_id: "A",
  position,
  kind,
  prompt: `Prompt ${id}`,
  options: [],
  points: 1,
  unit: null,
  figure_path: null,
  created_at: "2026-01-01T00:00:00Z",
  ...extra,
});
const QUESTIONS = [
  q("q1", "mc", 0, {
    prompt: "Unit of force?",
    options: ["Joule", "Newton", "Watt"],
  }),
  q("q2", "number", 1, { prompt: "g in m/s²?", unit: "m/s²" }),
  q("q3", "paragraph", 2, { prompt: "Why?" }),
];
const settings = {
  activity_id: "A",
  show_answers: "submit" as const,
  retakes: true,
  scored_at: null,
};
const fresh: StudentQuiz = {
  settings,
  questions: QUESTIONS,
  attempts: [],
  answers: [],
  key: [],
};
const after: StudentQuiz = {
  settings,
  questions: QUESTIONS,
  attempts: [
    {
      id: "t1",
      activity_id: "A",
      student_id: "s1",
      n: 1,
      score: 1,
      out_of: 2,
      submitted_at: "2026-01-02T10:00:00Z",
    },
  ],
  answers: [
    {
      attempt_id: "t1",
      question_id: "q1",
      answer: "B",
      correct: true,
      points: 1,
    },
    {
      attempt_id: "t1",
      question_id: "q2",
      answer: "9",
      correct: false,
      points: 0,
    },
    {
      attempt_id: "t1",
      question_id: "q3",
      answer: "Because",
      correct: null,
      points: 0,
    },
  ],
  key: [
    {
      question_id: "q1",
      correct: [1],
      answer: null,
      tolerance: null,
      accept: [],
      explanation: "",
    },
    {
      question_id: "q2",
      correct: [],
      answer: 9.8,
      tolerance: 0.1,
      accept: [],
      explanation: "Near Earth's surface.",
    },
  ],
};

const activity = (patch: Partial<Activity> = {}) =>
  ({
    id: "A",
    title: "Forces check",
    type: "quiz",
    due_at: null,
    individual_due_at: null,
    completion: false,
    source_text: null,
    ...patch,
  }) as Activity;
const assignment = (
  patch: Partial<Activity> = {},
  extra: Partial<Assignment> = {},
) =>
  ({
    activity: activity(patch),
    reopened: false,
    closes: true,
    ...extra,
  }) as unknown as Assignment;
const enrolment = { student: { id: "s1" } } as unknown as Enrolment;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

async function open(a: Assignment = assignment()) {
  await act(async () =>
    root.render(
      <QuizAssignment assignment={a} enrolment={enrolment} onBack={vi.fn()} />,
    ),
  );
  await act(async () => undefined);
}
const button = (text: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement | undefined;
const field = (label: string) =>
  document.querySelector(
    `input[aria-label="${label}"], textarea[aria-label="${label}"]`,
  ) as HTMLInputElement | HTMLTextAreaElement;
async function typeInto(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  await act(async () =>
    el.dispatchEvent(new Event("input", { bubbles: true })),
  );
}
const click = async (el: HTMLElement | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => el!.click());
};

describe("taking a quiz", () => {
  it("opens on the form, and hands in what they answered", async () => {
    quizData.loadStudentQuiz
      .mockResolvedValueOnce(fresh)
      .mockResolvedValueOnce(after);
    quizData.submitQuiz.mockResolvedValue({ n: 1, score: 1, out_of: 2 });
    await open();

    expect(host.textContent).toContain("Forces check");
    expect(host.textContent).toContain("3 questions");
    expect(host.textContent).toContain("0 of 3 answered");

    await click(
      Array.from(document.querySelectorAll('[role="radio"]')).find(
        (b) => b.textContent === "Newton",
      ) as HTMLElement,
    );
    await typeInto(field("Question 2"), " 9 ");
    await typeInto(field("Question 3"), "Because");
    expect(host.textContent).toContain("3 of 3 answered");

    await click(button("Submit"));
    expect(document.body.textContent).toContain("Hand in this quiz?");
    await click(button("Hand it in"));

    expect(quizData.submitQuiz).toHaveBeenCalledWith("A", QUESTIONS, {
      q1: "B",
      q2: " 9 ",
      q3: "Because",
    });
    // How they did: the score, right or wrong, the right answer and why.
    expect(host.textContent).toContain("1 / 2");
    expect(host.textContent).toContain("Right answer9.8 m/s² (±0.1)");
    expect(host.textContent).toContain("Near Earth's surface.");
    expect(host.textContent).toContain("Not marked");
    // Only the one they got wrong repeats the right answer.
    expect(host.textContent!.match(/Right answer/g)).toHaveLength(1);
    expect(host.textContent).not.toContain("Right answerB. Newton");
    expect(button("Take it again")).toBeTruthy();
  });

  it("asks before handing in with questions left blank", async () => {
    quizData.loadStudentQuiz.mockResolvedValue(fresh);
    await open();
    await click(button("Submit"));
    expect(document.body.textContent).toContain(
      "You’ve left 3 questions blank.",
    );
    await click(button("Cancel"));
    expect(quizData.submitQuiz).not.toHaveBeenCalled();
  });

  it("won't hand in a number that isn't one", async () => {
    quizData.loadStudentQuiz.mockResolvedValue(fresh);
    await open();
    await typeInto(field("Question 2"), "nine");
    await click(button("Submit"));
    expect(host.textContent).toContain("This isn’t a number.");
    expect(document.body.textContent).not.toContain("Hand in this quiz?");
    expect(quizData.submitQuiz).not.toHaveBeenCalled();
  });

  it("keeps what they've typed on this device until they hand it in", async () => {
    quizData.loadStudentQuiz.mockResolvedValue(fresh);
    await open();
    await typeInto(field("Question 3"), "Half-written");
    act(() => root.unmount());
    root = createRoot(host);
    await open();
    expect((field("Question 3") as HTMLTextAreaElement).value).toBe(
      "Half-written",
    );
  });

  it("opens on how they did once they've handed it in, and can start again", async () => {
    quizData.loadStudentQuiz.mockResolvedValue(after);
    await open();
    expect(host.textContent).toContain("1 / 2");
    await click(button("Take it again"));
    expect(button("Submit")).toBeTruthy();
    expect(button("Cancel")).toBeTruthy();
  });

  it("offers no second try on a one-try quiz", async () => {
    quizData.loadStudentQuiz.mockResolvedValue({
      ...after,
      settings: { ...settings, retakes: false },
    });
    await open();
    expect(button("Take it again")).toBeUndefined();
  });

  it("says when the right answers come, when the quiz holds them back", async () => {
    quizData.loadStudentQuiz.mockResolvedValue({
      ...after,
      key: [],
      settings: { ...settings, show_answers: "due" },
    });
    await open(assignment({ due_at: "2099-01-01T12:00:00Z" }));
    expect(host.textContent).toMatch(/The right answers show after/);
    expect(host.textContent).not.toContain("Right answer9.8");
  });

  it("can't be taken once it has closed, unless it's reopened", async () => {
    quizData.loadStudentQuiz.mockResolvedValue(fresh);
    await open(assignment({ due_at: "2020-01-01T12:00:00Z" }));
    expect(host.textContent).toContain("This quiz closed at its due date.");
    expect(button("Submit")).toBeUndefined();

    act(() => root.unmount());
    root = createRoot(host);
    await open(
      assignment({ due_at: "2020-01-01T12:00:00Z" }, { reopened: true }),
    );
    expect(button("Submit")).toBeTruthy();
  });

  it("shows what went wrong when the hand-in is refused", async () => {
    quizData.loadStudentQuiz.mockResolvedValue(fresh);
    quizData.submitQuiz.mockRejectedValue(
      new Error(
        "This quiz closed at its due date. Ask your instructor to reopen it.",
      ),
    );
    await open();
    await click(button("Submit"));
    await click(button("Hand it in"));
    expect(host.textContent).toContain(
      "This quiz closed at its due date. Ask your instructor to reopen it.",
    );
  });
});
