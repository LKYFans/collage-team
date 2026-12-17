// AP 50 rule "AP 50 activity kinds" (docs/ap50-rules.md).
//
// With the rule on, a rubric-graded activity is a Challenge, Combo, Skills or
// Amplify, and its kind fixes who hands it in. Off, there is one kind,
// Assignment, and the instructor picks who hands it in: each student, each
// team, or both (activity.scope, 0068).
//
// Live questions and team evaluations are not here: each is made from its own
// "+ Activity" entry and has its own page.

import type { ActivityType, Scope } from "@/checkins/types";
import { ruleOn, type ClassRules } from "../active";

export const AP50_KINDS: readonly ActivityType[] = ["challenge", "combo", "skills", "amplify"];

/**
 * The kinds the activity page offers. An activity already of a kind the class
 * no longer offers keeps it on the list, so opening the editor never changes
 * what it is.
 */
export function kindsForClass(rules: ClassRules | null | undefined, current?: ActivityType): ActivityType[] {
  const offered: ActivityType[] = ruleOn(rules, "ap50.activity_kinds") ? [...AP50_KINDS] : ["assignment"];
  if (current && current !== "live" && current !== "teameval" && !offered.includes(current)) offered.unshift(current);
  return offered;
}

/** What "+ Activity → Activity" makes. */
export function newActivityKind(rules: ClassRules | null | undefined): { type: ActivityType; scope: Scope | null } {
  return ruleOn(rules, "ap50.activity_kinds")
    ? { type: "combo", scope: null }
    : { type: "assignment", scope: "indiv" };
}
