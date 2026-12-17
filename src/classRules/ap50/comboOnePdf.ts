// AP 50 rule "A Combo is one PDF" (docs/ap50-rules.md).
//
// A combo is one PDF for the whole week, challenge problems and tutorial
// screens together, and its marker reads the whole file. So for a combo,
// students don't match pages to questions, the grader isn't shown pages by
// question, and questions have no sub-questions. Without the rule a combo
// works like every other activity.

import type { Activity } from "@/checkins/types";
import { ruleOn, type ClassRules } from "../active";

export function oneCombinedPdf(activity: Pick<Activity, "type">, rules: ClassRules | null | undefined): boolean {
  return activity.type === "combo" && ruleOn(rules, "ap50.combo_one_pdf");
}
