// @vitest-environment node
// The demo seed (supabase/seed/trace_demo.sql) is generated from the fixture,
// so the dev database shows the same course the screens are built against. If
// the fixture changes, regenerate it: `node scripts/trace-seed.ts`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FULL_NAMES, SEED_PATH, seedId, seedSql, seedStaff } from "../../../scripts/trace-seed";
import { SENTINEL_EXCLUDED, SENTINEL_REDACTED_SOURCE, fixtureStore } from "../fixture";
import { personOf } from "./rows";

describe("Trace demo seed", () => {
  it("is up to date with the fixture (run `node scripts/trace-seed.ts` if not)", () => {
    expect(readFileSync(join(process.cwd(), SEED_PATH), "utf8")).toBe(seedSql());
  });

  it("names every fixture person so the screens show them exactly as in the fixture", () => {
    for (const t of fixtureStore().teams) {
      for (const p of t.members) {
        const shown = personOf({ id: p.id, name: FULL_NAMES[p.id] ?? "", avatar_tint: p.tint ?? null });
        expect([shown.name, shown.initials], p.id).toEqual([p.name, p.initials]);
      }
    }
  });

  it("gives every course an owner, and MG486's teaching team only MG486", () => {
    const staff = seedStaff(fixtureStore());
    for (const c of fixtureStore().courses) expect(staff.some((s) => s.courseIds.includes(c.id)), c.id).toBe(true);
    expect(staff.find((s) => s.id === "staff1")?.courseIds).toEqual(["mg486"]);
  });

  it("never writes a redacted source's words, and excludes the excluded chat through its author", () => {
    const sql = seedSql();
    expect(sql).not.toContain(SENTINEL_REDACTED_SOURCE);
    // The excluded chat is captured (as undecided), then its author excludes it: no rows survive.
    expect(sql).toContain(`select decide_progress_chat('${seedId("chat", "cx")}', false);`);
    expect(sql.split(SENTINEL_EXCLUDED).length).toBeGreaterThan(1);
  });

  it("ids are stable and distinct", () => {
    expect(seedId("chat", "c1")).toBe(seedId("chat", "c1"));
    expect(seedId("chat", "c1")).not.toBe(seedId("source", "c1"));
    expect(seedId("chat", "c1")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
