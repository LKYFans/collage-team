// Quizzes, without the database: the builder's drafts and what blocks saving
// them, a student's answers as they are sent, and the instructor's summary of
// the class's answers (most-missed first, like a Google Form's responses).
//
// Marking itself happens in the database (quiz_mark, 0074). What is here only
// has to agree with it about what a question needs to be marked at all.

import {
  multiAnswer,
  multiIndexes,
  normalizeNumber,
  optionLetter,
} from "@/live/answers";
import type {
  QuizAnswer,
  QuizAttempt,
  QuizKey,
  QuizKind,
  QuizQuestion,
  QuizSnapshot,
} from "./types";

/** As live questions: A to H. The database refuses a ninth (0074). */
export const MAX_OPTIONS = 8;
/** The database refuses more (0074). */
export const MAX_POINTS = 1000;
export const MAX_ACCEPT = 20;

/** Multiple choice and checkboxes: the kinds with lettered options. */
export const hasOptions = (kind: QuizKind): boolean =>
  kind === "mc" || kind === "multi";
/** Kinds that are never marked: the instructor reads them. */
export const neverMarked = (kind: QuizKind): boolean =>
  kind === "paragraph" || kind === "scale";
/** Kinds whose key is a list of answers that count. */
export const takesAccepted = (kind: QuizKind): boolean =>
  kind === "short" || kind === "expression";

/** quiz_tidy (0074): a short answer as it is compared. */
export const tidy = (t: string): string =>
  t.trim().replace(/\s+/g, " ").toLowerCase();

// ------------------------------------------------------------------ drafts

/** One question as the instructor edits it: everything text while it's typed. */
export interface QuizDraft {
  /** Kept across saves, so answers stay attached to it. */
  id: string;
  kind: QuizKind;
  prompt: string;
  /** Multiple choice and checkboxes: the options. A scale: the words at 1 and at 5. */
  options: string[];
  /** Multiple choice: one at most. Checkboxes: any number. */
  correct: number[];
  /** A number: the answer, how far off still counts, and its unit. */
  answer: string;
  tolerance: string;
  unit: string;
  /** Short answer and expression: what counts as right. */
  accept: string[];
  points: string;
  explanation: string;
  figure_path: string | null;
  /** Set on questions the PDF import drafted. */
  source?: { page: number; note?: string; needsPick: boolean };
}

const newId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (
          Number(c) ^
          (Math.floor(Math.random() * 256) & (15 >> (Number(c) / 4)))
        ).toString(16),
      );

export function blankDraft(kind: QuizKind = "mc"): QuizDraft {
  return {
    id: newId(),
    kind,
    prompt: "",
    options: hasOptions(kind) ? ["", ""] : kind === "scale" ? ["", ""] : [],
    correct: [],
    answer: "",
    tolerance: "",
    unit: "",
    accept: [],
    points: "1",
    explanation: "",
    figure_path: null,
  };
}

const numText = (n: number | null | undefined): string =>
  n === null || n === undefined ? "" : String(Number(n));

/** The saved questions, back as drafts, in order. */
export function draftsFrom(
  questions: QuizQuestion[],
  keys: QuizKey[],
): QuizDraft[] {
  const keyOf = new Map(keys.map((k) => [k.question_id, k]));
  return [...questions]
    .sort(
      (a, b) =>
        a.position - b.position || a.created_at.localeCompare(b.created_at),
    )
    .map((q) => {
      const k = keyOf.get(q.id);
      return {
        id: q.id,
        kind: q.kind,
        prompt: q.prompt,
        options:
          q.kind === "scale"
            ? [q.options[0] ?? "", q.options[1] ?? ""]
            : [...q.options],
        correct: k ? [...k.correct] : [],
        answer: numText(k?.answer),
        tolerance: k?.tolerance ? numText(k.tolerance) : "",
        unit: q.unit ?? "",
        accept: k ? [...k.accept] : [],
        points: numText(q.points),
        explanation: k?.explanation ?? "",
        figure_path: q.figure_path,
      };
    });
}

/**
 * The same question as another kind. Options come along between multiple
 * choice and checkboxes, and the key where it still means something; accepted
 * answers come along between short answer and expression.
 */
export function withKind(d: QuizDraft, kind: QuizKind): QuizDraft {
  if (kind === d.kind) return d;
  const next: QuizDraft = { ...d, kind };
  if (hasOptions(kind)) {
    next.options = hasOptions(d.kind) ? d.options : ["", ""];
    next.correct = hasOptions(d.kind)
      ? kind === "mc"
        ? d.correct.slice(0, 1)
        : d.correct
      : [];
  } else if (kind === "scale") {
    next.options = ["", ""];
    next.correct = [];
  } else {
    next.options = [];
    next.correct = [];
  }
  if (!(takesAccepted(kind) && takesAccepted(d.kind))) next.accept = [];
  return next;
}

/** Points as a number, or null when what's typed isn't one the database takes. */
export function pointsOf(d: Pick<QuizDraft, "points">): number | null {
  const n = normalizeNumber(d.points);
  if (n === null) return null;
  const v = Number(n);
  return v >= 0 && v <= MAX_POINTS ? v : null;
}

/** Does this draft have an answer key, so it will be marked? As quiz_mark (0074) decides. */
export function draftKeyed(d: QuizDraft): boolean {
  if (neverMarked(d.kind)) return false;
  if (hasOptions(d.kind))
    return d.correct.some((i) => i >= 0 && i < d.options.length);
  if (d.kind === "number") return normalizeNumber(d.answer) !== null;
  return d.accept.some((a) => a.trim() !== "");
}

/** What the quiz will be out of: the points of the questions that are marked. */
export function draftTotal(drafts: QuizDraft[]): number {
  return drafts.reduce(
    (sum, d) => sum + (draftKeyed(d) ? (pointsOf(d) ?? 0) : 0),
    0,
  );
}

export type Problem =
  | "needs a question"
  | "needs two options"
  | "has an empty option"
  | "has points that aren’t a number"
  | "has an answer that isn’t a number"
  | "has a tolerance that isn’t a number"
  | "needs its answer checked";

export function problemWith(d: QuizDraft): Problem | null {
  if (!d.prompt.trim()) return "needs a question";
  if (hasOptions(d.kind)) {
    if (d.options.length < 2) return "needs two options";
    if (d.options.some((o) => !o.trim())) return "has an empty option";
  }
  if (pointsOf(d) === null) return "has points that aren’t a number";
  if (d.kind === "number") {
    if (d.answer.trim() && normalizeNumber(d.answer) === null)
      return "has an answer that isn’t a number";
    if (d.tolerance.trim()) {
      const t = normalizeNumber(d.tolerance);
      if (t === null || Number(t) < 0)
        return "has a tolerance that isn’t a number";
    }
  }
  if (d.source?.needsPick) return "needs its answer checked";
  return null;
}

const listOf = (ns: number[]): string => {
  const qs = ns.map((n) => `Q${n}`);
  return qs.length < 2
    ? qs[0]
    : `${qs.slice(0, -1).join(", ")} and ${qs[qs.length - 1]}`;
};

/**
 * Every blocked question at once, grouped by what's wrong:
 * "Q3 and Q8 need a question · Q5 has an empty option". Null when it can be saved.
 */
export function summarizeProblems(drafts: QuizDraft[]): string | null {
  if (drafts.length === 0) return "Add a question";
  const groups = new Map<Problem, number[]>();
  drafts.forEach((d, i) => {
    const p = problemWith(d);
    if (p) groups.set(p, [...(groups.get(p) ?? []), i + 1]);
  });
  if (groups.size === 0) return null;
  const plural = (p: Problem, many: boolean) =>
    !many
      ? p
      : p
          .replace(/^needs/, "need")
          .replace(/^has an? /, "have ")
          .replace(/^has /, "have ")
          .replace("answer that isn’t", "answers that aren’t")
          .replace("tolerance that isn’t", "tolerances that aren’t")
          .replace("empty option", "empty options")
          .replace("its answer", "their answers");
  return [...groups.entries()]
    .map(([p, ns]) => `${listOf(ns)} ${plural(p, ns.length > 1)}`)
    .join(" · ");
}

/** A question row as it is written. */
export interface QuestionRow {
  id: string;
  activity_id: string;
  position: number;
  kind: QuizKind;
  prompt: string;
  options: string[];
  points: number;
  unit: string | null;
  figure_path: string | null;
}

/** A key row as it is written, before an expression's prints are worked out. */
export interface KeyRow {
  question_id: string;
  activity_id: string;
  correct: number[];
  answer: number | null;
  tolerance: number | null;
  accept: string[];
  explanation: string;
}

/**
 * The rows to write: every question, and a key for each one that is marked
 * or has an explanation. Only called once summarizeProblems says nothing.
 */
export function toRows(
  activityId: string,
  drafts: QuizDraft[],
): { questions: QuestionRow[]; keys: KeyRow[] } {
  const questions: QuestionRow[] = [];
  const keys: KeyRow[] = [];
  drafts.forEach((d, position) => {
    const options = hasOptions(d.kind)
      ? d.options.map((o) => o.trim())
      : d.kind === "scale"
        ? d.options.slice(0, 2).map((o) => o.trim())
        : [];
    questions.push({
      id: d.id,
      activity_id: activityId,
      position,
      kind: d.kind,
      prompt: d.prompt.trim(),
      // A scale with neither end named is just 1 to 5.
      options: d.kind === "scale" && options.every((o) => !o) ? [] : options,
      points: pointsOf(d) ?? 1,
      unit: d.kind === "number" && d.unit.trim() ? d.unit.trim() : null,
      figure_path: d.figure_path,
    });
    const explanation = d.explanation.trim();
    if (neverMarked(d.kind)) return;
    const n = normalizeNumber(d.answer);
    const t = normalizeNumber(d.tolerance);
    const correct = hasOptions(d.kind)
      ? [...new Set(d.correct)]
          .filter((i) => i >= 0 && i < d.options.length)
          .sort((a, b) => a - b)
      : [];
    const accept = takesAccepted(d.kind)
      ? [...new Set(d.accept.map((a) => a.trim()).filter(Boolean))].slice(
          0,
          MAX_ACCEPT,
        )
      : [];
    if (!draftKeyed(d) && !explanation) return;
    keys.push({
      question_id: d.id,
      activity_id: activityId,
      correct: d.kind === "mc" ? correct.slice(0, 1) : correct,
      answer: d.kind === "number" && n !== null ? Number(n) : null,
      tolerance: d.kind === "number" && t !== null ? Number(t) : null,
      accept,
      explanation,
    });
  });
  return { questions, keys };
}

/**
 * What saving would refuse because students have handed the quiz in (0074's
 * shape lock): adding or removing a question, changing its kind, or adding or
 * removing an option. One sentence, or null when nothing would be refused.
 */
export function shapeChange(
  saved: QuizQuestion[],
  drafts: QuizDraft[],
): string | null {
  const before = new Map(saved.map((q) => [q.id, q]));
  const ids = new Set(drafts.map((d) => d.id));
  if (drafts.some((d) => !before.has(d.id)))
    return "Students have handed this quiz in, so questions can’t be added.";
  if (saved.some((q) => !ids.has(q.id)))
    return "Students have handed this quiz in, so questions can’t be removed.";
  for (const d of drafts) {
    const q = before.get(d.id)!;
    if (q.kind !== d.kind)
      return "Students have handed this quiz in, so a question can’t change kind.";
    if (hasOptions(d.kind) && q.options.length !== d.options.length) {
      return "Students have handed this quiz in, so options can’t be added or removed.";
    }
  }
  return null;
}

// ------------------------------------------------------- a student's answers

/** A scale's choices. */
export const SCALE = ["1", "2", "3", "4", "5"] as const;

/**
 * What is sent for a question: the one spelling the database compares.
 * Blank is "" (not answered). A number that can't be read is sent as typed,
 * and is wrong; answerProblem stops that before it's sent.
 */
export function canonicalAnswer(
  kind: QuizKind,
  raw: string | null | undefined,
): string {
  const t = (raw ?? "").trim();
  if (!t) return "";
  if (kind === "mc") return /^[A-H]$/i.test(t) ? t.toUpperCase() : "";
  if (kind === "multi") return multiAnswer(multiIndexes(t)) ?? "";
  if (kind === "number") return normalizeNumber(t) ?? t;
  if (kind === "scale")
    return (SCALE as readonly string[]).includes(t) ? t : "";
  if (kind === "paragraph") return (raw ?? "").replace(/\s+$/, "");
  return t.replace(/\s+/g, " ");
}

/** Why this answer can't be sent as it is, or null. */
export function answerProblem(
  kind: QuizKind,
  raw: string | null | undefined,
): string | null {
  const t = (raw ?? "").trim();
  if (kind === "number" && t && normalizeNumber(t) === null)
    return "isn’t a number";
  if (t.length > 10_000) return "is too long";
  return null;
}

/** "B" with options → "B. Newton"; "AC" → "A, C"; anything else as written. */
export function answerText(
  q: Pick<QuizQuestion, "kind" | "options" | "unit">,
  answer: string,
): string {
  if (!answer) return "";
  if (q.kind === "mc") {
    const i = answer.charCodeAt(0) - 65;
    return q.options[i] !== undefined ? `${answer}. ${q.options[i]}` : answer;
  }
  if (q.kind === "multi") {
    return multiIndexes(answer)
      .map((i) =>
        q.options[i] !== undefined
          ? `${optionLetter(i)}. ${q.options[i]}`
          : optionLetter(i),
      )
      .join("; ");
  }
  if (q.kind === "number" && q.unit) return `${answer} ${q.unit}`;
  return answer;
}

/** The right answer, as a student reads it under their own: null when there is none. */
export function keyText(
  q: Pick<QuizQuestion, "kind" | "options" | "unit">,
  k: QuizKey | null | undefined,
): string | null {
  if (!k) return null;
  if (hasOptions(q.kind)) {
    if (!k.correct.length) return null;
    return [...k.correct]
      .sort((a, b) => a - b)
      .map((i) => `${optionLetter(i)}. ${q.options[i] ?? ""}`.trim())
      .join("; ");
  }
  if (q.kind === "number") {
    if (k.answer === null) return null;
    const tol = k.tolerance ? ` (±${Number(k.tolerance)})` : "";
    return `${Number(k.answer)}${q.unit ? ` ${q.unit}` : ""}${tol}`;
  }
  if (takesAccepted(q.kind))
    return k.accept.length ? k.accept.join(" or ") : null;
  return null;
}

/** "3 / 4" or "3.5 / 4". */
export const fmtScore = (score: number, outOf: number): string =>
  `${fmtNum(score)} / ${fmtNum(outOf)}`;
export const fmtNum = (n: number): string => String(Math.round(n * 100) / 100);

// ------------------------------------------------------------ the class's answers

export type Which = "first" | "latest" | "best";

/** One attempt per student: their first, their latest, or their best (the one the gradebook takes). */
export function pickAttempts(
  attempts: QuizAttempt[],
  which: Which,
): Map<string, QuizAttempt> {
  const out = new Map<string, QuizAttempt>();
  for (const a of attempts) {
    const had = out.get(a.student_id);
    if (!had) {
      out.set(a.student_id, a);
      continue;
    }
    const better =
      which === "first"
        ? a.n < had.n
        : which === "latest"
          ? a.n > had.n
          : a.score > had.score || (a.score === had.score && a.n > had.n);
    if (better) out.set(a.student_id, a);
  }
  return out;
}

export interface Bar {
  label: string;
  count: number;
  /** Is this answer right? Null where nothing is marked. */
  right: boolean | null;
}

export interface QuestionSummary {
  question: QuizQuestion;
  key: QuizKey | null;
  /** Number in the quiz, from 1. */
  number: number;
  marked: boolean;
  /** Attempts counted (one per student who handed it in). */
  total: number;
  answered: number;
  right: number;
  /** right / total; null when the question isn't marked or nobody has handed in. */
  rightShare: number | null;
  /** Multiple choice and checkboxes: each option. A scale: 1 to 5. Others: each different answer, most given first. */
  bars: Bar[];
  /** Paragraphs and short answers: what each student wrote. */
  texts: { studentId: string; answer: string; right: boolean | null }[];
  /** A scale: the average. */
  average: number | null;
}

/** At most this many different answers get their own bar; the rest are "Other answers". */
export const MAX_BARS = 8;

const groupKey = (kind: QuizKind, answer: string): string =>
  kind === "number"
    ? (normalizeNumber(answer) ?? answer.trim())
    : kind === "short"
      ? tidy(answer)
      : answer.trim().replace(/\s+/g, " ");

/** Each question's answers, over one attempt per student. */
export function summarize(
  snap: Pick<QuizSnapshot, "questions" | "keys" | "attempts" | "answers">,
  which: Which,
): QuestionSummary[] {
  const picked = pickAttempts(snap.attempts, which);
  const studentOf = new Map<string, string>();
  for (const a of picked.values()) studentOf.set(a.id, a.student_id);
  const byQuestion = new Map<string, QuizAnswer[]>();
  for (const x of snap.answers) {
    if (!studentOf.has(x.attempt_id)) continue;
    const list = byQuestion.get(x.question_id) ?? [];
    list.push(x);
    byQuestion.set(x.question_id, list);
  }
  const keyOf = new Map(snap.keys.map((k) => [k.question_id, k]));
  const ordered = [...snap.questions].sort(
    (a, b) =>
      a.position - b.position || a.created_at.localeCompare(b.created_at),
  );

  return ordered.map((question, i) => {
    const answers = byQuestion.get(question.id) ?? [];
    const given = answers.filter((x) => x.answer.trim() !== "");
    const marked = answers.some((x) => x.correct !== null);
    const right = answers.filter((x) => x.correct === true).length;
    const total = picked.size;
    let bars: Bar[] = [];
    let average: number | null = null;

    if (hasOptions(question.kind)) {
      const k = keyOf.get(question.id);
      bars = question.options.map((label, oi) => ({
        label: `${optionLetter(oi)}. ${label}`,
        count: given.filter((x) => multiIndexes(x.answer).includes(oi)).length,
        right: k && k.correct.length ? k.correct.includes(oi) : null,
      }));
    } else if (question.kind === "scale") {
      bars = SCALE.map((s, si) => ({
        label:
          si === 0 && question.options[0]
            ? `1 · ${question.options[0]}`
            : si === 4 && question.options[1]
              ? `5 · ${question.options[1]}`
              : s,
        count: given.filter((x) => x.answer.trim() === s).length,
        right: null,
      }));
      const nums = given
        .map((x) => Number(x.answer))
        .filter((n) => n >= 1 && n <= 5);
      average = nums.length
        ? nums.reduce((s, n) => s + n, 0) / nums.length
        : null;
    } else if (question.kind !== "paragraph") {
      const groups = new Map<string, Bar>();
      for (const x of given) {
        const g = groupKey(question.kind, x.answer);
        const bar = groups.get(g) ?? {
          label: x.answer.trim(),
          count: 0,
          right: x.correct,
        };
        bar.count++;
        groups.set(g, bar);
      }
      const all = [...groups.values()].sort(
        (a, b) => b.count - a.count || a.label.localeCompare(b.label),
      );
      bars = all.slice(0, MAX_BARS);
      const rest = all.slice(MAX_BARS).reduce((s, b) => s + b.count, 0);
      if (rest) bars.push({ label: "Other answers", count: rest, right: null });
    }

    const texts =
      question.kind === "paragraph" || question.kind === "short"
        ? given.map((x) => ({
            studentId: studentOf.get(x.attempt_id) ?? "",
            answer: x.answer,
            right: x.correct,
          }))
        : [];

    return {
      question,
      key: keyOf.get(question.id) ?? null,
      number: i + 1,
      marked,
      total,
      answered: given.length,
      right,
      rightShare: marked && total ? right / total : null,
      bars,
      texts,
      average,
    };
  });
}

/** Marked questions the class got wrong most first, then the rest in quiz order. */
export function mostMissedFirst(
  summaries: QuestionSummary[],
): QuestionSummary[] {
  const marked = summaries
    .filter((s) => s.rightShare !== null)
    .sort((a, b) => a.rightShare! - b.rightShare! || a.number - b.number);
  const rest = summaries.filter((s) => s.rightShare === null);
  return [...marked, ...rest];
}

export interface StudentRow {
  studentId: string;
  attempts: QuizAttempt[];
  best: QuizAttempt | null;
  last: QuizAttempt | null;
}

/** Each student on the roster, with their attempts, best first. */
export function studentRows(
  attempts: QuizAttempt[],
  roster: { id: string }[],
): StudentRow[] {
  const best = pickAttempts(attempts, "best");
  const last = pickAttempts(attempts, "latest");
  return roster.map((s) => ({
    studentId: s.id,
    attempts: attempts
      .filter((a) => a.student_id === s.id)
      .sort((a, b) => a.n - b.n),
    best: best.get(s.id) ?? null,
    last: last.get(s.id) ?? null,
  }));
}

/** The class average of best scores, as a share of what each was out of; null with no attempts. */
export function averageShare(attempts: QuizAttempt[]): number | null {
  const best = [...pickAttempts(attempts, "best").values()].filter(
    (a) => a.out_of > 0,
  );
  if (!best.length) return null;
  return best.reduce((s, a) => s + a.score / a.out_of, 0) / best.length;
}
