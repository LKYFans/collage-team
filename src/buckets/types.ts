// What a bucket is. The list of buckets is registry.ts; whether one is on in
// a class is active.ts. See docs/buckets.md for what each one is for.

import type { ActivityType } from "@/checkins/types";

/** Every bucket that exists. The database's `buckets` table has the same ids (0067). */
export type BucketId =
  | "assignments"
  | "teams"
  | "live_discussion"
  | "live_questions"
  | "projects"
  | "peer_eval"
  | "team_files"
  | "instructor_ai"
  | "on_platform_work"
  | "ai_for_students"
  | "student_progress"
  | "formative_checks";

/** Faculty screens that belong to one bucket. The rest are the basics. */
export type BucketFacultyScreen = "projects" | "checkin" | "progress";

/** Student screens that belong to one bucket. The rest are the basics. */
export type BucketStudentScreen = "tr" | "trDetail" | "projects";

export interface BucketDef {
  id: BucketId;
  /** Its name on the admin page, and the heading in docs/buckets.md. */
  label: string;
  /** One line under the label. */
  blurb: string;
  /** Buckets that must be on for this one to be. */
  requires: BucketId[];
  /**
   * On in a class made without choosing (on_for_new_classes in the database),
   * and when a class's switches can't be read. The buckets that existed
   * before switches are; ones added since start off.
   */
  onForNewClasses: boolean;
  /** Activity kinds that belong to it: offered by "+ Activity", hidden when it's off. */
  activityTypes: ActivityType[];
  facultyScreens: BucketFacultyScreen[];
  studentScreens: BucketStudentScreen[];
  /** The tables holding its data, as in docs/buckets.md ("Its data"). */
  tables: string[];
}
