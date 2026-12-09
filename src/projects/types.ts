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
// A panel rubric (0067) adds two kinds that aren't scored — a requirement a
// judge says is met or not, and a box for notes — and, on any category, what
// to look for, a weight, and whether students may ever see it. A requirement
// can cap a scored category while it isn't met ("one fabricated citation caps
// grounding at Pass").

/** Each category is out of this many points. */
export const POINTS_PER_CATEGORY = 5;
/** The longest reason the database keeps (0059). */
export const REASON_MAX = 4000;
/** The most grader slots the database allows on one team (0059). */
export const MAX_SLOTS = 20;
/** The longest unit the database keeps (0062). */
export const UNIT_MAX = 40;
/** The longest "what to look for" the database keeps (0067). */
export const GUIDANCE_MAX = 2000;
/** What 0073 keeps of a project's description. */
export const DESCRIPTION_MAX = 4000;

/**
 * A scale is scored 1–5 with a reason. A measured category is scored 1–5 too,
 * and its grader also types in a number, in the category's unit (0062). A
 * check is met or not met, with a reason when it isn't; a note is free text
 * and nothing more (0067). Only scales and measured categories count toward
 * the score.
 */
export type CategoryKind = "scale" | "measured" | "check" | "note";

export interface Project {
  id: string;
  course_id: string;
  title: string;
  /**
   * What the project is about, in the instructor's words (0073). Collage
   * Capture compares a student's chats with it, in their browser, to tell
   * project chats from the rest. "" for none, and on a database without 0073.
   */
  description: string;
  /** How many grader slots each team shows to begin with. */
  graders_per_team: number;
  /**
   * The teams being graded. Null until the first grade: the project follows
   * the course's current teams until then.
   */
  team_set_id: string | null;
  position: number;
  /**
   * When the instructor let students see their results (0063). Null until
   * then, and on a database without 0063.
   */
  released_at: string | null;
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
  /** What the graders should look for, shown under the name (0067); "" for nothing. */
  guidance: string;
  /** Its share of the score, in percent; null for an equal share (0067). Scored kinds only. */
  weight: number | null;
  /** Never shown to students, even once released (0067). */
  staff_only: boolean;
  /** A check's cap: while it isn't met, this category's score… (0067) */
  caps_category: string | null;
  /** …can be at most this. */
  cap_score: number | null;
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
  /** A check's verdict. Null until given, and on a database without 0067. */
  met: boolean | null;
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
  /** A check's verdict, or null (0067). */
  met: boolean | null;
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
