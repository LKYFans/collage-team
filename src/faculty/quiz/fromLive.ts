// "Start from a PDF" for a quiz: the same import live questions use (the
// assistant drafts the questions and cuts out each one's figure), turned into
// quiz questions. Every kind it drafts is a quiz kind too.

import type { DraftQuestion } from "../live/draft";
import { blankDraft, hasOptions, type QuizDraft } from "@/quiz/model";

export function fromLive(q: DraftQuestion): QuizDraft {
  const correct =
    q.kind === "mc"
      ? q.correct === null
        ? []
        : [q.correct]
      : q.kind === "multi"
        ? [...q.corrects]
        : [];
  return {
    ...blankDraft(q.kind),
    id: q.id,
    prompt: q.stem,
    options: hasOptions(q.kind) ? [...q.options] : [],
    correct,
    answer: q.kind === "number" ? q.answer : "",
    tolerance: q.kind === "number" ? q.tolerance : "",
    unit: q.kind === "number" ? q.unit : "",
    accept: q.kind === "expression" ? [...q.accept] : [],
    explanation: q.explanation,
    figure_path: q.figure_path,
    ...(q.source ? { source: q.source } : {}),
  };
}

/** A question nobody has started on: the blank one a new quiz opens with. */
export function untouched(d: QuizDraft): boolean {
  return (
    !d.prompt.trim() &&
    d.options.every((o) => !o.trim()) &&
    d.correct.length === 0 &&
    !d.answer.trim() &&
    d.accept.length === 0 &&
    !d.figure_path &&
    !d.explanation.trim()
  );
}

/** The imported questions after the ones already there, dropping a blank one left waiting. */
export function withImported(
  current: QuizDraft[],
  imported: DraftQuestion[],
): QuizDraft[] {
  return [...current.filter((d) => !untouched(d)), ...imported.map(fromLive)];
}
