// The teaching team's half of the dev database's TraceData: the four staff
// methods, over 0064. The student session's adapter supplies the student half;
// until it lands, src/trace/index.ts puts these over the fixture's student
// methods.
//
// Access is the database's call (RLS), and these methods say so plainly: a
// team or course the signed-in person doesn't teach is a TraceAccessError,
// never an empty page that looks like a team with nothing recorded.

import { TraceAccessError, type TraceData } from "../data";
import type { IsoTime } from "../types";
import { courseOfTeam, guarded, readCourse, readCourseTeams, readTeam, readTrails, teachesCourse } from "./staffRows";
import type { CourseRows, TeamRows } from "./rows";
import { chatSummaries, chatThread, courseOf, teamProgressView, teamSummary } from "./staffViews";

export type StaffReads = Pick<TraceData, "staffCourseProgress" | "staffTeamProgress" | "staffTeamChats" | "staffChat">;

/** A team page asks for its timeline and its chats together; one read serves both for a few seconds. */
const REUSE_MS = 5_000;

export function createSupabaseStaffReads(opts: { now?: () => IsoTime } = {}): StaffReads {
  const now = opts.now ?? (() => new Date().toISOString());
  const recent = new Map<string, { at: number; rows: Promise<{ course: CourseRows; trail: TeamRows }> }>();

  async function courseFor(courseId: string): Promise<CourseRows> {
    if (!(await teachesCourse(courseId))) throw new TraceAccessError("You don't teach this course.");
    const course = await readCourse(courseId);
    if (!course) throw new TraceAccessError("You don't teach this course.");
    return course;
  }

  function team(teamId: string): Promise<{ course: CourseRows; trail: TeamRows }> {
    const hit = recent.get(teamId);
    if (hit && Date.now() - hit.at < REUSE_MS) return hit.rows;
    const rows = guarded(async () => {
      const courseId = await courseOfTeam(teamId);
      if (!courseId) throw new TraceAccessError();
      const course = await courseFor(courseId).catch((e: unknown) => {
        throw e instanceof TraceAccessError ? new TraceAccessError() : e;
      });
      const row = await readTeam(teamId);
      if (!row) throw new TraceAccessError();
      const [trail] = await readTrails([row], { bodies: true });
      return { course, trail };
    });
    recent.set(teamId, { at: Date.now(), rows });
    rows.catch(() => recent.delete(teamId));
    return rows;
  }

  return {
    staffCourseProgress: (courseId) =>
      guarded(async () => {
        const course = await courseFor(courseId);
        const trails = await readTrails(await readCourseTeams(courseId), { bodies: false });
        const at = now();
        return { course: courseOf(course, at), teams: trails.map((t) => teamSummary(course, t, at)) };
      }),
    staffTeamProgress: async (teamId) => {
      const { course, trail } = await team(teamId);
      return teamProgressView(course, trail, now());
    },
    staffTeamChats: async (teamId) => chatSummaries((await team(teamId)).trail),
    staffChat: async (teamId, chatId) => chatThread((await team(teamId)).trail, chatId),
  };
}
