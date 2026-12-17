// Reading a class's rules. Writing them is set_course_rule, for platform
// admins only (0068).

import { requireSupabase } from "@/lib/supabaseClient";
import { ALL_RULES, rulesFrom, type ClassRules } from "./active";

const db = () => requireSupabase();

/**
 * The rules on in one class. A database before 0068 has no table, and gets
 * every rule, which is how it behaved. Any other failure does the same, since
 * a class that existed before rules has every rule on.
 */
export async function loadClassRules(courseId: string): Promise<ClassRules> {
  try {
    const { data, error } = await db()
      .from("course_rules")
      .select("rule_id,enabled")
      .eq("course_id", courseId);
    if (error) return ALL_RULES;
    return rulesFrom((data ?? []) as { rule_id: string; enabled: boolean }[]);
  } catch {
    return ALL_RULES;
  }
}
