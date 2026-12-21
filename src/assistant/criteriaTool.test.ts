// What edit_criteria lets through to the browser. The browser checks a draft
// against the rubric as it is; this checks only that the draft is one thing
// and not another — each new criterion under exactly one question, every
// change actually changing something — and refuses in words otherwise.

import { describe, expect, it } from "vitest";
import { parseToolCall } from "./tools";
import type { CriteriaProposal } from "./types";

function read(input: Record<string, unknown>): CriteriaProposal {
  const out = parseToolCall("edit_criteria", { summary: "Changes the rubric.", ...input });
  if (!out.ok) throw new Error(out.error);
  if (out.proposal.kind !== "criteria") throw new Error(`read as ${out.proposal.kind}`);
  return out.proposal;
}

const refusal = (input: Record<string, unknown>) => parseToolCall("edit_criteria", { summary: "x", ...input });

describe("parseToolCall — edit_criteria", () => {
  it("reads every kind of change, with null for what it leaves alone", () => {
    const p = read({
      edits: [{ criterion: "r2", award: 2 }, { criterion: "r3", description: "  Work is\n complete  " }],
      adds: [
        { question: "q1", description: "No attempt", award: 0 },
        { new_question: "Mark-up", description: "All corrections made", award: 2 },
        { every_question: true, description: "Illegible", award: 0 },
      ],
      questions: [{ question: "q1", points: 5 }, { question: "q2", name: "At Home Effort" }],
      new_questions: [{ name: "Mark-up", points: 2 }],
      total: 25,
      not_applied: ["Deleting the shared ladder"],
    });
    expect(p).toEqual({
      kind: "criteria",
      summary: "Changes the rubric.",
      edits: [
        { item: "r2", description: null, award: 2 },
        // One line, as the rubric's own box saves it.
        { item: "r3", description: "Work is complete", award: null },
      ],
      adds: [
        { question: { kind: "existing", ref: "q1" }, description: "No attempt", award: 0 },
        { question: { kind: "new", label: "Mark-up" }, description: "All corrections made", award: 2 },
        { question: { kind: "none" }, description: "Illegible", award: 0 },
      ],
      questions: [
        { question: "q1", label: null, points: 5 },
        { question: "q2", label: "At Home Effort", points: null },
      ],
      newQuestions: [{ label: "Mark-up", points: 2 }],
      total: 25,
      notApplied: ["Deleting the shared ladder"],
    });
  });

  it("puts each new criterion under exactly one question", () => {
    expect(refusal({ adds: [{ description: "x", award: 1 }] })).toEqual({
      ok: false,
      error: "new criterion 1 names no question",
    });
    expect(refusal({ adds: [{ question: "q1", every_question: true, description: "x", award: 1 }] })).toEqual({
      ok: false,
      error: "new criterion 1 names more than one question",
    });
    // A blank field is "not given", as models fill unused ones.
    expect(read({ adds: [{ question: "q1", new_question: " ", description: "x", award: 1 }] }).adds[0].question).toEqual({
      kind: "existing",
      ref: "q1",
    });
  });

  it("refuses a change that changes nothing, and a draft with nothing in it", () => {
    expect(refusal({ edits: [{ criterion: "r1" }] })).toEqual({ ok: false, error: "change 1 gives no new wording or points" });
    expect(refusal({ questions: [{ question: "q1", name: "  " }] })).toEqual({
      ok: false,
      error: "question change 1 gives no new name or points",
    });
    expect(refusal({})).toEqual({ ok: false, error: "the draft changes nothing" });
  });

  it("reads a draft that only says what it could not do", () => {
    expect(read({ not_applied: ["Delete question 3 — do it on the rubric"] }).notApplied).toEqual([
      "Delete question 3 — do it on the rubric",
    ]);
  });

  it("refuses points that are not points, and a total that is not whole", () => {
    expect(refusal({ edits: [{ criterion: "r1", award: "two" }] })).toEqual({
      ok: false,
      error: "change 1's award is not a number of points",
    });
    expect(refusal({ questions: [{ question: "q1", points: -1 }] })).toEqual({
      ok: false,
      error: "question change 1's points is not a number of points",
    });
    expect(refusal({ total: 20.5 })).toEqual({ ok: false, error: "the activity's total must be a whole number of points" });
    expect(refusal({ adds: [{ question: "q1", description: "x" }] })).toEqual({
      ok: false,
      error: "new criterion 1 awards no points",
    });
  });

  it("keeps an award's fraction but not its float dust", () => {
    expect(read({ edits: [{ criterion: "r1", award: 0.1 + 0.2 }] }).edits[0].award).toBe(0.3);
  });

  it("bounds what it reads", () => {
    expect(refusal({ edits: [{ criterion: "r1", description: "x".repeat(2001) }] })).toEqual({
      ok: false,
      error: "change 1's wording is longer than 2,000 characters",
    });
    expect(refusal({ new_questions: Array.from({ length: 51 }, (_, i) => ({ name: `Q${i}` })) })).toEqual({
      ok: false,
      error: "new_questions has more than 50 entries",
    });
  });
});
