// Rows of the Progress tables (supabase/migrations/0064_progress_and_chats.sql)
// and the roster around them, as the teaching team's reads fetch them. Staff
// read a team's trail through the same policies a team member does
// (progress_reads_team), and never write any of it. Storage shapes only:
// screens see ../types.ts, never these.

export interface ProgressTerm {
  course_id: string;
  /** The Monday of teaching week 1, as YYYY-MM-DD. */
  week1_starts_on: string;
}

export interface ProgressMilestone {
  id: string;
  course_id: string;
  title: string;
  asks: string;
  due_at: string;
  position: number;
}

export interface ProgressMark {
  milestone_id: string;
  team_id: string;
  done_at: string;
  claim: string;
  note: string;
}

export interface SourceAuthor {
  family: string;
  initials?: string;
}

export interface ProgressSource {
  id: string;
  team_id: string;
  /** 'source' is in the bibliography; 'evidence' is the team's own (an interview). */
  kind: "source" | "evidence";
  authors: SourceAuthor[];
  year: number | null;
  title: string;
  container: string;
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  url: string;
  note: string;
  added_by: string | null;
  added_at: string;
}

export interface ProgressChat {
  id: string;
  team_id: string;
  /** The roster row of whose chat it is. */
  student_id: string;
  title: string;
  claude_url: string;
  started_at: string;
}

export interface ProgressUpload {
  id: string;
  chat_id: string;
  captured_at: string;
  via: "extension" | "export";
}

export interface ProgressMessage {
  id: string;
  chat_id: string;
  upload_id: string;
  position: number;
  role: "student" | "claude";
  sent_at: string;
  /** Null once the student redacted it: the text is gone, not hidden. */
  body: string | null;
  redacted_at: string | null;
}

export interface CourseRow {
  id: string;
  name: string;
  code: string | null;
}

/** A roster row: whose chat, who added a source, who is on a team. */
export interface RosterRow {
  id: string;
  name: string;
  avatar_tint: string | null;
}

export interface TeamRow {
  id: string;
  name: string;
  position: number;
  /** Roster ids, in roster order. */
  memberIds: string[];
}

export interface ChatSourceLink {
  chat_id: string;
  source_id: string;
}

/** Everything one team's views are built from. The course overview reads one of these per team. */
export interface TeamRows {
  team: TeamRow;
  project: string | null;
  marks: ProgressMark[];
  sources: ProgressSource[];
  chats: ProgressChat[];
  uploads: ProgressUpload[];
  messages: ProgressMessage[];
  links: ChatSourceLink[];
}

/** What every view of a course shares. */
export interface CourseRows {
  course: CourseRow;
  term: ProgressTerm | null;
  milestones: ProgressMilestone[];
  roster: RosterRow[];
}
