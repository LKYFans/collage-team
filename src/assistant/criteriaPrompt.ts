// What the model is told about the activity rubric she has open — its
// questions and the criteria that award points on them — and how to change it.
//
// Not a project's rubric, whose categories are scored 1 to 5. The words here
// say "questions" and "criteria" on purpose, so the model never reads one
// kind of rubric for the other.
//
// The scoring rule is restated from src/faculty/model.ts because the model
// cannot read it, and the one fact it most needs is the one that surprises:
// changing what a question is out of moves every award under it, because the
// database keeps what each criterion takes off, not what it gives.

import { flat } from "./text";
import type { CriteriaContext } from "./types";

const pts = (n: number) => `${n} ${n === 1 ? "point" : "points"}`;
const signed = (n: number) => (n < 0 ? `${n}` : `+${n}`);

export function renderCriteria(criteria: CriteriaContext): string {
  const { activity, questions, items } = criteria;
  const total = activity.total;
  const lines = [
    `She has the rubric of the activity "${flat(activity.title)}" (${flat(activity.type)}) open: its questions, and the criteria that award points on each. edit_criteria changes them.`,
    activity.completion
      ? `It is marked Complete / Not complete, so its criteria and points are not used for grading right now. (Out of ${pts(total)} when marked for points.)`
      : `The activity is out of ${pts(total)}.`,
    criteria.canAuthor
      ? "She owns the course, so she may change what the activity is out of."
      : "She is a TF: she may change questions and criteria, but not what the activity is out of.",
    "",
    `Questions (${questions.length}), in order:`,
  ];
  if (!questions.length) lines.push("- (none yet)");
  for (const q of questions) {
    lines.push(
      `${q.ref} "${flat(q.label)}" — ` +
        (q.points === null ? `no points of its own: its criteria are read against the activity's ${total}` : `out of ${q.points}`),
    );
  }

  const shared = items.filter((i) => i.question === null);
  const rung = (i: CriteriaContext["items"][number]) => `${i.ref} ${signed(i.award)} "${flat(i.description)}"`;
  lines.push("", "Criteria, each as the points it awards on its question:");
  if (shared.length) {
    lines.push(`Applies to every question (read against the activity's ${total}):`);
    for (const i of shared) lines.push(`  ${rung(i)}`);
  }
  for (const q of questions) {
    const own = items.filter((i) => i.question === q.ref);
    lines.push(`Under ${q.ref}:${own.length ? "" : " (none)"}`);
    for (const i of own) lines.push(`  ${rung(i)}`);
  }
  return lines.join("\n");
}

export const CRITERIA_RULES = `Changing an activity's questions and criteria (edit_criteria):
- She has this activity's rubric open — questions, and criteria that award points on them — so "make question 2 out of 5", "add a criterion for a blank answer", "reword these to be clearer", "rename question 1 to At Home Effort" or "add a question" all mean edit_criteria. Nothing is written until she presses Apply on the draft, so draft it straight away.
- Refer to questions and criteria only by their refs (q1, r3). A criterion under a question this draft adds names that question in new_question, exactly as new_questions spells it.
- A criterion is written as the points it AWARDS on its question — "+2 for complete work" is award 2 — from 0 up to what the question is out of. A question with no points of its own is read against the activity total. Never think in deductions.
- Send only what changes. Anything you do not mention stays exactly as it is.
- Changing what a question is out of does not rescale its criteria: each keeps what it takes off, so every award under it moves by the same amount (3 to 5 turns +1 into +3). If she wants the awards to stay where they are, or to scale, send each criterion's new award as well, and say which in the summary.
- Changing a criterion's award, or the activity's total, re-scores every submission already marked with it, released grades included. Do it when she asks; never to tidy up. Rewording a criterion changes no score.
- You cannot delete a criterion or a question, or move a criterion to another question: she does that on the rubric itself, which counts the marks that would be lost and asks first. If she asks, put it in not_applied and tell her where. You also cannot clear a question's points back to blank; she empties its box on the rubric.
- Change the total only when she asks, and only if she owns the course; otherwise say that only the course's instructor can.
- If the activity is marked Complete / Not complete, criteria and points are not used: say so, and that she can switch it to "Out of points" at the top of the rubric. Question names still count.
- New questions go at the end of the rubric, in the order given. To put a sub-question under its question, she presses Sub-question on the rubric.`;
