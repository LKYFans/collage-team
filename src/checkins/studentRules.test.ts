// A student's list is built with their class's rules (0068): whether an
// Amplify's individual half is answered on Amplify, and whether hand-ins
// close at the deadline. Off, the class gets the standard behaviour.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_RULES, type ClassRules } from "@/classRules/active";

let tables: Record<string, unknown[]> = {};
let paged = new Set<string>();

function client() {
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) },
    from(table: string) {
      const answer = () => ({ data: tables[table] ?? [], error: null });
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        range: async () => {
          if (paged.has(table)) return { data: [], error: null };
          paged.add(table);
          return answer();
        },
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

const { listAssignments } = await import("./studentData");

const me = { id: "s1", course_id: "c1", name: "Ada", user_id: "u1", position: 1, email: null, avatar_tint: null, created_at: "" };
const course = { id: "c1", name: "Physics 12", current_team_set_id: "set1" };
const team = { id: "t1", team_set_id: "set1", name: "Team 1", position: 0, created_at: "" };
const enrolment = (rules: ClassRules | undefined) => ({ student: me, course, team, teammates: [], rules }) as never;

beforeEach(() => {
  paged = new Set();
  tables = {
    activities: [
      { id: "amp", course_id: "c1", week: 1, title: "Amplify 1", type: "amplify", stage: 1, opens_at: null },
    ],
    check_ins: [
      { id: "ci-i", activity_id: "amp", kind: "individual", scale: "ci", max_points: null },
      { id: "ci-t", activity_id: "amp", kind: "team", scale: "ci", max_points: null },
    ],
    check_in_results: [],
    activity_rosters: [],
    hand_in_reopens: [],
    live_state: [],
    tutorial_absences: [],
  };
});

const amp = async (rules: ClassRules | undefined) => (await listAssignments(enrolment(rules)))[0];

describe("a student's list, with AP 50's rules", () => {
  it("says the Amplify is answered on Amplify, and hand-ins close", async () => {
    const a = await amp(ALL_RULES);
    expect(a.elsewhere).toBe("Amplify");
    expect(a.status).toBe("Answered elsewhere");
    expect(a.closes).toBe(true);
  });

  it("is the same before the class's rules are read", async () => {
    const a = await amp(undefined);
    expect(a.elsewhere).toBe("Amplify");
    expect(a.closes).toBe(true);
  });
});

describe("a student's list, without them", () => {
  it("has the Amplify handed in here, and hand-ins that stay open", async () => {
    const a = await amp(new Set());
    expect(a.elsewhere).toBeNull();
    expect(a.status).not.toBe("Answered elsewhere");
    expect(a.closes).toBe(false);
  });
});
