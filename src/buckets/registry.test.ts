// The bucket list is written three times: the registry (for the apps), the
// buckets table that 0067 fills and 0070 guards (for the database), and the
// "Its data" lines of docs/buckets.md (for people). These keep them the same.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ActivityType } from "@/checkins/types";
import { SCOPE_OF } from "@/checkins/types";
import { ALL_ACTIVE, DEFAULT_ACTIVE, activeFrom, facultyScreenActive, isActive, studentScreenActive, typeActive } from "./active";
import { BASICS_TABLES, BUCKETS, bucketOfType } from "./registry";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

/** Every migration, in order. */
// A path, not new URL(literal, import.meta.url): Vite rewrites that form as an asset.
const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../supabase/migrations");
const MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => ({ file: f, sql: readFileSync(join(MIGRATIONS_DIR, f), "utf8") }));

/**
 * id → requires and on_for_new_classes, from every insert into buckets: 0067
 * adds the first eight, and each later bucket its own migration.
 */
function fromMigrations(): Map<string, { requires: string[]; onForNew: boolean; file: string }> {
  const out = new Map<string, { requires: string[]; onForNew: boolean; file: string }>();
  const head = "insert into buckets (id, requires, on_for_new_classes) values";
  for (const { file, sql } of MIGRATIONS) {
    for (let start = sql.indexOf(head); start >= 0; start = sql.indexOf(head, start + 1)) {
      const end = sql.indexOf(";", start);
      for (const m of sql.slice(start, end).matchAll(/\('([a-z_]+)',\s*'\{([a-z_,]*)\}',\s*(true|false)\)/g)) {
        if (out.has(m[1])) throw new Error(`${m[1]} is added twice (${out.get(m[1])?.file}, ${file})`);
        out.set(m[1], { requires: m[2] ? m[2].split(",") : [], onForNew: m[3] === "true", file });
      }
    }
  }
  return out;
}

/**
 * table:bucket for every bucket guard: 0070's list, then each later
 * migration's own trigger lines.
 */
function guards(): string[] {
  const out: string[] = [];
  for (const { file, sql } of MIGRATIONS) {
    if (file.startsWith("0070_")) {
      const start = sql.indexOf("select * from (values");
      const end = sql.indexOf(") v(tbl, bucket)", start);
      for (const m of sql.slice(start, end).matchAll(/\('([a-z_]+)', '([a-z_]*)'\)/g)) out.push(`${m[1]}:${m[2]}`);
    } else if (file > "0070_") {
      const re = /create trigger trg_bucket_writes before insert or update or delete on ([a-z_]+)\s+for each row execute function guard_bucket_write\('([a-z_]*)'\)/g;
      for (const m of sql.matchAll(re)) out.push(`${m[1]}:${m[2]}`);
    }
  }
  return out.sort();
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
  const sql = fromMigrations();
  const doc = fromDoc(read("../../docs/buckets.md"));

  it("lists the same buckets as the database, needing the same things", () => {
    expect(sql.size).toBe(BUCKETS.length);
    for (const b of BUCKETS) expect([b.id, sql.get(b.id)?.requires]).toEqual([b.id, b.requires]);
  });

  it("starts new classes with the same buckets as the database does", () => {
    for (const b of BUCKETS) expect([b.id, sql.get(b.id)?.onForNew]).toEqual([b.id, b.onForNewClasses]);
  });

  it("adds each bucket after 0067 in its own migration, off for new classes until chosen", () => {
    for (const [id, row] of sql) {
      if (row.file.startsWith("0067_")) continue;
      expect([id, row.file > "0067_"]).toEqual([id, true]);
    }
    expect(sql.get("on_platform_work")?.file).toBe("0071_on_platform_work.sql");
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

  it("gives each bucket the kinds of activity the database gives it (0070, then each later bucket)", () => {
    const kinds = new Map<string, string[]>();
    for (const { sql } of MIGRATIONS) {
      for (const m of sql.matchAll(/update buckets set activity_types = '\{([a-z_,]*)\}'\s+where id = '([a-z_]+)'/g)) {
        kinds.set(m[2], m[1] ? m[1].split(",") : []);
      }
    }
    for (const b of BUCKETS) {
      expect([b.id, [...(kinds.get(b.id) ?? [])].sort()]).toEqual([b.id, [...b.activityTypes].sort()]);
    }
  });

  it("guards every table of every bucket in the database, with its own bucket (0070 on)", () => {
    const guarded = guards();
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
    expect(bucketOfType("quiz")).toBe("formative_checks");
  });
});

describe("which buckets are active", () => {
  const rows = (off: string[]) => BUCKETS.map((b) => ({ bucket_id: b.id, enabled: !off.includes(b.id) }));

  it("is what classes had before switches when there are none to read", () => {
    expect(activeFrom(null)).toEqual(DEFAULT_ACTIVE);
    expect(isActive(undefined, "projects")).toBe(true);
    expect(isActive(null, "projects")).toBe(true);
    // A bucket added since needs its own tables, which an old database lacks.
    expect(isActive(undefined, "on_platform_work")).toBe(false);
    expect(isActive(null, "on_platform_work")).toBe(false);
    expect([...DEFAULT_ACTIVE].sort()).toEqual(BUCKETS.filter((b) => b.onForNewClasses).map((b) => b.id).sort());
    expect(DEFAULT_ACTIVE.size).toBe(8);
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
