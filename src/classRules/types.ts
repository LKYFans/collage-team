// What a class rule is. The list is registry.ts; whether one is on in a class
// is active.ts. See docs/ap50-rules.md for where each came from.

import type { BucketId } from "@/buckets/types";

/** Every class rule. The database's class_rules table has the same ids (0068). */
export type RuleId =
  | "ap50.activity_kinds"
  | "ap50.amplify_elsewhere"
  | "ap50.combo_rubric"
  | "ap50.combo_one_pdf"
  | "ap50.week_worth_30"
  | "ap50.earlier_weeks_late"
  | "ap50.checkin_sheet"
  | "common.handins_close";

export interface RuleDef {
  id: RuleId;
  /** Which set it belongs to: AP 50's own, or one any class may want. */
  set: "ap50" | "common";
  /** The bucket it changes. */
  bucket: BucketId;
  label: string;
  /** What it does when on. */
  description: string;
  /** What happens when it's off: the standard behaviour. */
  standard: string;
  /** Rules it only makes sense with. */
  needs?: RuleId[];
}
