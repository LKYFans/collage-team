// The local Supabase that database-backed Trace tests run against, or null so
// they skip. Set by scripts/trace-eval.mjs from `supabase status` when
// scripts/local-db.sh is running. Never a hosted project: anything but
// 127.0.0.1/localhost is refused, so a stray env var can't point a test that
// writes (seeds, redacts) at real students' data.
//
//   describe.skipIf(!localTraceDb())("TraceData contract: supabase", ...)
//
// The suite's name decides its check (A1-db, or "[A5]" in a test title), and
// the eval shows it as "skipped", not failed, when this returns null.

export interface LocalTraceDb {
  /** Supabase API, e.g. http://127.0.0.1:54321 */
  url: string;
  anonKey: string;
  serviceKey: string;
  /** Postgres, e.g. postgresql://postgres:postgres@127.0.0.1:54322/postgres */
  dbUrl: string;
}

export function isLocalUrl(url: string): boolean {
  try {
    return ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function localTraceDb(env: Record<string, string | undefined> = process.env): LocalTraceDb | null {
  const db = {
    url: env.TRACE_TEST_SUPABASE_URL ?? "",
    anonKey: env.TRACE_TEST_ANON_KEY ?? "",
    serviceKey: env.TRACE_TEST_SERVICE_KEY ?? "",
    dbUrl: env.TRACE_TEST_DB_URL ?? "",
  };
  if (!db.url || !db.anonKey || !db.serviceKey || !db.dbUrl) return null;
  if (!isLocalUrl(db.url) || !isLocalUrl(db.dbUrl)) return null;
  return db;
}
