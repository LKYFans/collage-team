// A quiz's page for staff: how many handed it in, the summary most-missed
// first, each student's answers, and putting it in the gradebook.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity, Student } from "@/checkins/types";
import type { QuizSnapshot } from "@/quiz/types";
import type { FacultyData } from "../FacultyApp";

const quizData = vi.hoisted(() => ({ scoreQuiz: vi.fn() }));
vi.mock("@/quiz/data", () => quizData);
vi.mock("@/checkins/data", () => ({
  updateActivity: vi.fn(),
  deleteActivity: vi.fn(),
}));
vi.mock("@/live/figure", () => ({ Figure: () => null }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { QuizPage } = await import("./QuizPage");

const activity = {
  id: "A",
  title: "Forces check",
  week: 1,
  due_at: null,
  individual_due_at: null,
  completion: false,
  points_total: 2,
  opens_at: null,
  source_text: null,
} as unknown as Activity;
const roster = [
  { id: "s1", name: "Ana Lee" },
  { id: "s2", name: "Bo Ng" },
  { id: "s3", name: "Cy Ruiz" },
] as Student[];
const data = (can: { author: boolean; grade: boolean }) =>
  ({ roster, can, weeks: [] }) as unknown as FacultyData;
const snap: QuizSnapshot = {
  settings: {
    activity_id: "A",
    show_answers: "submit",
    retakes: true,
    scored_at: null,
  },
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
    {
      id: "q2",
      activity_id: "A",
      position: 1,
      kind: "number",
      prompt: "g?",
      options: [],
      points: 1,
      unit: "m/s²",
      figure_path: null,
      created_at: "",
    },
    {
      id: "q3",
      activity_id: "A",
      position: 2,
      kind: "paragraph",
      prompt: "What was hard?",
      options: [],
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
    {
      question_id: "q2",
      correct: [],
      answer: 9.8,
      tolerance: 0,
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
      out_of: 2,
      submitted_at: "2026-01-02T10:00:00Z",
    },
    {
      id: "t2",
      activity_id: "A",
      student_id: "s2",
      n: 1,
      score: 2,
      out_of: 2,
      submitted_at: "2026-01-02T11:00:00Z",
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
      answer: "10",
      correct: false,
      points: 0,
    },
    {
      attempt_id: "t1",
      question_id: "q3",
      answer: "Units",
      correct: null,
      points: 0,
    },
    {
      attempt_id: "t2",
      question_id: "q1",
      answer: "B",
      correct: true,
      points: 1,
    },
    {
      attempt_id: "t2",
      question_id: "q2",
      answer: "9.8",
      correct: true,
      points: 1,
    },
    {
      attempt_id: "t2",
      question_id: "q3",
      answer: "",
      correct: null,
      points: 0,
    },
  ],
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function open(
  can = { author: true, grade: true },
  s: QuizSnapshot = snap,
) {
  const reload = vi.fn(async () => undefined);
  await act(async () =>
    root.render(
      <QuizPage
        data={data(can)}
        activity={activity}
        snap={s}
        justPublished={false}
        onDismissPublished={vi.fn()}
        onBack={vi.fn()}
        onEdit={vi.fn()}
        onEditDetails={vi.fn()}
        reload={reload}
        onChanged={vi.fn()}
        onError={(e) => {
          throw e;
        }}
      />,
    ),
  );
  return reload;
}
const button = (text: string) =>
  Array.from(host.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement | undefined;
const click = async (node: Element | undefined | null) => {
  expect(node).toBeTruthy();
  await act(async () => (node as HTMLElement).click());
};
const cards = () =>
  [...host.querySelectorAll(".qz-sumcard")].map((c) =>
    c.getAttribute("aria-label"),
  );

describe("a quiz's page", () => {
  it("counts who has handed it in, and their average best score", async () => {
    await open();
    expect(host.textContent).toContain("2of 3 handed in");
    expect(host.textContent).toContain("Average best score 75%");
  });

  it("shows each question's answers, the most missed first", async () => {
    await open();
    expect(cards()).toEqual(["Question 2", "Question 1", "Question 3"]);
    const q2 = host.querySelector('[aria-label="Question 2"]')!;
    expect(q2.textContent).toContain("50% right");
    expect(q2.textContent).toContain("Right answer: 9.8 m/s²");
    const q3 = host.querySelector('[aria-label="Question 3"]')!;
    expect(q3.textContent).toContain("Not marked");
    expect(q3.textContent).toContain("Units— Ana Lee");
    await click(button("Quiz order"));
    expect(cards()).toEqual(["Question 1", "Question 2", "Question 3"]);
  });

  it("lists every student, and opens one's answers", async () => {
    await open();
    await click(
      [...host.querySelectorAll('[role="tab"]')].find((t) =>
        t.textContent?.startsWith("Students"),
      ),
    );
    const rows = [...host.querySelectorAll(".qz-table tbody tr")].map(
      (r) => r.textContent,
    );
    expect(rows[0]).toContain("Ana Lee1 / 2 · 50%1");
    expect(rows[1]).toContain("Bo Ng2 / 2 · 100%1");
    expect(rows[2]).toContain("Cy Ruiz—");
    await click(button("Answers"));
    expect(host.querySelector(".qz-studentans")?.textContent).toContain(
      "Q2. g?10 m/s²Right answer: 9.8 m/s²",
    );
  });

  it("puts it in the gradebook and says what happened", async () => {
    quizData.scoreQuiz.mockResolvedValue({
      students: 2,
      status: "needs_review",
      counts: "score",
    });
    const reload = await open();
    await click(button("Put in the gradebook"));
    expect(quizData.scoreQuiz).toHaveBeenCalledWith("A");
    expect(reload).toHaveBeenCalled();
    expect(host.textContent).toContain(
      "2 students given their best score, sent to the instructor to release.",
    );
  });

  it("offers the gradebook only to someone who grades, and editing only to the instructor", async () => {
    await open({ author: false, grade: false });
    expect(button("Put in the gradebook")).toBeUndefined();
    expect(host.textContent).not.toContain("Edit questions");
    expect(host.querySelector('[role="switch"]')).toBeNull();
  });

  it("waits for hand-ins before showing a summary", async () => {
    await open(undefined, { ...snap, attempts: [], answers: [] });
    expect(host.textContent).toContain("Nobody has handed it in yet.");
    expect(button("Put in the gradebook")).toBeUndefined();
  });
});
