// @vitest-environment node
// Projects (@/projects/data) on a seeded LOCAL Supabase: the functions the
// faculty and student screens call, signed in as each kind of person, against
// the real tables, rules and triggers (0059, 0062, 0063, 0067). It follows
// the demo video's Demo Day: the instructor builds the MG486 panel, judges
// grade, a missed requirement caps a score, results are released, and each
// student reads only their own team's.
//
// The people are the Trace demo seed's (supabase/seed/trace_demo.sql):
// staff1 owns MG486; ba (Team Alpha) and jt (Team Beta) are its students;
// staff2 owns another course and rk is that course's student. A TF account,
// pj-tf@trace.test, is made here and put on MG486's TF list.
//
// Without a local database (src/trace/testing/localDb.ts) the suite shows as
// skipped, never as passed: `npm run eval:trace` reports P1-db "skipped".

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { SEED_PASSWORD, SEED_PATH, emailOf, seedId } from "../../scripts/trace-seed";
import { localTraceDb } from "../trace/testing/localDb";
import { panelCategories } from "./defaults";
import { teamResult } from "./model";
import type { GradingKey, ProjectCategory, ProjectSnapshot } from "./types";

// Every call in @/projects/data asks requireSupabase() for its client: here,
// whoever the test is acting as.
const acting = vi.hoisted(() => ({ client: null as SupabaseClient | null }));
vi.mock("@/lib/supabaseClient", () => ({
  isSupabaseConfigured: true,
  supabase: null,
  requireSupabase: () => {
    if (!acting.client) throw new Error("No one is signed in in this test.");
    return acting.client;
  },
}));

const data = await import("./data");

const db = localTraceDb();
const MG486 = seedId("course", "mg486");
const ALPHA = seedId("team", "alpha");
const BETA = seedId("team", "beta");
const TF_EMAIL = "pj-tf@trace.test";

function psql(sql: string): string {
  return execFileSync("psql", [db!.dbUrl, "-q", "-tA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" }).trim();
}

function reseed(): void {
  execFileSync("psql", [db!.dbUrl, "-q", "-v", "ON_ERROR_STOP=1", "-f", join(process.cwd(), SEED_PATH)], { stdio: ["ignore", "ignore", "pipe"] });
}

async function signIn(email: string, password = SEED_PASSWORD): Promise<SupabaseClient> {
  const c = createClient(db!.url, db!.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in as ${email} failed: ${error.message}`);
  return c;
}

/** The TF's account, made once; the seed leaves accounts it didn't make alone. */
async function tfAccount(): Promise<SupabaseClient> {
  const admin = createClient(db!.url, db!.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await admin.auth.admin.createUser({ email: TF_EMAIL, password: SEED_PASSWORD, email_confirm: true });
  if (error && !/already/i.test(error.message)) throw error;
  return signIn(TF_EMAIL);
}

const people: Record<"owner" | "tf" | "ba" | "jt" | "otherOwner" | "otherStudent", SupabaseClient> = {} as never;

/** Run `fn` signed in as `who`. Calls never overlap, so the client can't change under one. */
async function as<T>(who: keyof typeof people, fn: () => Promise<T>): Promise<T> {
  acting.client = people[who];
  try {
    return await fn();
  } finally {
    acting.client = null;
  }
}

/** Fails unless `fn` is refused, with wording that matches `why`. */
async function refused(fn: () => Promise<unknown>, why: RegExp): Promise<string> {
  let message = "";
  try {
    await fn();
  } catch (e) {
    message = String((e as Error)?.message ?? e);
  }
  expect(message, "expected the database to refuse this").not.toBe("");
  expect(message).toMatch(why);
  return message;
}

/** `p`, or a failure saying `what` once `ms` pass without it. */
async function within(p: Promise<void>, ms: number, what: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(what)), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

const byName = (snap: ProjectSnapshot, name: string): ProjectCategory => {
  const c = snap.categories.find((x) => x.name === name);
  if (!c) throw new Error(`No category "${name}"`);
  return c;
};

const CRITERIA = [
  "Framework application",
  "Grounding and provenance",
  "Honesty under uncertainty",
  "Robustness under questioning",
  "Design rationale and ethics",
];
const CITATION = "No fabricated or misattributed citation";
const AUDIT = "AI audit flags";

/** Fill a whole sheet: a score and a reason for every criterion, every requirement met unless `notMet`. */
async function gradeAll(snap: ProjectSnapshot, k: GradingKey, scores: Record<string, number>, notMet: string[] = []): Promise<void> {
  for (const c of snap.categories) {
    if (c.kind === "scale") await data.saveScore(k, c.id, { score: scores[c.name] ?? 3, reason: `Why ${c.name}: seen in the defence.` });
    if (c.kind === "check") {
      const met = !notMet.includes(c.name);
      await data.saveScore(k, c.id, { score: null, reason: met ? "" : "Not met: a citation the team couldn't trace.", met });
    }
  }
}

describe.skipIf(!db)("Projects on a local database", () => {
  let projectId = "";
  let snap: ProjectSnapshot;
  const alpha1 = (): GradingKey => ({ projectId, teamId: ALPHA, slot: 1 });
  const alpha2 = (): GradingKey => ({ projectId, teamId: ALPHA, slot: 2 });
  const beta1 = (): GradingKey => ({ projectId, teamId: BETA, slot: 1 });

  beforeAll(async () => {
    reseed();
    people.owner = await signIn(emailOf("staff1"));
    people.ba = await signIn(emailOf("ba"));
    people.jt = await signIn(emailOf("jt"));
    people.otherOwner = await signIn(emailOf("staff2"));
    people.otherStudent = await signIn(emailOf("rk"));
    people.tf = await tfAccount();
    psql(
      `insert into course_tfs (course_id, name, email, user_id)
       select '${MG486}', 'Dan (TF)', '${TF_EMAIL}', id from auth.users where email = '${TF_EMAIL}'`,
    );
  }, 60_000);

  it("the instructor makes Demo Day from the MG486 panel template, and it reads back as saved", async () => {
    const project = await as("owner", () =>
      data.createProject({ courseId: MG486, title: "Demo Day", gradersPerTeam: 3, position: 0 }, panelCategories()),
    );
    projectId = project.id;
    snap = (await as("owner", () => data.loadProject(projectId)))!;
    expect(snap.project.title).toBe("Demo Day");
    expect(snap.project.graders_per_team).toBe(3);
    expect(snap.project.released_at).toBeNull();

    const kinds = snap.categories.map((c) => c.kind);
    expect(kinds.filter((k) => k === "scale")).toHaveLength(5);
    expect(kinds.filter((k) => k === "check")).toHaveLength(7);
    expect(kinds.filter((k) => k === "note")).toHaveLength(5);
    expect(snap.categories.map((c) => c.name)).toEqual(panelCategories().map((c) => c.name));
    for (const name of CRITERIA) expect(byName(snap, name).weight).toBe(20);
    expect(byName(snap, AUDIT).staff_only).toBe(true);
    // The citation rule caps grounding at Pass (2), pointing at the saved row.
    const citation = byName(snap, CITATION);
    expect(citation.caps_category).toBe(byName(snap, "Grounding and provenance").id);
    expect(citation.cap_score).toBe(2);

    const list = await as("owner", () => data.listProjects(MG486));
    expect(list.projects.map((p) => p.title)).toEqual(["Demo Day"]);
    expect(list.categoryCount.get(projectId)).toBe(17);
  });

  it("staff of another course see nothing of it, and a student sees the project but no rubric before release", async () => {
    expect((await as("otherOwner", () => data.listProjects(MG486))).projects).toEqual([]);
    expect(await as("otherOwner", () => data.loadProject(projectId))).toBeNull();
    const mine = await as("ba", () => data.listStudentProjects(MG486));
    expect(mine.map((p) => p.project.title)).toEqual(["Demo Day"]);
    expect(mine[0].categories).toEqual([]);
    expect(await as("ba", () => data.myProjectResults(projectId))).toEqual({ released: false });
    // Straight at the tables: nothing.
    const { data: rows } = await people.ba.from("project_gradings").select("*").eq("project_id", projectId);
    expect(rows ?? []).toEqual([]);
  });

  it("only the instructor edits the rubric or releases; students and other staff can't grade", async () => {
    await as("tf", () => data.updateProject(projectId, { title: "Renamed by the TF" }));
    await as("otherOwner", () => data.updateProject(projectId, { title: "Renamed by an outsider" }));
    expect((await as("owner", () => data.loadProject(projectId)))!.project.title).toBe("Demo Day");
    await refused(() => as("tf", () => data.setProjectReleased(projectId, true)), /Only the instructor/);
    await refused(() => as("ba", () => data.saveGraderName(alpha1(), "Ben")), /.+/);
    await refused(() => as("otherOwner", () => data.saveGraderName(alpha1(), "Mallory")), /.+/);
    expect((await as("owner", () => data.loadProject(projectId)))!.gradings).toEqual([]);
  });

  it("the instructor says what the project is about (0073); a blank clears it; nobody else writes it", async () => {
    const about = "Teams advise a software company on pricing generative AI.";
    await as("owner", () => data.updateProject(projectId, { description: `  ${about}  ` }));
    expect((await as("owner", () => data.loadProject(projectId)))!.project.description).toBe(about);
    await as("tf", () => data.updateProject(projectId, { description: "Written by the TF" }));
    await as("otherOwner", () => data.updateProject(projectId, { description: "Written by an outsider" }));
    expect((await as("owner", () => data.loadProject(projectId)))!.project.description).toBe(about);
    await as("owner", () => data.updateProject(projectId, { description: "   " }));
    expect((await as("owner", () => data.loadProject(projectId)))!.project.description).toBe("");
  });

  it("a grading saves as it's typed and can't be marked done until every criterion and requirement is answered", async () => {
    await as("owner", async () => {
      await data.saveGraderName(alpha1(), "Youngjin");
      const robust = byName(snap, "Robustness under questioning");
      const saved = await data.saveScore(alpha1(), robust.id, { score: 5, reason: "Took Team Beta's attack on 2028 head on." });
      expect(saved.score).toBe(5);
      await refused(() => data.setGradingDone(alpha1(), true), /reason|requirement|score|finish/i);
    });
    // A second grader's copy reads what the first has typed so far.
    const seen = (await as("tf", () => data.loadProject(projectId)))!;
    expect(seen.gradings.find((g) => g.team_id === ALPHA && g.slot === 1)?.grader_name).toBe("Youngjin");
    expect(seen.scores.find((s) => s.category_id === byName(snap, "Robustness under questioning").id)?.reason).toMatch(/2028/);

    await as("owner", async () => {
      await gradeAll(snap, alpha1(), {
        "Framework application": 4,
        "Grounding and provenance": 4,
        "Honesty under uncertainty": 3,
        "Robustness under questioning": 5,
        "Design rationale and ethics": 4,
      });
      await data.saveScore(alpha1(), byName(snap, AUDIT).id, { score: null, reason: "Agent flagged one quote; it came from the interview notes." });
      const done = await data.setGradingDone(alpha1(), true);
      expect(done.done_at).not.toBeNull();
    });
  });

  it("the team's score counts done gradings only, weighted 20% a criterion", async () => {
    // (4+4+3+5+4) / 25 = 80%.
    let s = (await as("owner", () => data.loadProject(projectId)))!;
    expect(teamResult(s, ALPHA).percent).toBeCloseTo(80, 5);

    // The TF starts a second grading: until it's done, the score doesn't move.
    await as("tf", async () => {
      await data.saveGraderName(alpha2(), "Dan (TF)");
      await data.saveScore(alpha2(), byName(snap, "Framework application").id, { score: 2, reason: "Thin on the course's terms." });
    });
    s = (await as("owner", () => data.loadProject(projectId)))!;
    expect(teamResult(s, ALPHA).graders).toBe(1);
    expect(teamResult(s, ALPHA).percent).toBeCloseTo(80, 5);

    await as("tf", async () => {
      await gradeAll(snap, alpha2(), {
        "Framework application": 2,
        "Grounding and provenance": 4,
        "Honesty under uncertainty": 3,
        "Robustness under questioning": 4,
        "Design rationale and ethics": 4,
      });
      await data.setGradingDone(alpha2(), true);
    });
    // Averages 3, 4, 3, 4.5, 4 → 18.5 / 25 = 74%.
    s = (await as("owner", () => data.loadProject(projectId)))!;
    expect(teamResult(s, ALPHA).graders).toBe(2);
    expect(teamResult(s, ALPHA).percent).toBeCloseTo(74, 5);
    expect(teamResult(s, ALPHA).checks.get(byName(snap, CITATION).id)).toEqual({ met: 2, notMet: 0 });
  });

  it("a requirement that isn't met caps its criterion, in the database, before and after done", async () => {
    const grounding = byName(snap, "Grounding and provenance");
    await as("owner", async () => {
      await data.saveGraderName(beta1(), "Youngjin");
      await gradeAll(snap, beta1(), Object.fromEntries(CRITERIA.map((c) => [c, 5])), [CITATION]);
      await refused(() => data.setGradingDone(beta1(), true), /at most 2/);
      await data.saveScore(beta1(), grounding.id, { score: 2, reason: "Capped: one citation couldn't be traced." });
      await data.setGradingDone(beta1(), true);
      // Done, and the cap still holds.
      await refused(() => data.saveScore(beta1(), grounding.id, { score: 5, reason: "Changed my mind." }), /at most 2|marked done/);
    });
    const s = (await as("owner", () => data.loadProject(projectId)))!;
    // 5 + 2 + 5 + 5 + 5 = 22 / 25 = 88%.
    expect(teamResult(s, BETA).percent).toBeCloseTo(88, 5);
    expect(teamResult(s, BETA).checks.get(byName(snap, CITATION).id)).toEqual({ met: 0, notMet: 1 });
  });

  it("a done grading can't be cleared or given back; an untouched slot can, and only under its own name", async () => {
    await as("owner", async () => {
      await refused(() => data.clearGrading(alpha1()), /marked done/);
      expect(await data.releaseGrading(alpha1())).toBe(false);
      const slot3: GradingKey = { projectId, teamId: BETA, slot: 3 };
      await data.saveGraderName(slot3, "Sarah K. (guest judge)");
      expect(await data.releaseGrading(slot3, "Someone else")).toBe(false);
      expect(await data.releaseGrading(slot3, "Sarah K. (guest judge)")).toBe(true);
    });
    const s = (await as("owner", () => data.loadProject(projectId)))!;
    expect(s.gradings.some((g) => g.team_id === BETA && g.slot === 3)).toBe(false);
  });

  it("released: each student reads their own team's done gradings, graders numbered not named, never a judges-only note", async () => {
    const released = await as("owner", () => data.setProjectReleased(projectId, true));
    expect(released.released_at).not.toBeNull();

    const ben = await as("ba", () => data.myProjectResults(projectId));
    if (!ben.released || !ben.team) throw new Error(`Ben sees no results: ${JSON.stringify(ben)}`);
    expect(ben.team.id).toBe(ALPHA);
    expect(ben.graders).toBe(2);
    const auditId = byName(snap, AUDIT).id;
    expect(ben.scores.some((s) => s.category_id === auditId)).toBe(false);
    expect(ben.scores.filter((s) => s.category_id === byName(snap, "Robustness under questioning").id).map((s) => s.score).sort()).toEqual([4, 5]);
    const raw = JSON.stringify(ben);
    expect(raw).not.toMatch(/Youngjin|Dan \(TF\)|interview notes/);

    // The rubric now shows, without the judges-only categories.
    const rubric = (await as("ba", () => data.listStudentProjects(MG486)))[0].categories;
    expect(rubric.length).toBe(snap.categories.filter((c) => !c.staff_only).length);
    expect(rubric.some((c) => c.staff_only || c.name === AUDIT)).toBe(false);

    const jo = await as("jt", () => data.myProjectResults(projectId));
    if (!jo.released || !jo.team) throw new Error(`Jo sees no results: ${JSON.stringify(jo)}`);
    expect(jo.team.id).toBe(BETA);
    expect(jo.scores.find((s) => s.category_id === byName(snap, "Grounding and provenance").id)?.score).toBe(2);
    expect(jo.scores.find((s) => s.category_id === byName(snap, CITATION).id)?.met).toBe(false);

    // A student of another course reads nothing of it.
    const outsider = await as("otherStudent", () => data.myProjectResults(projectId)).catch((e: Error) => ({ error: e.message }));
    expect(JSON.stringify(outsider)).not.toMatch(/Team Alpha|Team Beta|"score"/);

    await as("owner", () => data.setProjectReleased(projectId, false));
    expect(await as("ba", () => data.myProjectResults(projectId))).toEqual({ released: false });
  });

  it("a grader's open copy hears another grader's writes as they happen", async () => {
    let live!: () => void;
    const listening = new Promise<void>((r) => (live = r));
    let changed!: () => void;
    const heard = new Promise<void>((r) => (changed = r));
    const stop = await as("owner", async () => data.watchProject(projectId, () => changed(), () => live()));
    try {
      // Not a guess at how long joining takes: on a cold start it can be
      // seconds after SUBSCRIBED before changes flow, and the server says when.
      await within(listening, 15_000, "The open copy wasn't listening within 15 s");
      await as("tf", () => data.saveGraderName({ projectId, teamId: BETA, slot: 2 }, "Dan (TF)"));
      await within(heard, 15_000, "No live update within 15 s");
    } finally {
      // Unsubscribing asks for the client again: the owner's, whose channel it is.
      await as("owner", async () => stop());
    }
  }, 40_000);

  it("a TF can't grade once the instructor turns TF grading off", async () => {
    psql(`update courses set tf_can_grade = false where id = '${MG486}'`);
    await refused(
      () => as("tf", () => data.saveScore({ projectId, teamId: BETA, slot: 2 }, byName(snap, "Framework application").id, { score: 3, reason: "x" })),
      /.+/,
    );
    psql(`update courses set tf_can_grade = true where id = '${MG486}'`);
  });
});
