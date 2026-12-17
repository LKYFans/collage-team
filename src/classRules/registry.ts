// The only list of class rules in the code. The database lists the same ids
// (supabase/migrations/0068_class_rules.sql); registry.test.ts checks.
//
// A rule changes how one bucket works for one class. Off, the class gets the
// standard behaviour, which is what every new class has.

import type { RuleDef, RuleId } from "./types";

export const RULES: readonly RuleDef[] = [
  {
    id: "ap50.activity_kinds",
    set: "ap50",
    bucket: "assignments",
    label: "AP 50 activity kinds",
    description:
      "New activities are Challenge, Combo, Skills or Amplify, each with a fixed shape: Challenge and Amplify are individual + team, Combo and Skills individual. A new activity starts as a Combo.",
    standard: "One kind, Assignment: the instructor picks who hands it in (each student, each team, or both).",
  },
  {
    id: "ap50.amplify_elsewhere",
    set: "ap50",
    bucket: "assignments",
    label: "Amplify is answered on Amplify",
    description:
      "An Amplify's individual half isn't handed in here. Students see \"Answered elsewhere\"; graders are pointed to the Amplify report.",
    standard: "Students hand everything in here.",
    needs: ["ap50.activity_kinds"],
  },
  {
    id: "ap50.combo_rubric",
    set: "ap50",
    bucket: "assignments",
    label: "Combo rubric filled in automatically",
    description:
      "A blank Combo marked by points gets AP 50's rubric: six questions worth 20, with every rung's wording. It never overwrites a rubric that has content.",
    standard: "A new activity starts with an empty rubric.",
    needs: ["ap50.activity_kinds"],
  },
  {
    id: "ap50.combo_one_pdf",
    set: "ap50",
    bucket: "assignments",
    label: "A Combo is one PDF",
    description:
      "For Combos, students hand in one PDF without matching pages to questions, the grader reads the whole file, and questions have no sub-questions.",
    standard: "Page matching and sub-questions work the same for every activity.",
    needs: ["ap50.activity_kinds"],
  },
  {
    id: "ap50.week_worth_30",
    set: "ap50",
    bucket: "assignments",
    label: "A week is worth 30",
    description:
      "A Combo absorbs the completion activities of its week: grading shows the week's total and its parts, and asks before releasing while a completion is unmarked.",
    standard: "Each activity is graded and released out of its own total.",
    needs: ["ap50.activity_kinds"],
  },
  {
    id: "ap50.earlier_weeks_late",
    set: "ap50",
    bucket: "assignments",
    label: "Earlier weeks turn Late",
    description: "In the gradebook, work missing from any week before the live week shows Late, whatever its due date.",
    standard: "Late comes from the due date.",
  },
  {
    id: "ap50.checkin_sheet",
    set: "ap50",
    bucket: "live_discussion",
    label: "AP 50's check-in sheet",
    description:
      "Each presenter is scored 1–5 on \"Preparation and understanding\" and \"Engagement and reflection\".",
    standard: "The class names its own two scores on the check-in sheet.",
  },
  {
    id: "common.handins_close",
    set: "common",
    bucket: "assignments",
    label: "Hand-ins close at the deadline",
    description:
      "After the due time a student can't hand in or change their individual work unless staff reopen it for them.",
    standard: "Students can hand in after the due time; the work is marked Late.",
  },
];

const byId = new Map(RULES.map((r) => [r.id, r]));

export function ruleDef(id: RuleId): RuleDef {
  const r = byId.get(id);
  if (!r) throw new Error(`No class rule called ${id}`);
  return r;
}
