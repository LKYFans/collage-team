// The bucket list is written three times: the registry (for the apps), the
// buckets table that 0067 fills and 0070 guards (for the database), and the
// "Its data" lines of docs/buckets.md (for people). These keep them the same.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ActivityType } from "@/checkins/types";
import { SCOPE_OF } from "@/checkins/types";
import { ALL_ACTIVE, activeFrom, facultyScreenActive, isActive, studentScreenActive, typeActive } from "./active";
import { BASICS_TABLES, BUCKETS, bucketOfType } from "./registry";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

/** id → requires, from the insert into buckets in 0067. */
function fromMigration(sql: string): Map<string, string[]> {
  const start = sql.indexOf("insert into buckets (id, requires, on_for_new_classes) values");
  const end = sql.indexOf(";", start);
  const out = new Map<string, string[]>();
  for (const m of sql.slice(start, end).matchAll(/\('([a-z_]+)',\s*'\{([a-z_,]*)\}'/g)) {
    out.set(m[1], m[2] ? m[2].split(",") : []);
  }
  return out;
}

/** Heading → tables, from each "**Its data:**" line under a "## " heading. */
function fromDoc(md: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let heading = "";
  for (const line of md.split("\n")) {
    if (line.startsWith("## ")) heading = line.slice(3).trim();
    if (!line.startsWith("**Its data:**")) continue;
    out.set(heading, [...line.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]));
  }
  return out;
}

describe("the bucket registry", () => {
  const sql = fromMigration(read("../../supabase/migrations/0067_bucket_switches.sql"));
  const doc = fromDoc(read("../../docs/buckets.md"));

  it("lists the same buckets as the database, needing the same things", () => {
    expect(sql.size).toBe(BUCKETS.length);
    for (const b of BUCKETS) expect([b.id, sql.get(b.id)]).toEqual([b.id, b.requires]);
  });

  it("only needs buckets that exist", () => {
    const ids = new Set(BUCKETS.map((b) => b.id));
    for (const b of BUCKETS) for (const r of b.requires) expect(ids).toContain(r);
  });

  it("gives each bucket the tables docs/buckets.md gives it, under its name", () => {
    for (const b of BUCKETS) {
      expect([b.label, [...b.tables].sort()]).toEqual([b.label, [...(doc.get(b.label) ?? [])].sort()]);
    }
  });

  it("has the basics' tables as docs/buckets.md does", () => {
    expect([...BASICS_TABLES].sort()).toEqual([...(doc.get("The basics (always on, not a bucket)") ?? [])].sort());
  });

  it("gives each bucket the kinds of activity the database gives it (0070)", () => {
    const enforcement = read("../../supabase/migrations/0070_bucket_enforcement.sql");
    const kinds = new Map<string, string[]>();
    for (const m of enforcement.matchAll(/update buckets set activity_types = '\{([a-z_,]*)\}'\s+where id = '([a-z_]+)'/g)) {
      kinds.set(m[2], m[1] ? m[1].split(",") : []);
    }
    for (const b of BUCKETS) {
      expect([b.id, [...(kinds.get(b.id) ?? [])].sort()]).toEqual([b.id, [...b.activityTypes].sort()]);
    }
  });

  it("guards every table of every bucket in the database, with its own bucket (0070)", () => {
    const enforcement = read("../../supabase/migrations/0070_bucket_enforcement.sql");
    const start = enforcement.indexOf("select * from (values");
    const end = enforcement.indexOf(") v(tbl, bucket)", start);
    const guarded = [...enforcement.slice(start, end).matchAll(/\('([a-z_]+)', '([a-z_]*)'\)/g)]
      .map((m) => `${m[1]}:${m[2]}`).sort();
    // activity_rosters follows the activity's bucket ('') because handing in
    // team work writes it; check_in_results is the basics' one guarded table.
    const want = BUCKETS.flatMap((b) => b.tables.map((t) => `${t}:${t === "activity_rosters" ? "" : b.id}`))
      .concat("check_in_results:").sort();
    expect(guarded).toEqual(want);
  });

  it("puts every kind of activity in exactly one bucket", () => {
    for (const t of Object.keys(SCOPE_OF) as ActivityType[]) {
      expect([t, BUCKETS.filter((b) => b.activityTypes.includes(t)).length]).toEqual([t, 1]);
    }
    expect(bucketOfType("live")).toBe("live_questions");
    expect(bucketOfType("teameval")).toBe("peer_eval");
    expect(bucketOfType("challenge")).toBe("assignments");
  });
});

describe("which buckets are active", () => {
  const rows = (off: string[]) => BUCKETS.map((b) => ({ bucket_id: b.id, enabled: !off.includes(b.id) }));

  it("is everything when there are no switches to read", () => {
    expect(activeFrom(null)).toEqual(ALL_ACTIVE);
    expect(isActive(undefined, "projects")).toBe(true);
    expect(isActive(null, "projects")).toBe(true);
  });

  it("is everything that is on, when nothing is off", () => {
    expect([...activeFrom(rows([]))].sort()).toEqual([...ALL_ACTIVE].sort());
  });

  it("treats a missing row as off", () => {
    const a = activeFrom(rows([]).filter((r) => r.bucket_id !== "team_files"));
    expect(a.has("team_files")).toBe(false);
    expect(a.has("teams")).toBe(true);
  });

  it("takes everything that needs Teams with it, and brings it back", () => {
    const off = activeFrom(rows(["teams"]));
    for (const id of ["teams", "projects", "peer_eval", "team_files", "live_discussion"] as const) {
      expect([id, off.has(id)]).toEqual([id, false]);
    }
    for (const id of ["assignments", "live_questions", "instructor_ai"] as const) {
      expect([id, off.has(id)]).toEqual([id, true]);
    }
    expect(activeFrom(rows([])).has("projects")).toBe(true);
  });

  it("takes live discussion grading with Assignments", () => {
    expect(activeFrom(rows(["assignments"])).has("live_discussion")).toBe(false);
  });

  it("ignores buckets it doesn't know, from a newer database", () => {
    const a = activeFrom([...rows([]), { bucket_id: "later_thing", enabled: true }]);
    expect([...a].sort()).toEqual([...ALL_ACTIVE].sort());
  });

  it("answers for screens and kinds of activity", () => {
    const a = activeFrom(rows(["projects", "live_questions"]));
    expect(facultyScreenActive(a, "projects")).toBe(false);
    expect(facultyScreenActive(a, "checkin")).toBe(true);
    expect(facultyScreenActive(a, "activities")).toBe(true);
    expect(studentScreenActive(a, "projects")).toBe(false);
    expect(studentScreenActive(a, "tr")).toBe(true);
    expect(studentScreenActive(a, "list")).toBe(true);
    expect(typeActive(a, "live")).toBe(false);
    expect(typeActive(a, "challenge")).toBe(true);
  });
});
