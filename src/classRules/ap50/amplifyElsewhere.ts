// AP 50 rule "Amplify is answered on Amplify" (docs/ap50-rules.md).
//
// An Amplify's individual half is answered on Amplify, not handed in here, so
// an empty row is its normal state and not a missed deadline. With the rule
// off, every half of every activity is handed in here.

import { INDIV_ELSEWHERE, type ActivityType } from "@/checkins/types";
import { ruleOn, type ClassRules } from "../active";

/** Where this activity's individual half is answered, if not here ("Amplify"). */
export function answeredElsewhere(type: ActivityType, rules: ClassRules | null | undefined): string | null {
  return ruleOn(rules, "ap50.amplify_elsewhere") ? INDIV_ELSEWHERE[type] : null;
}
