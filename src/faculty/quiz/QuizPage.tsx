"use client";

// A quiz's page for its instructor and TFs: what it is and how it's set up —
// due date, visibility, edit, delete — then how the class did, the way a
// Google Form shows its responses. "Summary" is a card per question with how
// many got it right and what they answered, the most-missed first. "Students"
// is a row per student with their best score; open one to see every answer.
// "Put in the gradebook" writes complete, or each student's best score.

import { Fragment, useMemo, useState } from "react";
import { deleteActivity, updateActivity } from "@/checkins/data";
import { isOpenToStudents } from "@/checkins/studentData";
import { HIDDEN_INSTANT, type Activity } from "@/checkins/types";
import { BriefText } from "@/checkins/BriefText";
import { Figure } from "@/live/figure";
import { Ic } from "@/live/ui";
import { scoreQuiz } from "@/quiz/data";
import {
  answerText,
  averageShare,
  fmtNum,
  fmtScore,
  keyText,
  mostMissedFirst,
  studentRows,
  summarize,
  type QuestionSummary,
  type Which,
} from "@/quiz/model";
import { KIND_LABEL, type QuizSnapshot } from "@/quiz/types";
import { ConfirmDialog } from "../ConfirmDialog";
import type { FacultyData } from "../FacultyApp";
import { fmtDay, fmtWhen } from "../teameval/format";

interface Props {
  data: FacultyData;
  activity: Activity;
  snap: QuizSnapshot;
  justPublished: boolean;
  onDismissPublished: () => void;
  onBack: () => void;
  onEdit: () => void;
  onEditDetails: () => void;
  reload: () => Promise<void>;
  onChanged: () => void | Promise<void>;
  onError: (e: unknown) => void;
}

type Tab = "summary" | "students";

const pct = (share: number) => `${Math.round(share * 100)}%`;
/** Green when most of the class has it, amber when about half, red below. */
const tone = (share: number) =>
  share >= 0.75 ? "good" : share >= 0.5 ? "mid" : "low";

export function QuizPage(props: Props) {
  const {
    data,
    activity,
    snap,
    justPublished,
    onDismissPublished,
    onBack,
    onEdit,
    onEditDetails,
    reload,
    onChanged,
    onError,
  } = props;
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<null | "ask" | "busy">(null);
  const [tab, setTab] = useState<Tab>("summary");
  const [order, setOrder] = useState<"missed" | "quiz">("missed");
  const [which, setWhich] = useState<Which>("first");
  const [open, setOpen] = useState<string | null>(null);
  const [scored, setScored] = useState<string | null>(null);

  const dueAt = activity.due_at ?? activity.individual_due_at;
  const due = fmtWhen(dueAt);
  const visible = isOpenToStudents(activity);
  const completion = activity.completion !== false;
  const names = useMemo(
    () => new Map(data.roster.map((s) => [s.id, s.name])),
    [data.roster],
  );
  const rows = useMemo(
    () => studentRows(snap.attempts, data.roster),
    [snap.attempts, data.roster],
  );
  const handedIn = rows.filter((r) => r.best).length;
  const avg = averageShare(snap.attempts);
  const summaries = useMemo(() => summarize(snap, which), [snap, which]);
  const shown = order === "missed" ? mostMissedFirst(summaries) : summaries;
  const total = activity.points_total;

  const setVisible = async (on: boolean) => {
    setBusy(true);
    try {
      await updateActivity(activity.id, {
        opens_at: on ? null : HIDDEN_INSTANT,
      });
      await onChanged();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setDeleting("busy");
    try {
      await deleteActivity(activity.id);
      await onChanged();
      onBack();
    } catch (e) {
      onError(e);
      setDeleting(null);
    }
  };

  const putInGradebook = async () => {
    setBusy(true);
    setScored(null);
    try {
      const r = await scoreQuiz(activity.id);
      const what =
        r.counts === "completion"
          ? "marked complete"
          : "given their best score";
      setScored(
        r.status === "scored"
          ? `${r.students} student${r.students === 1 ? "" : "s"} ${what}, and released.`
          : `${r.students} student${r.students === 1 ? "" : "s"} ${what}, sent to the instructor to release.`,
      );
      await Promise.all([reload(), onChanged()]);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  const brief = activity.source_text?.trim() ?? "";

  return (
    <div className="fv-panel lq-panel qz-fac">
      <div className="fv-topbar">
        <button
          type="button"
          className="fv-back"
          aria-label="Back to Activities"
          onClick={onBack}
        >
          <Ic name="chevronLeft" size={16} />
        </button>
        <span className="fv-sub">
          {activity.week === null ? "Quiz" : `Week ${activity.week} · Quiz`}
        </span>
      </div>

      <div className="fv-scroll lq-scroll">
        {justPublished && visible ? (
          <div className="lq-published" role="status">
            <Ic name="check" size={15} />
            <b>Published</b>
            <button
              type="button"
              className="lq-x"
              aria-label="Dismiss"
              onClick={onDismissPublished}
            >
              <Ic name="close" size={13} />
            </button>
          </div>
        ) : null}

        <div className="qz-pagehead">
          <div className="qz-pagemain">
            <h1 className="fv-display lq-pagetitle">{activity.title}</h1>
            {due ? (
              <div className="fv-sub" style={{ marginTop: 8 }}>
                Due {due}
              </div>
            ) : null}
            {data.can.author ? (
              <div className="lq-vis" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className={`fv-switch${visible ? " on" : ""}`}
                  role="switch"
                  aria-checked={visible}
                  aria-label="Visible to students"
                  disabled={busy}
                  onClick={() => void setVisible(!visible)}
                />
                <span
                  className="fv-sub"
                  style={visible ? undefined : { color: "var(--fv-amber)" }}
                >
                  {visible ? "Visible" : "Hidden"}
                </span>
              </div>
            ) : null}
            {brief ? (
              <p className="lq-desc">
                <BriefText text={brief} />
              </p>
            ) : null}
            {data.can.author ? (
              <button
                type="button"
                className="lq-linkish lq-descedit"
                onClick={onEditDetails}
              >
                {brief ? "Edit details" : "+ Instructions"}
              </button>
            ) : null}
            <div className="lq-badges">
              <span className="fv-badge secondary">
                {snap.questions.length} question
                {snap.questions.length === 1 ? "" : "s"}
              </span>
              <span className="fv-badge secondary">
                {completion
                  ? "Counts for completion"
                  : `Out of ${fmtNum(total)}`}
              </span>
              <span className="fv-badge secondary">
                {snap.settings.retakes ? "Retakes, best counts" : "One try"}
              </span>
              <span className="fv-badge secondary">
                {snap.settings.show_answers === "submit"
                  ? "Answers shown on hand-in"
                  : "Answers shown after due"}
              </span>
            </div>
            {data.can.author ? (
              <div className="lq-pagebtns">
                <button
                  type="button"
                  className="fv-btn outline sm"
                  onClick={onEdit}
                >
                  <Ic name="edit" size={15} /> Edit questions
                </button>
                <button
                  type="button"
                  className="fv-btn ghost sm"
                  onClick={() => setDeleting("ask")}
                >
                  Delete
                </button>
              </div>
            ) : null}
          </div>

          <div className="fv-card qz-statcard">
            <div className="lq-bigcount">
              <span className="fv-display fv-num">{handedIn}</span>
              <span className="fv-sub">of {data.roster.length} handed in</span>
            </div>
            <div className="fv-track" style={{ marginTop: 10 }}>
              <i
                style={{
                  width: `${data.roster.length ? (100 * handedIn) / data.roster.length : 0}%`,
                  background: "var(--fv-emerald)",
                }}
              />
            </div>
            {avg !== null ? (
              <p className="fv-sub qz-avg">Average best score {pct(avg)}</p>
            ) : null}
            {data.can.grade && handedIn > 0 ? (
              <>
                <button
                  type="button"
                  className="fv-btn primary qz-gradebtn"
                  disabled={busy}
                  onClick={() => void putInGradebook()}
                >
                  {snap.settings.scored_at
                    ? "Update the gradebook"
                    : "Put in the gradebook"}
                </button>
                <p className="fv-sub qz-gradenote">
                  {scored ??
                    (snap.settings.scored_at
                      ? `Last put in ${fmtDay(snap.settings.scored_at)}. Run it again to add anyone who has handed in since.`
                      : completion
                        ? "Marks everyone who handed it in complete."
                        : "Gives everyone who handed it in their best score.")}
                </p>
              </>
            ) : null}
          </div>
        </div>

        {handedIn === 0 ? (
          <div className="fv-card qz-empty">
            <p className="fv-sub">
              {visible
                ? "Nobody has handed it in yet."
                : "Students can’t see it yet. Switch on Visible when it’s ready."}
            </p>
          </div>
        ) : (
          <>
            <div className="qz-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "summary"}
                className={tab === "summary" ? "on" : ""}
                onClick={() => setTab("summary")}
              >
                Summary
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "students"}
                className={tab === "students" ? "on" : ""}
                onClick={() => setTab("students")}
              >
                Students <span className="qz-count">{handedIn}</span>
              </button>
            </div>

            {tab === "summary" ? (
              <>
                <div className="qz-toolbar">
                  <div className="fv-seg" role="group" aria-label="Order">
                    <button
                      type="button"
                      className={order === "missed" ? "on" : ""}
                      aria-pressed={order === "missed"}
                      onClick={() => setOrder("missed")}
                    >
                      Most missed first
                    </button>
                    <button
                      type="button"
                      className={order === "quiz" ? "on" : ""}
                      aria-pressed={order === "quiz"}
                      onClick={() => setOrder("quiz")}
                    >
                      Quiz order
                    </button>
                  </div>
                  {snap.settings.retakes ? (
                    <div
                      className="fv-seg"
                      role="group"
                      aria-label="Which attempt"
                    >
                      {(
                        [
                          ["first", "First tries"],
                          ["latest", "Latest tries"],
                          ["best", "Best tries"],
                        ] as [Which, string][]
                      ).map(([w, label]) => (
                        <button
                          key={w}
                          type="button"
                          className={which === w ? "on" : ""}
                          aria-pressed={which === w}
                          onClick={() => setWhich(w)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                {shown.map((s) => (
                  <SummaryCard key={s.question.id} s={s} names={names} />
                ))}
              </>
            ) : (
              <div className="fv-card qz-table">
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Best score</th>
                      <th>Tries</th>
                      <th>Last handed in</th>
                      <th aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <Fragment key={r.studentId}>
                        <tr className={r.best ? "" : "none"}>
                          <td>{names.get(r.studentId) ?? "Student"}</td>
                          <td className="fv-num">
                            {r.best
                              ? r.best.out_of > 0
                                ? `${fmtScore(r.best.score, r.best.out_of)} · ${pct(r.best.score / r.best.out_of)}`
                                : "Handed in"
                              : "—"}
                          </td>
                          <td className="fv-num">{r.attempts.length || "—"}</td>
                          <td>
                            {r.last ? fmtWhen(r.last.submitted_at) : "Not yet"}
                          </td>
                          <td>
                            {r.best ? (
                              <button
                                type="button"
                                className="lq-linkish"
                                aria-expanded={open === r.studentId}
                                onClick={() =>
                                  setOpen(
                                    open === r.studentId ? null : r.studentId,
                                  )
                                }
                              >
                                {open === r.studentId ? "Close" : "Answers"}
                              </button>
                            ) : null}
                          </td>
                        </tr>
                        {open === r.studentId ? (
                          <tr className="qz-openrow">
                            <td colSpan={5}>
                              <StudentAnswers
                                snap={snap}
                                attempts={r.attempts}
                              />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {deleting ? (
        <ConfirmDialog
          title={`Delete “${activity.title}”?`}
          body={
            snap.attempts.length
              ? "Every student’s answers go with it."
              : "Nobody has handed it in."
          }
          confirmLabel="Delete"
          busy={deleting === "busy"}
          onConfirm={() => void remove()}
          onCancel={() => setDeleting(null)}
        />
      ) : null}
    </div>
  );
}

function SummaryCard({
  s,
  names,
}: {
  s: QuestionSummary;
  names: Map<string, string>;
}) {
  const q = s.question;
  const max = Math.max(1, ...s.bars.map((b) => b.count));
  const right = keyText(q, s.key);
  return (
    <section className="fv-card qz-sumcard" aria-label={`Question ${s.number}`}>
      <header className="qz-sumhead">
        <span className="lq-qn">Q{s.number}</span>
        <div className="qz-sumq">
          <p className="qz-sumprompt">{q.prompt}</p>
          <span className="fv-sub">
            {KIND_LABEL[q.kind]} · {s.answered} of {s.total} answered
            {right ? ` · Right answer: ${right}` : ""}
          </span>
        </div>
        {s.rightShare !== null ? (
          <span
            className={`qz-share ${tone(s.rightShare)}`}
            title={`${s.right} of ${s.total} right`}
          >
            {pct(s.rightShare)} right
          </span>
        ) : (
          <span className="qz-share none">Not marked</span>
        )}
      </header>
      {q.figure_path ? (
        <div className="qz-sumfig">
          <Figure
            path={q.figure_path}
            alt={`Picture for question ${s.number}`}
          />
        </div>
      ) : null}
      {s.bars.length ? (
        <ul className="qz-bars">
          {s.bars.map((b, i) => (
            <li
              key={i}
              className={
                b.right === true ? "right" : b.right === false ? "wrong" : ""
              }
            >
              <span className="qz-barlabel">
                {b.right === true ? <Ic name="check" size={13} /> : null}
                {b.label}
              </span>
              <span className="qz-bartrack">
                <i style={{ width: `${(100 * b.count) / max}%` }} />
              </span>
              <span className="qz-barcount fv-num">
                {b.count}
                {s.total ? (
                  <span className="fv-sub"> · {pct(b.count / s.total)}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {s.average !== null ? (
        <p className="fv-sub">Average {fmtNum(s.average)} of 5</p>
      ) : null}
      {q.kind === "paragraph" && s.texts.length ? (
        <ul className="qz-texts">
          {s.texts.map((t, i) => (
            <li key={i}>
              <p>{t.answer}</p>
              <span className="fv-sub">
                — {names.get(t.studentId) ?? "Student"}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function StudentAnswers({
  snap,
  attempts,
}: {
  snap: QuizSnapshot;
  attempts: QuizSnapshot["attempts"];
}) {
  const [at, setAt] = useState(attempts.length - 1);
  const attempt = attempts[Math.min(at, attempts.length - 1)];
  const answers = new Map(
    snap.answers
      .filter((a) => a.attempt_id === attempt.id)
      .map((a) => [a.question_id, a]),
  );
  const keys = new Map(snap.keys.map((k) => [k.question_id, k]));
  const ordered = [...snap.questions].sort((a, b) => a.position - b.position);
  return (
    <div className="qz-studentans">
      {attempts.length > 1 ? (
        <div className="fv-seg" role="group" aria-label="Attempt">
          {attempts.map((a, i) => (
            <button
              key={a.id}
              type="button"
              className={i === at ? "on" : ""}
              aria-pressed={i === at}
              onClick={() => setAt(i)}
            >
              Try {a.n} ·{" "}
              {a.out_of > 0 ? fmtScore(a.score, a.out_of) : "handed in"}
            </button>
          ))}
        </div>
      ) : null}
      <ol>
        {ordered.map((q, i) => {
          const a = answers.get(q.id);
          const text = a ? answerText(q, a.answer) : "";
          const right = keyText(q, keys.get(q.id));
          return (
            <li
              key={q.id}
              className={
                a?.correct === true
                  ? "right"
                  : a?.correct === false
                    ? "wrong"
                    : ""
              }
            >
              <span
                className="qz-ansmark"
                aria-label={
                  a?.correct === true
                    ? "Right"
                    : a?.correct === false
                      ? "Wrong"
                      : "Not marked"
                }
              >
                {a?.correct === true ? (
                  <Ic name="check" size={13} />
                ) : a?.correct === false ? (
                  <Ic name="close" size={13} />
                ) : (
                  "·"
                )}
              </span>
              <div>
                <span className="qz-ansq">
                  Q{i + 1}. {q.prompt}
                </span>
                <span className="qz-ansa">
                  {text || <em className="fv-sub">No answer</em>}
                </span>
                {a?.correct === false && right ? (
                  <span className="fv-sub">Right answer: {right}</span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
