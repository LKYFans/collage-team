// What quiz/data.ts asks the database for (0074): saving a quiz without an
// upsert on its questions (the shape guard refuses inserts once students have
// handed it in), keys with their expressions' prints, the hand-in in the
// spelling the database compares, the key read only after a hand-in, a copy
// with fresh ids, and a database without 0074 reading as no quiz data.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRIALS } from "@/live/answers";

type Row = Record<string, unknown>;
interface Call {
  table: string;
  op: "insert" | "upsert" | "delete" | "update";
  rows?: Row[];
  filters: [string, unknown][];
}

let tables: Record<string, Row[] | string> = {};
let writes: Call[] = [];
let rpcs: { fn: string; args: Row }[] = [];
let rpcAnswer: unknown = null;
let paged = new Set<string>();

const MISSING = (t: string) =>
  `Could not find the table 'public.${t}' in the schema cache`;

function client() {
  return {
    rpc: async (fn: string, args: Row) => {
      rpcs.push({ fn, args });
      return { data: rpcAnswer, error: null };
    },
    storage: { from: () => ({ copy: async () => ({ error: null }) }) },
    from(table: string) {
      const filters: [string, unknown][] = [];
      let write: Call | null = null;
      const answer = () => {
        const t = tables[table];
        if (typeof t === "string") return { data: null, error: { message: t } };
        if (write) writes.push(write);
        return { data: t ?? [], error: null };
      };
      const chain = {
        select: () => chain,
        eq: (c: string, v: unknown) => (filters.push([c, v]), chain),
        in: (c: string, v: unknown) => (filters.push([c, v]), chain),
        order: () => chain,
        limit: () => chain,
        insert: (rows: Row | Row[]) => (
          (write = {
            table,
            op: "insert",
            rows: Array.isArray(rows) ? rows : [rows],
            filters,
          }),
          chain
        ),
        upsert: (rows: Row[]) => (
          (write = { table, op: "upsert", rows, filters }),
          chain
        ),
        update: (row: Row) => (
          (write = { table, op: "update", rows: [row], filters }),
          chain
        ),
        delete: () => ((write = { table, op: "delete", filters }), chain),
        maybeSingle: async () => {
          const a = answer();
          return {
            ...a,
            data: Array.isArray(a.data) ? (a.data[0] ?? null) : null,
          };
        },
        range: async () => {
          if (paged.has(table)) return { data: [], error: null };
          paged.add(table);
          return answer();
        },
        then: <T>(resolve: (v: ReturnType<typeof answer>) => T) =>
          Promise.resolve(answer()).then(resolve),
      };
      return chain;
    },
  };
}

vi.mock("@/lib/supabaseClient", () => ({
  requireSupabase: () => client(),
  isSupabaseConfigured: true,
}));

const {
  copyQuiz,
  ensureQuizCheckIn,
  loadQuiz,
  loadStudentQuiz,
  saveQuiz,
  scoreQuiz,
  submitQuiz,
} = await import("./data");

const q = (id: string, kind: string, extra: Row = {}) => ({
  id,
  activity_id: "A",
  position: 0,
  kind,
  prompt: "?",
  options: [],
  points: 1,
  unit: null,
  figure_path: null,
  ...extra,
});

beforeEach(() => {
  tables = {};
  writes = [];
  rpcs = [];
  rpcAnswer = null;
  paged = new Set();
});

describe("saving a quiz", () => {
  it("updates the questions it had, inserts new ones, deletes the rest, and never upserts a question", async () => {
    await saveQuiz(
      "A",
      {
        questions: [
          q("old", "mc", { options: ["a", "b"] }),
          q("new", "expression"),
          q("bare", "short"),
        ] as never,
        keys: [
          {
            question_id: "old",
            activity_id: "A",
            correct: [1],
            answer: null,
            tolerance: null,
            accept: [],
            explanation: "",
          },
          {
            question_id: "new",
            activity_id: "A",
            correct: [],
            answer: null,
            tolerance: null,
            accept: ["F/2", "0.5*F"],
            explanation: "",
          },
        ],
      },
      ["old", "gone"],
    );
    const shape = writes.map((w) => `${w.op} ${w.table}`);
    expect(shape).toEqual([
      "delete quiz_questions",
      "update quiz_questions",
      "insert quiz_questions",
      "delete quiz_keys",
      "upsert quiz_keys",
    ]);
    expect(writes[0].filters).toEqual([
      ["activity_id", "A"],
      ["id", ["gone"]],
    ]);
    expect(writes[1].filters).toEqual([
      ["activity_id", "A"],
      ["id", "old"],
    ]);
    expect(writes[1].rows?.[0]).not.toHaveProperty("id");
    expect(writes[2].rows?.map((r) => r.id)).toEqual(["new", "bare"]);
    // The question with no key loses any it had.
    expect(writes[3].filters).toEqual([
      ["activity_id", "A"],
      ["question_id", ["bare"]],
    ]);
    const keys = writes[4].rows!;
    expect(keys[0].prints).toEqual([]);
    // An expression's accepted forms go with their prints, which agree.
    const prints = keys[1].prints as {
      vars: string[];
      values: (number | null)[];
    }[];
    expect(prints).toHaveLength(2);
    expect(prints[0].vars).toEqual(["F"]);
    expect(prints[0].values).toHaveLength(TRIALS);
    expect(prints[0].values).toEqual(prints[1].values);
  });

  it("writes nothing it doesn't need to", async () => {
    await saveQuiz(
      "A",
      { questions: [q("one", "paragraph")] as never, keys: [] },
      ["one"],
    );
    expect(writes.map((w) => `${w.op} ${w.table}`)).toEqual([
      "update quiz_questions",
      "delete quiz_keys",
    ]);
  });
});

describe("reading a quiz", () => {
  it("reads as no quiz data on a database without 0074", async () => {
    tables = { quiz_settings: MISSING("quiz_settings") };
    expect(await loadQuiz("A")).toBeNull();
    expect(await loadStudentQuiz("A")).toBeNull();
  });

  it("reads numbers as numbers, and a quiz with no settings row as the defaults", async () => {
    tables = {
      quiz_settings: [],
      quiz_questions: [
        { ...q("q1", "number"), points: "2.5", position: "0", created_at: "" },
      ],
      quiz_keys: [
        {
          question_id: "q1",
          correct: [],
          answer: "9.8",
          tolerance: "0.1",
          accept: [],
          prints: [],
          explanation: "",
        },
      ],
      quiz_attempts: [
        {
          id: "t1",
          activity_id: "A",
          student_id: "s1",
          n: 1,
          score: "2.5",
          out_of: "2.5",
          submitted_at: "",
        },
      ],
      quiz_answers: [
        {
          attempt_id: "t1",
          question_id: "q1",
          answer: "9.8",
          correct: true,
          points: "2.5",
        },
      ],
    };
    const snap = await loadQuiz("A");
    expect(snap?.settings).toEqual({
      activity_id: "A",
      show_answers: "submit",
      retakes: true,
      scored_at: null,
    });
    expect(snap?.questions[0].points).toBe(2.5);
    expect(snap?.keys[0]).toMatchObject({ answer: 9.8, tolerance: 0.1 });
    expect(snap?.attempts[0].score).toBe(2.5);
    expect(snap?.answers[0]).toEqual({
      attempt_id: "t1",
      question_id: "q1",
      answer: "9.8",
      correct: true,
      points: 2.5,
    });
  });

  it("asks a student's key only once they have handed it in", async () => {
    tables = {
      quiz_settings: [
        { activity_id: "A", show_answers: "due", retakes: false },
      ],
      quiz_questions: [q("q1", "mc")],
      quiz_attempts: [],
    };
    const before = await loadStudentQuiz("A");
    expect(before?.settings).toMatchObject({
      show_answers: "due",
      retakes: false,
    });
    expect(rpcs).toEqual([]);

    paged = new Set();
    tables.quiz_attempts = [
      {
        id: "t1",
        activity_id: "A",
        student_id: "s1",
        n: 1,
        score: 1,
        out_of: 1,
        submitted_at: "",
      },
    ];
    rpcAnswer = [
      {
        question_id: "q1",
        correct: [0],
        answer: null,
        tolerance: null,
        accept: [],
        explanation: "Because.",
      },
    ];
    const after = await loadStudentQuiz("A");
    expect(rpcs).toEqual([{ fn: "quiz_answer_key", args: { aid: "A" } }]);
    expect(after?.key).toEqual([
      {
        question_id: "q1",
        correct: [0],
        answer: null,
        tolerance: null,
        accept: [],
        explanation: "Because.",
      },
    ]);
  });
});

describe("handing it in", () => {
  it("sends each answer in the database's spelling, blanks left out, and a print with each expression", async () => {
    rpcAnswer = { n: 1, score: "1", out_of: "3" };
    const result = await submitQuiz(
      "A",
      [
        { id: "m", kind: "mc" },
        { id: "x", kind: "multi" },
        { id: "n", kind: "number" },
        { id: "e", kind: "expression" },
        { id: "s", kind: "short" },
        { id: "p", kind: "paragraph" },
      ],
      { m: " b", x: "ca", n: "1/2", e: " F / 2 ", s: "   ", p: "Because\n" },
    );
    expect(result).toEqual({ n: 1, score: 1, out_of: 3 });
    expect(rpcs).toHaveLength(1);
    const { fn, args } = rpcs[0];
    expect(fn).toBe("submit_quiz");
    expect(args.aid).toBe("A");
    expect(args.answers).toEqual({
      m: "B",
      x: "AC",
      n: "0.5",
      e: "F / 2",
      p: "Because",
    });
    const prints = args.prints as Record<
      string,
      { vars: string[]; values: unknown[] }
    >;
    expect(Object.keys(prints)).toEqual(["e"]);
    expect(prints.e.vars).toEqual(["F"]);
    expect(prints.e.values).toHaveLength(TRIALS);
  });

  it("sends an expression that can't be read with a print that matches nothing", async () => {
    rpcAnswer = { n: 1, score: 0, out_of: 1 };
    await submitQuiz("A", [{ id: "e", kind: "expression" }], { e: "F/(" });
    const print = (
      rpcs[0].args.prints as Record<
        string,
        { vars: string[]; values: unknown[] }
      >
    ).e;
    expect(print.vars).toEqual([]);
    expect(print.values.every((v) => v === null)).toBe(true);
  });
});

describe("the gradebook", () => {
  it("puts it in through score_quiz", async () => {
    rpcAnswer = { students: 3, status: "needs_review", counts: "completion" };
    expect(await scoreQuiz("A")).toEqual({
      students: 3,
      status: "needs_review",
      counts: "completion",
    });
    expect(rpcs).toEqual([{ fn: "score_quiz", args: { aid: "A" } }]);
  });

  it("makes a new quiz's column once", async () => {
    tables = { check_ins: [] };
    await ensureQuizCheckIn("A", false);
    expect(writes).toEqual([
      {
        table: "check_ins",
        op: "insert",
        rows: [
          {
            activity_id: "A",
            label: "Quiz",
            kind: "individual",
            scale: "ci",
            max_points: 0,
            posted: false,
            position: 0,
          },
        ],
        filters: [],
      },
    ]);
    writes = [];
    tables = { check_ins: [{ id: "c1" }] };
    await ensureQuizCheckIn("A", false);
    expect(writes).toEqual([]);
  });
});

describe("a copy", () => {
  it("gets new question ids, its keys follow them, and its settings and count come along", async () => {
    tables = {
      quiz_settings: [
        { activity_id: "A", show_answers: "due", retakes: false },
      ],
      quiz_questions: [
        {
          ...q("q1", "mc", {
            options: ["a", "b"],
            figure_path: "A/live-11111111-1111-4111-8111-111111111111-1-x.png",
          }),
          created_at: "",
        },
      ],
      quiz_keys: [
        {
          question_id: "q1",
          correct: [1],
          answer: null,
          tolerance: null,
          accept: [],
          prints: [],
          explanation: "Why",
        },
      ],
      quiz_attempts: [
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
      quiz_answers: [],
    };
    expect(await copyQuiz("A", "B")).toBe(1);
    const byOp = (op: string, table: string) =>
      writes.find((w) => w.op === op && w.table === table);
    const question = byOp("insert", "quiz_questions")!.rows![0];
    expect(question.id).not.toBe("q1");
    expect(question.activity_id).toBe("B");
    expect(String(question.figure_path)).toMatch(
      new RegExp(`^B/live-${question.id}-`),
    );
    const key = byOp("insert", "quiz_keys")!.rows![0];
    expect(key).toMatchObject({
      question_id: question.id,
      activity_id: "B",
      correct: [1],
      explanation: "Why",
    });
    expect(byOp("update", "quiz_settings")!.rows![0]).toEqual({
      show_answers: "due",
      retakes: false,
    });
    expect(byOp("update", "activities")!.rows![0]).toEqual({
      question_count: 1,
    });
    // Nobody's attempts come along.
    expect(
      writes.some(
        (w) => w.table === "quiz_attempts" || w.table === "quiz_answers",
      ),
    ).toBe(false);
  });
});
