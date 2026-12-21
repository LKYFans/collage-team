// Which work runs with a set of its own (0068, 0073). The set does not list
// its activities and projects: each one says so itself, through its own
// team_set_id. So one set can serve several of them, and pointing them at it,
// or back, is one write each.

import { setProjectTeamSet } from "@/projects/data";
import type { ProjectTeams } from "@/projects/types";
import { setActivityTeamSet } from "./data";
import type { Activity } from "./types";

/** An activity or a project, as something that can have teams of its own. */
export interface WorkRef {
  kind: "activity" | "project";
  id: string;
}

/** Point one activity or project at a set, or at null for the class's teams. */
export function pointAt(work: WorkRef, setId: string | null): Promise<void> {
  return work.kind === "activity" ? setActivityTeamSet(work.id, setId) : setProjectTeamSet(work.id, setId);
}

/** One piece of work moving from one set to another. */
export interface Move {
  work: WorkRef;
  from: string | null;
  to: string | null;
}

/**
 * Make every move, or none. Projects go first because only they can be
 * refused: a grade fixes a project's teams (0059), and that can happen on
 * another phone while this one is open. A refusal puts back the moves already
 * made and is thrown on.
 */
export async function pointAll(moves: Move[]): Promise<void> {
  const ordered = [...moves.filter((m) => m.work.kind === "project"), ...moves.filter((m) => m.work.kind !== "project")];
  const done: Move[] = [];
  try {
    for (const m of ordered) {
      await pointAt(m.work, m.to);
      done.push(m);
    }
  } catch (e) {
    for (const m of done.reverse()) await pointAt(m.work, m.from).catch(() => undefined);
    throw e;
  }
}

/** An activity (0068) or a project (0073) that new teams can be for instead of the class. */
export type OwnTarget =
  | { kind: "activity"; activity: Pick<Activity, "id" | "team_set_id"> }
  | { kind: "project"; project: Pick<ProjectTeams, "id" | "team_set_id" | "activity_id"> };

/** The activity or project a target writes. */
export function workOf(t: OwnTarget): WorkRef {
  return t.kind === "activity" ? { kind: "activity", id: t.activity.id } : { kind: "project", id: t.project.id };
}

/** What pointing a target at a set moves, and where from. */
export function moveOf(t: OwnTarget, to: string | null): Move {
  const from = t.kind === "activity" ? (t.activity.team_set_id ?? null) : t.project.team_set_id;
  return { work: workOf(t), from, to };
}
