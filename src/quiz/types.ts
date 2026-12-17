// Quizzes (0074, the "Formative checks" bucket): the rows as the app reads them.
//
// One activity of type "quiz" has its settings, its questions, and — readable
// only by staff — a key per marked question. A student hands it in through
// submit_quiz, which marks it there and then; each hand-in is an attempt with
// its answers. A student reads the key through quiz_answer_key, which gives
// nothing until the quiz says they may see it.

import type { ExpressionPrint } from "@/live/answers";

/**
 * Multiple choice, checkboxes, a number, a math expression, short answer,
 * paragraph, and a 1–5 scale. The last two are never marked: the instructor
 * reads them.
 */
export type QuizKind =
  | "mc"
  | "multi"
  | "number"
  | "expression"
  | "short"
  | "paragraph"
  | "scale";

/** Every kind, in the order the builder offers them. */
export const QUIZ_KINDS: readonly QuizKind[] = [
  "mc",
  "multi",
  "short",
  "paragraph",
  "number",
  "expression",
  "scale",
];

export const KIND_LABEL: Record<QuizKind, string> = {
  mc: "Multiple choice",
  multi: "Checkboxes",
  number: "Number",
  expression: "Math expression",
  short: "Short answer",
  paragraph: "Paragraph",
  scale: "1–5 scale",
};

/** When a student sees the right answers: as soon as they hand it in, or after the due date. */
export type QuizShowAnswers = "submit" | "due";

export interface QuizSettings {
  activity_id: string;
  show_answers: QuizShowAnswers;
  /** Students may take it again; their best attempt counts. */
  retakes: boolean;
  /** When staff last put it in the gradebook. */
  scored_at: string | null;
}

export interface QuizQuestion {
  id: string;
  activity_id: string;
  position: number;
  kind: QuizKind;
  prompt: string;
  /** Multiple choice and checkboxes: the options, A first. A scale: the words at 1 and at 5. */
  options: string[];
  /** What a right answer earns. */
  points: number;
  /** A number: shown beside the box ("m/s"). */
  unit: string | null;
  /** A picture: an object in activity-files under <activity_id>/. */
  figure_path: string | null;
  created_at: string;
}

export interface QuizKey {
  question_id: string;
  /** Multiple choice and checkboxes: the right options, 0 for A. */
  correct: number[];
  /** A number: the answer and how far off still counts. */
  answer: number | null;
  tolerance: number | null;
  /** Short answer: the answers that count. Expression: the forms that count. */
  accept: string[];
  /** Expression: each accepted form's print. Staff only. */
  prints?: ExpressionPrint[];
  explanation: string;
}

export interface QuizAttempt {
  id: string;
  activity_id: string;
  student_id: string;
  /** 1 for the first time they handed it in. */
  n: number;
  score: number;
  /** What the marked questions were worth when it was marked. */
  out_of: number;
  submitted_at: string;
}

export interface QuizAnswer {
  attempt_id: string;
  question_id: string;
  answer: string;
  /** Null: not marked (a paragraph, a scale, a question with no key). */
  correct: boolean | null;
  points: number;
}

/** Everything about one quiz, as its instructor and TFs read it. */
export interface QuizSnapshot {
  settings: QuizSettings;
  questions: QuizQuestion[];
  keys: QuizKey[];
  attempts: QuizAttempt[];
  answers: QuizAnswer[];
}

/** One quiz as a student reads it: the questions, their own attempts, and the key once they may see it. */
export interface StudentQuiz {
  settings: QuizSettings;
  questions: QuizQuestion[];
  attempts: QuizAttempt[];
  answers: QuizAnswer[];
  /** Empty until the quiz shows the answers. */
  key: QuizKey[];
}

/** What submit_quiz hands back. */
export interface QuizResult {
  n: number;
  score: number;
  out_of: number;
}
