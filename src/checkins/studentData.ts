// Data access for the student view.
//
// Everything here reads as the signed-in STUDENT. The database decides what is
// visible (supabase/migrations/0006): their own course, their own submissions,
// their own team — never a classmate's individual work. These functions do not
// re-filter for security, they just shape what comes back. The one exception is
// the opens_at check below, which restates a rule RLS already enforces so that
// the schedule is legible in the code a student's screen is actually built from.

import { requireSupabase } from "@/lib/supabaseClient";
import { currentSetOf, dbError, isClassSet } from "./data";
import { listMyRosters, myTeamIdFor } from "./rosters";
import { INDIV_ELSEWHERE, SCOPE_OF } from "./types";
import type {
  Activity,
  ActivityQuestion,
  CheckIn,
  CheckInResult,
  Course,
  Profile,
  Role,
  RubricItem,
  Student,
  SubmissionMark,
  Team,
  TeamSet,
  TeamWithMembers,
} from "./types";
import { listLiveProgress } from "@/live/data";
import { liveStatus, type LiveProgress } from "@/live/status";
import { listTeamEvalProgress, type TeamEvalProgress } from "@/teameval/data";
import { teamEvalStatus } from "@/teameval/status";

const db = () => requireSupabase();
function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw dbError(res.error);
  return res.data as T;
}

// ---------------------------------------------------------------- profile
export async function getProfile(): Promise<Profile | null> {
// getSession, not getUser. getUser() is a NETWORK CALL — auth-js issues
  // GET /user on every invocation with no cache (GoTrueClient _getUser) — and
  // four of them sat in series on the cold path, each returning a user the app
  // was already holding. getSession() reads local storage.
  //
  // Safe because the uid here only SHAPES a query, never authorises one. Every
  // request carries the JWT and Postgres re-derives auth.uid() from it, so a
  // tampered local session buys nothing: it just builds a query RLS refuses.
  const { data: auth } = await db().auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) return null;
  const rows = unwrap(
    await db().from("profiles").select("*").eq("id", uid).limit(1),
  ) as Profile[] ?? [];
  return rows[0] ?? null;
}

export async function getRole(): Promise<Role | null> {
  return (await getProfile())?.role ?? null;
}

/**
 * Attach this account to any roster rows carrying its email address. Safe to
 * call on every sign-in: it only ever claims unclaimed rows, and returns how
 * many it took so the UI can explain an empty state.
 */
export async function claimStudentRows(): Promise<number> {
  const { data, error } = await db().rpc("claim_student_rows");
  if (error) throw dbError(error);
  return (data as number) ?? 0;
}

// ------------------------------------------------------------- enrolment
export interface Enrolment {
  student: Student;
  course: Course;
  /** Their team in the set the class is using now. */
  team: Team | null;
  /** Everyone on `team`, them included. */
  teammates: Student[];
  /**
   * Every team they are on, in any set, with its members: the class's team,
   * one an activity has of its own (0068), and earlier ones. Find an
   * activity's team with myTeamIdFor, then its people here.
   */
  teams: TeamWithMembers[];
}

/**
 * Every course this account is a student on, in the order it joined them —
 * one row per roster it is on. Courses it owns or helps teach are not here:
 * those are the faculty app's, and this list is the student app's.
 */
export async function listMyCourses(): Promise<Course[]> {
  const { data: auth } = await db().auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) return [];
  const rows = (unwrap(
    await db().from("students").select("course_id,created_at")
      .eq("user_id", uid).order("created_at").order("id"),
  ) as { course_id: string }[] ?? []);
  const ids = [...new Set(rows.map((r) => r.course_id))];
  if (!ids.length) return [];
  const courses = (unwrap(
    await db().from("courses").select("*").in("id", ids),
  ) as Course[] ?? []);
  const byId = new Map(courses.map((c) => [c.id, c]));
  // A course the roster row names but RLS will not show is left out rather
  // than listed as a blank card.
  return ids.map((id) => byId.get(id)).filter((c): c is Course => Boolean(c));
}

/**
 * Who this student is, in which course, on which team. Returns null when the
 * account has no roster row yet — the instructor has not imported them, or
 * imported them under a different address.
 *
 * `courseId` picks which class, for a student on more than one. Without it —
 * or when it names a course they are not on — it is the one they joined first.
 */
export async function getEnrolment(courseId?: string | null): Promise<Enrolment | null> {
// getSession, not getUser. getUser() is a NETWORK CALL — auth-js issues
  // GET /user on every invocation with no cache (GoTrueClient _getUser) — and
  // four of them sat in series on the cold path, each returning a user the app
  // was already holding. getSession() reads local storage.
  //
  // Safe because the uid here only SHAPES a query, never authorises one. Every
  // request carries the JWT and Postgres re-derives auth.uid() from it, so a
  // tampered local session buys nothing: it just builds a query RLS refuses.
  const { data: auth } = await db().auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) return null;

  // Ordered, because one account can sit on more than one roster (a student
  // taking two classes here). Without a choice the first one joined is the
  // answer, and it must not change between reloads.
  const first = async () =>
    (unwrap(
      await db().from("students").select("*")
        .eq("user_id", uid).order("created_at").order("id").limit(1),
    ) as Student[] ?? [])[0];
  const chosen = courseId
    ? (unwrap(
        await db().from("students").select("*")
          .eq("user_id", uid).eq("course_id", courseId).order("created_at").order("id").limit(1),
      ) as Student[] ?? [])[0]
    : undefined;
  const me = chosen ?? (await first());
  if (!me) return null;

  const course = (unwrap(
    await db().from("courses").select("*").eq("id", me.course_id).limit(1),
  ) as Course[] ?? [])[0];
  if (!course) return null;

  // Team membership: RLS only returns rows for teams this student is in.
  const links = unwrap(
    await db().from("team_members").select("team_id,student_id"),
  ) as { team_id: string; student_id: string }[] ?? [];
  const myTeamIds = [...new Set(links.filter((l) => l.student_id === me.id).map((l) => l.team_id))];

  let team: Team | null = null;
  let teams: TeamWithMembers[] = [];
  if (myTeamIds.length) {
    // The team in the set the class is using now. A student is on one team
    // per set, and once a class has been re-formed they are on several — this
    // used to take whichever membership row Postgres happened to return first,
    // so the same student could land on last month's team on one load and
    // today's on the next. currentSetOf is the faculty app's own answer.
    const memberIds = [...new Set(links.map((l) => l.student_id))];
    const [rows, sets, people] = await Promise.all([
      db().from("teams").select("*").in("id", myTeamIds).order("position").order("id")
        .then((res) => unwrap(res) as Team[] ?? []),
      db().from("team_sets").select("*").eq("course_id", course.id).order("created_at").order("id")
        .then((res) => unwrap(res) as TeamSet[] ?? []),
      db().from("students").select("*").in("id", memberIds).order("position")
        .then((res) => unwrap(res) as Student[] ?? []),
    ]);
    const current = currentSetOf(course, sets);
    team = current
      ? rows.find((t) => t.team_set_id === current.id) ?? null
      // No whole-class set this student can see: whatever team they are on
      // that was not made for chosen activities and projects.
      : rows.find((t) => !sets.some((s) => s.id === t.team_set_id && !isClassSet(s))) ?? null;
    teams = rows.map((t) => {
      const on = new Set(links.filter((l) => l.team_id === t.id).map((l) => l.student_id));
      return { ...t, members: people.filter((s) => on.has(s.id)) };
    });
  }
  const teammates = teams.find((t) => t.id === team?.id)?.members ?? [];

  return { student: me, course, team, teammates, teams };
}

// ------------------------------------------------------------ assignments
/**
 * "Answered elsewhere" is not a state of the work, it is a statement about
 * where the work lives: an Amplify individual half has nothing to hand in
 * here, so an empty row means the student is done as far as this app is
 * concerned and is waiting on a mark. Without it that row read "Late", which
 * accused them of missing a deadline that does not exist.
 */
export type AssignmentStatus =
  | "Not started"
  | "Answered elsewhere"
  | "Turned in"
  | "Late"
  | "Graded"
  | "Discussing"
  | "Excused";

export interface Assignment {
  activity: Activity;
  /** The individual and team check-ins that belong to this activity. */
  indivCheckIn: CheckIn | null;
  teamCheckIn: CheckIn | null;
  /** This student's result on the individual check-in. */
  myResult: CheckInResult | null;
  /** Their team's result on the team check-in. */
  teamResult: CheckInResult | null;
  /**
   * The team this activity's team half belongs to: the one they were on when
   * it was recorded (0045), else theirs on the activity's own teams (0068),
   * else their class team. Null when they are on none of those.
   */
  teamId: string | null;
  status: AssignmentStatus;
  /** The headline grade — the individual one, except for team-only work. */
  grade: string;
  /** The team half's grade on its own, for activities that have both. */
  teamGrade: string;
  /**
   * Live questions only: their team's leader (or staff) ticked them absent for
   * the session (0051), so the team's points are not theirs — teamGrade reads
   * 0, and teamResult is still the team's row, which everyone else on it keeps.
   */
  teamAbsent?: boolean;
  submitted: string | null;
  /**
   * The instructor has reopened this student's hand-in past its deadline
   * (0044). Read with handInClosed(); on its own it says nothing about whether
   * the deadline has passed.
   */
  reopened: boolean;
  /** Live questions only: where its session stands for this student (0047). */
  live?: LiveProgress;
  /** Team evaluations only: whether they've submitted, and if results are out (0058). */
  teamEval?: TeamEvalProgress;
  /** Video activities only: whether their team has handed one in, and if results are out (0066). */
  video?: VideoProgress;
}

/** Where a video activity stands for a student's team (0066). */
export interface VideoProgress {
  handedIn: boolean;
  released: boolean;
  /** Each student hands in their own (0072), not one per team. */
  individual: boolean;
}

export function statusOf(r: CheckInResult | null, stage: number): AssignmentStatus {
  // "draft" alongside "none": a draft row is created merely by opening the
  // hand-in screen or the recorder, and it holds nothing. Letting it fall to the
  // default below returned "Not started", which quietly cleared the Late badge
  // off overdue work the moment a student looked at it — the deadline stops
  // being flagged exactly when they are dealing with it.
  if (!r || r.status === "none" || r.status === "draft") {
    return stage >= 2 ? "Late" : "Not started";
  }
  switch (r.status) {
    case "scored":
      return "Graded";
    case "needs_review":
    case "submitted":
      return "Turned in";
    case "discussing":
      return "Discussing";
    case "excused":
      return "Excused";
    default:
      return "Not started";
  }
}

/**
 * The same, for a half that is answered on another platform.
 *
 * Three states are rewritten, and they are the three that describe a hand-in
 * to this app. Late and Not started, because nothing ever arrives here and
 * neither word is true of a student who answered on Amplify last week. And
 * Turned in, because the row saying "submitted" is the GRADER's screen putting
 * it there — the work is in, on Amplify — and telling the student they turned
 * something in here would be the same lie in the opposite direction.
 *
 * Everything the marker records still reads exactly as it does anywhere else:
 * once it is scored this says Graded, like the rest.
 */
export function statusOfElsewhere(r: CheckInResult | null, stage: number): AssignmentStatus {
  const status = statusOf(r, stage);
  return status === "Late" || status === "Not started" || status === "Turned in"
    ? "Answered elsewhere"
    : status;
}

/**
 * The same, for a video activity (0066). Its gradebook row only arrives when
 * results are released, so until then the team's video is what says where it
 * stands. A hidden grade is 'needs_review', which statusOf would call Turned
 * in: only a released grade, or an excusal, outranks the video.
 */
function videoStatus(
  progress: VideoProgress | undefined,
  graded: AssignmentStatus,
  dueAt: string | null,
  now: Date = new Date(),
): AssignmentStatus {
  if (graded === "Graded" || graded === "Excused") return graded;
  if (!progress) return graded;
  if (progress.handedIn) return "Turned in";
  const due = dueAt ? Date.parse(dueAt) : NaN;
  return !Number.isNaN(due) && due < now.getTime() ? "Late" : "Not started";
}

/**
 * Whether a completion mark came back as Complete. Only meaningful on a result
 * that carries `is_ci`.
 *
 * The default is the whole reason this is a function. Every row released before
 * 0024 has no ci_met at all, and all of them were Complete — "Not complete" did
 * not exist to record. Deciding that once, here, is deliberate: spelled inline
 * on each screen it would eventually be spelled differently on one of them, and
 * two screens disagreeing about whether a student passed is the failure this
 * exists to prevent.
 */
export function isCompletionMet(r: Pick<CheckInResult, "ci_met">): boolean {
  return r.ci_met ?? true;
}

function gradeOf(r: CheckInResult | null, ci: CheckIn | null): string {
  if (!r || r.status !== "scored") return "—";
  if (r.is_ci) return isCompletionMet(r) ? "Complete" : "Not complete";
  if (r.score == null) return "—";
  return ci?.max_points ? `${r.score} / ${ci.max_points}` : String(r.score);
}

/**
 * The team half for someone who wasn't in the room: nothing until it's scored,
 * like anyone's, and then 0 of what the team was marked out of. Said as an
 * absence rather than a bare 0, which would read as the team having got
 * nothing — the same words the live Results screen uses.
 */
function absentGradeOf(r: CheckInResult | null, ci: CheckIn | null): string {
  if (!r || r.status !== "scored") return "—";
  return ci?.max_points ? `0 / ${ci.max_points} · absent` : "0 · absent";
}

/**
 * Whether a student may see this activity yet.
 *
 * A NULL opens_at means visible, not hidden: every activity authored before
 * scheduling existed has one, and reading NULL as "not open" would empty a live
 * course's assignment list. Faculty opt in to hiding by setting a future
 * instant; `posted` is a faculty-side flag and governs nothing here.
 */
export function isOpenToStudents(activity: Activity, now: Date = new Date()): boolean {
  // Falsy rather than `=== null`: rows reach here through a cast, so an absent
  // column would arrive as undefined and must read as "no schedule set" too.
  if (!activity.opens_at) return true;
  const at = Date.parse(activity.opens_at);
  // An unparseable stamp is a broken row, not a schedule. Treating it as hidden
  // would take work away from a class with nothing on screen to explain why.
  if (Number.isNaN(at)) return true;
  return at <= now.getTime();
}

/**
 * Everything this student owes, newest week first. Scope decides which result
 * drives the row: an individual activity reads their own, a team activity the
 * team's, and a `both` activity leads with the individual one.
 */
export async function listAssignments(enrolment: Enrolment): Promise<Assignment[]> {
  const all = unwrap(
    await db().from("activities").select("*")
      .eq("course_id", enrolment.course.id)
      .order("week", { ascending: false, nullsFirst: false }),
  ) as Activity[] ?? [];

  // RLS already withholds unopened activities; this repeats the test so that a
  // policy someone later loosens cannot quietly put next week's half-written
  // draft on a student's list, and so the rule is readable from the screen it
  // governs. One `now` for the whole list keeps a long fetch from opening an
  // activity partway down it.
  const now = new Date();
  const activities = all.filter((a) => isOpenToStudents(a, now));
  if (!activities.length) return [];

  const videoIds = activities.filter((a) => a.type === "video").map((a) => a.id);
  const [checkIns, reopened, rosters, videos] = await Promise.all([
    db().from("check_ins").select("*")
      .in("activity_id", activities.map((a) => a.id))
      .order("position")
      .then((res) => unwrap(res) as CheckIn[] ?? []),
    listMyReopens(enrolment.student.id),
    // Which team they were on for each activity that has anything recorded —
    // an earlier week's team work is their earlier team's, not today's. A
    // failed read degrades to today's team for everything, which is how this
    // screen worked before; it must not take the assignment list down.
    listMyRosters(enrolment.student.id).catch(() => []),
    // A video is handed in on its project (0066), not in check_in_results,
    // which has nothing until results are released. A failed read leaves
    // those rows on their gradebook status.
    videoIds.length ? listVideoProgress(videoIds).catch(() => null) : null,
  ]);
  const frozenOn = new Map(rosters.map((r) => [r.activity_id, r.team_id]));
  const onTeams = { classTeamId: enrolment.team?.id ?? null, teams: enrolment.teams };

  const results = checkIns.length
    ? (unwrap(
        await db().from("check_in_results").select("*")
          .in("check_in_id", checkIns.map((c) => c.id)),
      ) as CheckInResult[] ?? [])
    : [];

  // A live activity's progress is in its own tables until it's scored. A
  // failed read leaves those rows on their gradebook status, as before 0047.
  const liveIds = activities.filter((a) => a.type === "live").map((a) => a.id);
  const [live, absentFrom] = liveIds.length
    ? await Promise.all([
        listLiveProgress(liveIds).catch(() => null),
        // A failed read reads as "there", which is how this list worked
        // before 0051: the team's number, not an assignment list that won't
        // load over who was in the room.
        listMyLiveAbsences(enrolment.student.id, liveIds).catch(() => new Set<string>()),
      ])
    : [null, new Set<string>()];
  // A team evaluation's submission is in its own table until it's scored. A
  // failed read leaves those rows on their gradebook status.
  const evalIds = activities.filter((a) => a.type === "teameval").map((a) => a.id);
  const evals = evalIds.length
    ? await listTeamEvalProgress(evalIds, enrolment.student.id).catch(() => new Map<string, TeamEvalProgress>())
    : new Map<string, TeamEvalProgress>();

  const liveOf = (activityId: string): LiveProgress | undefined => {
    const state = live?.states.find((st) => st.activity_id === activityId);
    if (!live || !state) return undefined;
    return {
      phase: state.phase,
      answered: live.answers.filter(
        (r) => r.activity_id === activityId && r.student_id === enrolment.student.id,
      ).length,
      questions: live.questionCounts.get(activityId) ?? 0,
    };
  };

  return activities.map((activity) => {
    const mine = checkIns.filter((c) => c.activity_id === activity.id);
    const indivCheckIn = mine.find((c) => c.kind === "individual") ?? null;
    const teamCheckIn = mine.find((c) => c.kind === "team") ?? null;

    const myResult =
      results.find(
        (r) => r.check_in_id === indivCheckIn?.id && r.student_id === enrolment.student.id,
      ) ?? null;
    const teamId = myTeamIdFor(activity, frozenOn.get(activity.id), onTeams);
    const teamResult =
      results.find(
        (r) => r.check_in_id === teamCheckIn?.id && r.team_id === teamId,
      ) ?? null;

    // SCOPE, not type. This branched on `type === "amplify"` — which was a
    // second, hidden definition of "this activity is team-only", and it stopped
    // agreeing with SCOPE_OF the moment Amplify gained an individual half. A
    // team-only activity leads with the team's result; anything with an
    // individual half leads with the student's own.
    const teamOnly = SCOPE_OF[activity.type] === "team";
    const lead = teamOnly ? teamResult : myResult;
    const leadCheckIn = teamOnly ? teamCheckIn : indivCheckIn;
    // ...unless that individual half is answered on another platform, in which
    // case an empty row is the normal state of it and not a missed deadline.
    const elsewhere = !teamOnly && INDIV_ELSEWHERE[activity.type] !== null;

    const progress = activity.type === "live" ? liveOf(activity.id) : undefined;
    const evalProgress = activity.type === "teameval" ? evals.get(activity.id) : undefined;
    const videoProgress = activity.type === "video" ? videos?.get(activity.id) : undefined;
    // Live only. A tutorial sheet's absence is already in the student's own
    // marks (studentMarks, 0031), and no other activity takes the roll.
    const teamAbsent = activity.type === "live" && absentFrom.has(activity.id);
    const plain = elsewhere
      ? statusOfElsewhere(lead, activity.stage)
      : statusOf(lead, activity.stage);

    return {
      activity,
      indivCheckIn,
      teamCheckIn,
      myResult,
      teamResult,
      teamId,
      ...(progress ? { live: progress } : {}),
      ...(evalProgress ? { teamEval: evalProgress } : {}),
      ...(videoProgress ? { video: videoProgress } : {}),
      status: activity.type === "live"
        ? liveStatus(progress, plain, activity.due_at ?? activity.individual_due_at)
        : activity.type === "teameval"
          ? teamEvalStatus(evalProgress, plain, activity.due_at ?? activity.individual_due_at)
          : activity.type === "video"
            ? videoStatus(videoProgress, plain, activity.due_at ?? activity.individual_due_at, now)
            : plain,
      grade: gradeOf(lead, leadCheckIn),
      teamGrade: teamAbsent ? absentGradeOf(teamResult, teamCheckIn) : gradeOf(teamResult, teamCheckIn),
      ...(teamAbsent ? { teamAbsent } : {}),
      submitted: lead?.updated_at ?? null,
      reopened: reopened.has(activity.id),
    };
  });
}

/**
 * The live activities this student was ticked absent for, in one read for the
 * whole list. RLS (0031) returns their own rows; the student_id filter keeps
 * it to those once 0051 also lets them read their teammates'.
 */
async function listMyLiveAbsences(studentId: string, activityIds: string[]): Promise<Set<string>> {
  const { data, error } = await db().from("tutorial_absences").select("activity_id")
    .eq("student_id", studentId)
    .in("activity_id", activityIds);
  if (error) throw dbError(error);
  return new Set(((data as { activity_id: string }[] | null) ?? []).map((r) => r.activity_id));
}

/**
 * Each video activity's progress, keyed by activity, in two reads for the
 * whole list: the projects the database linked to them, then the videos on
 * those. RLS returns a student only their own team's video (0065), so any row
 * there is their team's hand-in.
 */
async function listVideoProgress(activityIds: string[]): Promise<Map<string, VideoProgress>> {
  const projects = (unwrap(
    await db().from("projects").select("*").in("activity_id", activityIds),
  ) as { id: string; activity_id: string; released_at: string | null; individual?: boolean }[] | null) ?? [];
  if (!projects.length) return new Map();
  const videos = (unwrap(
    await db().from("project_videos").select("project_id").in("project_id", projects.map((p) => p.id)),
  ) as { project_id: string }[] | null) ?? [];
  const handedIn = new Set(videos.map((v) => v.project_id));
  return new Map(
    projects.map((p) => [
      p.activity_id,
      { handedIn: handedIn.has(p.id), released: Boolean(p.released_at), individual: p.individual === true },
    ]),
  );
}

/**
 * The activities this student's hand-in has been reopened on (0044).
 *
 * RLS returns only their own rows. A database without 0044 has no such table,
 * and nothing there has been reopened because nothing closes: that one error
 * degrades to none rather than emptying the assignment list.
 */
async function listMyReopens(studentId: string): Promise<Set<string>> {
  const { data, error } = await db().from("hand_in_reopens").select("activity_id")
    .eq("student_id", studentId);
  if (error) {
    if (/hand_in_reopens/.test(error.message)) return new Set();
    throw dbError(error);
  }
  return new Set(((data as { activity_id: string }[] | null) ?? []).map((r) => r.activity_id));
}

/**
 * Raised when a write was refused because the stored row moved on after the
 * caller read it — the usual cause being a teammate submitting the team answer
 * from their own laptop mid-discussion.
 *
 * It carries the row as it now stands so the caller can put both versions in
 * front of the student. Throwing without it would only move the data loss from
 * "silent" to "unavoidable".
 */
export class SubmissionConflictError extends Error {
  readonly current: CheckInResult | null;

  constructor(current: CheckInResult | null) {
    super(
      current
        ? "Someone else saved this after you opened it."
        : "This submission was removed after you opened it.",
    );
    this.name = "SubmissionConflictError";
    this.current = current;
  }
}

export function isSubmissionConflict(e: unknown): e is SubmissionConflictError {
  return e instanceof SubmissionConflictError;
}

/** The stored row for one subject, or null. One row at most — unique index. */
async function readResult(
  checkInId: string,
  column: "student_id" | "team_id",
  id: string,
): Promise<CheckInResult | null> {
  const rows = unwrap(
    await db().from("check_in_results").select("*")
      .eq("check_in_id", checkInId).eq(column, id).limit(1),
  ) as CheckInResult[] ?? [];
  return rows[0] ?? null;
}

/**
 * Write a submission, creating the row the first time and updating it after.
 *
 * `expectedUpdatedAt` is the version the caller was editing — the row's
 * `updated_at` as they last read it, or null if they read no row at all. The
 * write only lands on that exact version, so two people who both opened the
 * team answer cannot overwrite each other unseen; the loser gets a
 * SubmissionConflictError holding what is actually stored.
 *
 * Find-then-write rather than upsert: the uniqueness that makes a result unique
 * is expressed as two partial indexes (one per subject), and a partial index
 * cannot be an ON CONFLICT arbiter.
 */
async function submit(
  checkInId: string,
  subject: { subject_type: "student"; student_id: string } | { subject_type: "team"; team_id: string },
  text: string,
  expectedUpdatedAt: string | null,
): Promise<void> {
  const column = subject.subject_type === "student" ? "student_id" : "team_id";
  const id = subject.subject_type === "student" ? subject.student_id : subject.team_id;
  const fields = () => ({ status: "submitted" as const, text, updated_at: new Date().toISOString() });

  // .select() is what makes a lost race visible: without a returned row, an
  // UPDATE that matched nothing is indistinguishable from one that succeeded.
  const write = async (expected: string): Promise<boolean> => {
    const rows = unwrap(
      await db().from("check_in_results").update(fields())
        .eq("check_in_id", checkInId).eq(column, id).eq("updated_at", expected)
        .select("id"),
    ) as { id: string }[] ?? [];
    return rows.length > 0;
  };

  if (expectedUpdatedAt === null) {
    // The caller saw no row, so this should be the first submission. If someone
    // got there first the partial unique index rejects the insert, and that
    // rejection is the conflict.
    const { error } = await db().from("check_in_results")
      .insert({ check_in_id: checkInId, ...subject, ...fields() });
    if (!error) return;
    if (!/duplicate key|23505/i.test(error.message)) throw dbError(error);

    const existing = await readResult(checkInId, column, id);
    // ...unless what it collided with is an empty draft. Those are created just
    // by opening the hand-in screen, and by the recorder on the team half, so a
    // student who submits before the list refetches collides with a row holding
    // nothing. Nobody lost a race there, and offering "keep yours or theirs"
    // against an empty box is a question with no meaning. Adopt it and write.
    if (existing && existing.status === "draft" && !existing.text?.trim()) {
      if (await write(existing.updated_at)) return;
      // It moved between the read and the write — that IS a race, so fall
      // through and report it against whatever is there now.
      throw new SubmissionConflictError(await readResult(checkInId, column, id));
    }
    throw new SubmissionConflictError(existing);
  }

  if (await write(expectedUpdatedAt)) return;

  const current = await readResult(checkInId, column, id);
  // Whoever moved the row stored the very text we were about to store, so there
  // is nothing to reconcile and nothing anyone can lose by claiming it. This is
  // the ordinary shape of "a mark was placed on the row" (grading bumps
  // updated_at) and of two people submitting the same agreed sentence.
  if (current && current.text === text && (await write(current.updated_at))) return;

  throw new SubmissionConflictError(current);
}

/**
 * The questions of an activity, for the page-mapping step.
 *
 * RLS ("student reads open activity_questions", 0014) already limits this to
 * activities open to them, so there is nothing to re-filter. A database without
 * 0014 has no such table; questions are an enhancement and the hand-in works
 * without them, so that one error degrades to none rather than blanking the
 * screen a student is trying to submit from.
 */
export async function listMyQuestions(activityId: string): Promise<ActivityQuestion[]> {
  try {
    return (
      (unwrap(
        await db().from("activity_questions").select("*")
          .eq("activity_id", activityId)
          .order("position").order("label"),
      ) as ActivityQuestion[] | null) ?? []
    );
  } catch (e) {
    if (/activity_questions/.test(String((e as Error)?.message ?? e))) return [];
    throw e;
  }
}

/**
 * The activity's marking ladder, as far as this student may read it.
 *
 * RLS (0039) only returns rows once the student has a RELEASED result on the
 * activity, and a database that has not run 0039 returns none at all — so an
 * empty list means "nothing to show", never an error. The graded-rubric card
 * is an enhancement on top of a grade that already reads fine without it.
 */
export async function listMyRubric(activityId: string): Promise<RubricItem[]> {
  return (
    (unwrap(
      await db().from("rubric_items").select("*")
        .eq("activity_id", activityId)
        .order("row_index"),
    ) as RubricItem[] | null) ?? []
  );
}

/**
 * Which ladder rows were picked on one of this student's results.
 *
 * Same visibility story as listMyRubric: RLS (0039) yields rows only for a
 * released result of their own or their team's, and none on an un-migrated
 * database.
 */
export async function listMyMarks(resultId: string): Promise<SubmissionMark[]> {
  return (
    (unwrap(
      await db().from("submission_marks").select("*")
        .eq("result_id", resultId)
        .order("question_index"),
    ) as SubmissionMark[] | null) ?? []
  );
}

/**
 * This student's result row for a check-in, or null. Never creates one.
 *
 * For a hand-in that has closed (0044): there is nothing left for a new draft
 * to be a draft of, and the database refuses to make one, but what was handed
 * in before the deadline is still theirs to look at.
 */
export async function findMyResult(checkInId: string, studentId: string): Promise<string | null> {
  const rows = (unwrap(
    await db().from("check_in_results").select("id")
      .eq("check_in_id", checkInId).eq("student_id", studentId).limit(1),
  ) as { id: string }[] | null) ?? [];
  return rows[0]?.id ?? null;
}

/**
 * This student's result row for a check-in, creating an empty one if missing.
 *
 * A PDF has to hang off a result row, and the row was only ever created when
 * work was submitted — so there was nothing for an upload to attach to. Created
 * as a DRAFT, which no count treats as handed in, so opening the hand-in screen
 * does not tell the instructor a student has submitted when they have not.
 *
 * Safe to call twice at once. The screen that calls this does so from a mount
 * effect, and React runs those twice in development; both calls read "no row"
 * and both inserted, the second hit uniq_result_student (0001), and the student
 * was told "That already exists." over a hand-in that had just been made for
 * them. So calls in flight for the same row share one promise, and an insert
 * that still loses — the same student in a second tab — reads the row that won,
 * which is the row this caller wanted.
 */
export function ensureMyResult(checkInId: string, studentId: string): Promise<string> {
  const key = `${checkInId}:${studentId}`;
  const pending = ensuring.get(key);
  if (pending) return pending;

  const made = makeMyResult(checkInId, studentId).finally(() => ensuring.delete(key));
  ensuring.set(key, made);
  return made;
}

const ensuring = new Map<string, Promise<string>>();

async function makeMyResult(checkInId: string, studentId: string): Promise<string> {
  const existing = await findMyResult(checkInId, studentId);
  if (existing) return existing;

  const { data, error } = await db().from("check_in_results").insert({
    check_in_id: checkInId,
    subject_type: "student",
    student_id: studentId,
    status: "draft",
  }).select("id");

  if (!error) return (data as { id: string }[])[0].id;
  if (!/duplicate key|23505/i.test(error.message)) throw dbError(error);

  const raced = await findMyResult(checkInId, studentId);
  if (raced) return raced;
  throw dbError(error);
}

/**
 * The TEAM's result row for a check-in, creating an empty one if missing.
 *
 * The team twin of ensureMyResult, and it exists for the same reason: audio
 * hangs off this row (0013), and the row was only created when the team
 * submitted written work — so the recorder was dark on every activity a team
 * had not typed an answer into yet. Recording the discussion is usually what
 * comes FIRST, so that ordering had it backwards.
 *
 * Created as a DRAFT, which statusOf reads as nothing-submitted, so a team
 * getting a recorder does not tell the instructor they have handed work in.
 *
 * Unlike the individual case the race here is real — every member of a team can
 * open the same activity at once, and the partial unique index lets exactly one
 * of them win. Losing that race is not an error: the row the winner made is the
 * row this caller wanted.
 */
export async function ensureTeamResult(checkInId: string, teamId: string): Promise<string> {
  const find = async (): Promise<string | null> => {
    const rows = (unwrap(
      await db().from("check_in_results").select("id")
        .eq("check_in_id", checkInId).eq("team_id", teamId).limit(1),
    ) as { id: string }[] | null) ?? [];
    return rows[0]?.id ?? null;
  };

  const found = await find();
  if (found) return found;

  const { data, error } = await db().from("check_in_results").insert({
    check_in_id: checkInId,
    subject_type: "team",
    team_id: teamId,
    status: "draft",
  }).select("id");

  if (!error) return (data as { id: string }[])[0].id;
  if (!/duplicate key|23505/i.test(error.message)) throw dbError(error);

  const raced = await find();
  if (raced) return raced;
  throw dbError(error);
}

/**
 * Submit (or re-submit) the student's own work for an activity. Version-checked
 * like the team half: one student with two tabs open loses work the same way.
 */
export async function submitMyWork(
  checkInId: string,
  studentId: string,
  text: string,
  expectedUpdatedAt: string | null,
): Promise<void> {
  await submit(checkInId, { subject_type: "student", student_id: studentId }, text, expectedUpdatedAt);
}

/**
 * Submit the team's work after the discussion — the second half of a check-in.
 * Any member may write it, but only over the version they were looking at: a
 * blind replace is how the discussion's answer disappears when the second
 * member presses Submit on a page they opened ten minutes earlier.
 */
export async function submitTeamWork(
  checkInId: string,
  teamId: string,
  text: string,
  expectedUpdatedAt: string | null,
): Promise<void> {
  await submit(checkInId, { subject_type: "team", team_id: teamId }, text, expectedUpdatedAt);
}
