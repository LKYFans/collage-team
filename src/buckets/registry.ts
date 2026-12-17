// The only list of buckets in the code. The database lists the same ids and
// needs (supabase/migrations/0067_bucket_switches.sql), and docs/buckets.md
// the same tables; registry.test.ts checks all three agree.

import type { ActivityType } from "@/checkins/types";
import type { BucketDef, BucketFacultyScreen, BucketId, BucketStudentScreen } from "./types";

export const BUCKETS: readonly BucketDef[] = [
  {
    id: "assignments",
    label: "Assignments",
    blurb: "Post work, collect it from students, and grade it.",
    requires: [],
    onForNewClasses: true,
    activityTypes: ["assignment", "challenge", "combo", "skills", "amplify"],
    facultyScreens: [],
    studentScreens: [],
    tables: [
      "activity_questions", "rubric_items", "submission_marks", "submission_files",
      "submission_pages", "hand_in_reopens", "feedback_images", "recordings",
    ],
  },
  {
    id: "teams",
    label: "Teams",
    blurb: "Put students into teams and keep those teams across the term.",
    requires: [],
    onForNewClasses: true,
    activityTypes: [],
    // The Teams tab stays without it, as "Students": the roster and the class
    // code are the basics.
    facultyScreens: [],
    studentScreens: [],
    tables: ["team_sets", "teams", "team_members", "activity_rosters"],
  },
  {
    id: "live_discussion",
    label: "Live discussion grading",
    blurb: "Staff mark each team's discussion while it happens in class.",
    requires: ["teams", "assignments"],
    onForNewClasses: true,
    activityTypes: [],
    facultyScreens: ["checkin"],
    studentScreens: [],
    tables: ["tutorial_marks", "tutorial_graders"],
  },
  {
    id: "live_questions",
    label: "Live questions",
    blurb: "Questions answered alone, then as a team, in class.",
    requires: [],
    onForNewClasses: true,
    activityTypes: ["live"],
    facultyScreens: [],
    studentScreens: [],
    tables: [
      "live_state", "live_questions", "live_keys", "live_responses", "live_votes",
      "live_locks", "live_attempts", "live_leader_votes", "live_team_setup", "live_explanations",
    ],
  },
  {
    id: "projects",
    label: "Project grading",
    blurb: "Grade project presentations live, with several graders at once.",
    requires: ["teams"],
    onForNewClasses: true,
    activityTypes: [],
    facultyScreens: ["projects"],
    studentScreens: ["projects"],
    tables: ["projects", "project_categories", "project_gradings", "project_scores"],
  },
  {
    id: "peer_eval",
    label: "Peer evaluation",
    blurb: "Students rate their teammates' contribution.",
    requires: ["teams"],
    onForNewClasses: true,
    activityTypes: ["teameval"],
    facultyScreens: [],
    studentScreens: [],
    tables: ["te_settings", "te_categories", "te_questions", "te_ratings", "te_comments", "te_submissions", "te_notes"],
  },
  {
    id: "team_files",
    label: "Team files",
    blurb: "A shared drive for each team.",
    requires: ["teams"],
    onForNewClasses: true,
    activityTypes: [],
    facultyScreens: [],
    studentScreens: ["tr", "trDetail"],
    tables: ["team_resources", "team_folders"],
  },
  {
    id: "instructor_ai",
    label: "Instructor AI helper",
    blurb: "Drafts, sorts and fills in for the instructor, who applies each change.",
    requires: [],
    onForNewClasses: true,
    activityTypes: [],
    facultyScreens: [],
    studentScreens: [],
    tables: [],
  },
  {
    id: "on_platform_work",
    label: "On-platform work",
    blurb: "Students write their work here; every draft and note is kept, so you see how they got there.",
    requires: ["assignments"],
    onForNewClasses: false,
    activityTypes: [],
    facultyScreens: [],
    studentScreens: [],
    tables: ["work_drafts", "work_notes"],
  },
  {
    id: "ai_for_students",
    label: "AI for students",
    blurb: "A tutor beside students' work that helps them think rather than answering for them; you can read every conversation.",
    requires: ["on_platform_work"],
    onForNewClasses: false,
    activityTypes: [],
    facultyScreens: [],
    studentScreens: [],
    tables: ["student_ai_messages"],
  },
  {
    id: "student_progress",
    label: "Student progress",
    blurb: "A page per student: what they've handed in, what's late, their grade so far, and how they worked.",
    requires: [],
    onForNewClasses: false,
    activityTypes: [],
    facultyScreens: ["progress"],
    studentScreens: [],
    tables: [],
  },
  {
    id: "formative_checks",
    label: "Formative checks",
    blurb: "Short quizzes, like a Google Form, that mark themselves and show students what they got right.",
    requires: [],
    onForNewClasses: false,
    activityTypes: ["quiz"],
    facultyScreens: [],
    studentScreens: [],
    tables: ["quiz_settings", "quiz_questions", "quiz_keys", "quiz_attempts", "quiz_answers"],
  },
];

/**
 * The basics' tables: every class has them, whatever buckets are on. As in
 * docs/buckets.md; registry.test.ts checks.
 */
export const BASICS_TABLES: readonly string[] = [
  "courses", "profiles", "students", "course_invites", "course_tfs", "tf_invitation_declines",
  "course_weeks", "activities", "check_ins", "check_in_results", "tutorial_absences",
  "buckets", "course_buckets", "class_changes", "platform_admins", "class_rules", "course_rules",
  "platform_settings", "ai_allowed",
];

const byId = new Map(BUCKETS.map((b) => [b.id, b]));

export function bucketDef(id: BucketId): BucketDef {
  const b = byId.get(id);
  if (!b) throw new Error(`No bucket called ${id}`);
  return b;
}

/** Which bucket an activity kind belongs to. Every kind belongs to one. */
export function bucketOfType(type: ActivityType): BucketId {
  const b = BUCKETS.find((d) => d.activityTypes.includes(type));
  // A kind no bucket lists is a kind added without updating the registry;
  // registry.test.ts catches it. Assignments is the safe home meanwhile.
  return b?.id ?? "assignments";
}

/** Which bucket a faculty screen belongs to, or null for the basics. */
export function bucketOfFacultyScreen(screen: string): BucketId | null {
  return BUCKETS.find((d) => (d.facultyScreens as string[]).includes(screen))?.id ?? null;
}

/** Which bucket a student screen belongs to, or null for the basics. */
export function bucketOfStudentScreen(screen: string): BucketId | null {
  return BUCKETS.find((d) => (d.studentScreens as string[]).includes(screen))?.id ?? null;
}

export type { BucketFacultyScreen, BucketStudentScreen };
