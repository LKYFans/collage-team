// What the model is told about the project rubric she has open, and how to
// change it.
//
// How a project is graded is restated from src/projects (types.ts, model.ts,
// and what saving a changed rubric does, rubricConsequences.tsx) because the
// model cannot read it — and has to know what a rubric here can and cannot
// hold before it can tell her what it left out.

import { flat } from "./text";
import type { RubricFormContext } from "./types";

export function renderRubricForm(form: RubricFormContext): string {
  const n = form.categories.length;
  const lines = [
    `She has the rubric of the project "${flat(form.project) || "(untitled)"}" open. The rubric as it stands, unsaved edits included — fill_rubric changes it:`,
    n ? `Categories (${n}), each scored 1 to 5:` : "Categories: none yet — the rubric is empty.",
  ];
  form.categories.forEach((c, i) => {
    const takes = c.measured ? ` — measured: graders also record a number${c.unit.trim() ? ` in ${flat(c.unit)}` : " (no unit set)"}` : "";
    lines.push(`${i + 1}. "${flat(c.name) || "(no name)"}"${takes}`);
    c.levels.forEach((l, s) => lines.push(`   ${s + 1}: ${flat(l) || "(empty)"}`));
  });
  lines.push(
    "",
    `Total: out of ${n * 5} (5 per category). Each grader gives every category a score from 1 to 5 and a reason; ` +
      "a team's score in a category is the average over its graders.",
    form.graded
      ? "GRADED: teams have already been graded against this rubric. Removing a category deletes the scores given " +
          "for it, and adding one sends finished gradings back to in progress until it is scored. Her Save asks her " +
          "first, so make the change she asks for — and say in the summary what it will cost."
      : "No team has been graded yet, so any change is free.",
  );
  return lines.join("\n");
}

export const RUBRIC_RULES = `Changing the project's rubric (fill_rubric):
- She has the rubric open, so "add a category for teamwork", "make Design stricter", "remove Presentation", "shorten these", "time the run in seconds" or "set this up from my doc" all mean fill_rubric. It changes the rubric on her screen at once and she presses Save to keep it, so do it straight away — do not ask her to confirm.
- Send only what changes. Name categories by their number above. category_edits adds a category (one past the last number), renames one, rewrites some or all of its five descriptions, or changes what graders give; everything not listed stays exactly as it is, so never copy the other categories back. remove_categories takes categories out.
- categories replaces the whole rubric and is only for laying it out from a document, or for putting the categories in a new order (then copy every name and description exactly). Never send it together with category_edits or remove_categories.
- Writing a category she asks for is yours to do — write the words yourself rather than asking her for them:
  - Give it a short name in the rubric's own style ("Teamwork") and all five scores. 5 is the best and 1 the worst; each is a clear step down from the one above.
  - Each description is a sentence, about the length of the ones already there, and says what a grader would see or hear from the team — graders read these while standing at the team's table or watching its video.
  - "Stricter" raises what each score asks for; "more lenient" lowers it. Rewording one or two scores sends just those, keeping the meaning of the rest.
  - If exactly one category has no name, a new category she asks for goes there. Otherwise it is one past the last number. If it is unclear which category she means, ask.
- A measured category ("time the run", "record the mass", "also take a number") is measured true with its unit: graders then type in a number beside the 1–5 score. The number does not set the score — if she wants it to, say in each description what range earns that score. "Just a score" is measured false.
- Every category is out of 5. A rubric here cannot hold weights, different point values, a category out of 10, half points, or a pass/fail item — put those in not_applied. Likewise the project's title, how many graders each team gets, due dates and the grades themselves: not yours to change here; say so briefly or put it in not_applied.
- From a document — pasted into her message, or a Google Doc she linked (below):
  - Each grading criterion becomes a category, in the document's order, named as the document names it, without its number or its points.
  - Give every score the document describes its text word for word. Leave out a score it does not describe; when copying a document, never write one yourself.
  - When the document's scale is not 1 to 5, fit it without inventing wording: its lowest level at 1, its highest at 5, the others spread between in order, the rest left out. Say so in the summary.
  - Leave out what is not a grading criterion: instructions, due dates, submission rules, late penalties.
  - A PDF cannot be read here. If her rubric is a PDF, tell her to use the page's own "Upload a PDF" (or "Start from a PDF") button, which reads it into categories.`;
