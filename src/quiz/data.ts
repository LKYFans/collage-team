// Reads and writes for quizzes (0074).
//
// The instructor's own rows — settings, questions, keys — are written
// directly, under RLS. A student hands a quiz in only through submit_quiz,
// which marks it, and reads the answer key only through quiz_answer_key,
// which says when. Staff put it in the gradebook through score_quiz. A
// database without 0074 reads as "no quiz data" rather than failing the page.

import { requireSupabase } from "@/lib/supabaseClient";
import { dbError, selectAll, selectAllIn } from "@/checkins/data";
import { expressionPrint, TRIALS, type ExpressionPrint } from "@/live/answers";
import { canonicalAnswer, type KeyRow, type QuestionRow } from "./model";
import type {
  QuizAnswer,
  QuizAttempt,
  QuizKey,
  QuizQuestion,
  QuizResult,
  QuizSettings,
  QuizSnapshot,
  StudentQuiz,
} from "./types";

const db = () => requireSupabase();

/** 0074 not run here: the tables simply aren't there. */
const missing = (m: string) =>
  /quiz_(settings|questions|keys|attempts|answers)|schema cache|does not exist/i.test(
    m,
  );

type Row = Record<string, unknown>;
// numeric columns can come back as strings from PostgREST.
const num = (v: unknown): number => Number(v ?? 0);
const numOrNull = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);

const asSettings = (r: Row): QuizSettings => ({
  activity_id: String(r.activity_id),
  show_answers: r.show_answers === "due" ? "due" : "submit",
  retakes: r.retakes !== false,
  scored_at: (r.scored_at as string | null) ?? null,
});
const asQuestion = (r: Row): QuizQuestion => ({
  ...(r as unknown as QuizQuestion),
  options: Array.isArray(r.options)
    ? (r.options as unknown[]).map((o) => String(o ?? ""))
    : [],
  points: num(r.points),
  position: num(r.position),
});
const asKey = (r: Row): QuizKey => ({
  question_id: String(r.question_id),
  correct: Array.isArray(r.correct) ? (r.correct as unknown[]).map(Number) : [],
  answer: numOrNull(r.answer),
  tolerance: numOrNull(r.tolerance),
  accept: Array.isArray(r.accept)
    ? (r.accept as unknown[]).map((a) => String(a ?? ""))
    : [],
  ...(Array.isArray(r.prints) ? { prints: r.prints as ExpressionPrint[] } : {}),
  explanation: String(r.explanation ?? ""),
});
const asAttempt = (r: Row): QuizAttempt => ({
  ...(r as unknown as QuizAttempt),
  n: num(r.n),
  score: num(r.score),
  out_of: num(r.out_of),
});
const asAnswer = (r: Row): QuizAnswer => ({
  attempt_id: String(r.attempt_id),
  question_id: String(r.question_id),
  answer: String(r.answer ?? ""),
  correct:
    r.correct === null || r.correct === undefined ? null : r.correct === true,
  points: num(r.points),
});

function byActivity(
  table: string,
  activityId: string,
  order: string,
  cols = "*",
): Promise<Row[]> {
  return selectAll<Row>(
    (from, to) =>
      db()
        .from(table)
        .select(cols)
        .eq("activity_id", activityId)
        .order(order)
        .range(from, to) as unknown as PromiseLike<{
        data: Row[] | null;
        error: { message: string } | null;
      }>,
  );
}

const ATTEMPT_COLS =
  "id, activity_id, student_id, n, score, out_of, submitted_at";
const ANSWER_COLS = "attempt_id, question_id, answer, correct, points";

/** A quiz's settings; the row is made with the quiz (0074), so a missing one is the defaults. */
async function settingsOf(activityId: string): Promise<QuizSettings | null> {
  const { data, error } = await db()
    .from("quiz_settings")
    .select("*")
    .eq("activity_id", activityId)
    .maybeSingle();
  if (error) {
    if (missing(error.message)) return null;
    throw dbError(error);
  }
  return data
    ? asSettings(data as Row)
    : {
        activity_id: activityId,
        show_answers: "submit",
        retakes: true,
        scored_at: null,
      };
}

/** Everything about one quiz, for its instructor and TFs. Null on a database without 0074. */
export async function loadQuiz(
  activityId: string,
): Promise<QuizSnapshot | null> {
  const settings = await settingsOf(activityId);
  if (!settings) return null;
  const [questions, keys, attempts] = await Promise.all([
    byActivity("quiz_questions", activityId, "position"),
    byActivity("quiz_keys", activityId, "question_id"),
    byActivity("quiz_attempts", activityId, "submitted_at", ATTEMPT_COLS),
  ]);
  const answers = await answersOf(attempts.map((a) => String(a.id)));
  return {
    settings,
    questions: questions.map(asQuestion),
    keys: keys.map(asKey),
    attempts: attempts.map(asAttempt),
    answers,
  };
}

async function answersOf(attemptIds: string[]): Promise<QuizAnswer[]> {
  if (!attemptIds.length) return [];
  const rows = await selectAllIn<Row>(
    attemptIds,
    (chunk, from, to) =>
      db()
        .from("quiz_answers")
        .select(ANSWER_COLS)
        .in("attempt_id", chunk)
        .order("attempt_id")
        .order("question_id")
        .range(from, to) as unknown as PromiseLike<{
        data: Row[] | null;
        error: { message: string } | null;
      }>,
  );
  return rows.map(asAnswer);
}

/**
 * One quiz as a student reads it: its questions, their own attempts and
 * answers (RLS gives them no one else's), and the answer key once the quiz
 * shows it. Null on a database without 0074.
 */
export async function loadStudentQuiz(
  activityId: string,
): Promise<StudentQuiz | null> {
  const settings = await settingsOf(activityId);
  if (!settings) return null;
  const [questions, attempts] = await Promise.all([
    byActivity("quiz_questions", activityId, "position"),
    byActivity("quiz_attempts", activityId, "n", ATTEMPT_COLS),
  ]);
  const [answers, key] = await Promise.all([
    answersOf(attempts.map((a) => String(a.id))),
    attempts.length ? answerKey(activityId) : Promise.resolve([]),
  ]);
  return {
    settings,
    questions: questions.map(asQuestion),
    attempts: attempts.map(asAttempt),
    answers,
    key,
  };
}

/** The right answers and explanations, as far as the caller may read them now. */
export async function answerKey(activityId: string): Promise<QuizKey[]> {
  const { data, error } = await db().rpc("quiz_answer_key", {
    aid: activityId,
  });
  if (error) throw dbError(error);
  return ((data as Row[] | null) ?? []).map(asKey);
}

// ------------------------------------------------------------------ staff

/** An expression's print, or one that matches nothing when it can't be read. */
async function printOf(expr: string): Promise<ExpressionPrint> {
  return (
    (await expressionPrint(expr)) ?? {
      vars: [],
      values: Array<null>(TRIALS).fill(null),
    }
  );
}

/**
 * Save a quiz's questions and keys as the builder has them. Questions not in
 * the list are deleted; the database refuses that, and any change of kind or
 * of the number of options, once students have handed the quiz in (0074).
 * Each key goes with the prints of its accepted expressions.
 */
export async function saveQuiz(
  activityId: string,
  rows: { questions: QuestionRow[]; keys: KeyRow[] },
  savedIds: string[],
): Promise<void> {
  const kinds = new Map(rows.questions.map((q) => [q.id, q.kind]));
  const keep = new Set(rows.questions.map((q) => q.id));
  const gone = savedIds.filter((id) => !keep.has(id));
  if (gone.length) {
    const { error } = await db()
      .from("quiz_questions")
      .delete()
      .eq("activity_id", activityId)
      .in("id", gone);
    if (error) throw dbError(error);
  }

  // Existing questions are updated, new ones inserted: an upsert fires the
  // insert guard first, which a quiz students have handed in refuses.
  const saved = new Set(savedIds);
  const fresh = rows.questions.filter((q) => !saved.has(q.id));
  const old = rows.questions.filter((q) => saved.has(q.id));
  for (const q of old) {
    const { id, position, kind, prompt, options, points, unit, figure_path } =
      q;
    const patch = {
      position,
      kind,
      prompt,
      options,
      points,
      unit,
      figure_path,
    };
    const { error } = await db()
      .from("quiz_questions")
      .update(patch)
      .eq("activity_id", activityId)
      .eq("id", id);
    if (error) throw dbError(error);
  }
  if (fresh.length) {
    const { error } = await db().from("quiz_questions").insert(fresh);
    if (error) throw dbError(error);
  }

  const keyed = new Set(rows.keys.map((k) => k.question_id));
  const unkeyed = rows.questions
    .map((q) => q.id)
    .filter((id) => !keyed.has(id));
  if (unkeyed.length) {
    const { error } = await db()
      .from("quiz_keys")
      .delete()
      .eq("activity_id", activityId)
      .in("question_id", unkeyed);
    if (error) throw dbError(error);
  }
  if (rows.keys.length) {
    const withPrints = await Promise.all(
      rows.keys.map(async (k) => ({
        ...k,
        prints:
          kinds.get(k.question_id) === "expression"
            ? await Promise.all(k.accept.map(printOf))
            : [],
      })),
    );
    const { error } = await db()
      .from("quiz_keys")
      .upsert(withPrints, { onConflict: "question_id" });
    if (error) throw dbError(error);
  }
}

export async function saveQuizSettings(
  activityId: string,
  patch: Partial<Pick<QuizSettings, "show_answers" | "retakes">>,
): Promise<void> {
  const { error } = await db()
    .from("quiz_settings")
    .update(patch)
    .eq("activity_id", activityId);
  if (error) throw dbError(error);
}

export interface ScoreResult {
  students: number;
  status: "scored" | "needs_review";
  counts: "completion" | "score";
}

/**
 * A new quiz's gradebook column, as quiz_check_in (0074) would make it on the
 * first hand-in: individual, out of nothing until it has marked questions.
 */
export async function ensureQuizCheckIn(
  activityId: string,
  posted: boolean,
): Promise<void> {
  const { data, error } = await db()
    .from("check_ins")
    .select("id")
    .eq("activity_id", activityId)
    .eq("kind", "individual")
    .limit(1);
  if (error) throw dbError(error);
  if (data?.length) return;
  const { error: failed } = await db()
    .from("check_ins")
    .insert({
      activity_id: activityId,
      label: "Quiz",
      kind: "individual",
      scale: "ci",
      max_points: 0,
      posted,
      position: 0,
    });
  if (failed) throw dbError(failed);
}

/** Put the quiz in the gradebook: complete, or each student's best score (score_quiz). */
export async function scoreQuiz(activityId: string): Promise<ScoreResult> {
  const { data, error } = await db().rpc("score_quiz", { aid: activityId });
  if (error) throw dbError(error);
  const r = (data ?? {}) as Row;
  return {
    students: num(r.students),
    status: r.status === "needs_review" ? "needs_review" : "scored",
    counts: r.counts === "score" ? "score" : "completion",
  };
}

/**
 * Copy one quiz's questions, keys and settings into another (a duplicate).
 * Nobody's attempts come along. Pictures are copied as new objects under the
 * new activity, as copyLive does.
 */
export async function copyQuiz(fromId: string, toId: string): Promise<number> {
  const source = await loadQuiz(fromId);
  if (!source) return 0;
  const idFor = new Map(
    source.questions.map((q) => [q.id, crypto.randomUUID()]),
  );
  const figureFor = new Map<string, string | null>();
  for (const q of source.questions) {
    if (!q.figure_path) continue;
    const name = q.figure_path.split("/").pop() ?? "figure.png";
    const to = `${toId}/${name.replace(/^live-[0-9a-f-]{36}-/, `live-${idFor.get(q.id)}-`)}`;
    const res = await db()
      .storage.from("activity-files")
      .copy(q.figure_path, to);
    figureFor.set(q.id, res.error ? null : to);
  }
  const questions: QuestionRow[] = source.questions.map((q) => ({
    id: idFor.get(q.id)!,
    activity_id: toId,
    position: q.position,
    kind: q.kind,
    prompt: q.prompt,
    options: q.options,
    points: q.points,
    unit: q.unit,
    figure_path: figureFor.get(q.id) ?? null,
  }));
  if (questions.length) {
    const { error } = await db().from("quiz_questions").insert(questions);
    if (error) throw dbError(error);
  }
  const keys = source.keys
    .filter((k) => idFor.has(k.question_id))
    .map((k) => ({
      question_id: idFor.get(k.question_id)!,
      activity_id: toId,
      correct: k.correct,
      answer: k.answer,
      tolerance: k.tolerance,
      accept: k.accept,
      prints: k.prints ?? [],
      explanation: k.explanation,
    }));
  if (keys.length) {
    const { error } = await db().from("quiz_keys").insert(keys);
    if (error) throw dbError(error);
  }
  await saveQuizSettings(toId, {
    show_answers: source.settings.show_answers,
    retakes: source.settings.retakes,
  });
  const { error } = await db()
    .from("activities")
    .update({ question_count: questions.length })
    .eq("id", toId);
  if (error) throw dbError(error);
  return questions.length;
}

// ---------------------------------------------------------------- students

/**
 * Hand the quiz in. Each answer is sent in the one spelling the database
 * compares, and each expression with its print, worked out here as team mode
 * does (0049). Marked there and then; the result says how it went.
 */
export async function submitQuiz(
  activityId: string,
  questions: Pick<QuizQuestion, "id" | "kind">[],
  raw: Record<string, string>,
): Promise<QuizResult> {
  const answers: Record<string, string> = {};
  const prints: Record<string, ExpressionPrint> = {};
  for (const q of questions) {
    const a = canonicalAnswer(q.kind, raw[q.id]);
    if (!a) continue;
    answers[q.id] = a;
    if (q.kind === "expression") prints[q.id] = await printOf(a);
  }
  const { data, error } = await db().rpc("submit_quiz", {
    aid: activityId,
    answers,
    prints,
  });
  if (error) throw dbError(error);
  const r = (data ?? {}) as Row;
  return { n: num(r.n), score: num(r.score), out_of: num(r.out_of) };
}
