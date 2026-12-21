// What can run with teams of its own instead of the class's: an activity
// (0068) or a project (0073). Form teams offers each one to tick, any mix of
// them sharing one new set, and Roster and teams lists the ones that have
// their own teams under the class's, each with a way back to the class's.
//
// A video activity is offered once, under its own name, but its teams are its
// project's (0066): grading and the hand-in read the project's, so Apply
// writes the project's. Its activities.team_set_id is never written.
// A video each student hands in alone (0072) is not offered: its teams of one
// are the database's, and it refuses any other.

import { teamsOf } from "@/checkins/rosters";
import { activityLabel, type TeamWithMembers } from "@/checkins/types";
import type { ProjectTeams } from "@/projects/types";
import type { OwnTarget } from "@/checkins/ownSets";
import type { FacultyData } from "./FacultyApp";


export interface OwnTeams {
  /** The activity's id; a project fair's own id. */
  key: string;
  /** "Week 1 · Lab", "Week 3 · Pitch" (a video activity), "Project · Robot fair". */
  label: string;
  target: OwnTarget;
  /** The set it runs with when that set is its own; null while it is on the class's teams. */
  ownSetId: string | null;
  /** That set's name, which says what else shares it: "Lab and Robot fair teams". Null with no set of its own. */
  ownSetName: string | null;
  /** Why its teams can no longer change, or null while they can. */
  locked: string | null;
  /** Its title, for naming a set made for it: "Lab" makes "Lab teams". */
  title: string;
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
  data: Pick<
    FacultyData,
    "activities" | "teams" | "teamSetId" | "ownTeams" | "frozenTeams" | "projects" | "projectTeams" | "teamSets"
  >,
): OwnTeams[] {
  const projects = data.projects ?? [];
  const projectOf = new Map(projects.flatMap((p) => (p.activity_id ? [[p.activity_id, p] as const] : [])));
  const setName = (id: string | null) => (id ? (data.teamSets?.find((s) => s.id === id)?.name ?? "Own teams") : null);

  const forProject = (p: ProjectTeams, key: string, label: string, title: string): OwnTeams => {
    const own = data.projectTeams?.get(p.id);
    const ownSetId = own ? p.team_set_id : null;
    return {
      key,
      label,
      target: { kind: "project", project: p },
      ownSetId,
      ownSetName: setName(ownSetId),
      locked: p.graded ? GRADED : null,
      title,
      teams: own ?? data.teams,
    };
  };

  const activities = data.activities
    // A database without 0068 reads activities with no team_set_id at all.
    .filter((a) => a.team_set_id !== undefined)
    // A video each student hands in alone has teams of one the database keeps (0072).
    .filter((a) => !projectOf.get(a.id)?.individual)
    .sort(byWeek)
    .map((a): OwnTeams => {
      const video = a.type === "video" ? projectOf.get(a.id) : undefined;
      if (video) return forProject(video, a.id, activityLabel(a), a.title);
      const ownSetId = a.team_set_id && a.team_set_id !== data.teamSetId ? a.team_set_id : null;
      return {
        key: a.id,
        label: activityLabel(a),
        target: { kind: "activity", activity: a },
        ownSetId,
        ownSetName: setName(ownSetId),
        locked: data.frozenTeams?.has(a.id) ? RECORDED : null,
        title: a.title,
        teams: teamsOf(data, a.id),
      };
    });
  const fairs = projects
    .filter((p) => p.activity_id === null)
    .map((p) => forProject(p, p.id, `Project · ${p.title}`, p.title));
  return [...activities, ...fairs];
}

/** "Lab", "Lab and Quiz", "Lab, Quiz and Robot fair". */
export function andList(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
}

/** "Lab teams", "Lab and Robot fair teams", "Lab, Quiz and Robot fair teams": a new set for these. */
export function setNameFor(picked: Pick<OwnTeams, "title">[]): string {
  return `${andList(picked.map((c) => c.title))} teams`;
}

/** "Week 1 · Lab", or "2 activities and 1 project". */
export function pickedText(picked: Pick<OwnTeams, "label" | "target">[]): string {
  if (picked.length === 1) return picked[0].label;
  // A video activity is graded as a project, but to her it is an activity.
  const fairs = picked.filter((c) => c.target.kind === "project" && c.target.project.activity_id === null).length;
  const part = (k: number, one: string, many: string) => (k ? `${k} ${k === 1 ? one : many}` : "");
  return [part(picked.length - fairs, "activity", "activities"), part(fairs, "project", "projects")]
    .filter(Boolean)
    .join(" and ");
}

/**
 * The teams a project grades when they are its own (0073), and the name of
 * that set, which it may share with other activities and projects. Null when it grades the class's teams, or a set that
 * Roster and teams has not read.
 */
export function projectOwnTeams(
  data: Pick<FacultyData, "projects" | "projectTeams" | "teamSets">,
  project: { id: string; title: string; team_set_id: string | null },
): { name: string; teams: TeamWithMembers[] } | null {
  const setId = project.team_set_id;
  // Read when the course loaded: a project since pointed elsewhere is not its.
  if (!setId || data.projects?.find((p) => p.id === project.id)?.team_set_id !== setId) return null;
  const teams = data.projectTeams?.get(project.id);
  if (!teams) return null;
  const set = data.teamSets?.find((s) => s.id === setId);
  return { name: set?.name ?? `${project.title} teams`, teams };
}
