// On-platform work (docs/buckets.md): every draft of a student's answer, and
// the sticky notes they add beside it. The tables are 0071's.

export type NoteColor = "yellow" | "blue" | "pink" | "green";

export const NOTE_COLORS: readonly NoteColor[] = [
  "yellow",
  "blue",
  "pink",
  "green",
];

/** How each note colour is painted, for the student and for staff alike. */
export const NOTE_FILL: Record<NoteColor, string> = {
  yellow: "#fdf3c4",
  blue: "#dceefe",
  pink: "#fde2ea",
  green: "#dcf5e3",
};

/** A sticky note a student added while working. Never changed once added. */
export interface WorkNote {
  id: string;
  activity_id: string;
  student_id: string;
  body: string;
  color: NoteColor;
  /** The draft they were on when they wrote it; null before the first. */
  draft_n: number | null;
  created_at: string;
}

/** A draft without its text (work_draft_list): its number, when, and how long. */
export interface DraftStamp {
  n: number;
  created_at: string;
  words: number;
}

/** One student's row of work_summary(). */
export interface StudentWorkSummary {
  student_id: string;
  drafts: number;
  notes: number;
  first_at: string | null;
  last_at: string | null;
}

/** One row of class_work_counts() (0073): a student's work on one assignment. */
export interface WorkCount {
  activity_id: string;
  student_id: string;
  drafts: number;
  notes: number;
  questions: number;
}
