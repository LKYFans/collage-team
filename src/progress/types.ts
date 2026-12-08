// The Progress tab's data (0064): a team's project trail — the chats its
// students chose to include, the sources in its dossier, and the course's
// milestones with when the team reached each one.

export interface ProgressTerm {
  course_id: string;
  /** "2026-10-26": the Monday of teaching week 1. */
  week1_starts_on: string;
}

export interface ProgressProject {
  team_id: string;
  title: string;
}

export interface Milestone {
  id: string;
  course_id: string;
  title: string;
  /** What it asks a team for, in a sentence. */
  asks: string;
  due_at: string;
  position: number;
}

export interface MilestoneMark {
  milestone_id: string;
  team_id: string;
  done_at: string;
  /** The registered claim, for the milestone that takes one. */
  claim: string;
  note: string;
}

export interface SourceAuthor {
  family: string;
  /** "A." or "L. R."; null when it wasn't recorded. */
  initials?: string | null;
}

export type SourceKind = "source" | "evidence";

export interface Source {
  id: string;
  team_id: string;
  kind: SourceKind;
  authors: SourceAuthor[];
  year: number | null;
  title: string;
  /** The journal, or the publisher of a report or a web page. */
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

export interface Chat {
  id: string;
  team_id: string;
  /** Whose chat: the only person who can redact in it. */
  student_id: string;
  title: string;
  claude_url: string;
  started_at: string;
}

export type UploadVia = "extension" | "export";

export interface Upload {
  id: string;
  chat_id: string;
  captured_at: string;
  via: UploadVia;
}

export type MessageRole = "student" | "claude";

/** A message without its text: enough to count, date and place it. */
export interface MessageStub {
  id: string;
  chat_id: string;
  upload_id: string;
  position: number;
  role: MessageRole;
  sent_at: string;
  redacted_at: string | null;
}

export interface Message extends MessageStub {
  /** Null once redacted: the text is gone, not hidden. */
  body: string | null;
}

export interface ChatSourceLink {
  chat_id: string;
  source_id: string;
}

/** Everything the Progress tab shows for one team, read in one go. */
export interface Trail {
  term: ProgressTerm | null;
  project: ProgressProject | null;
  milestones: Milestone[];
  marks: MilestoneMark[];
  sources: Source[];
  chats: Chat[];
  uploads: Upload[];
  messages: MessageStub[];
  links: ChatSourceLink[];
}

/** One chat opened in the reader: its uploads in order, every message in each. */
export interface ChatTranscript {
  chat: Chat;
  uploads: Upload[];
  messages: Message[];
}
