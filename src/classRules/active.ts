// Whether a class rule is on in a class.
//
// LEGACY DEFAULT: when a class's rules couldn't be read (a database before
// 0068) or were never given (data built by hand in a test), every rule is on,
// which is how the code behaved before rules existed. A class whose rows were
// read gets exactly what they say, and a missing row is off.

import { RULES } from "./registry";
import type { RuleId } from "./types";

export type ClassRules = ReadonlySet<RuleId>;

/** Every rule: how the platform behaved before there were rules. */
export const ALL_RULES: ClassRules = new Set(RULES.map((r) => r.id));

/** The rules that are on, from a class's course_rules rows. Null is every rule. */
export function rulesFrom(rows: readonly { rule_id: string; enabled: boolean }[] | null): ClassRules {
  if (!rows) return ALL_RULES;
  const known = new Set<string>(RULES.map((r) => r.id));
  return new Set(rows.filter((r) => r.enabled && known.has(r.rule_id)).map((r) => r.rule_id as RuleId));
}

/** Undefined or null is every rule on (see the top of this file). */
export function ruleOn(rules: ClassRules | null | undefined, id: RuleId): boolean {
  return !rules || rules.has(id);
}
