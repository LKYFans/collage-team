// Student progress (0073): how each student is doing across the class.
//
// Built from the gradebook's own pieces: each item's state is cellFor(), the
// grade is studentPercents(), the order is groupByWeek(). So this page and
// the gradebook can't disagree about a student. On top of that it adds each
// student's drafts, notes and questions to the tutor, from class_work_counts.

import { typeActive } from "@/buckets/active";
import { teamsOf } from "@/checkins/rosters";
import { isOpenToStudents } from "@/checkins/studentData";
import {
  scopeOf,
  type Activity,
  type Student,
  type TeamWithMembers,
} from "@/checkins/types";
import type { WorkCount } from "@/work/types";
import type { FacultyData } from "./FacultyApp";
import {
  cellFor,
  groupByWeek,
  studentPercents,
  type Cell,
  type CellState,
} from "./model";

/** A student with this many late items is falling behind. The page says so. */
export const BEHIND_AT = 2;

/** Where an item stands for the student: what the counts add up. */
export type Standing = "done" | "late" | "upcoming" | "excused";

const STANDING: Record<CellState, Standing | null> = {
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

/** Where a gradebook cell stands; null when it doesn't apply to the student. */
export function standingOf(state: CellState): Standing | null {
  return STANDING[state];
}

export interface ProgressItem {
  activity: Activity;
  /** The week it's filed under, as the gradebook names it. */
  week: string;
  cell: Cell;
  standing: Standing;
  /** For a team activity, the team whose work it is; null for the student's own. */
  team: TeamWithMembers | null;
  drafts: number;
  notes: number;
  questions: number;
}

export interface StudentProgress {
  student: Student;
  /** Newest week first, as the gradebook orders them. */
  items: ProgressItem[];
  done: number;
  late: number;
  upcoming: number;
  excused: number;
  /** The gradebook's Total for this student; null with nothing graded. */
  percent: number | null;
  drafts: number;
  notes: number;
  questions: number;
  behind: boolean;
}

const key = (activityId: string, studentId: string) =>
  `${activityId}:${studentId}`;

/**
 * Every student's progress, in roster order.
 *
 * Counts only what the student can act on: activities open to students now,
 * of a bucket that is on. The grade is the gradebook's Total, over every
 * activity, so the two pages show the same number.
 */
export function progressOf(
  data: FacultyData,
  counts: readonly WorkCount[] = [],
  now: number = Date.now(),
): StudentProgress[] {
  const at = new Date(now);
  const live = data.course.live_week;
  const weeks = groupByWeek(data.activities, data.weeks, data.stats).flatMap(
    (g) =>
      g.activities
        .filter(
          (a) => isOpenToStudents(a, at) && typeActive(data.buckets, a.type),
        )
        .map((a) => ({ activity: a, week: g.label })),
  );
  const percents = studentPercents(
    data.activities,
    data.roster,
    data.checkIns,
    data.results,
  );
  const byKey = new Map(
    counts.map((c) => [key(c.activity_id, c.student_id), c]),
  );

  // A team activity's teams, read once each: the ones that did it, not today's.
  const teamsFor = new Map<string, TeamWithMembers[]>();
  const teamOf = (a: Activity, s: Student): TeamWithMembers | null => {
    let teams = teamsFor.get(a.id);
    if (!teams) teamsFor.set(a.id, (teams = teamsOf(data, a.id)));
    return teams.find((t) => t.members.some((m) => m.id === s.id)) ?? null;
  };

  return data.roster.map((student) => {
    const items: ProgressItem[] = [];
    for (const { activity, week } of weeks) {
      // A student on no team for it: the cell below doesn't apply.
      const team =
        scopeOf(activity) === "team" ? teamOf(activity, student) : null;
      const subject = team
        ? { kind: "team" as const, id: team.id }
        : { kind: "student" as const, id: student.id };
      const cell = cellFor(
        activity,
        subject,
        data.checkIns,
        data.results,
        live,
        data.rules,
        now,
      );
      const standing = standingOf(cell.state);
      if (!standing) continue;
      const c = byKey.get(key(activity.id, student.id));
      items.push({
        activity,
        week,
        cell,
        standing,
        team,
        drafts: c?.drafts ?? 0,
        notes: c?.notes ?? 0,
        questions: c?.questions ?? 0,
      });
    }
    const count = (s: Standing) => items.filter((i) => i.standing === s).length;
    const sum = (f: (i: ProgressItem) => number) =>
      items.reduce((n, i) => n + f(i), 0);
    const late = count("late");
    return {
      student,
      items,
      done: count("done"),
      late,
      upcoming: count("upcoming"),
      excused: count("excused"),
      percent: percents.get(student.id) ?? null,
      drafts: sum((i) => i.drafts),
      notes: sum((i) => i.notes),
      questions: sum((i) => i.questions),
      behind: late >= BEHIND_AT,
    };
  });
}

export type ProgressSort = "name" | "late" | "grade";

/**
 * The students in the order asked for. Most late puts the most late first;
 * lowest grade puts the lowest first and anyone with no grade yet last. Ties
 * keep roster order.
 */
export function sortProgress(
  rows: readonly StudentProgress[],
  by: ProgressSort,
): StudentProgress[] {
  const out = rows.slice();
  if (by === "name")
    return out.sort((a, b) => a.student.name.localeCompare(b.student.name));
  if (by === "late") return out.sort((a, b) => b.late - a.late);
  return out.sort((a, b) => {
    if (a.percent == null) return b.percent == null ? 0 : 1;
    if (b.percent == null) return -1;
    return a.percent - b.percent;
  });
}
