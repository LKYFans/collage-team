// @vitest-environment node
// The whole TraceData contract (testing/contract.ts) on the dev-database
// adapter: both halves (student.ts, staff.ts) composed, as src/trace/index.ts
// composes them, signed in as the fixture's people on a seeded LOCAL Supabase.
// It is the fixture contract's run (../contract.test.ts) with the same people,
// teams and chats, by their seeded ids.
//
// Without a local database (src/trace/testing/localDb.ts) the suite shows as
// skipped, never as passed: `npm run eval:trace` reports A1-db "skipped".

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, it } from "vitest";
import { SEED_PASSWORD, SEED_PATH, emailOf, seedId } from "../../../scripts/trace-seed";
import { composeTraceData, type TraceData } from "../data";
import { FIXTURE_NOW, SENTINELS } from "../fixture";
import { localTraceDb } from "../testing/localDb";
import { runTraceDataContract } from "../testing/contract";
import { createSupabaseStaffReads } from "./staff";
import { createSupabaseStudentReads } from "./student";

const db = localTraceDb();
const SUITE = "supabase";

function reseed(): void {
  execFileSync("psql", [db!.dbUrl, "-q", "-v", "ON_ERROR_STOP=1", "-f", join(process.cwd(), SEED_PATH)], { stdio: ["ignore", "ignore", "pipe"] });
}

async function signIn(personId: string): Promise<SupabaseClient> {
  const c = createClient(db!.url, db!.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: emailOf(personId), password: SEED_PASSWORD });
  if (error) throw new Error(`Sign-in as ${personId} failed: ${error.message}`);
  return c;
}

/** Signed in once per run; the seed keeps everyone's ids, so a session outlives a reseed. */
let people: Promise<Record<string, SupabaseClient>> | null = null;
const signedIn = () =>
  (people ??= (async () => {
    reseed();
    const out: Record<string, SupabaseClient> = {};
    for (const p of ["ba", "ml", "staff1"]) out[p] = await signIn(p);
    return out;
  })());

/** Both halves, as one signed-in person: what the app builds in supabase mode. */
const as = (c: SupabaseClient): TraceData =>
  composeTraceData(
    createSupabaseStudentReads({ client: () => c, now: () => FIXTURE_NOW }),
    createSupabaseStaffReads({ client: () => c, now: () => FIXTURE_NOW }),
  );

if (db) {
  runTraceDataContract(SUITE, {
    async world() {
      const p = await signedIn();
      // A fresh database for every test: the redaction tests change it.
      reseed();
      return { student: as(p.ba), teammate: as(p.ml), staff: as(p.staff1) };
    },
    now: FIXTURE_NOW,
    courseId: seedId("course", "mg486"),
    teamId: seedId("team", "alpha"),
    foreignTeamId: seedId("team", "gamma"),
    hiddenChatIds: ["cx", "cu"].map((id) => seedId("chat", id)),
    redactable: { chatId: seedId("chat", "c5"), messageId: seedId("message", "c5a"), text: "Play devil's advocate." },
    sentinels: SENTINELS,
  });
} else {
  // Same name, so the eval files it under A1-db and shows it as waiting on a database.
  describe.skip(`TraceData contract: ${SUITE}`, () => {
    it("runs on a seeded local database (scripts/local-db.sh)", () => {});
  });
}
