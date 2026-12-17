// Rule "Hand-ins close at the deadline" (docs/ap50-rules.md, common.handins_close).
//
// On, a student's own hand-in freezes at the individual deadline unless the
// instructor reopens it for them (0044). Off, it stays open and anything
// handed in after the deadline is marked Late. The database reads the same
// rule (hand_in_open, 0068); this lets a screen agree with it before a write.

import { handInClosed, pastDeadline } from "@/checkins/handIn";
import type { Activity } from "@/checkins/types";
import { ruleOn, type ClassRules } from "../active";

type Dated = Pick<Activity, "due_at" | "individual_due_at">;

export function handInsClose(rules: ClassRules | null | undefined): boolean {
  return ruleOn(rules, "common.handins_close");
}

/** handInClosed, for this class: never closed in a class that keeps hand-ins open. */
export function closedInClass(
  act: Dated,
  reopened: boolean,
  closes: boolean,
  now: number = Date.now(),
): boolean {
  return closes && handInClosed(act, reopened, now);
}

/**
 * Open, but past the deadline, so what arrives now is Late: reopened for this
 * student, or the class keeps hand-ins open.
 */
export function openButLate(act: Dated, reopened: boolean, closes: boolean, now: number = Date.now()): boolean {
  return (reopened || !closes) && pastDeadline(act, now);
}
