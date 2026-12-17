// Each class rule, on and off. On is AP 50 as it has always worked; off is
// what every other class gets (docs/ap50-rules.md).

import { describe, expect, it } from "vitest";
import type { ResultRow } from "@/checkins/data";
import { SCALE_LABEL } from "@/checkins/tutorial";
import { scopeOf, type Activity, type CheckIn } from "@/checkins/types";
import { autoCompletionParts, cellFor, comboTotal } from "@/faculty/model";
import { seedComboIfBlank } from "@/faculty/facultyData";
import { ALL_RULES, type ClassRules } from "./active";
import { AP50_KINDS, kindsForClass, newActivityKind } from "./ap50/activityKinds";
import { answeredElsewhere } from "./ap50/amplifyElsewhere";
import { checkInScoreNames } from "./ap50/checkinSheet";
import { oneCombinedPdf } from "./ap50/comboOnePdf";
import { closedInClass, handInsClose, openButLate } from "./common/handinsClose";
import type { RuleId } from "./types";

const NONE: ClassRules = new Set();
/** Every rule but one. */
const without = (id: RuleId): ClassRules => new Set([...ALL_RULES].filter((r) => r !== id));

const activity = (over: Partial<Activity> & Pick<Activity, "id" | "type">): Activity =>
  ({
    course_id: "c",
    week: 8,
    title: over.id,
    points_total: 5,
    question_count: 0,
    points_per_question: 0,
    completion: true,
    position: 0,
    dates_label: null,
    due_at: null,
    individual_due_at: null,
    team_due_at: null,
    ...over,
  }) as unknown as Activity;

const checkIn = (id: string, activityId: string, over: Partial<CheckIn> = {}): CheckIn =>
  ({ id, activity_id: activityId, kind: "individual", scale: "ci", max_points: null, ...over }) as unknown as CheckIn;

const result = (over: Partial<ResultRow> & Pick<ResultRow, "check_in_id">): ResultRow =>
  ({
    id: `r-${over.check_in_id}`,
    subject_type: "student",
    student_id: "s1",
    team_id: null,
    status: "scored",
    score: null,
    is_ci: true,
    ci_met: true,
    ...over,
  }) as unknown as ResultRow;

// ------------------------------------------------------------ activity kinds

describe("AP 50 activity kinds", () => {
  it("on: offers Challenge, Combo, Skills and Amplify, and a new activity is a Combo", () => {
    expect(kindsForClass(ALL_RULES)).toEqual([...AP50_KINDS]);
    expect(newActivityKind(ALL_RULES)).toEqual({ type: "combo", scope: null });
  });

  it("off: offers one kind, Assignment, made for each student until the instructor says otherwise", () => {
    expect(kindsForClass(NONE)).toEqual(["assignment"]);
    expect(newActivityKind(NONE)).toEqual({ type: "assignment", scope: "indiv" });
  });

  it("keeps an activity's own kind on offer, so opening the editor never changes it", () => {
    expect(kindsForClass(NONE, "combo")).toEqual(["combo", "assignment"]);
    expect(kindsForClass(ALL_RULES, "assignment")).toEqual(["assignment", ...AP50_KINDS]);
    // Live questions and team evaluations have pages of their own.
    expect(kindsForClass(NONE, "live")).toEqual(["assignment"]);
  });

  it("lets an Assignment's own scope decide who hands it in", () => {
    expect(scopeOf(activity({ id: "a", type: "assignment", scope: "team" }))).toBe("team");
    expect(scopeOf(activity({ id: "a", type: "assignment" }))).toBe("indiv");
    expect(scopeOf(activity({ id: "c", type: "challenge" }))).toBe("both");
  });

  it("grades a team Assignment per team and not per student", () => {
    const a = activity({ id: "a", type: "assignment", scope: "team" });
    const cis = [checkIn("ci-t", "a", { kind: "team" })];
    expect(cellFor(a, { kind: "student", id: "s1" }, cis, [], null, NONE).state).toBe("na");
    expect(cellFor(a, { kind: "team", id: "t1" }, cis, [], null, NONE).state).toBe("not_started");
  });
});

// ---------------------------------------------------------- amplify elsewhere

describe("Amplify is answered on Amplify", () => {
  it("on: an Amplify's individual half is answered on Amplify", () => {
    expect(answeredElsewhere("amplify", ALL_RULES)).toBe("Amplify");
    expect(answeredElsewhere("challenge", ALL_RULES)).toBeNull();
  });

  it("off: everything is handed in here", () => {
    expect(answeredElsewhere("amplify", without("ap50.amplify_elsewhere"))).toBeNull();
  });
});

// --------------------------------------------------------------- combo rubric

describe("Combo rubric filled in automatically", () => {
  it("off: a blank combo is left blank, and nothing is written", async () => {
    const blank = activity({ id: "cmb", type: "combo", completion: false, points_total: 0 });
    // Resolving false without a database is the point: with the rule on this
    // would go on to write the rubric.
    await expect(seedComboIfBlank(blank, true, without("ap50.combo_rubric"))).resolves.toBe(false);
  });
});

// ---------------------------------------------------------------- one PDF

describe("A Combo is one PDF", () => {
  it("on: a combo is one PDF; nothing else is", () => {
    expect(oneCombinedPdf({ type: "combo" }, ALL_RULES)).toBe(true);
    expect(oneCombinedPdf({ type: "challenge" }, ALL_RULES)).toBe(false);
  });

  it("off: a combo maps pages like everything else", () => {
    expect(oneCombinedPdf({ type: "combo" }, without("ap50.combo_one_pdf"))).toBe(false);
  });
});

// ------------------------------------------------------------ week worth 30

describe("A week is worth 30", () => {
  const TUT = activity({ id: "tut", type: "skills" });
  const CHAL = activity({ id: "chal", type: "challenge", position: 1 });
  const CMB = activity({ id: "combo", type: "combo", position: 2, completion: false, points_total: 20 });
  const WEEK = [TUT, CHAL, CMB];
  const CIS = [
    checkIn("ci-tut", "tut"),
    checkIn("ci-chal", "chal"),
    checkIn("ci-combo", "combo", { scale: "points", max_points: 20 }),
  ];

  it("on: the combo takes in the week's completions", () => {
    expect(autoCompletionParts(CMB, WEEK, CIS, ALL_RULES)).toHaveLength(2);
    expect(comboTotal(CMB, "s1", 14, WEEK, CIS, [], ALL_RULES)).not.toBeNull();
  });

  it("off: each activity is out of its own total", () => {
    const rules = without("ap50.week_worth_30");
    expect(autoCompletionParts(CMB, WEEK, CIS, rules)).toEqual([]);
    expect(comboTotal(CMB, "s1", 14, WEEK, CIS, [result({ check_in_id: "ci-tut" })], rules)).toBeNull();
  });
});

// ------------------------------------------------------- earlier weeks late

describe("Earlier weeks turn Late", () => {
  const NOW = Date.parse("2026-03-10T12:00:00Z");
  const student = { kind: "student" as const, id: "s1" };
  const cis = [checkIn("ci", "a")];

  it("on: missing work from a week before the live week is late, whatever its due date", () => {
    const a = activity({ id: "a", type: "combo", week: 3, due_at: "2026-04-01T00:00:00Z" });
    expect(cellFor(a, student, cis, [], 5, ALL_RULES, NOW).state).toBe("late");
    expect(cellFor(activity({ id: "a", type: "combo", week: 5 }), student, cis, [], 5, ALL_RULES, NOW).state).toBe(
      "not_started",
    );
  });

  it("off: late comes from the due date, and the live week says nothing", () => {
    const rules = without("ap50.earlier_weeks_late");
    const notDue = activity({ id: "a", type: "combo", week: 3, due_at: "2026-04-01T00:00:00Z" });
    const overdue = activity({ id: "a", type: "combo", week: 9, due_at: "2026-03-01T00:00:00Z" });
    const undated = activity({ id: "a", type: "combo", week: 1 });
    expect(cellFor(notDue, student, cis, [], 5, rules, NOW).state).toBe("not_started");
    expect(cellFor(overdue, student, cis, [], 5, rules, NOW).state).toBe("late");
    expect(cellFor(undated, student, cis, [], 5, rules, NOW).state).toBe("not_started");
  });

  it("off: a team's cell goes by the team deadline when there is one", () => {
    const rules = without("ap50.earlier_weeks_late");
    const a = activity({
      id: "a",
      type: "challenge",
      due_at: "2026-03-01T00:00:00Z",
      team_due_at: "2026-03-20T00:00:00Z",
    });
    const both = [checkIn("ci-i", "a"), checkIn("ci-t", "a", { kind: "team" })];
    expect(cellFor(a, { kind: "team", id: "t1" }, both, [], null, rules, NOW).state).toBe("not_started");
    expect(cellFor(a, student, both, [], null, rules, NOW).state).toBe("late");
  });
});

// ----------------------------------------------------------- check-in sheet

describe("AP 50's check-in sheet", () => {
  it("on: AP 50's two scores, whatever the class named", () => {
    expect(checkInScoreNames({ checkin_scores: ["Clarity", "Teamwork"] }, ALL_RULES)).toEqual({ ...SCALE_LABEL });
  });

  it("off: the class's own two names, or Score 1 and Score 2 until it names them", () => {
    const rules = without("ap50.checkin_sheet");
    expect(checkInScoreNames({ checkin_scores: ["Clarity", "Teamwork"] }, rules)).toEqual({
      accuracy: "Clarity",
      discussion: "Teamwork",
    });
    expect(checkInScoreNames({ checkin_scores: null }, rules)).toEqual({ accuracy: "Score 1", discussion: "Score 2" });
    expect(checkInScoreNames({ checkin_scores: [" ", "Teamwork"] }, rules)).toEqual({
      accuracy: "Score 1",
      discussion: "Teamwork",
    });
  });
});

// ------------------------------------------------------------ hand-ins close

describe("Hand-ins close at the deadline", () => {
  const NOW = Date.parse("2026-03-10T12:00:00Z");
  const due = activity({ id: "a", type: "combo", due_at: "2026-03-09T00:00:00Z" });

  it("on: closed past the deadline unless reopened, and a reopen is late", () => {
    const closes = handInsClose(ALL_RULES);
    expect(closes).toBe(true);
    expect(closedInClass(due, false, closes, NOW)).toBe(true);
    expect(closedInClass(due, true, closes, NOW)).toBe(false);
    expect(openButLate(due, true, closes, NOW)).toBe(true);
    expect(openButLate(due, false, closes, NOW)).toBe(false);
  });

  it("off: never closed, and anything after the deadline is late", () => {
    const closes = handInsClose(without("common.handins_close"));
    expect(closes).toBe(false);
    expect(closedInClass(due, false, closes, NOW)).toBe(false);
    expect(openButLate(due, false, closes, NOW)).toBe(true);
    // Before the deadline it is neither.
    expect(openButLate(due, false, closes, Date.parse("2026-03-01T00:00:00Z"))).toBe(false);
  });
});
