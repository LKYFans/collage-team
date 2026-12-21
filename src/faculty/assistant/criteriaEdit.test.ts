// A rubric draft from refs to rows and back. The rubric here is a stand-in
// for the rubric screen: its ops change it the way the screen's own edits do,
// so every check reads the rubric back rather than counting calls.

import { describe, expect, it } from "vitest";
import type { CriteriaProposal } from "@/assistant/types";
import type { RubricItem } from "@/checkins/types";
import type { PointedQuestion } from "../model";
import {
  applyCriteria,
  isEmptyPlan,
  planCriteria,
  criteriaContext,
  criteriaOutcomeText,
  undoCriteria,
  type MarkCounts,
  type CriteriaOps,
  type CriteriaState,
} from "./criteriaEdit";

const question = (id: string, label: string, position: number, points: number | null): PointedQuestion => ({
  id,
  activity_id: "a1",
  label,
  position,
  created_at: "",
  points,
});

const item = (id: string, label: string | null, description: string, deduction: number, row: number): RubricItem => ({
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

/** Kelly's shape: a 3-point question, an unpointed one read against the 20, and the old shared ladder. */
function start(): CriteriaState {
  return {
    activity: { title: "Week 3 Combo", type: "combo", points_total: 20, question_count: 0, points_per_question: 0 },
    completion: false,
    // Out of order on purpose: the screen orders by position.
    questions: [question("qb", "2", 1, null), question("qa", EFFORT, 0, 3)],
    items: [
      item("i-most", EFFORT, "Mostly complete", 2, 2),
      item("i-full", EFFORT, "Work is complete", 0, 1),
      item("i-blank", null, "Blank", 20, 0),
      item("i-q2", "2", "Correct", 0, 3),
      // Filed under a question that is gone: the screen's "not on the rubric" block.
      item("i-stray", "Old 4", "Stray", 1, 4),
    ],
  };
}

/** The rubric screen, in memory. */
function rubric(state: CriteriaState = start()) {
  const s = state;
  let n = 0;
  const ops: CriteriaOps = {
    addQuestion: async (label) => {
      if (s.questions.some((q) => q.label === label)) throw new Error(`Another question is already called “${label}”.`);
      const q = question(`new-q${++n}`, label, s.questions.length, null);
      s.questions = [...s.questions, q];
      return q;
    },
    renameQuestion: async (id, label) => {
      const old = s.questions.find((q) => q.id === id)?.label;
      s.questions = s.questions.map((q) => (q.id === id ? { ...q, label } : q));
      s.items = s.items.map((it) => (it.question_label === old ? { ...it, question_label: label } : it));
    },
    setQuestionPoints: async (id, points) => {
      s.questions = s.questions.map((q) => (q.id === id ? { ...q, points } : q));
    },
    addCriterion: async (label, fields) => {
      const row = item(`new-i${++n}`, label, fields.description, fields.deduction, 10 + n);
      s.items = [...s.items, row];
      return row;
    },
    updateCriterion: async (id, patch) => {
      s.items = s.items.map((it) => (it.id === id ? { ...it, ...patch } : it));
    },
    setTotal: async (total) => {
      s.activity = { ...s.activity, points_total: total };
    },
    deleteCriterion: async (id) => {
      s.items = s.items.filter((it) => it.id !== id);
    },
    deleteQuestion: async (id) => {
      const gone = s.questions.find((q) => q.id === id);
      s.questions = s.questions.filter((q) => q.id !== id);
      s.items = s.items.filter((it) => it.question_label !== gone?.label);
    },
  };
  return { s, ops };
}

const draft = (over: Partial<CriteriaProposal>): CriteriaProposal => ({
  kind: "criteria",
  summary: "x",
  edits: [],
  adds: [],
  questions: [],
  newQuestions: [],
  total: null,
  notApplied: [],
  ...over,
});

const noMarks: MarkCounts = { criterion: async () => 0, question: async () => 0 };

/** What a criterion awards on the rubric as it stands. */
function awardOf(s: CriteriaState, description: string): number | undefined {
  const it = s.items.find((x) => x.description === description);
  if (!it) return undefined;
  const q = s.questions.find((x) => x.label === it.question_label);
  return (q?.points ?? s.activity.points_total) - it.deduction;
}

describe("criteriaContext", () => {
  it("hands out refs in the screen's order, and shows each criterion as what it awards", () => {
    const { context, refs } = criteriaContext(start(), true);
    expect(context.questions).toEqual([
      { ref: "q1", label: EFFORT, points: 3 },
      { ref: "q2", label: "2", points: null },
    ]);
    expect(context.items).toEqual([
      { ref: "r1", question: null, description: "Blank", award: 0 },
      { ref: "r2", question: "q1", description: "Work is complete", award: 3 },
      { ref: "r3", question: "q1", description: "Mostly complete", award: 1 },
      // Unpointed: read against the activity's 20.
      { ref: "r4", question: "q2", description: "Correct", award: 20 },
    ]);
    expect(context.activity).toEqual({ title: "Week 3 Combo", type: "combo", total: 20, completion: false });
    expect(refs.items.get("r3")).toBe("i-most");
    expect(refs.questions.get("q2")).toBe("qb");
    // The stray has no question to be read against, so it is not offered.
    expect([...refs.items.values()]).not.toContain("i-stray");
  });
});

describe("planCriteria", () => {
  const plan = (p: Partial<CriteriaProposal>, state = start(), canAuthor = true) =>
    planCriteria(draft(p), criteriaContext(state, canAuthor).refs, state, canAuthor);

  it("turns an award into what it takes off its own question, and drops what changes nothing", () => {
    const out = plan({
      edits: [
        { item: "r3", description: null, award: 2 },
        { item: "r2", description: "Work is complete", award: 3 },
      ],
    });
    expect(out.problems).toEqual([]);
    expect(out.itemEdits).toEqual([
      {
        id: "i-most",
        name: "Mostly complete",
        heading: EFFORT,
        description: null,
        award: { from: 1, to: 2 },
        deduction: { from: 2, to: 1 },
      },
    ]);
  });

  it("reads an award against what its question will be out of, and says what moves under a re-pointed question", () => {
    const out = plan({ questions: [{ question: "q1", label: null, points: 5 }], edits: [{ item: "r3", description: null, award: 1 }] });
    // +1 on a question now out of 5 takes off 4.
    expect(out.itemEdits[0]).toMatchObject({ award: { from: 1, to: 1 }, deduction: { from: 2, to: 4 } });
    expect(out.questionEdits).toEqual([{ id: "qa", heading: EFFORT, label: null, points: { from: 3, to: 5 } }]);
    expect(out.shifts).toEqual([
      `“${EFFORT}” goes from out of 3 to 5. Its one criterion not changed here keeps what it takes off, so it awards 2 pts more.`,
    ]);
  });

  it("shows an award the re-pointing alone gives, and stores nothing for it", async () => {
    const r = rubric();
    const out = planCriteria(
      draft({ questions: [{ question: "q1", label: null, points: 5 }], edits: [{ item: "r3", description: null, award: 3 }] }),
      criteriaContext(r.s, true).refs,
      r.s,
      true,
    );
    // +1 on a 3-point question takes off 2; so does +3 on a 5-point one.
    expect(out.itemEdits).toEqual([
      { id: "i-most", name: "Mostly complete", heading: EFFORT, description: null, award: { from: 1, to: 3 }, deduction: null },
    ]);
    const { record } = await applyCriteria(out, r.ops);
    expect(record.itemEdits).toEqual([]);
    expect(awardOf(r.s, "Mostly complete")).toBe(3);
  });

  it("says when a smaller total leaves a criterion awarding less than nothing", () => {
    const out = plan({ total: 10 });
    expect(out.total).toEqual({ from: 20, to: 10 });
    expect(out.shifts).toEqual([
      "The ladder that applies to every question (read against the total) goes from out of 20 to 10. Its one criterion " +
        "not changed here keeps what it takes off, so it awards 10 pts less — “Blank” would award -10.",
      "“Question 2” goes from out of 20 to 10. Its one criterion not changed here keeps what it takes off, so it awards 10 pts less.",
    ]);
  });

  it("puts a new criterion under the name its question will have, against what it will be out of", () => {
    const out = plan({
      questions: [{ question: "q1", label: "At Home Effort", points: null }],
      newQuestions: [{ label: "Mark-up", points: 2 }],
      adds: [
        { question: { kind: "existing", ref: "q1" }, description: "No attempt", award: 0 },
        { question: { kind: "new", label: "Mark-up" }, description: "All corrections", award: 2 },
        { question: { kind: "none" }, description: "Late", award: 15 },
      ],
      total: 25,
    });
    expect(out.problems).toEqual([]);
    expect(out.adds).toEqual([
      { under: { kind: "existing", label: "At Home Effort" }, heading: "At Home Effort", description: "No attempt", award: 0, deduction: 3 },
      { under: { kind: "new", label: "Mark-up" }, heading: "Mark-up", description: "All corrections", award: 2, deduction: 0 },
      { under: { kind: "none" }, heading: "Applies to every question", description: "Late", award: 15, deduction: 10 },
    ]);
  });

  it("keeps Apply shut, in her words, for each thing it cannot do", () => {
    const out = plan(
      {
        edits: [
          { item: "r9", description: "x", award: null },
          { item: "r2", description: null, award: 4 },
        ],
        adds: [{ question: { kind: "new", label: "Q9" }, description: "x", award: 0 }],
        newQuestions: [{ label: "2", points: null }],
        questions: [{ question: "q2", label: EFFORT, points: null }],
        total: 30,
      },
      start(),
      false,
    );
    expect(out.problems).toEqual([
      "Only the course's instructor can change what the activity is out of.",
      "There is already a question called “2”.",
      `Another question is already called “${EFFORT}”.`,
      "A new criterion goes under “Q9”, a question this draft does not add.",
      "The draft changes a criterion (r9) that is not on this rubric.",
      `“Work is complete” can't award 4: “${EFFORT}” is out of 3.`,
    ]);
  });

  it("refuses to swap two names in one draft, which no order of writes could do", () => {
    const out = plan({
      questions: [
        { question: "q1", label: "2", points: null },
        { question: "q2", label: EFFORT, points: null },
      ],
    });
    expect(out.problems).toContain("Another question is already called “2”.");
  });

  it("names a criterion that was deleted after the draft was written", () => {
    const state = start();
    const refs = criteriaContext(state, true).refs;
    state.items = state.items.filter((it) => it.id !== "i-most");
    expect(planCriteria(draft({ edits: [{ item: "r3", description: "x", award: null }] }), refs, state, true).problems).toEqual([
      "A criterion the draft changes (r3) has since been deleted.",
    ]);
  });

  it("will not change points on an activity marked for completion, but still renames", () => {
    const done = { ...start(), completion: true };
    expect(plan({ questions: [{ question: "q1", label: null, points: 5 }] }, done).problems).toEqual([
      "“Week 3 Combo” is marked Complete / Not complete, so its criteria and points are not used. Switch it to Out of points at the top of the rubric first.",
    ]);
    expect(plan({ questions: [{ question: "q1", label: "Effort", points: null }] }, done).problems).toEqual([]);
  });

  it("is empty when the rubric already says what the draft says", () => {
    expect(isEmptyPlan(plan({ edits: [{ item: "r2", description: "Work is complete", award: 3 }], total: 20 }))).toBe(true);
  });
});

describe("applyCriteria and undoCriteria", () => {
  const everything = draft({
    newQuestions: [{ label: "Mark-up", points: 2 }],
    questions: [{ question: "q1", label: "At Home Effort", points: 5 }],
    adds: [
      { question: { kind: "new", label: "Mark-up" }, description: "All corrections", award: 2 },
      { question: { kind: "existing", ref: "q1" }, description: "No attempt", award: 0 },
    ],
    edits: [{ item: "r3", description: "Most steps shown", award: 4 }],
    total: 25,
  });

  async function applied() {
    const r = rubric();
    const before = structuredClone(r.s);
    const p = planCriteria(everything, criteriaContext(r.s, true).refs, r.s, true);
    const out = await applyCriteria(p, r.ops);
    return { ...r, before, out };
  }

  it("writes every change through the rubric's own edits, and says what it did", async () => {
    const { s, out } = await applied();
    expect(out.error).toBeNull();
    expect(s.questions.map((q) => [q.label, q.points ?? null])).toEqual([
      ["2", null],
      ["At Home Effort", 5],
      ["Mark-up", 2],
    ]);
    // Read back as she would: every award is what the draft said.
    expect(awardOf(s, "All corrections")).toBe(2);
    expect(awardOf(s, "No attempt")).toBe(0);
    expect(awardOf(s, "Most steps shown")).toBe(4);
    expect(s.items.find((it) => it.description === "No attempt")?.question_label).toBe("At Home Effort");
    expect(s.activity.points_total).toBe(25);
    // Left alone, and so moved by the re-pointing: what it takes off stays 0.
    expect(awardOf(s, "Work is complete")).toBe(5);
    expect(criteriaOutcomeText(out.record, out.error)).toBe(
      "Applied — changed 1 criterion, added 2 criteria, added 1 question, renamed 1 question, set what 1 question is out of, " +
        "made the activity out of 25. Nothing was deleted.",
    );
  });

  it("puts the rubric back as it was", async () => {
    const { s, ops, before, out } = await applied();
    const said = await undoCriteria(out.record, structuredClone(s), ops, noMarks, true);
    expect(said).toBe(
      "Undone — put back 1 criterion, removed 2 criteria it added, put back 1 question, removed 1 question it added, " +
        "made the activity out of 20 again.",
    );
    expect(s.activity).toEqual(before.activity);
    expect([...s.questions].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [...before.questions].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect([...s.items].sort((a, b) => a.id.localeCompare(b.id))).toEqual([...before.items].sort((a, b) => a.id.localeCompare(b.id)));
    // Pressed again: nothing left, and nothing said about what is already back.
    expect(await undoCriteria(out.record, structuredClone(s), ops, noMarks, true)).toBe("Nothing was left to undo.");
  });

  it("keeps what she changed since, a criterion somebody was marked with, and the question it sits on", async () => {
    const { s, ops, out } = await applied();
    await ops.updateCriterion("i-most", { description: "Her own words" });
    const marked: MarkCounts = { criterion: async (id) => (s.items.find((it) => it.id === id)?.description === "All corrections" ? 3 : 0), question: async () => 0 };
    const said = await undoCriteria(out.record, structuredClone(s), ops, marked, true);
    expect(said.split("\n")).toEqual([
      "Undone — put back 1 criterion, removed 1 criterion it added, put back 1 question, made the activity out of 20 again.",
      "“Her own words” has been changed since, so what changed after stays.",
      "Kept “All corrections”: 3 submissions are marked with it.",
      "Kept “Mark-up”: it has criteria on it.",
    ]);
    // Her wording stays; the points the draft set go back.
    expect(s.items.find((it) => it.id === "i-most")).toMatchObject({ description: "Her own words", deduction: 2 });
    expect(s.questions.some((q) => q.label === "Mark-up")).toBe(true);
  });

  it("does not take a TF's Undo past what she may change", async () => {
    const { s, ops, out } = await applied();
    const said = await undoCriteria(out.record, structuredClone(s), ops, noMarks, false);
    expect(said).toContain("The activity stays out of 25: only the course's instructor can change that.");
    expect(s.activity.points_total).toBe(25);
  });

  it("records what landed before a write failed, so Undo takes back exactly that", async () => {
    const r = rubric();
    const before = structuredClone(r.s);
    const failing: CriteriaOps = {
      ...r.ops,
      addCriterion: async () => {
        throw new Error("That criterion was not saved.");
      },
    };
    const out = await applyCriteria(planCriteria(everything, criteriaContext(r.s, true).refs, r.s, true), failing);
    expect(out.error).toBe("That criterion was not saved.");
    expect(out.record.adds).toEqual([]);
    expect(out.record.itemEdits).toEqual([]);
    expect(out.record.total).toBeNull();
    expect(criteriaOutcomeText(out.record, out.error)).toBe(
      "Applied part of it — added 1 question, renamed 1 question, set what 1 question is out of. Then: That criterion " +
        "was not saved. The rest was not written; Undo takes back what was.",
    );
    await undoCriteria(out.record, structuredClone(r.s), r.ops, noMarks, true);
    expect(r.s.questions).toEqual(before.questions);
    expect(r.s.activity).toEqual(before.activity);
  });
});
