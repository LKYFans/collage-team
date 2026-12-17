// Where an account's classes come from now (0069): an admin makes them, the
// account claims them on sign-in, and nothing is created for anyone. And a
// student in more than one class opens the one they last picked.

import { beforeEach, describe, expect, it, vi } from "vitest";

/** Rows each table answers with; filters are not modelled. */
let tables: Record<string, unknown[]> = {};
let rpc: { data: unknown; error: { message: string } | null } = { data: 0, error: null };
const calls: string[] = [];
const inserts: string[] = [];

function client() {
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) },
    rpc: vi.fn(async (name: string) => {
      calls.push(`rpc:${name}`);
      return rpc;
    }),
    from(table: string) {
      const answer = () => {
        calls.push(`read:${table}`);
        return { data: tables[table] ?? [], error: null };
      };
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        insert: () => {
          inserts.push(table);
          return chain;
        },
        range: async () => answer(),
        then: <T>(resolve: (v: ReturnType<typeof answer>) => T) => Promise.resolve(answer()).then(resolve),
      };
      return chain;
    },
  };
}

vi.mock("@/lib/supabaseClient", () => ({
  requireSupabase: () => client(),
  isSupabaseConfigured: true,
}));

const { claimMyClasses, loadOwnedClasses } = await import("./data");
const { getEnrolment } = await import("./studentData");

const course = (id: string, owner: string, code: string | null, created = "2026-09-01") => ({
  id,
  owner_id: owner,
  name: `Class ${id}`,
  code,
  term: "Fall",
  created_at: created,
});

beforeEach(() => {
  tables = {};
  rpc = { data: 0, error: null };
  calls.length = 0;
  inserts.length = 0;
});

describe("claiming classes", () => {
  it("returns how many it claimed", async () => {
    rpc = { data: 2, error: null };
    expect(await claimMyClasses()).toBe(2);
  });

  it("never stops a sign-in: a database without 0069 claims nothing", async () => {
    rpc = { data: null, error: { message: "Could not find the function public.claim_my_classes" } };
    expect(await claimMyClasses()).toBe(0);
  });
});

describe("an instructor's classes", () => {
  it("claims first, then reads only the classes they own, and makes none", async () => {
    tables.courses = [course("a", "u1", "BIO"), course("b", "someone else", "CHEM"), course("c", "u1", null)];
    const got = await loadOwnedClasses();
    expect(got.map((c) => c.id)).toEqual(["c", "a"]);
    expect(calls.filter((c) => c === "rpc:claim_my_classes" || c === "read:courses")).toEqual([
      "rpc:claim_my_classes",
      "read:courses",
    ]);
    expect(inserts).toEqual([]);
  });

  it("is an empty list, not two AP 50 courses, for a new account", async () => {
    tables.courses = [];
    expect(await loadOwnedClasses()).toEqual([]);
    expect(inserts).toEqual([]);
  });
});

describe("a student in more than one class", () => {
  const row = (id: string, courseId: string, created: string) => ({
    id,
    course_id: courseId,
    name: "Ada",
    user_id: "u1",
    position: 0,
    email: null,
    avatar_tint: null,
    created_at: created,
  });

  beforeEach(() => {
    tables.students = [row("s1", "c1", "2026-09-01"), row("s2", "c2", "2026-10-01")];
    tables.courses = [course("c1", "t", "BIO"), course("c2", "t", "CHEM")];
  });

  it("opens the first class they joined, and lists both", async () => {
    const e = await getEnrolment();
    expect(e?.course.id).toBe("c1");
    expect(e?.student.id).toBe("s1");
    expect(e?.classes?.map((c) => c.id)).toEqual(["c1", "c2"]);
  });

  it("opens the class they picked", async () => {
    const e = await getEnrolment("c2");
    expect(e?.course.id).toBe("c2");
    expect(e?.student.id).toBe("s2");
  });

  it("falls back to the first when the picked class isn't theirs any more", async () => {
    expect((await getEnrolment("gone"))?.course.id).toBe("c1");
  });
});
