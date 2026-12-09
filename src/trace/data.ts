// TraceData: everything the Progress and Chats screens may ask for.
//
// Implementations ("adapters"):
//   - fixtureAdapter.ts: the design's demo team, in memory. Default on trace-dev,
//     and what UI tests and Playwright journeys run against (no database).
//   - supabaseAdapter.ts (student session, with 0064/0065): the dev database,
//     under RLS. Staff methods depend on 0065.
//
// Every adapter must pass `runTraceDataContract` (./contract.ts). That suite is
// where the visibility rules live as tests: excluded and deleted chats never
// appear, redacted text never appears, every link resolves.
//
// Identity: the adapter knows who is signed in. Student methods answer for that
// student; staff methods return only teams the signed-in staff member teaches,
// and reject (TraceAccessError) otherwise.

import type {
  AssistantReply,
  ChatSummary,
  ChatThread,
  StaffCourseProgress,
  StaffTeamProgressView,
  StudentProgressView,
} from "./types";

export interface TraceData {
  // Student
  studentProgress(): Promise<StudentProgressView>;
  /** The signed-in student's own included chats, newest first. */
  studentChats(): Promise<ChatSummary[]>;
  /** One of the student's own chats; null if not theirs or not included. */
  studentChat(chatId: string): Promise<ChatThread | null>;
  /** Irreversible. Afterwards every view shows the message as redacted, never its text. */
  redactMessage(chatId: string, messageId: string): Promise<void>;
  /**
   * Irreversible. Takes one of the student's own chats off the record: afterwards
   * no view lists it, opens it or links to it, and nothing it said is kept. It
   * is remembered as a chat they said no to, so later captures leave it out
   * unless they tick it again. Only its author can delete it.
   */
  deleteChat(chatId: string): Promise<void>;

  // Teaching team (read-only)
  /** Course overview: one row per team, with counts and every milestone's status. */
  staffCourseProgress(courseId: string): Promise<StaffCourseProgress>;
  staffTeamProgress(teamId: string): Promise<StaffTeamProgressView>;
  /** The team's included chats from every member, newest first. */
  staffTeamChats(teamId: string): Promise<ChatSummary[]>;
  staffChat(teamId: string, chatId: string): Promise<ChatThread | null>;
}

/** The student half of TraceData. */
export type StudentTraceReads = Pick<TraceData, "studentProgress" | "studentChats" | "studentChat" | "redactMessage" | "deleteChat">;
/** The teaching-team half of TraceData (read-only). */
export type StaffTraceReads = Pick<TraceData, "staffCourseProgress" | "staffTeamProgress" | "staffTeamChats" | "staffChat">;

/**
 * One TraceData from two halves, so the student and staff sides of an adapter
 * can be written (and owned) separately: src/trace/supabase/student.ts and
 * src/trace/supabase/staff.ts.
 */
export function composeTraceData(student: StudentTraceReads, staff: StaffTraceReads): TraceData {
  return {
    studentProgress: () => student.studentProgress(),
    studentChats: () => student.studentChats(),
    studentChat: (chatId) => student.studentChat(chatId),
    redactMessage: (chatId, messageId) => student.redactMessage(chatId, messageId),
    deleteChat: (chatId) => student.deleteChat(chatId),
    staffCourseProgress: (courseId) => staff.staffCourseProgress(courseId),
    staffTeamProgress: (teamId) => staff.staffTeamProgress(teamId),
    staffTeamChats: (teamId) => staff.staffTeamChats(teamId),
    staffChat: (teamId, chatId) => staff.staffChat(teamId, chatId),
  };
}

/** The Progress assistant. Separate from TraceData so the AI layer can be swapped or switched off. */
export interface TraceAssistant {
  /** Answers about what the asker can see. Every ref in the reply must resolve to a visible entry. */
  ask(question: string, view: Pick<StudentProgressView, "entries" | "insights">): Promise<AssistantReply>;
}

export class TraceAccessError extends Error {
  constructor(message = "You don't have access to this team.") {
    super(message);
    this.name = "TraceAccessError";
  }
}
