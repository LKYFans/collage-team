// A drafted change to the rubric on screen: shown to the model, checked
// against the rubric as it is now, applied through the rubric screen's own
// edits, and put back.
//
// The model sees awards — what she writes — and refs; the rubric keeps
// deductions and row ids. Both conversions happen here and only here: refs
// back to rows (as snapshot.ts does for the class), and awards to deductions
// against what each question will be out of once the draft is in (model.ts
// owns the arithmetic).
//
// The promises seating.ts and sectioning.ts keep, kept here too:
//
// NOTHING IS DELETED. A draft has no way to remove a criterion or a question.
// Undo removes only what its own Apply added, and only while nobody has been
// marked with it.
//
// ANYTHING THE DRAFT DOES NOT MENTION STAYS AS IT IS — and where it still
// moves, because the number it is read against moved, the preview says so.
//
// A DRAFT IS APPLIED WHOLE OR NOT AT ALL. Any problem keeps Apply shut. Writes
// are one at a time, though, so a failure part-way leaves the first half in;
// Apply records each write as it lands, so Undo can take back exactly that.

import type { CriteriaContext, CriteriaProposal } from "@/assistant/types";
import type { Activity, RubricItem } from "@/checkins/types";
import {
  awardFits,
  awardForDeduction,
  deductionForAward,
  headingFor,
  pointsTotal,
  worthOf,
  type PointedQuestion,
} from "../model";

/** The rubric screen as it stands — what the assistant reads, and what a draft is planned against. */
export interface CriteriaState {
  activity: Pick<Activity, "title" | "type" | "points_total" | "question_count" | "points_per_question">;
  /** Marked Complete / Not complete: criteria and points are not used. */
  completion: boolean;
  questions: PointedQuestion[];
  items: RubricItem[];
}

/**
 * The rubric screen's own edits — the same calls its boxes and buttons make,
 * so a draft writes exactly what typing it would, and the screen shows it.
 * Each rejects when the write is refused, with the screen put back.
 */
export interface CriteriaOps {
  /** A question at the end, named, with no points of its own. */
  addQuestion: (label: string) => Promise<PointedQuestion>;
  /** Renamed, taking its criteria with it. */
  renameQuestion: (id: string, label: string) => Promise<void>;
  setQuestionPoints: (id: string, points: number | null) => Promise<void>;
  /** A criterion under the question with that name, or under every question for null. */
  addCriterion: (questionLabel: string | null, fields: { description: string; deduction: number }) => Promise<RubricItem>;
  updateCriterion: (id: string, patch: { description?: string; deduction?: number }) => Promise<void>;
  /** What the activity is out of. Owner only. */
  setTotal: (total: number) => Promise<void>;
  /** For Undo, and only of what Apply added. */
  deleteCriterion: (id: string) => Promise<void>;
  deleteQuestion: (id: string) => Promise<void>;
}

/** ref → row id, kept in the browser. */
export interface CriteriaRefs {
  questions: Map<string, string>;
  items: Map<string, string>;
}

/** Shortened rather than refused on the server, as snapshot.ts does with names. */
const MAX_LABEL = 200;
const MAX_TEXT = 2_000;
const clamp = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Kill float dust, as model.ts does, so a value survives being compared. */
const exact = (n: number) => Math.round(n * 1e6) / 1e6;

const inOrder = (questions: PointedQuestion[]) =>
  [...questions].sort((a, b) => a.position - b.position || a.label.localeCompare(b.label));
const byRow = (a: RubricItem, b: RubricItem) => a.row_index - b.row_index;

/**
 * The rubric as the model is shown it, and the key back from its refs.
 *
 * Refs are handed out in the order the screen draws: questions top to bottom,
 * then criteria — the ladder for every question first, then each question's.
 * A criterion filed under a question that is no longer on the rubric (the
 * screen's "not on the rubric" block) is left out: it has no question to be
 * read against, and the screen is where she sorts it out.
 */
export function criteriaContext(state: CriteriaState, canAuthor: boolean): { context: CriteriaContext; refs: CriteriaRefs } {
  const questions = inOrder(state.questions);
  const refs: CriteriaRefs = { questions: new Map(), items: new Map() };
  questions.forEach((q, i) => refs.questions.set(`q${i + 1}`, q.id));
  const ladder: { item: RubricItem; question: PointedQuestion | null; ref: string | null }[] = [
    ...state.items
      .filter((it) => it.question_label === null)
      .sort(byRow)
      .map((item) => ({ item, question: null, ref: null })),
    ...questions.flatMap((question, i) =>
      state.items
        .filter((it) => it.question_label === question.label)
        .sort(byRow)
        .map((item) => ({ item, question, ref: `q${i + 1}` })),
    ),
  ];
  const items = ladder.map(({ item, question, ref }, i) => {
    refs.items.set(`r${i + 1}`, item.id);
    return {
      ref: `r${i + 1}`,
      question: ref,
      description: clamp(item.description, MAX_TEXT),
      award: awardForDeduction(worthOf(state.activity, question), item.deduction),
    };
  });
  return {
    context: {
      kind: "criteria",
      activity: {
        title: clamp(state.activity.title, MAX_LABEL),
        type: state.activity.type,
        total: pointsTotal(state.activity),
        completion: state.completion,
      },
      questions: questions.map((q, i) => ({ ref: `q${i + 1}`, label: clamp(q.label, MAX_LABEL), points: q.points ?? null })),
      items,
      canAuthor,
    },
    refs,
  };
}

// ------------------------------------------------------------------ the plan

/** Where a new criterion goes, by the name its question will have when it is written. */
export type AddUnder = { kind: "existing"; label: string } | { kind: "new"; label: string } | { kind: "none" };

export interface PlannedAdd {
  under: AddUnder;
  /** "Question 2", "Applies to every question". */
  heading: string;
  description: string;
  award: number;
  deduction: number;
}

export interface PlannedQuestionEdit {
  id: string;
  /** Its heading today. */
  heading: string;
  label: { from: string; to: string } | null;
  points: { from: number | null; to: number } | null;
}

export interface PlannedItemEdit {
  id: string;
  /** Its wording today, and the heading of its question. */
  name: string;
  heading: string;
  description: { from: string; to: string } | null;
  /** As she reads it: what it awards today, and what it will. */
  award: { from: number; to: number } | null;
  /** As it is stored. Null when the stored value does not move. */
  deduction: { from: number; to: number } | null;
}

export interface CriteriaPlan {
  newQuestions: { label: string; points: number | null }[];
  questionEdits: PlannedQuestionEdit[];
  adds: PlannedAdd[];
  itemEdits: PlannedItemEdit[];
  total: { from: number; to: number } | null;
  /** Criteria the draft leaves alone that will award something else, because what they are read against moves. */
  shifts: string[];
  notApplied: string[];
  /** Anything that keeps Apply shut. */
  problems: string[];
}

const SHARED = "Applies to every question";
const quote = (s: string) => `“${s.length > 70 ? `${s.slice(0, 69)}…` : s}”`;
const unit = (n: number) => (n === 1 ? "pt" : "pts");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function planCriteria(proposal: CriteriaProposal, refs: CriteriaRefs, state: CriteriaState, canAuthor: boolean): CriteriaPlan {
  const problems: string[] = [];
  const questions = inOrder(state.questions);
  const qById = new Map(questions.map((q) => [q.id, q]));
  const itemById = new Map(state.items.map((it) => [it.id, it]));
  const total = pointsTotal(state.activity);

  const findQuestion = (ref: string, doing: string): PointedQuestion | null => {
    const id = refs.questions.get(ref);
    if (!id) problems.push(`The draft ${doing} a question (${ref}) that is not on this rubric.`);
    else if (!qById.has(id)) problems.push(`A question the draft ${doing} (${ref}) has since been deleted.`);
    return id ? (qById.get(id) ?? null) : null;
  };

  // What the activity, and each question, will be out of once the draft is in.
  let nextTotal = total;
  let totalChange: CriteriaPlan["total"] = null;
  if (proposal.total !== null && proposal.total !== total) {
    if (!canAuthor) problems.push("Only the course's instructor can change what the activity is out of.");
    nextTotal = proposal.total;
    totalChange = { from: total, to: proposal.total };
  }

  // Names are unique on a rubric (0014), and criteria are filed under them,
  // so no name may be in use twice at ANY point: new questions are made
  // first, then renames run one at a time.
  const taken = new Map(questions.map((q) => [q.label, q.id]));
  const newQuestions: CriteriaPlan["newQuestions"] = [];
  proposal.newQuestions.forEach((nq, i) => {
    if (taken.has(nq.label)) {
      problems.push(`There is already a question called ${quote(nq.label)}.`);
      return;
    }
    taken.set(nq.label, `new:${i}`);
    newQuestions.push(nq);
  });

  const edited = new Map<string, PlannedQuestionEdit>();
  for (const e of proposal.questions) {
    const q = findQuestion(e.question, "changes");
    if (!q) continue;
    if (edited.has(q.id)) {
      problems.push(`The draft changes ${quote(headingFor(q.label))} twice.`);
      continue;
    }
    let label: PlannedQuestionEdit["label"] = null;
    if (e.label !== null && e.label !== q.label) {
      const owner = taken.get(e.label);
      if (owner !== undefined && owner !== q.id) problems.push(`Another question is already called ${quote(e.label)}.`);
      else {
        taken.set(e.label, q.id);
        label = { from: q.label, to: e.label };
      }
    }
    const from = q.points ?? null;
    const points = e.points !== null && e.points !== from ? { from, to: e.points } : null;
    edited.set(q.id, { id: q.id, heading: headingFor(q.label), label, points });
  }
  const questionEdits = [...edited.values()].filter((e) => e.label || e.points);

  /** What a question is out of now, and once the draft is in. Null is the ladder for every question. */
  const worthNow = (q: PointedQuestion | null) => worthOf(state.activity, q);
  const worthAfter = (q: PointedQuestion | null) =>
    exact(q === null ? nextTotal : (edited.get(q.id)?.points?.to ?? q.points ?? nextTotal));
  const fits = (worth: number, award: number, what: string, heading: string) => {
    if (awardFits(worth, award)) return true;
    problems.push(`${what} can't award ${award}: ${heading} is out of ${worth}.`);
    return false;
  };

  const newWorth = new Map(newQuestions.map((nq) => [nq.label, nq.points ?? nextTotal]));
  const adds: PlannedAdd[] = [];
  for (const a of proposal.adds) {
    let under: AddUnder;
    let worth: number;
    let heading: string;
    if (a.question.kind === "existing") {
      const q = findQuestion(a.question.ref, "adds a criterion under");
      if (!q) continue;
      under = { kind: "existing", label: edited.get(q.id)?.label?.to ?? q.label };
      worth = worthAfter(q);
      heading = headingFor(under.label);
    } else if (a.question.kind === "new") {
      const w = newWorth.get(a.question.label);
      if (w === undefined) {
        problems.push(`A new criterion goes under ${quote(a.question.label)}, a question this draft does not add.`);
        continue;
      }
      under = { kind: "new", label: a.question.label };
      worth = exact(w);
      heading = headingFor(a.question.label);
    } else {
      under = { kind: "none" };
      worth = exact(nextTotal);
      heading = SHARED;
    }
    if (!fits(worth, a.award, `A new criterion, ${quote(a.description)},`, heading === SHARED ? "the activity" : quote(heading))) continue;
    adds.push({ under, heading, description: a.description, award: a.award, deduction: deductionForAward(worth, a.award) });
  }

  const itemEdits: PlannedItemEdit[] = [];
  const seen = new Set<string>();
  /** Criteria the draft gives an award, whether or not what they take off moves. */
  const awarded = new Set<string>();
  for (const e of proposal.edits) {
    const id = refs.items.get(e.item);
    if (!id) {
      problems.push(`The draft changes a criterion (${e.item}) that is not on this rubric.`);
      continue;
    }
    const item = itemById.get(id);
    if (!item) {
      problems.push(`A criterion the draft changes (${e.item}) has since been deleted.`);
      continue;
    }
    if (seen.has(id)) {
      problems.push(`The draft changes ${quote(item.description)} twice.`);
      continue;
    }
    seen.add(id);
    const q = item.question_label === null ? null : (questions.find((x) => x.label === item.question_label) ?? null);
    const heading = q ? headingFor(q.label) : SHARED;
    const description = e.description !== null && e.description !== item.description ? { from: item.description, to: e.description } : null;
    let award: PlannedItemEdit["award"] = null;
    let deduction: PlannedItemEdit["deduction"] = null;
    if (e.award !== null) {
      const worth = worthAfter(q);
      if (!fits(worth, e.award, quote(item.description), q ? quote(heading) : "the activity")) continue;
      awarded.add(id);
      const now = awardForDeduction(worthNow(q), item.deduction);
      const next = deductionForAward(worth, e.award);
      if (next !== item.deduction) deduction = { from: item.deduction, to: next };
      // Shown even when nothing stored moves: +1 that the re-pointing alone
      // turns into the +3 she asked for is still a change on her screen.
      if (deduction || e.award !== now) award = { from: now, to: e.award };
    }
    if (description || award) {
      itemEdits.push({ id, name: item.description, heading, description, award, deduction });
    }
  }

  // Re-pointing a question keeps what each criterion under it takes off, so
  // its awards all move by the difference. That is how the screen works when
  // she types the number herself; here it is said before, not discovered after.
  const shifts: string[] = [];
  const shift = (q: PointedQuestion | null, heading: string) => {
    const before = worthNow(q);
    const after = worthAfter(q);
    if (before === after) return;
    const rest = state.items.filter((it) => it.question_label === (q?.label ?? null) && !awarded.has(it.id));
    if (!rest.length) return;
    const d = exact(after - before);
    const by = `${Math.abs(d)} ${unit(Math.abs(d))} ${d > 0 ? "more" : "less"}`;
    const below = rest.find((it) => awardForDeduction(after, it.deduction) < 0);
    shifts.push(
      `${heading} goes from out of ${before} to ${after}. ` +
        (rest.length === 1
          ? `Its one criterion not changed here keeps what it takes off, so it awards ${by}`
          : `Its ${rest.length} criteria not changed here keep what they take off, so each awards ${by}`) +
        (below ? ` — ${quote(below.description)} would award ${awardForDeduction(after, below.deduction)}.` : "."),
    );
  };
  if (totalChange) shift(null, `The ladder that applies to every question (read against the total)`);
  for (const q of questions) shift(q, quote(headingFor(q.label)));

  const scoring = adds.length || itemEdits.some((e) => e.deduction) || questionEdits.some((e) => e.points) || totalChange;
  if (state.completion && (scoring || itemEdits.length || newQuestions.some((nq) => nq.points !== null))) {
    problems.push(
      `${quote(state.activity.title)} is marked Complete / Not complete, so its criteria and points are not used. ` +
        "Switch it to Out of points at the top of the rubric first.",
    );
  }

  return {
    newQuestions,
    questionEdits,
    adds,
    itemEdits,
    total: totalChange,
    shifts,
    notApplied: proposal.notApplied,
    // Once each: three criteria under one missing question are one problem.
    problems: [...new Set(problems)],
  };
}

export function isEmptyPlan(plan: CriteriaPlan): boolean {
  return !plan.newQuestions.length && !plan.questionEdits.length && !plan.adds.length && !plan.itemEdits.length && !plan.total;
}

// ----------------------------------------------------------- apply and undo

/** What an Apply wrote, kept so Undo can put it back. */
export interface CriteriaRecord {
  newQuestions: { id: string; label: string; points: number | null }[];
  questionEdits: { id: string; label: { from: string; to: string } | null; points: { from: number | null; to: number } | null }[];
  adds: { id: string; questionLabel: string | null; description: string; deduction: number }[];
  itemEdits: { id: string; description: { from: string; to: string } | null; deduction: { from: number; to: number } | null }[];
  total: { from: number; to: number } | null;
}

export const emptyRecord = (): CriteriaRecord => ({ newQuestions: [], questionEdits: [], adds: [], itemEdits: [], total: null });

export function recordIsEmpty(r: CriteriaRecord): boolean {
  return !r.newQuestions.length && !r.questionEdits.length && !r.adds.length && !r.itemEdits.length && !r.total;
}

/**
 * New questions, then question edits, then new criteria, then criterion
 * edits, then the total — so every criterion is written under a question that
 * has its final name, and against what it will be out of.
 *
 * Each write is recorded once it lands. A failure stops the run and comes back
 * with the record of what did land; nothing after it is tried.
 */
export async function applyCriteria(plan: CriteriaPlan, ops: CriteriaOps): Promise<{ record: CriteriaRecord; error: string | null }> {
  if (plan.problems.length) throw new Error(`This draft cannot be applied: ${plan.problems[0]}`);
  const record = emptyRecord();
  try {
    for (const nq of plan.newQuestions) {
      const row = await ops.addQuestion(nq.label);
      const made: CriteriaRecord["newQuestions"][number] = { id: row.id, label: nq.label, points: null };
      record.newQuestions.push(made);
      if (nq.points !== null) {
        await ops.setQuestionPoints(row.id, nq.points);
        made.points = nq.points;
      }
    }
    for (const e of plan.questionEdits) {
      const done: CriteriaRecord["questionEdits"][number] = { id: e.id, label: null, points: null };
      if (e.label) {
        await ops.renameQuestion(e.id, e.label.to);
        done.label = e.label;
        record.questionEdits.push(done);
      }
      if (e.points) {
        await ops.setQuestionPoints(e.id, e.points.to);
        done.points = e.points;
        if (!e.label) record.questionEdits.push(done);
      }
    }
    for (const a of plan.adds) {
      const questionLabel = a.under.kind === "none" ? null : a.under.label;
      const row = await ops.addCriterion(questionLabel, { description: a.description, deduction: a.deduction });
      record.adds.push({ id: row.id, questionLabel, description: a.description, deduction: a.deduction });
    }
    for (const e of plan.itemEdits) {
      // An award the re-pointing above already gives stores nothing new.
      if (!e.description && !e.deduction) continue;
      await ops.updateCriterion(e.id, {
        ...(e.description ? { description: e.description.to } : {}),
        ...(e.deduction ? { deduction: e.deduction.to } : {}),
      });
      record.itemEdits.push({ id: e.id, description: e.description, deduction: e.deduction });
    }
    if (plan.total) {
      await ops.setTotal(plan.total.to);
      record.total = plan.total;
    }
    return { record, error: null };
  } catch (e) {
    return { record, error: String((e as Error)?.message ?? e) };
  }
}

function doneParts(r: CriteriaRecord): string[] {
  const renamed = r.questionEdits.filter((e) => e.label).length;
  const pointed = r.questionEdits.filter((e) => e.points).length;
  return [
    r.itemEdits.length ? `changed ${plural(r.itemEdits.length, "criterion", "criteria")}` : "",
    r.adds.length ? `added ${plural(r.adds.length, "criterion", "criteria")}` : "",
    r.newQuestions.length ? `added ${plural(r.newQuestions.length, "question", "questions")}` : "",
    renamed ? `renamed ${plural(renamed, "question", "questions")}` : "",
    pointed ? `set what ${plural(pointed, "question is", "questions are")} out of` : "",
    r.total ? `made the activity out of ${r.total.to}` : "",
  ].filter(Boolean);
}

export function criteriaOutcomeText(record: CriteriaRecord, error: string | null): string {
  const parts = doneParts(record);
  if (error) {
    return (
      `Applied part of it — ${parts.join(", ")}. Then: ${error} The rest was not written; ` +
      "Undo takes back what was."
    );
  }
  return parts.length ? `Applied — ${parts.join(", ")}. Nothing was deleted.` : "Applied.";
}

/** How many submissions are marked with a criterion, or on a question. Read only. */
export interface MarkCounts {
  criterion: (id: string) => Promise<number>;
  question: (id: string) => Promise<number>;
}

/**
 * Put back what Apply wrote, checked against the rubric as it is NOW, as
 * sectioning.ts checks sections:
 *
 * - a value goes back only while it still holds what the draft wrote — she
 *   may have retyped it since, and her typing wins;
 * - a criterion the draft added is removed only while it is as the draft
 *   wrote it and nobody has been marked with it — removing a marked one would
 *   re-score those students, which is the rubric's own counted delete to make;
 * - a question the draft added goes only once it is as the draft made it,
 *   holds no criterion, and carries no mark.
 *
 * Something already back (an Undo that failed part-way and was pressed again)
 * is passed over without a word.
 */
export async function undoCriteria(
  record: CriteriaRecord,
  state: CriteriaState,
  ops: CriteriaOps,
  marks: MarkCounts,
  canAuthor: boolean,
): Promise<string> {
  const notes: string[] = [];
  const item = new Map(state.items.map((it) => [it.id, it]));
  const question = new Map(state.questions.map((q) => [q.id, q]));
  let total = false;
  let putBack = 0;
  let questionsBack = 0;

  if (record.total) {
    const now = pointsTotal(state.activity);
    if (now === record.total.to) {
      if (canAuthor) {
        await ops.setTotal(record.total.from);
        total = true;
      } else {
        notes.push(`The activity stays out of ${now}: only the course's instructor can change that.`);
      }
    } else if (now !== record.total.from) {
      notes.push(`The activity's total has been changed since, so it stays at ${now}.`);
    }
  }

  for (const e of record.itemEdits) {
    const it = item.get(e.id);
    if (!it) {
      notes.push("A criterion it changed has since been deleted.");
      continue;
    }
    const patch: { description?: string; deduction?: number } = {};
    let since = false;
    if (e.description) {
      if (it.description === e.description.to) patch.description = e.description.from;
      else if (it.description !== e.description.from) since = true;
    }
    if (e.deduction) {
      if (exact(it.deduction) === e.deduction.to) patch.deduction = e.deduction.from;
      else if (exact(it.deduction) !== e.deduction.from) since = true;
    }
    if (since) notes.push(`${quote(it.description)} has been changed since, so what changed after stays.`);
    if (patch.description !== undefined || patch.deduction !== undefined) {
      await ops.updateCriterion(e.id, patch);
      putBack += 1;
    }
  }

  const removed = new Set<string>();
  for (const a of record.adds) {
    const it = item.get(a.id);
    if (!it) continue;
    if (it.description !== a.description || exact(it.deduction) !== a.deduction || it.question_label !== a.questionLabel) {
      notes.push(`Kept ${quote(it.description)}: it has been changed since.`);
      continue;
    }
    const n = await marks.criterion(a.id);
    if (n > 0) {
      notes.push(`Kept ${quote(it.description)}: ${plural(n, "submission is", "submissions are")} marked with it.`);
      continue;
    }
    await ops.deleteCriterion(a.id);
    removed.add(a.id);
  }

  for (const e of record.questionEdits) {
    const q = question.get(e.id);
    if (!q) {
      notes.push("A question it changed has since been deleted.");
      continue;
    }
    let back = false;
    if (e.label) {
      if (q.label === e.label.to) {
        const clash = state.questions.some((x) => x.id !== q.id && x.label === e.label?.from);
        if (clash) notes.push(`${quote(headingFor(q.label))} keeps its name: another question is called ${quote(e.label.from)} now.`);
        else {
          await ops.renameQuestion(q.id, e.label.from);
          back = true;
        }
      } else if (q.label !== e.label.from) {
        notes.push(`${quote(headingFor(q.label))} has been renamed since, so it keeps that name.`);
      }
    }
    if (e.points) {
      const now = q.points ?? null;
      if (now === e.points.to) {
        await ops.setQuestionPoints(q.id, e.points.from);
        back = true;
      } else if (now !== e.points.from) {
        notes.push(`What ${quote(headingFor(q.label))} is out of has been changed since, so it stays at ${now ?? "blank"}.`);
      }
    }
    if (back) questionsBack += 1;
  }

  let questionsRemoved = 0;
  for (const made of record.newQuestions) {
    const q = question.get(made.id);
    if (!q) continue;
    const name = quote(headingFor(q.label));
    if (q.label !== made.label || (q.points ?? null) !== made.points) {
      notes.push(`Kept ${name}: it has been changed since.`);
      continue;
    }
    if (state.items.some((it) => it.question_label === q.label && !removed.has(it.id))) {
      notes.push(`Kept ${name}: it has criteria on it.`);
      continue;
    }
    const n = await marks.question(q.id);
    if (n > 0) {
      notes.push(`Kept ${name}: ${plural(n, "mark has", "marks have")} been recorded on it.`);
      continue;
    }
    await ops.deleteQuestion(q.id);
    questionsRemoved += 1;
  }

  const parts = [
    putBack ? `put back ${plural(putBack, "criterion", "criteria")}` : "",
    removed.size ? `removed ${plural(removed.size, "criterion", "criteria")} it added` : "",
    questionsBack ? `put back ${plural(questionsBack, "question", "questions")}` : "",
    questionsRemoved ? `removed ${plural(questionsRemoved, "question", "questions")} it added` : "",
    total && record.total ? `made the activity out of ${record.total.from} again` : "",
  ].filter(Boolean);
  return [parts.length ? `Undone — ${parts.join(", ")}.` : "Nothing was left to undo.", ...notes].join("\n");
}
