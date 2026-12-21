// What can run with teams of its own instead of the class's: an activity
// (0068) or a project (0072). Form teams offers each one under "Just for one
// activity or project", and Roster and teams lists the ones that have their
// own teams under the class's, each with a way back to the class's.
//
// A video activity is offered once, under its own name, but its teams are its
// project's (0066): grading and the hand-in read the project's, so Apply
// writes the project's. Its activities.team_set_id is never written.

import { teamsOf } from "@/checkins/rosters";
import { activityLabel, type TeamWithMembers } from "@/checkins/types";
import type { ProjectTeams } from "@/projects/types";
import type { TeamsFor } from "./assistant/seating";
import type { FacultyData } from "./FacultyApp";

/** Where a choice's teams are written. */
export type OwnTeamsTarget = Extract<TeamsFor, { kind: "activity" | "project" }>;

export interface OwnTeams {
  /** The activity's id; a project fair's own id. */
  key: string;
  /** "Week 1 · Lab", "Week 3 · Pitch" (a video activity), "Project · Robot fair". */
  label: string;
  target: OwnTeamsTarget;
  /** The set it runs with when that set is its own; null while it is on the class's teams. */
  ownSetId: string | null;
  /** Why its teams can no longer change, or null while they can. */
  locked: string | null;
  /** What a set made for it is called: "Lab teams". */
  setName: string;
  /** The teams it runs with now. */
  teams: TeamWithMembers[];
}

export const RECORDED = "Marks are recorded on it, so it keeps the teams they were recorded with.";
export const GRADED = "Teams are graded on it, so it keeps the teams they were graded in.";

/** Week order, then by title; activities in no week last. */
export function byWeek(
  a: { week: number | null; title: string },
  b: { week: number | null; title: string },
): number {
  return (a.week ?? Infinity) - (b.week ?? Infinity) || a.title.localeCompare(b.title);
}

/** Every activity in week order, then every project fair in the Projects tab's order. */
export function ownTeamsChoices(
  data: Pick<FacultyData, "activities" | "teams" | "teamSetId" | "ownTeams" | "frozenTeams" | "projects" | "projectTeams">,
): OwnTeams[] {
  const projects = data.projects ?? [];
  const projectOf = new Map(projects.flatMap((p) => (p.activity_id ? [[p.activity_id, p] as const] : [])));

  const forProject = (p: ProjectTeams, key: string, label: string, title: string): OwnTeams => {
    const own = data.projectTeams?.get(p.id);
    return {
      key,
      label,
      target: { kind: "project", project: p },
      ownSetId: own ? p.team_set_id : null,
      locked: p.graded ? GRADED : null,
      setName: `${title} teams`,
      teams: own ?? data.teams,
    };
  };

  const activities = data.activities
    // A database without 0068 reads activities with no team_set_id at all.
    .filter((a) => a.team_set_id !== undefined)
    .sort(byWeek)
    .map((a): OwnTeams => {
      const video = a.type === "video" ? projectOf.get(a.id) : undefined;
      if (video) return forProject(video, a.id, activityLabel(a), a.title);
      return {
        key: a.id,
        label: activityLabel(a),
        target: { kind: "activity", activity: a },
        ownSetId: a.team_set_id && a.team_set_id !== data.teamSetId ? a.team_set_id : null,
        locked: data.frozenTeams?.has(a.id) ? RECORDED : null,
        setName: `${a.title} teams`,
        teams: teamsOf(data, a.id),
      };
    });
  const fairs = projects
    .filter((p) => p.activity_id === null)
    .map((p) => forProject(p, p.id, `Project · ${p.title}`, p.title));
  return [...activities, ...fairs];
}
