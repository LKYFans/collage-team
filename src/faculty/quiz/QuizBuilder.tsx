"use client";

// Making a quiz, in the two steps every new activity goes through
// ("Activity", then "Questions & grading"). The questions read like a Google
// Form: a card each, its kind picked from a list, the right answer set on the
// card. Beside them, how the quiz counts and when students see the answers.
// Finish saves it all and — the first time — puts it in front of the class.
//
// Opened again later it edits the same quiz. Once students have handed it in
// its shape is fixed (0074), but wording, pictures, keys and points can still
// change, and the database re-marks everyone when a key or points change.

import { useMemo, useState } from "react";
import { updateActivity } from "@/checkins/data";
import type { Activity } from "@/checkins/types";
import { isActive } from "@/buckets/active";
import { saveQuiz, saveQuizSettings } from "@/quiz/data";
import {
  blankDraft,
  draftKeyed,
  draftsFrom,
  draftTotal,
  fmtNum,
  shapeChange,
  summarizeProblems,
  toRows,
  type QuizDraft,
} from "@/quiz/model";
import type { QuizShowAnswers, QuizSnapshot } from "@/quiz/types";
import { Ic } from "@/live/ui";
import { fromLocalInput, toLocalInput } from "../ActivityDetail";
import { DescriptionEditor } from "../DescriptionEditor";
import type { FacultyData } from "../FacultyApp";
import { NEW_ACTIVITY_STEPS, Steps } from "../Steps";
import { ImportCard, type Imported } from "../live/ImportCard";
import { leftOutLine } from "../live/importDraft";
import { withImported } from "./fromLive";
import { QuizQuestionCard } from "./QuizQuestionCard";

interface Props {
  data: FacultyData;
  activity: Activity;
  snapshot: QuizSnapshot;
  /** Which step it opens on: 0 for a new one or its details, 1 for "Edit questions". */
  startStep: 0 | 1;
  /** Leaves without finishing; a new quiz stays as a hidden draft. */
  onLeave: () => void;
  /** Saved. `published` when this Finish is what put it in front of the class. */
  onDone: (published: boolean) => void;
  onError: (e: unknown) => void;
}

function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="fv-seg qz-seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          className={value === v ? "on" : ""}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function QuizBuilder({
  data,
  activity,
  snapshot,
  startStep,
  onLeave,
  onDone,
  onError,
}: Props) {
  // Fixed when it opens: Finish reloads the quiz under it before it closes,
  // and the button shouldn't turn into Save while that happens.
  const [firstTime] = useState(() => snapshot.questions.length === 0);
  const locked = snapshot.attempts.length > 0;
  const [step, setStep] = useState<0 | 1>(startStep);
  const [title, setTitle] = useState(
    firstTime && activity.title === "Untitled" ? "" : activity.title,
  );
  const [week, setWeek] = useState<number | null>(activity.week);
  const [due, setDue] = useState(
    toLocalInput(activity.due_at ?? activity.individual_due_at),
  );
  const [desc, setDesc] = useState(activity.source_text ?? "");
  const [sawQuestions, setSawQuestions] = useState(startStep === 1);
  const [drafts, setDrafts] = useState<QuizDraft[]>(() =>
    firstTime ? [blankDraft()] : draftsFrom(snapshot.questions, snapshot.keys),
  );
  const [counts, setCounts] = useState<"completion" | "score">(
    activity.completion === false ? "score" : "completion",
  );
  const [show, setShow] = useState<QuizShowAnswers>(
    snapshot.settings.show_answers,
  );
  const [retakes, setRetakes] = useState(snapshot.settings.retakes);
  const [busy, setBusy] = useState(false);
  const [imported, setImported] = useState<Imported | null>(null);

  const problem =
    summarizeProblems(drafts) ??
    (locked ? shapeChange(snapshot.questions, drafts) : null);
  const weeks = useMemo(
    () => [...data.weeks].sort((a, b) => a.week - b.week),
    [data.weeks],
  );
  const total = draftTotal(drafts);
  const marked = drafts.filter(draftKeyed).length;
  const canImport = !locked && isActive(data.buckets, "instructor_ai");

  const replace = (i: number, next: QuizDraft) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? next : d)));
  const patch = (id: string, change: Partial<QuizDraft>) =>
    setDrafts((ds) => ds.map((d) => (d.id === id ? { ...d, ...change } : d)));
  const move = (i: number, by: -1 | 1) =>
    setDrafts((ds) => {
      const j = i + by;
      if (j < 0 || j >= ds.length) return ds;
      const next = [...ds];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const duplicate = (i: number) =>
    setDrafts((ds) => {
      const copy: QuizDraft = {
        ...ds[i],
        id: blankDraft().id,
        source: undefined,
        options: [...ds[i].options],
        correct: [...ds[i].correct],
        accept: [...ds[i].accept],
      };
      return [...ds.slice(0, i + 1), copy, ...ds.slice(i + 1)];
    });

  const saveBasics = async () => {
    setBusy(true);
    try {
      await updateActivity(activity.id, {
        title: title.trim(),
        week,
        due_at: fromLocalInput(due),
        source_text: desc.trim() ? desc.trim() : null,
      });
      if (!firstTime && !sawQuestions) {
        onDone(false);
        return;
      }
      setStep(1);
      setSawQuestions(true);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  const basicsOnly = !firstTime && !sawQuestions;

  const finish = async () => {
    if (problem) return;
    setBusy(true);
    try {
      await saveQuiz(
        activity.id,
        toRows(activity.id, drafts),
        snapshot.questions.map((q) => q.id),
      );
      if (
        show !== snapshot.settings.show_answers ||
        retakes !== snapshot.settings.retakes
      ) {
        await saveQuizSettings(activity.id, { show_answers: show, retakes });
      }
      // What it's out of the database keeps in step (0074); how it counts is the activity's own switch.
      await updateActivity(activity.id, {
        title: title.trim() || activity.title,
        question_count: drafts.length,
        completion: counts === "completion",
        ...(firstTime ? { opens_at: null } : {}),
      });
      onDone(firstTime);
    } catch (e) {
      onError(e);
      setBusy(false);
    }
  };

  const weekName = (w: number | null) => {
    const row = weeks.find((x) => x.week === w);
    return row?.title || (w === null ? "No week" : `Week ${w}`);
  };

  return (
    <div className="fv-panel lq-panel qz-fac">
      <div className="fv-topbar">
        <button
          type="button"
          className="fv-back"
          aria-label={
            step === 1 && firstTime ? "Back to the first step" : "Back"
          }
          onClick={step === 1 && firstTime ? () => setStep(0) : onLeave}
        >
          <Ic name="chevronLeft" size={16} />
        </button>
        <span className="fv-sub">
          {step === 0 && firstTime ? "New quiz" : title || "Untitled"} ·{" "}
          {weekName(week)}
        </span>
        {step === 1 ? (
          <button
            type="button"
            className="fv-btn primary sm"
            style={{ marginLeft: "auto" }}
            disabled={!!problem || busy}
            title={problem ?? undefined}
            onClick={() => void finish()}
          >
            {firstTime ? "Finish" : "Save"}
          </button>
        ) : null}
      </div>
      <Steps
        steps={NEW_ACTIVITY_STEPS}
        current={step}
        onGo={() => setStep(0)}
      />

      <div className="fv-scroll lq-scroll">
        {step === 0 ? (
          <div className="lq-bstep1">
            {!canImport ? null : imported ? (
              <div className="lq-imported" role="status">
                <Ic name="sparkle" size={15} />
                <span>
                  <b>
                    {imported.questions.length} question
                    {imported.questions.length === 1 ? "" : "s"} drafted
                  </b>
                  {(() => {
                    const n = imported.questions.filter(
                      (q) => q.source?.needsPick,
                    ).length;
                    return n
                      ? ` · ${n} need${n === 1 ? "s" : ""} an answer checked`
                      : "";
                  })()}
                </span>
              </div>
            ) : (
              <ImportCard
                courseId={activity.course_id}
                activityId={activity.id}
                onImported={(result) => {
                  setImported(result);
                  setDrafts((ds) => withImported(ds, result.questions));
                  if (!title.trim() && result.title) setTitle(result.title);
                }}
              />
            )}
            <input
              className="fv-display fv-titlein lq-titlein"
              value={title}
              placeholder="Name the quiz"
              aria-label="Quiz title"
              autoFocus
              onChange={(e) => setTitle(e.target.value)}
            />
            <DescriptionEditor
              initial={desc}
              files={[]}
              onChange={setDesc}
              placeholder="Instructions (optional)"
            />
            <div className="fv-fields">
              <label className="fv-field">
                <span className="fv-eyebrow">Week</span>
                <select
                  className="fv-in quiet"
                  value={week ?? ""}
                  onChange={(e) =>
                    setWeek(
                      e.target.value === "" ? null : Number(e.target.value),
                    )
                  }
                >
                  {week === null ? <option value="">No week</option> : null}
                  {weeks.map((w) => (
                    <option key={w.id} value={w.week}>
                      {w.title || `Week ${w.week}`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="fv-field">
                <span className="fv-eyebrow">Due</span>
                <input
                  className="fv-in quiet"
                  type="datetime-local"
                  value={due}
                  onChange={(e) => setDue(e.target.value)}
                />
              </label>
            </div>

            <div className="fv-editbar">
              <button
                type="button"
                className="fv-btn primary sm"
                disabled={!title.trim() || busy}
                onClick={() => void saveBasics()}
              >
                {basicsOnly ? "Save" : "Save and continue"}
              </button>
              <button
                type="button"
                className="fv-btn ghost sm"
                onClick={onLeave}
              >
                Not now
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="lq-builder">
              <section className="lq-bmain qz-bmain">
                <div className="fv-card qz-formhead">
                  <h1 className="fv-display">{title || "Untitled quiz"}</h1>
                  <p className="fv-sub">
                    {drafts.length} question{drafts.length === 1 ? "" : "s"} ·
                    out of {fmtNum(total)} point{total === 1 ? "" : "s"}
                    {marked < drafts.length
                      ? ` · ${drafts.length - marked} not marked`
                      : ""}
                  </p>
                </div>
                {locked ? (
                  <p className="qz-locknote" role="note">
                    <Ic name="lock" size={14} /> Students have handed this in.
                    You can still fix wording, pictures, right answers and
                    points; changing a right answer or points re-marks everyone.
                  </p>
                ) : null}

                {drafts.map((d, i) => (
                  <QuizQuestionCard
                    key={d.id}
                    d={d}
                    n={i + 1}
                    activityId={activity.id}
                    onlyOne={drafts.length === 1}
                    locked={locked}
                    first={i === 0}
                    last={i === drafts.length - 1}
                    onChange={(next) => replace(i, next)}
                    onPatch={(change) => patch(d.id, change)}
                    onRemove={() =>
                      setDrafts((ds) => ds.filter((_, j) => j !== i))
                    }
                    onMove={(by) => move(i, by)}
                    onDuplicate={() => duplicate(i)}
                    onError={onError}
                  />
                ))}

                {imported && leftOutLine(imported.leftOut) ? (
                  <p
                    className="lq-leftline"
                    title={imported.leftOut
                      .map((l) => `p.${l.page}: ${l.reason}`)
                      .join("\n")}
                  >
                    Left out: {leftOutLine(imported.leftOut)}
                  </p>
                ) : null}

                {locked ? null : (
                  <div className="lq-addrow">
                    <button
                      type="button"
                      className="lq-addq"
                      onClick={() =>
                        setDrafts((ds) => [
                          ...ds,
                          blankDraft(ds[ds.length - 1]?.kind ?? "mc"),
                        ])
                      }
                    >
                      <Ic name="add" size={16} /> Add a question
                    </button>
                  </div>
                )}
              </section>

              <aside className="lq-bside">
                <div className="fv-card lq-bcard">
                  <div className="fv-field">
                    <span className="fv-eyebrow">Counts for</span>
                    <Seg
                      label="Counts for"
                      value={counts}
                      onChange={setCounts}
                      options={[
                        ["completion", "Completion"],
                        ["score", "Its score"],
                      ]}
                    />
                  </div>
                  <div className="fv-field">
                    <span className="fv-eyebrow">Show right answers</span>
                    <Seg
                      label="Show right answers"
                      value={show}
                      onChange={setShow}
                      options={[
                        ["submit", "When they hand in"],
                        ["due", "After the due date"],
                      ]}
                    />
                  </div>
                  <div className="fv-field">
                    <span className="fv-eyebrow">Retakes</span>
                    <Seg
                      label="Retakes"
                      value={retakes ? "yes" : "no"}
                      onChange={(v) => setRetakes(v === "yes")}
                      options={[
                        ["yes", "As many as they like"],
                        ["no", "One try"],
                      ]}
                    />
                  </div>
                  <p className="lq-bnote">
                    Students see right or wrong for each question as soon as
                    they hand it in
                    {show === "submit"
                      ? ", with the right answers and your explanations."
                      : ", and the right answers once it’s due."}{" "}
                    {counts === "completion"
                      ? "Handing it in is what counts in the gradebook; the score is just for them and you."
                      : `Their ${retakes ? "best " : ""}score goes in the gradebook, out of ${fmtNum(total)}.`}{" "}
                    Paragraph and scale questions aren’t marked: you read them.
                  </p>
                </div>
              </aside>
            </div>
            <div className="fv-editbar lq-step2bar">
              <button
                type="button"
                className="fv-btn outline sm"
                onClick={firstTime ? () => setStep(0) : onLeave}
              >
                <Ic name="chevronLeft" size={14} /> Back
              </button>
              <button
                type="button"
                className="fv-btn primary sm"
                disabled={!!problem || busy}
                title={problem ?? undefined}
                onClick={() => void finish()}
              >
                {busy ? "Saving…" : firstTime ? "Finish" : "Save"}
              </button>
              {problem ? <span className="fv-sub">{problem}</span> : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
