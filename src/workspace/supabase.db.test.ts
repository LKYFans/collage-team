// @vitest-environment node
// The idea board's database adapter (createSupabaseBoards) on a seeded LOCAL
// Supabase, signed in as the Trace demo's people. The eval reports it as
// W1-db. Skips itself without a local database (src/trace/testing/localDb.ts).

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PASSWORD, SEED_PATH, emailOf, seedId } from "../../scripts/trace-seed";
import { localTraceDb } from "../trace/testing/localDb";
import { fold, IDEAS, votesLeft } from "./board";
import { BoardAccessError } from "./data";
import { createSupabaseBoards } from "./supabase";

const db = localTraceDb();
const ALPHA = seedId("team", "alpha");
const BETA = seedId("team", "beta");

async function signIn(email: string): Promise<SupabaseClient> {
  const c = createClient(db!.url, db!.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (error) throw new Error(`Sign-in as ${email} failed: ${error.message}`);
  return c;
}

const boards = (c: SupabaseClient) => createSupabaseBoards({ client: () => c });

describe.skipIf(!db)("Idea board on a local database [W1-db]", () => {
  const as: Record<string, SupabaseClient> = {};

  beforeAll(async () => {
    execFileSync("psql", [db!.dbUrl, "-q", "-v", "ON_ERROR_STOP=1", "-f", join(process.cwd(), SEED_PATH)], { stdio: ["ignore", "ignore", "pipe"] });
    execFileSync("psql", [db!.dbUrl, "-q", "-v", "ON_ERROR_STOP=1", "-c", `alter table idea_board_events disable trigger trg_guard_idea_board_event; delete from idea_board_events where team_id in ('${ALPHA}','${BETA}'); alter table idea_board_events enable trigger trg_guard_idea_board_event;`]);
    for (const p of ["ba", "ml", "jt", "staff1", "staff2"]) as[p] = await signIn(emailOf(p));
  }, 60_000);

  it("[W1-db] gives a student their own team's board, with its people", async () => {
    const mine = await boards(as.ba).myBoard();
    expect(mine.team.id).toBe(ALPHA);
    expect(mine.me).toBeTruthy();
    expect(mine.people.some((p) => p.id === mine.me)).toBe(true);
    expect(mine.steps).toEqual([]);
  });

  it("[W1-db] records a step as the student, and a teammate plays the same board", async () => {
    const ba = boards(as.ba);
    const me = (await ba.myBoard()).me;
    const added = await ba.add(ALPHA, { kind: "add", note: "n1", col: IDEAS, text: "Ask Zendesk sales" });
    expect(added.by).toBe(me);
    await ba.add(ALPHA, { kind: "vote", note: "n1", on: true });

    const theirs = await boards(as.ml).myBoard();
    const b = fold(theirs.steps);
    expect(b.notes.n1).toMatchObject({ by: me, text: "Ask Zendesk sales", votes: [me] });
    expect(votesLeft(b, me)).toBe(2);
    expect(await boards(as.ml).stepsAfter(ALPHA, added.seq)).toHaveLength(1);
  });

  it("[W1-db] lets the course's teaching team read a team's board, and nobody else", async () => {
    const seen = await boards(as.staff1).teamBoard(ALPHA);
    expect(seen.me).toBeNull();
    expect(seen.people.length).toBeGreaterThan(1);
    expect(fold(seen.steps).notes.n1?.text).toBe("Ask Zendesk sales");
    // Another course's staff, and another team's student, read none of it.
    expect(await boards(as.staff2).stepsAfter(ALPHA, 0)).toEqual([]);
    expect(await boards(as.jt).stepsAfter(ALPHA, 0)).toEqual([]);
  });

  it("[W1-db] refuses a step on another team's board, and from the teaching team", async () => {
    await expect(boards(as.jt).add(ALPHA, { kind: "add", note: "x", col: IDEAS, text: "Not my team" })).rejects.toBeInstanceOf(BoardAccessError);
    await expect(boards(as.staff1).add(ALPHA, { kind: "add", note: "x", col: IDEAS, text: "Staff" })).rejects.toBeInstanceOf(BoardAccessError);
  });

  it("[W1-db] tells a teammate's open board when a step lands, once it says it is listening", async () => {
    let live!: () => void;
    const listening = new Promise<void>((r) => (live = r));
    const heard = new Promise<boolean>((resolve) => {
      const off = boards(as.ml).watch(
        ALPHA,
        () => {
          off();
          resolve(true);
        },
        live,
      );
      setTimeout(() => resolve(false), 20_000);
    });
    // Not a guess at how long joining takes: on a cold start it can be seconds.
    await listening;
    await boards(as.ba).add(ALPHA, { kind: "add", note: "n2", col: IDEAS, text: "Live" });
    expect(await heard).toBe(true);
  }, 30_000);
});
