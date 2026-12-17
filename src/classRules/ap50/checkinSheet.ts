// AP 50 rule "AP 50's check-in sheet" (docs/ap50-rules.md).
//
// The check-in sheet scores each presenter 1–5 on two scales. AP 50 calls them
// "Preparation and understanding" and "Engagement and reflection"; any other
// class names its own two (courses.checkin_scores, 0068), and until it does
// they are "Score 1" and "Score 2". The columns underneath are accuracy and
// discussion whatever they are called: a name is not a schema.

import type { Course } from "@/checkins/types";
import { SCALE_LABEL } from "@/checkins/tutorial";
import { ruleOn, type ClassRules } from "../active";

export const STANDARD_SCORE_NAMES = ["Score 1", "Score 2"] as const;

export interface ScoreNames {
  accuracy: string;
  discussion: string;
}

export function checkInScoreNames(
  course: Pick<Course, "checkin_scores"> | null | undefined,
  rules: ClassRules | null | undefined,
): ScoreNames {
  if (ruleOn(rules, "ap50.checkin_sheet")) return { ...SCALE_LABEL };
  const named = course?.checkin_scores;
  const [a, b] = named && named.length === 2 ? named : STANDARD_SCORE_NAMES;
  return {
    accuracy: a.trim() || STANDARD_SCORE_NAMES[0],
    discussion: b.trim() || STANDARD_SCORE_NAMES[1],
  };
}
