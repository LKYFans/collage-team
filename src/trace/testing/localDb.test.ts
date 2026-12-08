import { describe, expect, it } from "vitest";
import { isLocalUrl, localTraceDb } from "./localDb";

const LOCAL = {
  TRACE_TEST_SUPABASE_URL: "http://127.0.0.1:54321",
  TRACE_TEST_ANON_KEY: "anon",
  TRACE_TEST_SERVICE_KEY: "service",
  TRACE_TEST_DB_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
};

describe("local database guard for Trace tests", () => {
  it("finds a fully configured local database", () => {
    expect(localTraceDb(LOCAL)?.url).toBe("http://127.0.0.1:54321");
  });

  it("skips (null) when anything is missing", () => {
    expect(localTraceDb({})).toBeNull();
    expect(localTraceDb({ ...LOCAL, TRACE_TEST_SERVICE_KEY: "" })).toBeNull();
  });

  it("refuses any hosted database, so a test that writes can't reach real data", () => {
    expect(localTraceDb({ ...LOCAL, TRACE_TEST_SUPABASE_URL: "https://vlomakaktjoertzdqnbz.supabase.co" })).toBeNull();
    expect(localTraceDb({ ...LOCAL, TRACE_TEST_DB_URL: "postgresql://postgres:x@db.vlomakaktjoertzdqnbz.supabase.co:5432/postgres" })).toBeNull();
    expect(isLocalUrl("http://localhost:54321")).toBe(true);
    expect(isLocalUrl("http://127.0.0.1.evil.example:54321")).toBe(false);
    expect(isLocalUrl("not a url")).toBe(false);
  });
});
