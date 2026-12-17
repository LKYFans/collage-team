// What the student tutor is asked, and what comes back.
//
// Shared by the route (src/assistant/server/studentAiHandle.ts) and the
// browser (src/work/tutor.ts), so there is one place that says what the
// request is. The question travels alone: the route reads the assignment,
// the student's latest draft and the conversation so far from the database,
// as the student, so the tutor sees what was kept and nothing else.

/** Ceilings 0072 also enforces. */
export const TUTOR_LIMITS = {
  /** The longest question a student can ask. */
  question: 2_000,
  /** The longest answer kept; the tutor is asked for far less. */
  answer: 8_000,
} as const;

/** One line of the conversation, as student_ai_messages keeps it. */
export interface TutorMessage {
  id: string;
  role: "student" | "tutor";
  body: string;
  /** A tutor's answer names the question it answers. */
  question_id: string | null;
  /** The draft the student was on; null before their first. */
  draft_n: number | null;
  created_at: string;
}

export interface StudentAiRequest {
  activityId: string;
  question: string;
}

export type StudentAiResponse =
  | { ok: true; question: TutorMessage; answer: TutorMessage }
  | {
      ok: false;
      error: string;
      /** Kept, though no answer came back: it is in the record all the same. */
      question?: TutorMessage;
    };
