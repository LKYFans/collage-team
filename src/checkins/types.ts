// DB row types (mirror supabase/migrations/0001_init.sql).

export interface Course {
  id: string;
  /** The account that owns this session; enforced by RLS. */
  owner_id: string | null;
  name: string;
  code: string | null;
  term: string | null;
  /** The week whose team discussions are running right now, if any. */
  live_week: number | null;
  /** Course-wide, not per person — every TF on the course gets the same. */
  tf_can_grade: boolean;
  tf_can_checkin: boolean;
  /**
   * Whether a TF who grades releases grades themselves, or sends them for the
   * instructor's review (0055). Optional because a database without 0055 has
   * no column, and there the database still holds TFs to review.
   */
  tf_can_release?: boolean;
  /**
   * When this course's uploaded media was cleared, if it ever was (0027).
   * Optional because a database without 0027 has no column at all, and
   * undefined reads as "not cleared", which is the truth there.
   */
  artifacts_cleared_at?: string | null;
  /**
   * The team set the class is using now (0045) — what the assistant edits, the
   * check-in sheet marks and students see. Optional because a database without
   * 0045 has no column; currentSetOf() then falls back to the old pick.
   */
  current_team_set_id?: string | null;
  /**
   * An AP 50 course: the instructor's "AP 50 course" box (0071), which is what
   * offers Combo, Challenge, Skills and Amplify. Optional because a database
   * without 0071 has no column — and there every course could make all four,
   * so undefined reads as ticked (isAP50Course), which is the truth there.
   */
  legacy_types?: boolean;
  created_at: string;
}

/** Account kind. Faculty get the gradebook app; students get the student view. */
export type Role = "faculty" | "student";

export interface Profile {
  id: string;
  role: Role;
  full_name: string | null;
  created_at: string;
}

/**
 * The design keys its layout off SCOPE, not type — type only picks a label and
 * an accent colour. Getting this backwards is the easiest mistake to make here.
 */
/**
 * "live" is live questions (0047): answered alone before class, then agreed as
 * a team in class. Its two halves are scored from the answers by score_live,
 * not graded against a rubric.
 */
/**
 * "teameval" is a team evaluation (0058): each student rates themselves and
 * each teammate on the instructor's categories. Its one individual half is
 * scored by score_team_eval — points for submitting, less a late penalty.
 */
/**
 * "video" is a video activity (0066): each team hands in one video, and a
 * grader scores it on a 1–5-per-category rubric. Its grading lives on the
 * project the database links to it; release_video writes the team's total to
 * each member's individual half.
 */
/**
 * "upload" is the ordinary assignment (0070): each student hands in one file,
 * of any kind, and staff grade it against the rubric. It is what a course that
 * is not AP 50 sets in place of a Combo or a Challenge, so a person reads it as
 * "Assignment" (TYPE_LABEL). The id is not "assignment" because the student
 * app already uses Assignment for any activity row it lists, and a type with
 * the same name would make every `Assignment` in that code ambiguous.
 */
export type ActivityType =
  | "challenge"
  | "combo"
  | "skills"
  | "amplify"
  | "upload"
  | "live"
  | "teameval"
  | "video";
export type Scope = "indiv" | "team" | "both";

export const SCOPE_OF: Record<ActivityType, Scope> = {
  challenge: "both",
  combo: "indiv",
  skills: "indiv",
  // Amplify used to be team-only. It is "both" now: students hand in their own
  // work AND the team is checked in on it, exactly like a Challenge. Existing
  // Amplify activities were given their missing individual check-in by 0023 —
  // scope decides which check_ins must exist, and without that row the new
  // Individual tab has nothing to hand in to.
  amplify: "both",
  upload: "indiv",
  live: "both",
  teameval: "indiv",
  // The team hands in one video, but each member gets the team's total as
  // their own grade (release_video, 0066). An individual half is what puts it
  // in every student's total and the Canvas export, and keeps it off the
  // team check-in sheet.
  video: "indiv",
};

/**
 * Whose work an activity's badge says it is. Only a video differs from
 * SCOPE_OF: the team hands it in, though each member's grade is their own.
 */
export function workScope(type: ActivityType): Scope {
  return type === "video" ? "team" : SCOPE_OF[type];
}

/**
 * Types whose INDIVIDUAL half is answered somewhere other than this app, and
 * the name of the place. Null — every other type — means the student hands
 * their work in here.
 *
 * Amplify's questions live on Amplify. Students answer them there, and the
 * instructor marks from the report on that platform, so asking for a PDF here
 * is asking for the same work twice: the ones who bother upload a screenshot
 * of an answer already sitting in front of the marker, and the rest are told
 * they are Late for a hand-in that was never theirs to make.
 *
 * This does NOT make the half disappear. The check-in stays, the mark is still
 * recorded here, and it still reaches the gradebook and the Canvas export —
 * only the handing-in moves. Which is why this is its own fact and not a
 * change to SCOPE_OF: scope says which halves EXIST, this says where one of
 * them is done, and folding the two together would delete the grade to remove
 * the upload button.
 */
export const INDIV_ELSEWHERE: Record<ActivityType, string | null> = {
  challenge: null,
  combo: null,
  skills: null,
  amplify: "Amplify",
  upload: null,
  // Answered in the app, on its own screen — not a hand-in, and not elsewhere.
  live: null,
  teameval: null,
  video: null,
};

/**
 * What a student hands in for an activity's individual half, and so which
 * screen they hand it in on and which pane a marker reads it in.
 *
 *   pdf-pages  one PDF, and which of its pages answer which question (0015)
 *   pdf        one PDF, read whole: a combo is the week's work in one file, and
 *              asking which page answers which of six questions buys nothing
 *   file       one file of any kind (0070), which may or may not be a PDF
 *
 * Null for the types that have screens of their own and no file at all. This
 * is the one place that decides it: the hand-in screen, the grading pane and
 * the copy that says "PDF" or "file" all read this table rather than asking
 * what type an activity is.
 */
export type HandIn = "pdf-pages" | "pdf" | "file";

export const HAND_IN: Record<ActivityType, HandIn | null> = {
  challenge: "pdf-pages",
  combo: "pdf",
  skills: "pdf-pages",
  amplify: "pdf-pages",
  upload: "file",
  live: null,
  teameval: null,
  video: null,
};

/** The hand-in as a sentence says it: "Upload a PDF first", "Your file was never submitted". */
export const HAND_IN_NOUN: Record<HandIn, string> = {
  "pdf-pages": "PDF",
  pdf: "PDF",
  file: "file",
};

export const TYPE_LABEL: Record<ActivityType, string> = {
  challenge: "Challenge",
  combo: "Combo",
  skills: "Skills",
  amplify: "Amplify",
  upload: "Assignment",
  live: "Live questions",
  teameval: "Team evaluation",
  video: "Video",
};

/**
 * AP 50's own types: offered only in a course marked as an AP 50 course.
 *
 * A Combo is AP 50's scanned write-up against AP 50's Combo rubric, a
 * Challenge its page-mapped problem set, Skills and Amplify the two halves of
 * its weekly rhythm. Any other course hands work in as an Assignment. The
 * list mirrors ap50_type() in supabase/migrations/0071_ap50_types.sql, which
 * refuses these four anywhere else: change the two together.
 */
export const AP50_TYPES: readonly ActivityType[] = ["combo", "challenge", "skills", "amplify"];

/** Ticked, or a database without 0071 (see Course.legacy_types). */
export function isAP50Course(course: Pick<Course, "legacy_types"> | null | undefined): boolean {
  return course?.legacy_types !== false;
}

/**
 * Every type this course may make, in TYPE_LABEL's order. Every picker reads
 * this; nothing else decides which types a course offers.
 */
export function offeredTypes(course: Pick<Course, "legacy_types"> | null | undefined): ActivityType[] {
  const ap50 = isAP50Course(course);
  return (Object.keys(TYPE_LABEL) as ActivityType[]).filter((t) => ap50 || !AP50_TYPES.includes(t));
}

/**
 * What a new piece of handed-in work is unless the instructor picks otherwise:
 * a Combo in an AP 50 course, as it always was, and an Assignment anywhere
 * else.
 */
export function newActivityType(course: Pick<Course, "legacy_types"> | null | undefined): ActivityType {
  return isAP50Course(course) ? "combo" : "upload";
}

export const SCOPE_LABEL: Record<Scope, string> = {
  both: "Individual + team",
  indiv: "Individual",
  team: "Team",
};

export interface Student {
  id: string;
  /** Set when a student account claims this roster row (matched on email). */
  user_id?: string | null;
  course_id: string;
  name: string;
  email: string | null;
  avatar_tint: string | null;
  position: number;
  created_at: string;
  /**
   * The section this student is in (0069); null, none yet. Optional because a
   * database without 0069 has no column, which reads as no section.
   */
  section_id?: string | null;
}

/**
 * One section of a course (0069). A team works inside one: its section is the
 * section of the people on it, read through teamSection (sections.ts).
 */
export interface CourseSection {
  id: string;
  course_id: string;
  name: string;
  position: number;
  created_at: string;
}

export interface FileRef {
  name: string;
  size?: string;
  /**
   * Where the bytes are, in the `activity-files` bucket: `<activity_id>/<file>`.
   * Absent on rows written before 0012, which recorded a file NAME and nothing
   * else — those cannot be opened, only listed.
   */
  path?: string;
  /** MIME type as the browser reported it, so a viewer knows what it has. */
  mime?: string;
}

/**
 * What `opens_at` is set to when faculty simply switch an activity off.
 *
 * Visibility is one column and the rule is `opens_at <= now()`, so "not
 * visible, no date in mind" needs an instant that will never arrive rather than
 * a second column that could disagree with the first. Anything at or past this
 * reads as off; the UI never prints it as a date.
 */
export const HIDDEN_INSTANT = "9999-12-31T00:00:00.000Z";

/** Whether this instant is the "switched off" sentinel rather than a schedule. */
export function isHiddenInstant(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const at = Date.parse(iso);
  // A generous threshold rather than string equality: the column round-trips
  // through Postgres, which may hand back a different but equal rendering.
  return !Number.isNaN(at) && at >= Date.parse("9000-01-01T00:00:00.000Z");
}

export interface Activity {
  id: string;
  course_id: string;
  week: number | null;
  topic: string | null;
  title: string;
  dates_label: string | null;
  type: ActivityType;
  /**
   * What this activity is out of. One number, chosen by faculty; every
   * criterion deducts from it.
   */
  points_total: number;
  /**
   * The shape points used to be expressed in — N questions worth P each.
   * Replaced by points_total in 0014, which was backfilled from their product.
   * Left on the type because the columns are still there; read nothing from
   * them.
   *
   * @deprecated
   */
  question_count: number;
  /** @deprecated see question_count */
  points_per_question: number;
  /**
   * Marked complete/incomplete rather than out of points. A CHOICE per activity
   * (0019), no longer a property of the type — an instructor can run a Challenge
   * for points, or a Combo for completion, however their course actually works.
   * Optional on the type because a client reading a database without 0019 gets
   * undefined, and isCompletion() falls back to the old map for exactly that.
   */
  completion?: boolean | null;
  /** One instant, replacing the older per-scope due columns below. */
  due_at: string | null;
  stage: number; // 0 setup,1 individual,2 discuss,3 resubmit,4 closed
  resubmit_mode: "team" | "individual" | "choice";
  source_text: string | null;
  files: FileRef[];
  opens_at: string | null;
  individual_due_at: string | null;
  team_due_at: string | null;
  posted: boolean;
  position: number;
  created_at: string;
  /**
   * The team set this activity's teams come from when it has teams of its
   * own (0068); null, the class's. Optional because a database without 0068
   * has no column, which reads as the class's teams. Read an activity's teams
   * through teamsOf or myTeamIdFor (rosters.ts), never off this.
   */
  team_set_id?: string | null;
}

export interface TeamSet {
  id: string;
  course_id: string;
  /** The activity this set was made for, when it was made for one. Never the class's teams (0068). */
  activity_id: string | null;
  /**
   * Made for the activities and projects that point at it (0073), one or
   * several: never the class's teams. Every set made for an activity is one.
   * Absent before 0073.
   */
  own?: boolean;
  name: string | null;
  team_size: number | null;
  locked: boolean;
  /**
   * Made by the database for an individual video activity (0072): one team per
   * student. Never teams anyone formed, so listTeamSets leaves it out.
   */
  solo?: boolean;
  /**
   * Who puts students on its teams (0075): the instructor, or the students
   * themselves, who still can or have finished. Absent before 0075, which
   * reads as the instructor. Read whether they can now through picksOpen.
   */
  picking?: "staff" | "open" | "closed";
  /** When choosing closes by itself. */
  picks_close_at?: string | null;
  created_at: string;
}

export interface Team {
  id: string;
  team_set_id: string;
  name: string;
  position: number;
  created_at: string;
}

/** A team with its resolved member students (composed client-side). */
export interface TeamWithMembers extends Team {
  members: Student[];
}

export type CheckInKind = "individual" | "team";
export type CheckInScale = "points" | "ci";

export interface CheckIn {
  id: string;
  activity_id: string;
  label: string;
  kind: CheckInKind;
  phase: string | null;
  scale: CheckInScale;
  max_points: number | null;
  posted: boolean;
  position: number;
  created_at: string;
}

export type ResultStatus =
  | "none"
  | "draft"
  | "submitted"
  | "needs_review"
  | "scored"
  | "excused"
  | "discussing";

export interface CheckInResult {
  id: string;
  check_in_id: string;
  subject_type: "student" | "team";
  student_id: string | null;
  team_id: string | null;
  status: ResultStatus;
  score: number | null;
  is_ci: boolean;
  /**
   * Only meaningful when `is_ci`: true is Complete, false is Not complete
   * (0024). Optional on the type because a client reading a database without
   * 0024 gets undefined, which `?? true` reads as the old "is_ci means
   * Complete" behaviour.
   */
  ci_met?: boolean | null;
  text: string | null;
  files: FileRef[];
  transcription: string | null;
  transcription_state: "none" | "auto" | "confirmed";
  flagged: boolean;
  /** When the student handed it in. updated_at is bumped by grading too. */
  submitted_at: string | null;
  /** The instructor's note back. `text` is the student's own work. */
  feedback: string | null;
  updated_at: string;
}

/**
 * One audio artefact of a discussion, attached to a check-in result.
 *
 * `path` is an object path inside the private `recordings` bucket, not a URL:
 * the only URL that plays it is a signed one that expires, so storing a URL
 * would leave rows that stop working (see src/checkins/audio.ts).
 */
export interface Recording {
  id: string;
  result_id: string;
  path: string;
  /** Null when the browser could not tell us how long the take ran. */
  duration_ms: number | null;
  /** The team kept this one in Team resources (0021). */
  in_resources?: boolean | null;
  /** What the team called it. Null means it is still just "Take N". */
  title?: string | null;
  created_by: string | null;
  created_at: string;
}

// ---------------------------------------------- the faculty Activities design

export interface CourseWeek {
  id: string;
  course_id: string;
  week: number;
  /** What it is called, when "Week N" is not it (0033). Null means the number. */
  title?: string | null;
  dates_label: string | null;
  created_at: string;
}

/**
 * One question or sub-question of an activity, written on the rubric page.
 *
 * MAY carry points of its own (0034), because a real rubric does not spread an
 * activity's total evenly: Kelly's combo is 3, 2, 3, 2, 5, 5 across six
 * questions. Null means unset, and unset behaves exactly as every question did
 * before — its criteria deduct from the activity's total.
 *
 * The activity still has ONE total and criteria still deduct from it. Nothing
 * derives points_total from these, and nothing rescales them to match: a course
 * whose questions do not add up is a real state somebody reaches by typing, and
 * it is reported rather than quietly corrected. What this is NOT is a return to
 * the old count x points shape, which could not describe an assignment where
 * the questions are worth different amounts.
 */
export interface ActivityQuestion {
  id: string;
  activity_id: string;
  /** "1", "2", "2a" — a sub-question is a naming convention, not a second table. */
  label: string;
  /** Ordering. Renumbered on every add and delete, so nothing may key off it. */
  position: number;
  created_at: string;
}

/** One line of an activity's deduction ladder. */
export interface RubricItem {
  id: string;
  activity_id: string;
  row_index: number;
  description: string;
  deduction: number;
  /** Base ladder rows cannot be deleted; faculty-added ones can. */
  is_custom: boolean;
  /**
   * Which question or sub-question this criterion belongs to — "1", "2b".
   * NULL is the shared ladder written before 0012: it applies to every
   * question, and the builder shows it as such rather than hiding it.
   */
  question_label: string | null;
  created_at: string;
}

/**
 * Which ladder ROW was picked for one question of one submission.
 *
 * The row, not its point value: two rows may carry the same deduction, and
 * storing the value would make them indistinguishable and un-selectable.
 */
export interface SubmissionMark {
  id: string;
  result_id: string;
  /**
   * The question's POSITION when the mark was made. Kept written, but never
   * key off it: positions are renumbered every time a question is added or
   * deleted, so an index points at whichever question later inherited it.
   */
  question_index: number;
  /**
   * Which question this is a mark on (0026). Null for a mark on an activity
   * with no activity_questions rows — the grading screen synthesises questions
   * for those, and a synthesised one has no row to point at — and for a mark
   * 0026's backfill could not place.
   */
  question_id: string | null;
  rubric_item_id: string;
  created_at: string;
}

export interface CourseTF {
  id: string;
  course_id: string;
  name: string;
  email: string | null;
  avatar_tint: string | null;
  /** Set once the TF signs up with the address they were added under. */
  user_id: string | null;
  position: number;
  created_at: string;
  /**
   * The sections this TF leads (0069). Empty means none named, which reads as
   * the whole course. Optional because a database without 0069 has no column.
   */
  section_ids?: string[];
}

/**
 * What each type meant before completion became a per-activity choice (0019).
 *
 * Kept as the FALLBACK only: a database without 0019 has no column, so the row
 * arrives with `completion` undefined and this is what it meant. Read through
 * isCompletion(), never directly — reading the map directly is how a Challenge
 * an instructor deliberately set to points goes on saying "Completion".
 */
export const IS_COMPLETION: Record<ActivityType, boolean> = {
  challenge: true,
  combo: false,
  amplify: true,
  skills: false,
  upload: false,
  live: false,
  teameval: false,
  video: false,
};

export const TYPE_ACCENT: Record<ActivityType, string> = {
  challenge: "var(--fv-orange)",
  combo: "var(--fv-navy-700)",
  amplify: "var(--fv-lavender)",
  skills: "var(--fv-sky)",
  upload: "var(--fv-emerald)",
  live: "#7c3aed",
  teameval: "#0f766e",
  video: "#be185d",
};

/**
 * Is this activity marked complete/incomplete rather than out of points?
 *
 * The column wins when it is there. Falsy-vs-nullish matters: `false` is a real
 * answer an instructor chose, so only null/undefined falls back to the type.
 */
/** "Week 3 · Lab", or the title alone for an activity in no week. */
export function activityLabel(a: Pick<Activity, "week" | "title">): string {
  return a.week != null ? `Week ${a.week} · ${a.title}` : a.title;
}

export function isCompletion(a: Pick<Activity, "type" | "completion">): boolean {
  return a.completion ?? IS_COMPLETION[a.type];
}
