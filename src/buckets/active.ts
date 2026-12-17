// Whether a bucket is on in a class.
//
// Active means on, and everything it needs is active: Teams off hides Project
// grading too, and Teams back brings it back. The same rule as bucket_on() in
// the database (0067). Nothing is deleted or blocked; this only decides what
// the apps show.

import type { ActivityType } from "@/checkins/types";
import { BUCKETS, bucketOfFacultyScreen, bucketOfStudentScreen, bucketOfType } from "./registry";
import type { BucketId } from "./types";

/** The buckets active in one class. */
export type ActiveBuckets = ReadonlySet<BucketId>;

/** Every bucket. */
export const ALL_ACTIVE: ActiveBuckets = new Set(BUCKETS.map((b) => b.id));

/**
 * What a class has when its switches can't be read (a database before 0067)
 * or there are none (data built by hand): what every class had before
 * switches. A bucket added since, like On-platform work, needs its own
 * tables, so it is off until it is switched on.
 */
export const DEFAULT_ACTIVE: ActiveBuckets = new Set(BUCKETS.filter((b) => b.onForNewClasses).map((b) => b.id));

export interface BucketRow {
  bucket_id: string;
  enabled: boolean;
}

/**
 * The active buckets, from a class's course_buckets rows. A missing row is off;
 * null rows (the table isn't there) is DEFAULT_ACTIVE, as before switches.
 */
export function activeFrom(rows: readonly BucketRow[] | null): ActiveBuckets {
  if (!rows) return DEFAULT_ACTIVE;
  const on = new Set(rows.filter((r) => r.enabled).map((r) => r.bucket_id));
  const requires = new Map(BUCKETS.map((b) => [b.id as string, b.requires as string[]]));
  const out = new Set<BucketId>();
  for (const b of BUCKETS) {
    // Everything it needs, all the way down, each once.
    const need = new Set<string>([b.id]);
    for (const id of need) for (const r of requires.get(id) ?? []) need.add(r);
    if ([...need].every((id) => on.has(id))) out.add(b.id);
  }
  return out;
}

/** Undefined or null is DEFAULT_ACTIVE: hand-built data, or a database before 0067. */
export function isActive(active: ActiveBuckets | null | undefined, id: BucketId): boolean {
  return (active ?? DEFAULT_ACTIVE).has(id);
}

export function typeActive(active: ActiveBuckets | null | undefined, type: ActivityType): boolean {
  return isActive(active, bucketOfType(type));
}

export function facultyScreenActive(active: ActiveBuckets | null | undefined, screen: string): boolean {
  const b = bucketOfFacultyScreen(screen);
  return b === null || isActive(active, b);
}

export function studentScreenActive(active: ActiveBuckets | null | undefined, screen: string): boolean {
  const b = bucketOfStudentScreen(screen);
  return b === null || isActive(active, b);
}
