// Student progress: each student's items are the gradebook's cells for what
// they can see now, their grade is the gradebook's Total, and their drafts,
// notes and questions to the tutor are added up from class_work_counts.

import { describe, expect, it } from "vitest";
import { ALL_ACTIVE } from "@/buckets/active";
import type { BucketId } from "@/buckets/types";
import type { Activity } from "@/checkins/types";
import type { FacultyData } from "./FacultyApp";
import { studentPercents, type CellState } from "./model";
import {
  BEHIND_AT,
  progressOf,
  sortProgress,
  standingOf,
  type StudentProgress,
} from "./progressModel";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const PAST = "2026-12-01T12:00:00Z";
const FUTURE = "2026-12-20T12:00:00Z";

const act = (over: Partial<Activity> & { id: string }): Activity =>
  ({
    course_id: "c1",
    type: "assignment",
    scope: null,
    title: over.id.toUpperCase(),
    position: 0,
    opens_at: null,
    due_at: null,
    individual_due_at: null,
    team_due_at: null,
    ...over,
  }) as unknown as Activity;

// a1, a2: past due. a3: due later. a4: hidden until later. a5: a team
// assignment. a6: live questions.
const activities = [
  act({ id: "a1", week: 1, due_at: PAST }),
  act({ id: "a2", week: 2, due_at: PAST, position: 1 }),
  act({ id: "a3", week: 3, due_at: FUTURE }),
  act({ id: "a4", week: 3, due_at: PAST, opens_at: FUTURE, position: 1 }),
  act({ id: "a5", week: 2, due_at: PAST, team_due_at: PAST, scope: "team" }),
  act({ id: "a6", week: 2, type: "live", position: 2 }),
];

const roster = [
  { id: "s1", name: "Ada", avatar_tint: null },
  { id: "s2", name: "Ben", avatar_tint: null },
  { id: "s3", name: "Cy", avatar_tint: null },
];

function data(over: Partial<FacultyData> = {}): FacultyData {
  return {
    course: { id: "c1", live_week: 3 },
    weeks: [],
    stats: new Map(),
    activities,
    roster,
    teams: [{ id: "t1", name: "Team 1", members: [roster[0], roster[1]] }],
    checkIns: [
      { id: "ci1", activity_id: "a1", kind: "individual", max_points: 10 },
      { id: "ci2", activity_id: "a2", kind: "individual", max_points: 10 },
      { id: "ci3", activity_id: "a3", kind: "individual", max_points: 10 },
      { id: "ci4", activity_id: "a4", kind: "individual", max_points: 10 },
      { id: "ci5", activity_id: "a5", kind: "team", max_points: 10 },
      { id: "ci6", activity_id: "a6", kind: "individual", max_points: 10 },
    ],
    results: [
      { id: "r1", check_in_id: "ci1", student_id: "s1", team_id: null, status: "scored", score: 8, is_ci: false },
      { id: "r2", check_in_id: "ci2", student_id: "s1", team_id: null, status: "submitted", score: null, is_ci: false },
      { id: "r3", check_in_id: "ci3", student_id: "s2", team_id: null, status: "excused", score: null, is_ci: false },
      // Graded, then hidden again: in the gradebook's Total, not in the items.
      { id: "r4", check_in_id: "ci4", student_id: "s1", team_id: null, status: "scored", score: 10, is_ci: false },
      { id: "r5", check_in_id: "ci5", student_id: null, team_id: "t1", status: "scored", score: 6, is_ci: false },
    ],
    buckets: new Set([...ALL_ACTIVE].filter((b) => b !== "live_questions")),
    // The standard rules: late once the due date has passed.
    rules: new Set(),
    ...over,
  } as unknown as FacultyData;
}

const counts = [
  { activity_id: "a1", student_id: "s1", drafts: 3, notes: 1, questions: 2 },
  { activity_id: "a2", student_id: "s1", drafts: 1, notes: 0, questions: 0 },
  { activity_id: "a1", student_id: "s2", drafts: 0, notes: 0, questions: 1 },
  // On the hidden one: not on the page, so not in the totals.
  { activity_id: "a4", student_id: "s1", drafts: 5, notes: 5, questions: 5 },
];

const byName = (rows: StudentProgress[], name: string) => rows.find((r) => r.student.name === name)!;
const items = (r: StudentProgress) => r.items.map((i) => `${i.activity.id}:${i.cell.state}`);

describe("progressOf", () => {
  const rows = progressOf(data(), counts, NOW);

  it("lists what each student can see now, newest week first, as the gradebook marks it", () => {
    expect(items(byName(rows, "Ada"))).toEqual(["a3:not_started", "a5:graded", "a2:turned_in", "a1:graded"]);
    expect(items(byName(rows, "Ben"))).toEqual(["a3:excused", "a5:graded", "a2:late", "a1:late"]);
  });

  it("leaves out what's hidden and what belongs to a bucket that's off", () => {
    const ids = rows.flatMap((r) => r.items.map((i) => i.activity.id));
    expect(ids).not.toContain("a4");
    expect(ids).not.toContain("a6");
    const withLive = progressOf(data({ buckets: ALL_ACTIVE }), [], NOW);
    expect(items(byName(withLive, "Ada"))).toContain("a6:not_started");
  });

  it("reads a team assignment from the student's team, and skips it for a student on none", () => {
    const team = byName(rows, "Ben").items.find((i) => i.activity.id === "a5")!;
    expect(team.team?.name).toBe("Team 1");
    expect(team.cell.score).toBe(6);
    expect(byName(rows, "Ada").items.find((i) => i.activity.id === "a1")!.team).toBeNull();
    expect(items(byName(rows, "Cy"))).toEqual(["a3:not_started", "a2:late", "a1:late"]);
  });

  it("uses the frozen teams an activity was done with, not today's", () => {
    const frozen = new Map([["a5", [{ id: "t9", name: "Old team", members: [roster[2]] }]]]);
    const later = progressOf(data({ frozenTeams: frozen } as Partial<FacultyData>), [], NOW);
    expect(byName(later, "Cy").items.find((i) => i.activity.id === "a5")?.team?.name).toBe("Old team");
    expect(byName(later, "Ada").items.find((i) => i.activity.id === "a5")).toBeUndefined();
  });

  it("adds up where things stand", () => {
    const pick = (r: StudentProgress) => [r.done, r.late, r.upcoming, r.excused];
    expect(pick(byName(rows, "Ada"))).toEqual([3, 0, 1, 0]);
    expect(pick(byName(rows, "Ben"))).toEqual([1, 2, 0, 1]);
    expect(pick(byName(rows, "Cy"))).toEqual([0, 2, 1, 0]);
  });

  it(`is falling behind at ${BEHIND_AT} or more late`, () => {
    expect(rows.map((r) => r.behind)).toEqual([false, true, true]);
    const oneLate = progressOf(
      data({ results: [...data().results, { id: "x", check_in_id: "ci2", student_id: "s2", team_id: null, status: "submitted", score: null, is_ci: false }] } as Partial<FacultyData>),
      [],
      NOW,
    );
    expect(byName(oneLate, "Ben").late).toBe(1);
    expect(byName(oneLate, "Ben").behind).toBe(false);
  });

  it("has the gradebook's Total as the grade, hidden work included", () => {
    const d = data();
    const total = studentPercents(d.activities, d.roster, d.checkIns, d.results);
    expect(rows.map((r) => r.percent)).toEqual(roster.map((s) => total.get(s.id)));
    expect(byName(rows, "Ada").percent).toBe(90);
    expect(byName(rows, "Ben").percent).toBeNull();
  });

  it("adds up drafts, notes and questions on the items shown", () => {
    const pick = (r: StudentProgress) => [r.drafts, r.notes, r.questions];
    expect(pick(byName(rows, "Ada"))).toEqual([4, 1, 2]);
    expect(pick(byName(rows, "Ben"))).toEqual([0, 0, 1]);
    expect(pick(byName(rows, "Cy"))).toEqual([0, 0, 0]);
    const a1 = byName(rows, "Ada").items.find((i) => i.activity.id === "a1")!;
    expect([a1.drafts, a1.notes, a1.questions]).toEqual([3, 1, 2]);
  });

  it("follows the class's rules for late: with AP 50's, an earlier week is late whatever its date", () => {
    const undated = activities.map((a) => ({ ...a, due_at: null, team_due_at: null }));
    const standard = progressOf(data({ activities: undated }), [], NOW);
    expect(byName(standard, "Cy").late).toBe(0);
    const ap50 = progressOf(data({ activities: undated, rules: new Set(["ap50.earlier_weeks_late"]) } as Partial<FacultyData>), [], NOW);
    expect(byName(ap50, "Cy").late).toBe(2);
  });

  it("leaves out an activity with nothing to hand in to yet", () => {
    const more = data({ activities: [...activities, act({ id: "a7", week: 1, due_at: PAST })] });
    expect(progressOf(more, [], NOW).flatMap((r) => r.items.map((i) => i.activity.id))).not.toContain("a7");
  });

  it("reads late as of the time given", () => {
    const before = progressOf(data(), [], Date.parse("2026-11-01T12:00:00Z"));
    expect(byName(before, "Ben").late).toBe(0);
    expect(items(byName(before, "Ben"))).toContain("a1:not_started");
  });

  it("names each item's week as the gradebook does", () => {
    expect(byName(rows, "Ada").items.map((i) => i.week)).toEqual(["Week 3", "Week 2", "Week 2", "Week 1"]);
  });
});

describe("standingOf", () => {
  it("counts handed-in work as done, late as late, not started as to come", () => {
    const all: Record<CellState, string | null> = {
      graded: "done",
      turned_in: "done",
      complete: "done",
      not_complete: "done",
      discussing: "done",
      late: "late",
      not_started: "upcoming",
      excused: "excused",
      na: null,
    };
    for (const [state, want] of Object.entries(all)) expect([state, standingOf(state as CellState)]).toEqual([state, want]);
  });
});

describe("sortProgress", () => {
  const row = (name: string, late: number, percent: number | null) =>
    ({ student: { name }, late, percent }) as unknown as StudentProgress;
  const rows = [row("Cy", 1, 70), row("Ada", 0, null), row("Ben", 3, 50), row("Dee", 1, 70)];
  const names = (rs: StudentProgress[]) => rs.map((r) => r.student.name);

  it("by name", () => expect(names(sortProgress(rows, "name"))).toEqual(["Ada", "Ben", "Cy", "Dee"]));
  it("most late first, ties as they were", () => expect(names(sortProgress(rows, "late"))).toEqual(["Ben", "Cy", "Dee", "Ada"]));
  it("lowest grade first, no grade last", () => expect(names(sortProgress(rows, "grade"))).toEqual(["Ben", "Cy", "Dee", "Ada"]));
  it("doesn't change the list it's given", () => {
    sortProgress(rows, "name");
    expect(names(rows)).toEqual(["Cy", "Ada", "Ben", "Dee"]);
  });
});

it("BucketId has student_progress", () => {
  const id: BucketId = "student_progress";
  expect(ALL_ACTIVE.has(id)).toBe(true);
});
