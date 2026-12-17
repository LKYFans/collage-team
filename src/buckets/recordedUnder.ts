// What deleting an activity or a student takes with it, said in buckets.
//
// The delete itself is unchanged: activities and students are the basics, and
// everything recorded under one goes with it. What's new is that some of that
// can belong to a bucket switched off for the class, on no screen, so the
// warning before the delete names it. The database counts the rows, following
// the foreign keys rather than a list (recorded_under, 0067).

import { requireSupabase } from "@/lib/supabaseClient";
import { isActive, type ActiveBuckets } from "./active";
import { BASICS_TABLES, BUCKETS } from "./registry";

const db = () => requireSupabase();

export interface RecordedRow {
  source: string;
  n: number;
}

export async function recordedUnder(root: "activities" | "students", ids: string[]): Promise<RecordedRow[]> {
  const { data, error } = await db().rpc("recorded_under", { root, ids });
  if (error) throw new Error(error.message);
  return ((data ?? []) as { source: string; n: number | string }[]).map((r) => ({ source: r.source, n: Number(r.n) }));
}

const count = (n: number) => `${n} ${n === 1 ? "record" : "records"}`;

/**
 * "Also deleted with it: 1 record in the gradebook and attendance, 3 records
 * in Live questions (switched off for this class, so on no screen)." Null when
 * nothing is recorded under it.
 */
export function describeRecorded(
  rows: readonly RecordedRow[],
  buckets: ActiveBuckets | null | undefined,
  whose: "it" | "them" = "it",
): string | null {
  const byTable = new Map<string, number>();
  for (const r of rows) byTable.set(r.source, (byTable.get(r.source) ?? 0) + r.n);
  const take = (tables: readonly string[]) => {
    let n = 0;
    for (const t of tables) {
      n += byTable.get(t) ?? 0;
      byTable.delete(t);
    }
    return n;
  };
  const parts: string[] = [];
  const basics = take(BASICS_TABLES);
  if (basics) parts.push(`${count(basics)} in the gradebook and attendance`);
  for (const b of BUCKETS) {
    const n = take(b.tables);
    if (!n) continue;
    parts.push(
      isActive(buckets, b.id)
        ? `${count(n)} in ${b.label}`
        : `${count(n)} in ${b.label} (switched off for this class, so on no screen)`,
    );
  }
  const rest = [...byTable.values()].reduce((a, b) => a + b, 0);
  if (rest) parts.push(`${count(rest)} elsewhere`);
  return parts.length ? `Also deleted with ${whose}: ${parts.join(", ")}.` : null;
}

/** describeRecorded for one delete. Never fails: a refused count says nothing. */
export async function whatGoesWith(
  root: "activities" | "students",
  ids: string[],
  buckets: ActiveBuckets | null | undefined,
): Promise<string | null> {
  try {
    return describeRecorded(await recordedUnder(root, ids), buckets, root === "students" ? "them" : "it");
  } catch {
    return null;
  }
}
