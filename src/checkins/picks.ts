// Students choosing their own teams (0075).
//
// A set of teams is formed by the instructor, or it is one students choose on:
// open while they may join, switch and leave, closed once that is over. The
// database decides every move (join_team, leave_team) and says why it refuses
// one; nothing here repeats its rules except whether a set is open now, which
// the instructor's page reads off the set it already has.

import { requireSupabase } from "@/lib/supabaseClient";
import { dbError } from "./data";
import type { TeamSet } from "./types";

const db = () => requireSupabase();

/** One team on a set a student chooses on. */
export interface PickTeam {
  id: string;
  name: string;
  members: { id: string; name: string }[];
  /** Why it has no seat for this student, or null when it has one. */
  refusal: string | null;
}

/** A set a student chooses on, or chose on (team_picks). */
export interface TeamPick {
  set_id: string;
  name: string | null;
  /** The class's teams, not ones made for chosen activities and projects. */
  whole_class: boolean;
  /** The projects that run with it when it is not the class's. */
  project_ids: string[];
  team_size: number;
  closes_at: string | null;
  /** Why nobody can choose on it now, or null while they can. */
  refusal: string | null;
  my_team_id: string | null;
  /** Every team while it is open; the student's own once it is not. */
  teams: PickTeam[];
}

/** Students can choose on this set now. The database's own test is picks_refusal. */
export function picksOpen(set: Pick<TeamSet, "picking" | "picks_close_at">, now: Date = new Date()): boolean {
  return set.picking === "open" && (!set.picks_close_at || Date.parse(set.picks_close_at) > now.getTime());
}

/** What the instructor asked for: seats on a team, or a number of teams. */
export type SeatAsk = { by: "size"; size: number } | { by: "teams"; teams: number };

/**
 * Seats and teams enough for everyone, from either one. A team is in one
 * section, so each group is counted on its own: five and four students at
 * three to a team is two teams and two teams, not three.
 */
export function planSeats(groups: number[], ask: SeatAsk): { size: number; teams: number } {
  const needed = (size: number) => groups.reduce((n, g) => n + Math.ceil(g / size), 0);
  if (ask.by === "size") return { size: ask.size, teams: needed(ask.size) };
  // A team each is the fewest that seats every group.
  const teams = Math.max(ask.teams, groups.length);
  let size = 1;
  while (needed(size) > teams) size++;
  return { size, teams };
}

// --------------------------------------------------------- the instructor

/** Open a set to students, until a time or until it is closed. */
export async function openPicks(setId: string, closesAt: string | null): Promise<void> {
  const { error } = await db().from("team_sets").update({ picking: "open", picks_close_at: closesAt }).eq("id", setId);
  if (error) throw dbError(error);
}

export async function closePicks(setId: string): Promise<void> {
  const { error } = await db().from("team_sets").update({ picking: "closed" }).eq("id", setId);
  if (error) throw dbError(error);
}

/** How many students are on any of these teams. */
export async function countOnTeams(teamIds: string[]): Promise<number> {
  const { count, error } = await db()
    .from("team_members")
    .select("student_id", { count: "exact", head: true })
    .in("team_id", teamIds);
  if (error) throw dbError(error);
  return count ?? 0;
}

// ------------------------------------------------------------ the student

/** The sets this student chooses on in a course. A database without 0075 has none. */
export async function listTeamPicks(courseId: string): Promise<TeamPick[]> {
  const { data, error } = await db().rpc("team_picks", { cid: courseId });
  if (error) {
    if (error.code === "PGRST202") return [];
    throw dbError(error);
  }
  return (data as TeamPick[] | null) ?? [];
}

export async function joinTeam(teamId: string): Promise<void> {
  const { error } = await db().rpc("join_team", { tid: teamId });
  if (error) throw dbError(error);
}

export async function leaveTeam(teamId: string): Promise<void> {
  const { error } = await db().rpc("leave_team", { tid: teamId });
  if (error) throw dbError(error);
}

// ---------------------------------------------------------------- live

let watchers = 0;

/**
 * Told when a course's team sets change: one opened, closed or given another
 * closing time, or anyone joining or leaving a team on an open one. Returns
 * the way to stop.
 */
export function watchPicks(courseId: string, onChange: () => void): () => void {
  // Its own topic per watcher, as watchLive has: closing one must not deafen another.
  const channel = db().channel(`picks:${courseId}:${++watchers}`);
  channel.on(
    "postgres_changes",
    { event: "*", schema: "public", table: "team_sets", filter: `course_id=eq.${courseId}` },
    onChange,
  );
  channel.subscribe();
  return () => void db().removeChannel(channel);
}

/** Longer than this, setTimeout wraps round and fires at once. */
const LONGEST_WAIT = 2 ** 31 - 1;

/** Run something just after a time, if it is still to come. Returns the way to stop. */
export function whenPast(iso: string | null | undefined, run: () => void): () => void {
  const wait = iso ? Date.parse(iso) - Date.now() + 250 : NaN;
  if (Number.isNaN(wait) || wait < 0 || wait > LONGEST_WAIT) return () => undefined;
  const t = setTimeout(run, wait);
  return () => clearTimeout(t);
}
