// Quizzes without the database: the builder's drafts, what a student sends,
// and the summary of the class's answers. Marking itself is the database's,
// and supabase/tests/0074_formative_checks.sql checks it.

import { describe, expect, it } from "vitest";
import {
  answerProblem,
  answerText,
  averageShare,
  blankDraft,
  canonicalAnswer,
  draftKeyed,
  draftsFrom,
  draftTotal,
  keyText,
  mostMissedFirst,
  pickAttempts,
  problemWith,
  shapeChange,
  studentRows,
  summarize,
  summarizeProblems,
  tidy,
  toRows,
  withKind,
  type QuizDraft,
} from "./model";
import type { QuizAnswer, QuizAttempt, QuizKey, QuizQuestion } from "./types";

const draft = (patch: Partial<QuizDraft>): QuizDraft => ({
  ...blankDraft(patch.kind ?? "mc"),
  prompt: "Q?",
  ...patch,
});

const question = (
  id: string,
  kind: QuizQuestion["kind"],
  position: number,
  extra: Partial<QuizQuestion> = {},
): QuizQuestion => ({
  id,
  activity_id: "A",
  position,
  kind,
  prompt: `${id}?`,
  options: [],
  points: 1,
  unit: null,
  figure_path: null,
  created_at: "2026-01-01T00:00:00Z",
  ...extra,
});
const key = (question_id: string, patch: Partial<QuizKey>): QuizKey => ({
  question_id,
  correct: [],
  answer: null,
  tolerance: null,
  accept: [],
  explanation: "",
  ...patch,
});
const attempt = (
  id: string,
  student_id: string,
  n: number,
  score: number,
  out_of = 4,
): QuizAttempt => ({
  id,
  activity_id: "A",
  student_id,
  n,
  score,
  out_of,
  submitted_at: `2026-01-0${n}T00:00:00Z`,
});
const ans = (
  attempt_id: string,
  question_id: string,
  answer: string,
  correct: boolean | null,
): QuizAnswer => ({
  attempt_id,
  question_id,
  answer,
  correct,
  points: correct ? 1 : 0,
});

describe("what makes a question marked", () => {
  it("agrees with quiz_mark: a key for the marked kinds, never for paragraph and scale", () => {
    expect(
      draftKeyed(draft({ kind: "mc", options: ["a", "b"], correct: [1] })),
    ).toBe(true);
    expect(
      draftKeyed(draft({ kind: "mc", options: ["a", "b"], correct: [] })),
    ).toBe(false);
    expect(
      draftKeyed(
        draft({ kind: "multi", options: ["a", "b"], correct: [0, 1] }),
      ),
    ).toBe(true);
    expect(draftKeyed(draft({ kind: "number", answer: "9.8" }))).toBe(true);
    expect(draftKeyed(draft({ kind: "number", answer: "" }))).toBe(false);
    expect(draftKeyed(draft({ kind: "short", accept: ["Newton"] }))).toBe(true);
    expect(draftKeyed(draft({ kind: "short", accept: ["  "] }))).toBe(false);
    expect(draftKeyed(draft({ kind: "expression", accept: ["F/2"] }))).toBe(
      true,
    );
    expect(draftKeyed(draft({ kind: "paragraph", accept: ["x"] }))).toBe(false);
    expect(draftKeyed(draft({ kind: "scale" }))).toBe(false);
  });

  it("is out of the points of the marked questions only", () => {
    const ds = [
      draft({ kind: "mc", options: ["a", "b"], correct: [0], points: "2" }),
      draft({ kind: "short", accept: [], points: "5" }),
      draft({ kind: "paragraph", points: "3" }),
      draft({ kind: "number", answer: "1", points: "1.5" }),
    ];
    expect(draftTotal(ds)).toBe(3.5);
  });
});

describe("the builder's drafts", () => {
  it("say what blocks saving, for every question at once", () => {
    const ds = [
      draft({ prompt: " " }),
      draft({ kind: "mc", options: ["a", ""] }),
      draft({ kind: "mc", options: ["only"] }),
      draft({ kind: "number", answer: "nine" }),
      draft({ kind: "number", answer: "9", tolerance: "-1" }),
      draft({ kind: "short", points: "lots" }),
      draft({ kind: "mc", options: ["a", ""] }),
    ];
    expect(ds.map(problemWith)).toEqual([
      "needs a question",
      "has an empty option",
      "needs two options",
      "has an answer that isn’t a number",
      "has a tolerance that isn’t a number",
      "has points that aren’t a number",
      "has an empty option",
    ]);
    expect(summarizeProblems(ds)).toBe(
      "Q1 needs a question · Q2 and Q7 have empty options · Q3 needs two options · Q4 has an answer that isn’t a number · " +
        "Q5 has a tolerance that isn’t a number · Q6 has points that aren’t a number",
    );
    expect(summarizeProblems([])).toBe("Add a question");
    expect(summarizeProblems([draft({ kind: "paragraph" })])).toBeNull();
  });

  it("refuse points the database refuses", () => {
    expect(problemWith(draft({ kind: "short", points: "1001" }))).toBe(
      "has points that aren’t a number",
    );
    expect(problemWith(draft({ kind: "short", points: "0" }))).toBeNull();
  });

  it("hold an imported question until its answer is checked", () => {
    expect(
      problemWith(
        draft({
          kind: "mc",
          options: ["a", "b"],
          correct: [0],
          source: { page: 2, needsPick: true },
        }),
      ),
    ).toBe("needs its answer checked");
  });

  it("keep options and the key between multiple choice and checkboxes, and drop them elsewhere", () => {
    const mc = draft({ kind: "mc", options: ["a", "b", "c"], correct: [2] });
    expect(withKind(mc, "multi")).toMatchObject({
      kind: "multi",
      options: ["a", "b", "c"],
      correct: [2],
    });
    const multi = draft({
      kind: "multi",
      options: ["a", "b", "c"],
      correct: [0, 2],
    });
    expect(withKind(multi, "mc")).toMatchObject({ kind: "mc", correct: [0] });
    expect(withKind(mc, "short")).toMatchObject({
      kind: "short",
      options: [],
      correct: [],
    });
    expect(withKind(mc, "scale")).toMatchObject({
      kind: "scale",
      options: ["", ""],
      correct: [],
    });
    const short = draft({ kind: "short", accept: ["F/2"] });
    expect(withKind(short, "expression").accept).toEqual(["F/2"]);
    expect(withKind(short, "number").accept).toEqual([]);
  });

  it("become rows: every question, and a key only where there's one or an explanation", () => {
    const ds = [
      draft({
        id: "q1",
        kind: "mc",
        prompt: " Pick ",
        options: [" a ", "b"],
        correct: [1, 0],
        points: "2",
        explanation: " because ",
      }),
      draft({
        id: "q2",
        kind: "number",
        answer: "1,200",
        tolerance: "0.5",
        unit: " m ",
      }),
      draft({ id: "q3", kind: "short", accept: ["Newton", " Newton ", ""] }),
      draft({ id: "q4", kind: "paragraph", explanation: "ignored" }),
      draft({ id: "q5", kind: "scale", options: ["", ""] }),
      draft({ id: "q6", kind: "short", accept: [], explanation: "read this" }),
      draft({ id: "q7", kind: "short", accept: [] }),
    ];
    const { questions, keys } = toRows("A", ds);
    expect(
      questions.map((q) => [
        q.id,
        q.position,
        q.prompt,
        q.options,
        q.points,
        q.unit,
      ]),
    ).toEqual([
      ["q1", 0, "Pick", ["a", "b"], 2, null],
      ["q2", 1, "Q?", [], 1, "m"],
      ["q3", 2, "Q?", [], 1, null],
      ["q4", 3, "Q?", [], 1, null],
      ["q5", 4, "Q?", [], 1, null],
      ["q6", 5, "Q?", [], 1, null],
      ["q7", 6, "Q?", [], 1, null],
    ]);
    expect(keys).toEqual([
      {
        question_id: "q1",
        activity_id: "A",
        correct: [0],
        answer: null,
        tolerance: null,
        accept: [],
        explanation: "because",
      },
      {
        question_id: "q2",
        activity_id: "A",
        correct: [],
        answer: 1200,
        tolerance: 0.5,
        accept: [],
        explanation: "",
      },
      {
        question_id: "q3",
        activity_id: "A",
        correct: [],
        answer: null,
        tolerance: null,
        accept: ["Newton"],
        explanation: "",
      },
      {
        question_id: "q6",
        activity_id: "A",
        correct: [],
        answer: null,
        tolerance: null,
        accept: [],
        explanation: "read this",
      },
    ]);
  });

  it("come back from the rows they were saved as", () => {
    const qs = [
      question("q2", "number", 1, { unit: "m", points: 2 }),
      question("q1", "mc", 0, { options: ["a", "b"] }),
      question("q3", "scale", 2, { options: [] }),
    ];
    const ks = [
      key("q1", { correct: [1], explanation: "e" }),
      key("q2", { answer: 9.8, tolerance: 0 }),
    ];
    const ds = draftsFrom(qs, ks);
    expect(ds.map((d) => d.id)).toEqual(["q1", "q2", "q3"]);
    expect(ds[0]).toMatchObject({
      kind: "mc",
      options: ["a", "b"],
      correct: [1],
      explanation: "e",
      points: "1",
    });
    expect(ds[1]).toMatchObject({
      answer: "9.8",
      tolerance: "",
      unit: "m",
      points: "2",
    });
    expect(ds[2].options).toEqual(["", ""]);
    // Saved again unchanged, the same rows.
    const again = toRows("A", ds);
    expect(again.keys.map((k) => [k.question_id, k.correct, k.answer])).toEqual(
      [
        ["q1", [1], null],
        ["q2", [], 9.8],
      ],
    );
  });

  it("know what the shape lock would refuse once students have handed it in", () => {
    const saved = [
      question("q1", "mc", 0, { options: ["a", "b"] }),
      question("q2", "short", 1),
    ];
    const same = draftsFrom(saved, []);
    expect(shapeChange(saved, same)).toBeNull();
    expect(shapeChange(saved, [...same, draft({})])).toMatch(/can’t be added/);
    expect(shapeChange(saved, same.slice(0, 1))).toMatch(/can’t be removed/);
    expect(shapeChange(saved, [withKind(same[0], "multi"), same[1]])).toMatch(
      /change kind/,
    );
    expect(
      shapeChange(saved, [{ ...same[0], options: ["a", "b", "c"] }, same[1]]),
    ).toMatch(/options can’t/);
    // Wording, points and keys may change.
    expect(
      shapeChange(saved, [
        { ...same[0], prompt: "new", correct: [0], points: "3" },
        same[1],
      ]),
    ).toBeNull();
  });
});

describe("a student's answers", () => {
  it("are sent in the one spelling the database compares", () => {
    expect(canonicalAnswer("mc", " b ")).toBe("B");
    expect(canonicalAnswer("mc", "Z")).toBe("");
    expect(canonicalAnswer("multi", "ca")).toBe("AC");
    expect(canonicalAnswer("number", " 1,200 ")).toBe("1200");
    expect(canonicalAnswer("number", "1/2")).toBe("0.5");
    expect(canonicalAnswer("number", "nine")).toBe("nine");
    expect(canonicalAnswer("short", "  Isaac   Newton ")).toBe("Isaac Newton");
    expect(canonicalAnswer("expression", " F / 2 ")).toBe("F / 2");
    expect(canonicalAnswer("paragraph", "line one\n\nline two  \n")).toBe(
      "line one\n\nline two",
    );
    expect(canonicalAnswer("scale", "4")).toBe("4");
    expect(canonicalAnswer("scale", "6")).toBe("");
    expect(canonicalAnswer("short", "   ")).toBe("");
    expect(canonicalAnswer("short", undefined)).toBe("");
  });

  it("stop a number that isn't one before it's sent", () => {
    expect(answerProblem("number", "nine")).toBe("isn’t a number");
    expect(answerProblem("number", "")).toBeNull();
    expect(answerProblem("short", "nine")).toBeNull();
  });

  it("tidy short answers the way quiz_tidy does", () => {
    expect(tidy("  Isaac\t NEWTON ")).toBe("isaac newton");
  });

  it("read back with their options, and the right answer beside them", () => {
    const mc = question("q", "mc", 0, { options: ["Newton", "Joule"] });
    expect(answerText(mc, "B")).toBe("B. Joule");
    const multi = question("q", "multi", 0, { options: ["a", "b", "c"] });
    expect(answerText(multi, "AC")).toBe("A. a; C. c");
    expect(keyText(multi, key("q", { correct: [2, 0] }))).toBe("A. a; C. c");
    const num = question("q", "number", 0, { unit: "m/s" });
    expect(answerText(num, "3")).toBe("3 m/s");
    expect(keyText(num, key("q", { answer: 9.8, tolerance: 0.1 }))).toBe(
      "9.8 m/s (±0.1)",
    );
    expect(
      keyText(
        question("q", "short", 0),
        key("q", { accept: ["Newton", "Isaac Newton"] }),
      ),
    ).toBe("Newton or Isaac Newton");
    expect(
      keyText(question("q", "paragraph", 0), key("q", { explanation: "x" })),
    ).toBeNull();
    expect(keyText(mc, null)).toBeNull();
  });
});

describe("the class's answers", () => {
  const attempts = [
    attempt("a1", "s1", 1, 1),
    attempt("a2", "s1", 2, 4),
    attempt("a3", "s1", 3, 2),
    attempt("b1", "s2", 1, 3),
    attempt("c1", "s3", 1, 3),
    attempt("c2", "s3", 2, 3),
  ];

  it("take one attempt per student: first, latest or best (the latest of equal bests)", () => {
    const id = (w: "first" | "latest" | "best") =>
      Object.fromEntries(
        [...pickAttempts(attempts, w)].map(([s, a]) => [s, a.id]),
      );
    expect(id("first")).toEqual({ s1: "a1", s2: "b1", s3: "c1" });
    expect(id("latest")).toEqual({ s1: "a3", s2: "b1", s3: "c2" });
    expect(id("best")).toEqual({ s1: "a2", s2: "b1", s3: "c2" });
  });

  it("list each student on the roster, with or without attempts", () => {
    const rows = studentRows(attempts, [{ id: "s1" }, { id: "s9" }]);
    expect(
      rows.map((r) => [
        r.studentId,
        r.attempts.length,
        r.best?.id ?? null,
        r.last?.id ?? null,
      ]),
    ).toEqual([
      ["s1", 3, "a2", "a3"],
      ["s9", 0, null, null],
    ]);
    expect(averageShare(attempts)).toBeCloseTo((4 / 4 + 3 / 4 + 3 / 4) / 3);
    expect(averageShare([])).toBeNull();
  });

  it("summarize each question like a form's responses, most missed first", () => {
    const questions = [
      question("mc", "mc", 0, { options: ["Newton", "Joule", "Watt"] }),
      question("num", "number", 1),
      question("para", "paragraph", 2),
      question("sc", "scale", 3, { options: ["Lost", "Sure"] }),
      question("sh", "short", 4),
    ];
    const keys = [
      key("mc", { correct: [0] }),
      key("num", { answer: 2 }),
      key("sh", { accept: ["newton"] }),
    ];
    const first = [
      attempt("x", "s1", 1, 0),
      attempt("y", "s2", 1, 0),
      attempt("z", "s3", 1, 0),
    ];
    const answers = [
      ans("x", "mc", "A", true),
      ans("y", "mc", "B", false),
      ans("z", "mc", "A", true),
      ans("x", "num", "2.0", false),
      ans("y", "num", "2", true),
      ans("z", "num", "", false),
      ans("x", "para", "I think so", null),
      ans("y", "para", "", null),
      ans("z", "para", "Because", null),
      ans("x", "sc", "4", null),
      ans("y", "sc", "5", null),
      ans("z", "sc", "", null),
      ans("x", "sh", "Newton", true),
      ans("y", "sh", " newton ", true),
      ans("z", "sh", "Joule", false),
    ];
    const s = summarize({ questions, keys, attempts: first, answers }, "first");

    const [mc, num, para, sc, sh] = s;
    expect(mc.bars).toEqual([
      { label: "A. Newton", count: 2, right: true },
      { label: "B. Joule", count: 1, right: false },
      { label: "C. Watt", count: 0, right: false },
    ]);
    expect([mc.right, mc.total, mc.rightShare]).toEqual([2, 3, 2 / 3]);

    // Numbers are grouped by value; the blank one isn't an answer given.
    expect(num.answered).toBe(2);
    expect(num.bars.map((b) => [b.label, b.count])).toEqual([["2.0", 2]]);
    expect(num.rightShare).toBe(1 / 3);

    expect(para.marked).toBe(false);
    expect(para.rightShare).toBeNull();
    expect(para.texts.map((t) => [t.studentId, t.answer])).toEqual([
      ["s1", "I think so"],
      ["s3", "Because"],
    ]);

    expect(sc.bars.map((b) => [b.label, b.count])).toEqual([
      ["1 · Lost", 0],
      ["2", 0],
      ["3", 0],
      ["4", 1],
      ["5 · Sure", 1],
    ]);
    expect(sc.average).toBe(4.5);

    // Short answers group as they're compared: case and spaces don't split them.
    expect(sh.bars.map((b) => [b.label, b.count, b.right])).toEqual([
      ["Newton", 2, true],
      ["Joule", 1, false],
    ]);

    expect(mostMissedFirst(s).map((q) => q.question.id)).toEqual([
      "num",
      "mc",
      "sh",
      "para",
      "sc",
    ]);
  });

  it("counts the chosen attempt only", () => {
    const questions = [question("q", "mc", 0, { options: ["a", "b"] })];
    const two = [attempt("t1", "s1", 1, 0, 1), attempt("t2", "s1", 2, 1, 1)];
    const answers = [ans("t1", "q", "B", false), ans("t2", "q", "A", true)];
    const pick = (w: "first" | "latest") =>
      summarize(
        {
          questions,
          keys: [key("q", { correct: [0] })],
          attempts: two,
          answers,
        },
        w,
      )[0];
    expect([pick("first").right, pick("first").total]).toEqual([0, 1]);
    expect([pick("latest").right, pick("latest").total]).toEqual([1, 1]);
  });

  it("puts other answers together past eight different ones", () => {
    const questions = [question("q", "short", 0)];
    const many = Array.from({ length: 10 }, (_, i) =>
      attempt(`t${i}`, `s${i}`, 1, 0),
    );
    const answers = many.map((a, i) => ans(a.id, "q", `answer ${i}`, false));
    const [s] = summarize(
      { questions, keys: [], attempts: many, answers },
      "first",
    );
    expect(s.bars).toHaveLength(9);
    expect(s.bars[8]).toEqual({
      label: "Other answers",
      count: 2,
      right: null,
    });
  });
});
