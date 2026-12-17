// Reading a class's bucket switches. Writing them is set_course_bucket, for
// platform admins only (0067).

import { requireSupabase } from "@/lib/supabaseClient";
import { ALL_ACTIVE, activeFrom, type ActiveBuckets, type BucketRow } from "./active";

const db = () => requireSupabase();

/**
 * The buckets active in one class. Anything that goes wrong reading them,
 * a database before 0067 included, shows everything, as before switches:
 * hiding is a courtesy, and the database is what refuses (phase 4).
 */
export async function loadActiveBuckets(courseId: string): Promise<ActiveBuckets> {
  try {
    const { data, error } = await db()
      .from("course_buckets")
      .select("bucket_id,enabled")
      .eq("course_id", courseId);
    if (error) return ALL_ACTIVE;
    return activeFrom((data ?? []) as BucketRow[]);
  } catch {
    return ALL_ACTIVE;
  }
}
