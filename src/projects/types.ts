// Projects (0059): the rows as the app reads them.
//
// A project is a rubric the staff take round a project fair. It is not an
// activity: students hand nothing in. They see their course's projects and
// rubrics, and — once the instructor releases one (0063) — their own team's
// scores and the graders' reasons, never who graded. Each team gets graders
// (slots 1, 2, …); each grader gives every category a 1–5 score and a reason,
// then marks their grading done. A measured category (0062) also takes a
// number in the unit the instructor set — a run's time, say — and that number
// can stand in for its reason.
//
// A project can also take a video from each team (0065). Then a grader can
// ask for an AI draft of the team's grading — see ./video.ts. The draft is
// the staff's alone and is never a grade: what counts is still what a grader
// saved on their own sheet. Since 0066 a video is handed in on a video
// activity, whose grading is a project linked to it (activity_id); a project
// on its own no longer takes one.

/** Each category is out of this many points. */
export const POINTS_PER_CATEGORY = 5;
/** The longest reason the database keeps (0059). */
export const REASON_MAX = 4000;
/** The most grader slots the database allows on one team (0059). */
export const MAX_SLOTS = 20;
/** The longest unit the database keeps (0062). */
export const UNIT_MAX = 40;

/**
 * A scale is scored 1–5 with a reason. A measured category is scored 1–5 too,
 * and its grader also types in a number, in the category's unit (0062).
 */
export type CategoryKind = "scale" | "measured";

export interface Project {
  id: string;
  course_id: string;
  title: string;
  /** How many grader slots each team shows to begin with. */
  graders_per_team: number;
  /**
   * The teams being graded. Null: the project follows the course's current
   * teams until the first grade fixes them. Set before that, they are the
   * project's own (0073).
   */
  team_set_id: string | null;
  position: number;
  /**
   * When the instructor let students see their results (0063). Null until
   * then, and on a database without 0063.
   */
  released_at: string | null;
  /**
   * Whether teams hand a video in for this project (0065), for the staff to
   * grade from instead of — or as well as — standing at a table. False on a
   * database without 0065.
   */
  takes_video: boolean;
  /**
   * The video activity this project holds the grading of (0066), or null for
   * a project on its own. The database makes and links it when an activity
   * becomes a video; the activity owns the title, week and visibility, and
   * the Projects lists leave it out. Null on a database without 0066.
   */
  activity_id: string | null;
  /**
   * A video activity each student hands in alone (0072). Its "teams" are then
   * teams of one, named for the student, in a set the database keeps. False
   * on a database without 0072.
   */
  individual: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProjectCategory {
  id: string;
  project_id: string;
  position: number;
  name: string;
  /** What each point means: levels[0] describes a 1, levels[4] a 5. */
  levels: string[];
  /** "scale" on a database without 0062. */
  kind: CategoryKind;
  /** What a measured category's number is in ("seconds"); "" for a scale. */
  unit: string;
  created_at: string;
}

/** One grader's go at one team. */
export interface ProjectGrading {
  project_id: string;
  team_id: string;
  slot: number;
  grader_name: string;
  /** Set when the grader marked it done. */
  done_at: string | null;
  updated_by: string | null;
  updated_at: string;
}

/** One category of one grading. */
export interface ProjectScore {
  project_id: string;
  team_id: string;
  slot: number;
  category_id: string;
  /** Null when a reason was written before a score was picked. */
  score: number | null;
  reason: string;
  /** A measured category's number. Null until it's typed in, and on a database without 0062. */
  value: number | null;
  updated_at: string;
}

/** Everything one project's screens show. */
export interface ProjectSnapshot {
  project: Project;
  categories: ProjectCategory[];
  gradings: ProjectGrading[];
  scores: ProjectScore[];
}

/** The project list: each project with just enough to show its progress. */
export interface ProjectsOverview {
  projects: Project[];
  /** Categories per project id. */
  categoryCount: Map<string, number>;
  gradings: Pick<ProjectGrading, "project_id" | "team_id" | "slot" | "done_at">[];
}

/**
 * A project as Roster and teams sees it (0073): the set it grades and whether
 * a grade has fixed it there. A video activity's project is one too.
 */
export interface ProjectTeams {
  id: string;
  title: string;
  /** The video activity it is the grading of (0066), or null for a project fair. */
  activity_id: string | null;
  /** The set it grades; null while it follows the class's teams (0059). */
  team_set_id: string | null;
  /** A team has been graded on it, so it keeps the teams it has (0059). */
  graded: boolean;
  /** A video each student hands in alone (0072): its teams of one are the database's, not teams to form. */
  individual: boolean;
}

/** Which grading: a team's slot on a project. */
export interface GradingKey {
  projectId: string;
  teamId: string;
  slot: number;
}

// ------------------------------------------------------------ for students

/** A project as a student's Projects tab lists it: the project and its rubric (0063). */
export interface StudentProject {
  project: Project;
  categories: ProjectCategory[];
}

/**
 * One category of one done grading, as a student reads it once results are
 * released (project_results, 0063). Graders are numbered 1, 2, … in slot
 * order; their names never leave the staff.
 */
export interface ReleasedScore {
  grader: number;
  category_id: string;
  score: number | null;
  /** A measured category's number, or null. */
  value: number | null;
  reason: string;
}

/** What project_results (0063) hands a student about their own team. */
export type ProjectResults =
  | { released: false }
  | {
      released: true;
      released_at: string;
      /** Null: they weren't on any of the teams this project graded. */
      team: null;
    }
  | {
      released: true;
      released_at: string;
      team: { id: string; name: string };
      /** Gradings marked done; only those count. */
      graders: number;
      scores: ReleasedScore[];
    };
