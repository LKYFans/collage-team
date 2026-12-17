// Which tables belong to which bucket is written down twice: in the "Its
// data" lines of docs/buckets.md, for people, and in the bucket_of list of
// supabase/tests/0064_team_data_safety.sql, which the schema check uses to
// decide whether a cascading delete crosses from one bucket into another.
// This keeps the two the same: the same tables, grouped the same way.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

/** Heading → tables, from each "**Its data:**" line under a "## " heading. */
function fromDoc(md: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let heading = "";
  for (const line of md.split("\n")) {
    if (line.startsWith("## ")) heading = line.slice(3).trim();
    if (!line.startsWith("**Its data:**")) continue;
    const tables = [...line.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]);
    if (tables.length) out.set(heading, tables);
  }
  return out;
}

/** Bucket → tables, from the ('table', 'bucket') pairs inserted into bucket_of. */
function fromSql(sql: string): Map<string, string[]> {
  const start = sql.indexOf("insert into bucket_of values");
  const end = sql.indexOf(";", start);
  const out = new Map<string, string[]>();
  for (const m of sql.slice(start, end).matchAll(/\('([a-z_]+)', '([a-z_]+)'\)/g)) {
    out.set(m[2], [...(out.get(m[2]) ?? []), m[1]]);
  }
  return out;
}

const groups = (m: Map<string, string[]>) => [...m.values()].map((ts) => [...ts].sort().join(" ")).sort();

describe("the table-to-bucket map", () => {
  const doc = fromDoc(read("../../docs/buckets.md"));
  const sql = fromSql(read("../../supabase/tests/0064_team_data_safety.sql"));

  it("is read from both places", () => {
    expect(doc.size).toBeGreaterThan(5);
    expect(sql.size).toBeGreaterThan(5);
  });

  it("puts no table in two buckets", () => {
    const all = [...doc.values()].flat();
    expect(all.length).toBe(new Set(all).size);
  });

  it("groups the same tables the same way in the doc and the schema check", () => {
    expect(groups(sql)).toEqual(groups(doc));
  });
});
