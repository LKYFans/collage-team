"use client";

// A quiz, from the student's side, laid out like a Google Form: a header card
// with the title and instructions, then a card per question, and Submit at
// the foot. What they've typed is kept on this device until they hand it in,
// so a reload doesn't lose it.
//
// Handing it in marks it there and then (submit_quiz, 0074): they see their
// score and right or wrong on each question straight away, and the right
// answers with the instructor's explanations once the quiz shows them — on
// hand-in, or after the due date. Where the quiz allows it they can take it
// again; their best try is the one that counts.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import { BriefText } from "@/checkins/BriefText";
import { closedInClass } from "@/classRules/common/handinsClose";
import { ConfirmDialog } from "@/student/ConfirmDialog";
import { expressionPrint, optionLetter, toggleOption } from "@/live/answers";
import { Figure } from "@/live/figure";
import { Ic } from "@/live/ui";
import { AutoTextarea } from "@/teameval/AutoTextarea";
import { loadStudentQuiz, submitQuiz } from "@/quiz/data";
import {
  answerProblem,
  answerText,
  canonicalAnswer,
  fmtNum,
  fmtScore,
  keyText,
  pickAttempts,
  SCALE,
} from "@/quiz/model";
import type { QuizAttempt, QuizQuestion, StudentQuiz } from "@/quiz/types";
import "@/live/live.css";
import "@/teameval/teameval.css";
import "@/quiz/quiz.css";

interface Props {
  assignment: Assignment;
  enrolment: Enrolment;
  onBack: () => void;
}

type Loaded =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "missing" }
  | { kind: "ready"; quiz: StudentQuiz };

const PARAGRAPH_MAX = 10_000;

function fmtWhen(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const ordered = (qs: QuizQuestion[]) =>
  [...qs].sort(
    (a, b) =>
      a.position - b.position || a.created_at.localeCompare(b.created_at),
  );

/** Where this student's unsent answers are kept on this device. */
const draftKey = (activityId: string, studentId: string) =>
  `quiz-draft:${activityId}:${studentId}`;

function readDraft(key: string): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(key);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).filter(
        ([, x]) => typeof x === "string",
      ),
    ) as Record<string, string>;
  } catch {
    return {};
  }
}
function writeDraft(key: string, answers: Record<string, string>) {
  try {
    if (Object.values(answers).some((a) => a.trim()))
      window.localStorage.setItem(key, JSON.stringify(answers));
    else window.localStorage.removeItem(key);
  } catch {
    // Private mode or a full disk: the answers just aren't kept across a reload.
  }
}

export function QuizAssignment({ assignment, enrolment, onBack }: Props) {
  const { activity } = assignment;
  const me = enrolment.student.id;
  const store = draftKey(activity.id, me);
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [taking, setTaking] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const quiz = await loadStudentQuiz(activity.id);
      setLoaded(quiz ? { kind: "ready", quiz } : { kind: "missing" });
      return quiz;
    } catch {
      setLoaded({ kind: "failed" });
      return null;
    }
  }, [activity.id]);

  useEffect(() => {
    setAnswers(readDraft(store));
    void load().then((quiz) => {
      if (quiz && quiz.attempts.length === 0) setTaking(true);
    });
  }, [load, store]);

  const quiz = loaded.kind === "ready" ? loaded.quiz : null;
  const questions = useMemo(
    () => (quiz ? ordered(quiz.questions) : []),
    [quiz],
  );
  const dueAt = activity.due_at ?? activity.individual_due_at;
  const due = fmtWhen(dueAt);
  const closed = closedInClass(
    activity,
    assignment.reopened,
    assignment.closes !== false,
  );
  const attempts = quiz?.attempts ?? [];
  const latest = attempts.length ? attempts[attempts.length - 1] : null;
  const best = quiz ? (pickAttempts(attempts, "best").get(me) ?? latest) : null;
  const canRetake = !!quiz && quiz.settings.retakes && !closed;
  const brief = activity.source_text?.trim() ?? "";
  const completion = activity.completion !== false;
  const total = questions.length;
  const answeredCount = questions.filter(
    (q) => canonicalAnswer(q.kind, answers[q.id]) !== "",
  ).length;

  const set = (id: string, value: string) => {
    setAnswers((a) => {
      const next = { ...a, [id]: value };
      writeDraft(store, next);
      return next;
    });
    setProblems((p) => {
      if (!p[id]) return p;
      const { [id]: _gone, ...rest } = p;
      void _gone;
      return rest;
    });
  };

  /** Problems that stop the hand-in, by question: a number that isn't one, an expression that can't be read. */
  const check = async (): Promise<Record<string, string>> => {
    const out: Record<string, string> = {};
    for (const q of questions) {
      const raw = answers[q.id] ?? "";
      const p = answerProblem(q.kind, raw);
      if (p) out[q.id] = `This ${p}.`;
      else if (
        q.kind === "expression" &&
        raw.trim() &&
        !(await expressionPrint(raw.trim()))
      ) {
        out[q.id] =
          "This can’t be read as an expression. Use * for times and ^ for powers, e.g. m*g/2.";
      }
    }
    return out;
  };

  const startSubmit = async () => {
    setError(null);
    const found = await check();
    setProblems(found);
    if (Object.keys(found).length) {
      setError("Fix the answers marked below, then hand it in.");
      return;
    }
    setAsk(total - answeredCount);
  };

  const submit = async () => {
    setSubmitting(true);
    try {
      await submitQuiz(activity.id, questions, answers);
      writeDraft(store, {});
      setAnswers({});
      setTaking(false);
      setViewing(null);
      setAsk(null);
      await load();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "It didn’t hand in. Try again.",
      );
      setAsk(null);
    } finally {
      setSubmitting(false);
    }
  };

  const shown: QuizAttempt | null =
    viewing === null
      ? latest
      : (attempts.find((a) => a.n === viewing) ?? latest);
  const pill = attempts.length
    ? completion
      ? "Handed in"
      : best && best.out_of > 0
        ? `Best ${fmtScore(best.score, best.out_of)}`
        : "Handed in"
    : null;

  const body = () => {
    if (loaded.kind === "loading")
      return <div className="lq-sscroll fv-sub">Loading…</div>;
    if (loaded.kind !== "ready" || !quiz) {
      return (
        <div className="lq-sscroll">
          <div className="lq-scard">
            <p className="fv-sub">
              {loaded.kind === "failed"
                ? "Couldn’t load the quiz."
                : "This quiz isn’t ready yet."}
            </p>
            {loaded.kind === "failed" ? (
              <button
                type="button"
                className="fv-btn outline sm"
                onClick={() => void load()}
              >
                Try again
              </button>
            ) : null}
          </div>
        </div>
      );
    }

    const head = (
      <div className="lq-scard qz-formhead">
        <h2 className="lq-h2">{activity.title}</h2>
        <p className="fv-sub">
          {total} question{total === 1 ? "" : "s"}
          {due ? ` · Due ${due}` : ""}
          {quiz.settings.retakes
            ? " · You can take it again; your best try counts"
            : " · One try"}
        </p>
        {brief ? (
          <p className="qz-brief">
            <BriefText text={brief} />
          </p>
        ) : null}
      </div>
    );

    if (taking) {
      if (closed) {
        return (
          <div className="lq-sscroll">
            {head}
            <div className="lq-scard">
              <p className="fv-sub">
                This quiz closed at its due date. Ask your instructor if you
                need it reopened.
              </p>
            </div>
          </div>
        );
      }
      return (
        <div className="lq-sscroll">
          {head}
          {questions.map((q, i) => (
            <QuestionInput
              key={q.id}
              q={q}
              n={i + 1}
              value={answers[q.id] ?? ""}
              problem={problems[q.id] ?? null}
              onChange={(v) => set(q.id, v)}
            />
          ))}
          <div className="qz-submitbar">
            <button
              type="button"
              className="fv-btn primary"
              disabled={submitting || total === 0}
              onClick={() => void startSubmit()}
            >
              {submitting ? "Handing in…" : "Submit"}
            </button>
            <span className="fv-sub">
              {answeredCount} of {total} answered
            </span>
            {attempts.length ? (
              <button
                type="button"
                className="fv-btn ghost sm"
                onClick={() => setTaking(false)}
              >
                Cancel
              </button>
            ) : null}
          </div>
        </div>
      );
    }

    return (
      <div className="lq-sscroll">
        {head}
        {shown ? (
          <Review
            quiz={quiz}
            questions={questions}
            attempt={shown}
            completion={completion}
            dueAt={dueAt}
          />
        ) : null}
        <div className="qz-submitbar">
          {canRetake ? (
            <button
              type="button"
              className="fv-btn primary"
              onClick={() => setTaking(true)}
            >
              <Ic name="refresh" size={15} /> Take it again
            </button>
          ) : null}
          {attempts.length > 1 ? (
            <div
              className="fv-seg qz-tries"
              role="group"
              aria-label="Your tries"
            >
              {attempts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={shown?.id === a.id ? "on" : ""}
                  aria-pressed={shown?.id === a.id}
                  onClick={() => setViewing(a.n)}
                >
                  Try {a.n}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="lq-stu lq-shost qz-stu">
      <div className="lq-spanel">
        <header className="lq-sbar">
          <div className="lq-sbartitle">
            <button type="button" className="lq-sback" onClick={onBack}>
              <Ic name="chevronLeft" size={14} />
              All assignments
            </button>
          </div>
          {pill ? <span className="qz-pill">{pill}</span> : null}
        </header>
        {error ? (
          <div className="lq-serror" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="lq-x"
              aria-label="Dismiss"
              onClick={() => setError(null)}
            >
              <Ic name="close" size={13} />
            </button>
          </div>
        ) : null}
        {body()}
      </div>
      {ask !== null ? (
        <ConfirmDialog
          title="Hand in this quiz?"
          body={
            ask > 0
              ? `You’ve left ${ask} question${ask === 1 ? "" : "s"} blank. ${quiz?.settings.retakes ? "You can take it again after." : "You only get one try."}`
              : quiz?.settings.retakes
                ? "You’ll see how you did straight away, and you can take it again."
                : "You only get one try."
          }
          confirmLabel="Hand it in"
          busyLabel="Handing in…"
          tone="primary"
          busy={submitting}
          onConfirm={() => void submit()}
          onCancel={() => setAsk(null)}
        />
      ) : null}
    </div>
  );
}

function QuestionInput({
  q,
  n,
  value,
  problem,
  onChange,
}: {
  q: QuizQuestion;
  n: number;
  value: string;
  problem: string | null;
  onChange: (v: string) => void;
}) {
  const label = `Question ${n}`;
  return (
    <section
      className={`lq-scard qz-q${problem ? " problem" : ""}`}
      aria-label={label}
    >
      <p className="qz-qprompt">
        <span className="qz-qn">{n}.</span> {q.prompt}
      </p>
      {q.figure_path ? (
        <div className="qz-fig">
          <Figure path={q.figure_path} alt={`Picture for question ${n}`} />
        </div>
      ) : null}
      {q.kind === "mc" ? (
        <div className="qz-choices" role="radiogroup" aria-label={label}>
          {q.options.map((o, i) => {
            const on = value === optionLetter(i);
            return (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={on}
                className={`qz-choice${on ? " on" : ""}`}
                onClick={() => onChange(on ? "" : optionLetter(i))}
              >
                <span className="qz-mark radio">{on ? <i /> : null}</span>
                <span>{o}</span>
              </button>
            );
          })}
        </div>
      ) : q.kind === "multi" ? (
        <div className="qz-choices" role="group" aria-label={label}>
          {q.options.map((o, i) => {
            const on = value.includes(optionLetter(i));
            return (
              <button
                key={i}
                type="button"
                role="checkbox"
                aria-checked={on}
                className={`qz-choice${on ? " on" : ""}`}
                onClick={() => onChange(toggleOption(value || null, i) ?? "")}
              >
                <span className="qz-mark box">
                  {on ? <Ic name="check" size={12} /> : null}
                </span>
                <span>{o}</span>
              </button>
            );
          })}
          <span className="fv-sub qz-tickall">
            Tick every one that applies.
          </span>
        </div>
      ) : q.kind === "scale" ? (
        <div className="qz-scale" role="radiogroup" aria-label={label}>
          {q.options[0] ? (
            <span className="qz-scalelabel">{q.options[0]}</span>
          ) : null}
          {SCALE.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={value === s}
              className={`qz-scalebtn${value === s ? " on" : ""}`}
              onClick={() => onChange(value === s ? "" : s)}
            >
              {s}
            </button>
          ))}
          {q.options[1] ? (
            <span className="qz-scalelabel">{q.options[1]}</span>
          ) : null}
        </div>
      ) : q.kind === "paragraph" ? (
        <AutoTextarea
          className="fv-ta qz-long"
          value={value}
          onChange={onChange}
          max={PARAGRAPH_MAX}
          placeholder="Your answer"
          aria-label={label}
          rows={3}
        />
      ) : (
        <div className="qz-line">
          <input
            className={`fv-in qz-short${q.kind === "expression" ? " mono" : ""}`}
            value={value}
            inputMode={q.kind === "number" ? "decimal" : undefined}
            placeholder={
              q.kind === "number"
                ? "A number"
                : q.kind === "expression"
                  ? "e.g. m*g/2"
                  : "Your answer"
            }
            aria-label={label}
            onChange={(e) => onChange(e.target.value)}
          />
          {q.kind === "number" && q.unit ? (
            <span className="fv-sub">{q.unit}</span>
          ) : null}
        </div>
      )}
      {problem ? <p className="qz-problem">{problem}</p> : null}
    </section>
  );
}

function Review({
  quiz,
  questions,
  attempt,
  completion,
  dueAt,
}: {
  quiz: StudentQuiz;
  questions: QuizQuestion[];
  attempt: QuizAttempt;
  completion: boolean;
  dueAt: string | null;
}) {
  const answers = new Map(
    quiz.answers
      .filter((a) => a.attempt_id === attempt.id)
      .map((a) => [a.question_id, a]),
  );
  const keys = new Map(quiz.key.map((k) => [k.question_id, k]));
  const showsKey = quiz.key.length > 0;
  const due = fmtWhen(dueAt);
  return (
    <>
      <div className="lq-scard qz-scorecard" role="status">
        {attempt.out_of > 0 ? (
          <>
            <span className="fv-display qz-bigscore">
              {fmtScore(attempt.score, attempt.out_of)}
            </span>
            <span className="fv-sub">
              Try {attempt.n} · handed in {fmtWhen(attempt.submitted_at)}
              {completion ? " · Counts for handing it in" : ""}
            </span>
          </>
        ) : (
          <>
            <span className="fv-display qz-bigscore">Handed in</span>
            <span className="fv-sub">
              Try {attempt.n} · {fmtWhen(attempt.submitted_at)}
            </span>
          </>
        )}
        {!showsKey && quiz.settings.show_answers === "due" && due ? (
          <span className="fv-sub">The right answers show after {due}.</span>
        ) : null}
      </div>
      {questions.map((q, i) => {
        const a = answers.get(q.id);
        const k = keys.get(q.id);
        const text = a ? answerText(q, a.answer) : "";
        const right = keyText(q, k);
        const state =
          a?.correct === true
            ? "right"
            : a?.correct === false
              ? "wrong"
              : "unmarked";
        return (
          <section
            key={q.id}
            className={`lq-scard qz-q review ${state}`}
            aria-label={`Question ${i + 1}`}
          >
            <div className="qz-reviewhead">
              <p className="qz-qprompt">
                <span className="qz-qn">{i + 1}.</span> {q.prompt}
              </p>
              <span className={`qz-verdict ${state}`}>
                {state === "right" ? (
                  <>
                    <Ic name="check" size={13} /> {fmtNum(a?.points ?? 0)}/
                    {fmtNum(q.points)}
                  </>
                ) : state === "wrong" ? (
                  <>
                    <Ic name="close" size={13} /> 0/{fmtNum(q.points)}
                  </>
                ) : (
                  "Not marked"
                )}
              </span>
            </div>
            {q.figure_path ? (
              <div className="qz-fig">
                <Figure
                  path={q.figure_path}
                  alt={`Picture for question ${i + 1}`}
                />
              </div>
            ) : null}
            <p className="qz-yours">
              <span className="fv-eyebrow">Your answer</span>
              <span>{text || <em className="fv-sub">No answer</em>}</span>
            </p>
            {state === "wrong" && right ? (
              <p className="qz-right">
                <span className="fv-eyebrow">Right answer</span>
                <span>{right}</span>
              </p>
            ) : null}
            {k?.explanation ? (
              <p className="qz-explanation">{k.explanation}</p>
            ) : null}
          </section>
        );
      })}
    </>
  );
}
