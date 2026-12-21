// edit_criteria: changes to the activity rubric she has open — criteria
// reworded or re-pointed, new criteria, questions renamed or given points, new
// questions, and what the activity is out of.
//
// A draft like every tool here, but a different kind of one from
// fill_team_eval. The rubric screen writes each edit the moment it is made, so
// there is no form to fill and a Save to wait for: the browser shows this as
// a card of before → after, and only her Apply writes, through the rubric
// screen's own edits.
//
// Nothing here removes anything. Deleting a criterion or a question takes the
// marks recorded against it and re-scores those students, and the rubric
// screen counts them and asks first. A chat box would be a second, weaker way
// in; a removal she asks for goes in not_applied.
//
// Awards, never deductions. She writes "+2 for complete work"; the database
// keeps what that takes off the question's worth, and the conversion lives in
// one place in the browser (src/faculty/model.ts). A model handed both would
// sooner or later return the wrong one.

import { refuse } from "./refusal";
import type { ToolSpec } from "./tools";
import type { CriteriaAddTarget, CriteriaProposal } from "./types";

const MAX_SUMMARY = 600;
/** A question's name. The rubric screen has no limit of its own; 0014 keeps it as text. */
export const LABEL_MAX = 200;
/** Her longest rung runs to about 180 characters. */
export const CRITERION_MAX = 2_000;
const MAX_EDITS = 200;
const MAX_ADDS = 100;
const MAX_QUESTIONS = 100;
const MAX_NEW_QUESTIONS = 50;
const MAX_NOTES = 20;
const MAX_NOTE = 300;
/** Far past any activity; a typo of 2000 for 20 is still caught by the card's check. */
const MAX_POINTS = 10_000;

export const EDIT_CRITERIA: ToolSpec = {
  name: "edit_criteria",
  description:
    "Draft changes to the activity rubric the instructor has open — its questions and the criteria that award points on them: reword a criterion or change the points it " +
    "awards, add criteria under a question, rename a question or set what it is out of, add questions, " +
    "and change what the activity is out of. Refer to questions and criteria by their refs (q1, r3). " +
    "Write every criterion as the points it AWARDS. Send ONLY what changes. Nothing can be deleted " +
    "here. The instructor sees each change before and after, and nothing is written until she presses Apply.",
  schema: {
    type: "object",
    properties: {
      summary: {
        type: "string",
        description:
          "One or two plain sentences saying what this changes, e.g. \"Makes question 2 out of 5 and adds " +
          "a +0 criterion for a blank answer.\"",
      },
      edits: {
        type: "array",
        description: "Criteria on the rubric to change. Give a new description, a new award, or both.",
        items: {
          type: "object",
          properties: {
            criterion: { type: "string", description: "The criterion's ref, e.g. \"r3\"." },
            description: { type: "string", description: "Its new wording: what earns these points." },
            award: {
              type: "number",
              description: "The points it now awards on its question, from 0 up to what the question is out of.",
            },
          },
          required: ["criterion"],
        },
      },
      adds: {
        type: "array",
        description:
          "New criteria. Give exactly one of question (an existing question's ref), new_question (the name " +
          "of a question this draft adds in new_questions), or every_question: true (the ladder that applies " +
          "to every question).",
        items: {
          type: "object",
          properties: {
            question: { type: "string", description: "The ref of the question it goes under, e.g. \"q2\"." },
            new_question: { type: "string", description: "The name of a question in new_questions, exactly as given there." },
            every_question: { type: "boolean", description: "True for the ladder that applies to every question." },
            description: { type: "string", description: "What earns these points." },
            award: { type: "number", description: "The points it awards, from 0 up to what its question is out of." },
          },
          required: ["description", "award"],
        },
      },
      questions: {
        type: "array",
        description: "Questions on the rubric to rename or give points. Give a new name, new points, or both.",
        items: {
          type: "object",
          properties: {
            question: { type: "string", description: "The question's ref, e.g. \"q2\"." },
            name: { type: "string", description: "Its new name." },
            points: { type: "number", description: "What it is now out of." },
          },
          required: ["question"],
        },
      },
      new_questions: {
        type: "array",
        description: "Questions to add, at the end, in this order.",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "Its name, e.g. \"7\" or \"Challenge Problem 2: Mark-up\"." },
            points: { type: "number", description: "What it is out of, if she says." },
          },
          required: ["name"],
        },
      },
      total: {
        type: "integer",
        description: "What the whole activity is out of. Only when she asks to change it.",
      },
      not_applied: {
        type: "array",
        description:
          "Anything she asked for that this tool cannot do — removing a criterion or a question, moving a " +
          "criterion to another question — one short phrase each. Never drop something silently.",
        items: { type: "string" },
      },
    },
    required: ["summary"],
  },
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** One line, as the rubric screen keeps it: its boxes save on blur with the spaces collapsed. */
function line(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t : null;
}

function capped(v: unknown, what: string, max: number): string | null {
  const t = line(v);
  if (t !== null && t.length > max) refuse(`${what} is longer than ${max.toLocaleString("en-US")} characters`);
  return t;
}

function list(v: unknown, what: string, max: number): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) refuse(`${what} is not a list`);
  if (v.length > max) refuse(`${what} has more than ${max} entries`);
  return v;
}

/** Kill float dust, as the rubric screen does (model.ts), so 0.1 + 0.2 reads as 0.3. */
const exact = (n: number): number => Math.round(n * 1e6) / 1e6;

/**
 * Absent or null is "leave it". Awards may be read as low as they like here:
 * whether one fits its question is the browser's call, against the rubric as
 * it is when she presses Apply, and it says so in her words.
 */
function optPoints(v: unknown, what: string, min: number): number | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > MAX_POINTS) refuse(`${what} is not a number of points`);
  return exact(v);
}

function target(a: Obj, i: number): CriteriaAddTarget {
  const ref = line(a.question);
  const label = capped(a.new_question, `new criterion ${i + 1}'s question`, LABEL_MAX);
  const every = a.every_question === true;
  const given = [ref !== null, label !== null, every].filter(Boolean).length;
  if (!given) refuse(`new criterion ${i + 1} names no question`);
  if (given > 1) refuse(`new criterion ${i + 1} names more than one question`);
  if (ref) return { kind: "existing", ref };
  if (label) return { kind: "new", label };
  return { kind: "none" };
}

/**
 * The model's draft as something the browser can check and apply — or a
 * refusal, worded for the instructor, thrown as a Refusal.
 */
export function parseEditCriteria(input: Obj): CriteriaProposal {
  const summary = line(input.summary);
  if (!summary) refuse("the draft has no summary");

  const edits = list(input.edits, "edits", MAX_EDITS).map((e, i) => {
    if (!isObj(e)) refuse(`change ${i + 1} is not an object`);
    const item = line(e.criterion);
    if (!item) refuse(`change ${i + 1} names no criterion`);
    const description = capped(e.description, `change ${i + 1}'s wording`, CRITERION_MAX);
    const award = optPoints(e.award, `change ${i + 1}'s award`, -MAX_POINTS);
    if (description === null && award === null) refuse(`change ${i + 1} gives no new wording or points`);
    return { item, description, award };
  });

  const adds = list(input.adds, "adds", MAX_ADDS).map((a, i) => {
    if (!isObj(a)) refuse(`new criterion ${i + 1} is not an object`);
    const description = capped(a.description, `new criterion ${i + 1}`, CRITERION_MAX);
    if (!description) refuse(`new criterion ${i + 1} has no wording`);
    const award = optPoints(a.award, `new criterion ${i + 1}'s award`, -MAX_POINTS);
    if (award === null) refuse(`new criterion ${i + 1} awards no points`);
    return { question: target(a, i), description, award };
  });

  const questions = list(input.questions, "questions", MAX_QUESTIONS).map((q, i) => {
    if (!isObj(q)) refuse(`question change ${i + 1} is not an object`);
    const question = line(q.question);
    if (!question) refuse(`question change ${i + 1} names no question`);
    const label = capped(q.name, `question change ${i + 1}'s name`, LABEL_MAX);
    const points = optPoints(q.points, `question change ${i + 1}'s points`, 0);
    if (label === null && points === null) refuse(`question change ${i + 1} gives no new name or points`);
    return { question, label, points };
  });

  const newQuestions = list(input.new_questions, "new_questions", MAX_NEW_QUESTIONS).map((q, i) => {
    if (!isObj(q)) refuse(`new question ${i + 1} is not an object`);
    const label = capped(q.name, `new question ${i + 1}'s name`, LABEL_MAX);
    if (!label) refuse(`new question ${i + 1} has no name`);
    return { label, points: optPoints(q.points, `new question ${i + 1}'s points`, 0) };
  });

  let total: number | null = null;
  if (input.total !== undefined && input.total !== null) {
    const t = input.total;
    if (typeof t !== "number" || !Number.isInteger(t) || t < 0 || t > MAX_POINTS) {
      refuse("the activity's total must be a whole number of points");
    }
    total = t;
  }

  const notApplied = list(input.not_applied, "not_applied", 200)
    .flatMap((x) => {
      const t = line(x);
      return t ? [t.slice(0, MAX_NOTE)] : [];
    })
    .slice(0, MAX_NOTES);

  const proposal: CriteriaProposal = {
    kind: "criteria",
    summary: summary.slice(0, MAX_SUMMARY),
    edits,
    adds,
    questions,
    newQuestions,
    total,
    notApplied,
  };
  const changes = edits.length + adds.length + questions.length + newQuestions.length + (total === null ? 0 : 1);
  if (!changes && !notApplied.length) refuse("the draft changes nothing");
  return proposal;
}
