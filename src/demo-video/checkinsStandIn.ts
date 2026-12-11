// The demo video's team sets: an in-memory stand-in for the team functions of
// @/checkins/data, swapped in by next.config.mjs only when COLLAGE_DEMO_VIDEO=1
// (the recording build, scripts/demo-video). Everything else is the real
// module, re-exported. The real Teams builder (TeamsPillar) and the
// assistant's Apply (applyNewSet) run unchanged on top of it. Nothing is
// saved: a reload starts over.
//
// Seeded with Week 1's icebreaker groups as the set in use, so forming the
// project teams makes a new set and moves the class onto it, as on a real
// course.

import type { Student, Team, TeamSet, TeamWithMembers } from "@/checkins/types";
import { ICEBREAKER } from "./classList";
import { COURSE_ID } from "./course";

export * from "../checkins/data";

const CREATED = "2027-01-11T09:00:00Z";

const sets: TeamSet[] = [
  { id: "set-icebreaker", course_id: COURSE_ID, activity_id: null, name: "Week 1 icebreaker", team_size: 4, locked: false, created_at: CREATED },
];
const teams: Team[] = ICEBREAKER.map((_, i) => ({ id: `ice-${i + 1}`, team_set_id: "set-icebreaker", name: `Group ${i + 1}`, position: i, created_at: CREATED }));
const members = new Map<string, string[]>(ICEBREAKER.map((ids, i) => [`ice-${i + 1}`, [...ids]]));
let current: string | null = "set-icebreaker";
let seq = 0;

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

/** For the demo's faculty frame: re-read when a set or team changes. */
export function subscribeTeams(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** The set the class uses now, as the course row would say. */
export function currentTeamSetId(): string | null {
  return current;
}

const later = <T,>(v: T, ms = 120) => new Promise<T>((done) => setTimeout(() => done(v), ms));

function withMembers(t: Team, roster: Student[]): TeamWithMembers {
  const ids = members.get(t.id) ?? [];
  return { ...t, members: ids.map((id) => roster.find((s) => s.id === id)).filter((s): s is Student => Boolean(s)) };
}

/** The teams of the set in use, with members: what FacultyData.teams holds. */
export function teamsInUse(roster: Student[]): TeamWithMembers[] {
  return teams.filter((t) => t.team_set_id === current).sort((a, b) => a.position - b.position).map((t) => withMembers(t, roster));
}

export async function listTeamSets(courseId: string): Promise<TeamSet[]> {
  return later(sets.filter((s) => s.course_id === courseId).map((s) => ({ ...s })));
}

export async function createTeamSet(input: { courseId: string; activityId?: string | null; name?: string; teamSize?: number | null }): Promise<TeamSet> {
  const set: TeamSet = {
    id: `set-${++seq}`,
    course_id: input.courseId,
    activity_id: input.activityId ?? null,
    name: input.name ?? null,
    team_size: input.teamSize ?? null,
    locked: false,
    created_at: new Date().toISOString(),
  };
  sets.push(set);
  changed();
  return later({ ...set }, 60);
}

export async function setCurrentTeamSet(_courseId: string, setId: string): Promise<void> {
  current = setId;
  changed();
  return later(undefined, 60);
}

export async function listTeams(teamSetId: string, roster: Student[]): Promise<TeamWithMembers[]> {
  return later(teams.filter((t) => t.team_set_id === teamSetId).sort((a, b) => a.position - b.position).map((t) => withMembers(t, roster)));
}

export async function createTeam(teamSetId: string, name: string, position: number): Promise<Team> {
  const team: Team = { id: `team-${++seq}`, team_set_id: teamSetId, name, position, created_at: new Date().toISOString() };
  teams.push(team);
  members.set(team.id, []);
  changed();
  return later({ ...team }, 40);
}

export async function renameTeam(id: string, name: string): Promise<void> {
  const t = teams.find((x) => x.id === id);
  if (t) t.name = name;
  changed();
  return later(undefined, 40);
}

export async function moveStudents(studentIds: string[], teamId: string | null, teamIdsInSet: string[]): Promise<void> {
  if (!studentIds.length) return;
  for (const id of teamIdsInSet) members.set(id, (members.get(id) ?? []).filter((s) => !studentIds.includes(s)));
  if (teamId) members.set(teamId, [...(members.get(teamId) ?? []).filter((s) => !studentIds.includes(s)), ...studentIds]);
  changed();
  return later(undefined, 40);
}
