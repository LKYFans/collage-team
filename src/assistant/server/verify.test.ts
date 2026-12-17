// The verifiers ask the database, as the instructor, whether the class has
// the Instructor AI helper bucket on (0067), and pass the answer on for the
// handlers to refuse with (aiVerdict).

import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  bucketOn: true as unknown,
  rpc: vi.fn(),
  courseOwner: "u1",
  activityCourse: "c9",
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1", email: "kelly@x.edu" } }, error: null }) },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () =>
            table === "courses"
              ? { data: { id: "c1", owner_id: db.courseOwner }, error: null }
              : { data: { course_id: db.activityCourse }, error: null },
        }),
      }),
    }),
    rpc: db.rpc,
  }),
}));

import { supabaseActivityVerifier, supabaseVerifier } from "./verify";

beforeEach(() => {
  db.bucketOn = true;
  db.rpc.mockReset();
  db.rpc.mockImplementation(async (name: string) => {
    if (name === "bucket_on") return { data: db.bucketOn, error: null };
    if (name === "my_ai_access") return { data: "unlisted", error: null };
    if (name === "owns_activity") return { data: true, error: null };
    return { data: null, error: { message: `no ${name}` } };
  });
});

describe("supabaseVerifier", () => {
  it("passes on whether the class has the AI helper bucket", async () => {
    const verify = supabaseVerifier("https://db.test", "anon");
    db.bucketOn = false;
    expect(await verify("token", "c1")).toMatchObject({ ok: true, classOn: false });
    expect(db.rpc).toHaveBeenCalledWith("bucket_on", { cid: "c1", bid: "instructor_ai" });
    db.bucketOn = true;
    expect(await verify("token", "c1")).toMatchObject({ ok: true, classOn: true });
  });
});

describe("supabaseActivityVerifier", () => {
  it("asks about the activity's class", async () => {
    const verify = supabaseActivityVerifier("https://db.test", "anon");
    db.bucketOn = false;
    expect(await verify("token", "a1")).toMatchObject({ ok: true, classOn: false });
    expect(db.rpc).toHaveBeenCalledWith("bucket_on", { cid: "c9", bid: "instructor_ai" });
  });
});
