// The rule list is written twice: the registry (for the apps) and the
// class_rules insert in 0068 (for the database). These keep them the same, and
// keep every rule pointing at a bucket and rules that exist.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BUCKETS } from "@/buckets/registry";
import { ALL_RULES, ruleOn, rulesFrom } from "./active";
import { RULES, ruleDef } from "./registry";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

/** id → [rule_set, bucket_id], from the insert into class_rules in 0068. */
function fromMigration(sql: string): Map<string, [string, string]> {
  const start = sql.indexOf("insert into class_rules (id, rule_set, bucket_id) values");
  const end = sql.indexOf(";", start);
  const out = new Map<string, [string, string]>();
  for (const m of sql.slice(start, end).matchAll(/\('([a-z0-9._]+)',\s*'([a-z0-9]+)',\s*'([a-z_]+)'\)/g)) {
    out.set(m[1], [m[2], m[3]]);
  }
  return out;
}

describe("the class rule registry", () => {
  const db = fromMigration(read("../../supabase/migrations/0068_class_rules.sql"));

  it("lists the same rules as the database, with the same set and bucket", () => {
    expect(db.size).toBeGreaterThan(0);
    expect(new Map(RULES.map((r) => [r.id, [r.set, r.bucket]]))).toEqual(db);
  });

  it("names its set in its id", () => {
    for (const r of RULES) expect(r.id.startsWith(`${r.set}.`)).toBe(true);
  });

  it("puts every rule on a bucket that exists", () => {
    const buckets = new Set(BUCKETS.map((b) => b.id));
    for (const r of RULES) expect(buckets.has(r.bucket), r.id).toBe(true);
  });

  it("only needs rules that exist, and none of them is itself", () => {
    for (const r of RULES) {
      for (const n of r.needs ?? []) {
        expect(ruleDef(n), `${r.id} needs ${n}`).toBeDefined();
        expect(n).not.toBe(r.id);
      }
    }
  });

  it("says what each rule does and what the class gets without it", () => {
    for (const r of RULES) {
      expect(r.label.trim(), r.id).not.toBe("");
      expect(r.description.trim(), r.id).not.toBe("");
      expect(r.standard.trim(), r.id).not.toBe("");
    }
  });
});

describe("which rules a class has", () => {
  it("is every rule when nothing was read: how the platform worked before rules", () => {
    expect(ruleOn(undefined, "ap50.combo_rubric")).toBe(true);
    expect(ruleOn(null, "common.handins_close")).toBe(true);
    expect(rulesFrom(null)).toBe(ALL_RULES);
  });

  it("is exactly the rows switched on once they are read, so a missing row is off", () => {
    const rules = rulesFrom([
      { rule_id: "ap50.combo_rubric", enabled: true },
      { rule_id: "ap50.combo_one_pdf", enabled: false },
    ]);
    expect(ruleOn(rules, "ap50.combo_rubric")).toBe(true);
    expect(ruleOn(rules, "ap50.combo_one_pdf")).toBe(false);
    expect(ruleOn(rules, "common.handins_close")).toBe(false);
  });

  it("is none for a class with no rows: a new class gets the standard behaviour", () => {
    const rules = rulesFrom([]);
    for (const r of RULES) expect(ruleOn(rules, r.id), r.id).toBe(false);
  });

  it("ignores a rule this app doesn't know, added to the database later", () => {
    expect([...rulesFrom([{ rule_id: "common.later_rule", enabled: true }])]).toEqual([]);
  });
});
