// Reading a class's bucket switches. Writing them is set_course_bucket, for
// platform admins only (0067).

import { requireSupabase } from "@/lib/supabaseClient";
import { DEFAULT_ACTIVE, activeFrom, type ActiveBuckets, type BucketRow } from "./active";

const db = () => requireSupabase();

/**
 * The buckets active in one class. Anything that goes wrong reading them,
 * a database before 0067 included, shows what every class had before
 * switches (DEFAULT_ACTIVE):
 * hiding is a courtesy, and the database is what refuses (phase 4).
 */
export async function loadActiveBuckets(courseId: string): Promise<ActiveBuckets> {
  try {
    const { data, error } = await db()
      .from("course_buckets")
      .select("bucket_id,enabled")
      .eq("course_id", courseId);
    if (error) return DEFAULT_ACTIVE;
    return activeFrom((data ?? []) as BucketRow[]);
  } catch {
    return DEFAULT_ACTIVE;
  }
}
