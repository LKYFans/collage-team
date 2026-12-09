// @vitest-environment node
// The team-record and course-plan adapters (createSupabaseRecord,
// createSupabaseCoursePlanning) on a seeded LOCAL Supabase, signed in as the
// demo's people: the whole contract (src/trace/testing/recordContract.ts; the
// eval reports it as A8-db).
// Skips itself without a local database (src/trace/testing/localDb.ts).

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PASSWORD, SEED_PATH, emailOf, seedId } from "../../../scripts/trace-seed";
import { composeTraceData, type TraceData } from "../data";
import { FIXTURE_NOW } from "../fixture";
import { localTraceDb } from "../testing/localDb";
import { runTraceRecordContract } from "../testing/recordContract";
import { createSupabaseCoursePlanning, createSupabaseRecord } from "./record";
import { createSupabaseStaffReads } from "./staff";
import { createSupabaseStudentReads } from "./student";

const db = localTraceDb();
const MG486 = seedId("course", "mg486");
const ALPHA = seedId("team", "alpha");
const BETA = seedId("team", "beta");
const TF_EMAIL = "record-tf@trace.test";

function psql(sql: string): string {
  return execFileSync("psql", [db!.dbUrl, "-q", "-tA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" }).trim();
}
function reseed(): void {
  execFileSync("psql", [db!.dbUrl, "-q", "-v", "ON_ERROR_STOP=1", "-f", join(process.cwd(), SEED_PATH)], { stdio: ["ignore", "ignore", "pipe"] });
}

async function signIn(email: string): Promise<SupabaseClient> {
  const c = createClient(db!.url, db!.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (error) throw new Error(`Sign-in as ${email} failed: ${error.message}`);
  return c;
}

/** A TF on MG486: an account the seed doesn't make, and a course_tfs row for it. */
async function tfAccount(): Promise<SupabaseClient> {
  const admin = createClient(db!.url, db!.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await admin.auth.admin.createUser({ email: TF_EMAIL, password: SEED_PASSWORD, email_confirm: true });
  if (error && !/already/i.test(error.message)) throw error;
  psql(`insert into course_tfs (course_id, name, email, user_id)
        select '${MG486}', 'Dan (TF)', '${TF_EMAIL}', id from auth.users where email = '${TF_EMAIL}'
        on conflict do nothing`);
  return signIn(TF_EMAIL);
}

const reads = (c: SupabaseClient): TraceData =>
  composeTraceData(
    createSupabaseStudentReads({ client: () => c, now: () => FIXTURE_NOW }),
    createSupabaseStaffReads({ client: () => c, now: () => FIXTURE_NOW }),
  );

const as: Record<string, SupabaseClient> = {};
let people: Promise<void> | null = null;
const signedIn = () =>
  (people ??= (async () => {
    reseed();
    for (const p of ["ba", "ml", "jt", "rk", "staff1", "staff2"]) as[p] = await signIn(emailOf(p));
    as.tf = await tfAccount();
  })());

// At the top level, so the eval finds it as A8-db ("Team record contract: supabase").
if (db) {
  runTraceRecordContract("supabase", {
    courseId: MG486,
    teamId: ALPHA,
    otherTeamId: BETA,
    world: async () => {
      await signedIn();
      return {
        record: createSupabaseRecord({ client: () => as.ba }),
        student: reads(as.ba),
        teammateRecord: createSupabaseRecord({ client: () => as.ml }),
        teammate: reads(as.ml),
        otherRecord: createSupabaseRecord({ client: () => as.jt }),
        other: reads(as.jt),
        staff: reads(as.staff1),
        planning: createSupabaseCoursePlanning({ client: () => as.staff1 }),
        staffRecord: createSupabaseRecord({ client: () => as.staff1 }),
        tfPlanning: createSupabaseCoursePlanning({ client: () => as.tf }),
        outsiderPlanning: createSupabaseCoursePlanning({ client: () => as.staff2 }),
        studentPlanning: createSupabaseCoursePlanning({ client: () => as.ba }),
      };
    },
  });
} else {
  describe.skip("Team record contract: supabase", () => {
    it("runs on a seeded local database (scripts/local-db.sh)", () => {});
  });
}
