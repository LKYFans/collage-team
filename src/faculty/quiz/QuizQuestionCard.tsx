"use client";

// One question in a quiz's builder, laid out like a Google Form's: the
// question, its kind, and below it what the student will answer in — with
// the right answer set right there (tick the right option, type the number,
// list the answers that count). Points and an explanation at the foot.
//
// `locked` once students have handed the quiz in: what a question IS — its
// kind, its options — can't change (0074), but the wording, the picture, the
// key and the points can, and changing the key or points re-marks everyone.

import { useRef, useState } from "react";
import { normalizeNumber, optionLetter } from "@/live/answers";
import { Figure, uploadFigure } from "@/live/figure";
import { Ic } from "@/live/ui";
import {
  draftKeyed,
  hasOptions,
  MAX_ACCEPT,
  MAX_OPTIONS,
  neverMarked,
  SCALE,
  withKind,
  type QuizDraft,
} from "@/quiz/model";
import { KIND_LABEL, QUIZ_KINDS, type QuizKind } from "@/quiz/types";

interface Props {
  d: QuizDraft;
  n: number;
  activityId: string;
  onlyOne: boolean;
  locked: boolean;
  onChange: (next: QuizDraft) => void;
  /** A change that lands later (an upload), merged into the question as it is then. */
  onPatch: (change: Partial<QuizDraft>) => void;
  onRemove: () => void;
  onMove: (by: -1 | 1) => void;
  onDuplicate: () => void;
  first: boolean;
  last: boolean;
  onError: (e: unknown) => void;
}

/** 1.1 − 0.05 without the floating-point tail. */
const tidyNum = (x: number): string => String(Number(x.toPrecision(6)));

export function QuizQuestionCard(props: Props) {
  const {
    d,
    n,
    activityId,
    onlyOne,
    locked,
    onChange,
    onPatch,
    onRemove,
    onMove,
    onDuplicate,
    first,
    last,
    onError,
  } = props;
  const [adding, setAdding] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const src = d.source;
  /** Setting a key yourself settles a question the import left open. */
  const settle = (patch: Partial<QuizDraft>) =>
    onChange({
      ...d,
      ...patch,
      source: src ? { ...src, needsPick: false } : undefined,
    });
  const setOption = (i: number, text: string) =>
    onChange({ ...d, options: d.options.map((o, j) => (j === i ? text : o)) });
  const removeOption = (i: number) =>
    onChange({
      ...d,
      options: d.options.filter((_, j) => j !== i),
      correct: d.correct.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c)),
    });
  const toggleCorrect = (i: number) =>
    settle({
      correct:
        d.kind === "mc"
          ? d.correct.includes(i)
            ? []
            : [i]
          : d.correct.includes(i)
            ? d.correct.filter((c) => c !== i)
            : [...d.correct, i],
    });
  const addAccepted = () => {
    const v = adding.trim();
    if (!v || d.accept.includes(v) || d.accept.length >= MAX_ACCEPT) return;
    settle({ accept: [...d.accept, v] });
    setAdding("");
  };
  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      onPatch({ figure_path: await uploadFigure(activityId, d.id, file) });
    } catch (e) {
      onError(e);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const pick = !!src?.needsPick;
  const keyed = draftKeyed(d);
  const answer = normalizeNumber(d.answer);
  const tol = d.tolerance.trim() ? normalizeNumber(d.tolerance) : "0";

  return (
    <article className={`fv-card qz-bq${pick ? " attention" : ""}`}>
      <div className="qz-bqhead">
        <span className="lq-qn">Q{n}</span>
        <textarea
          className="fv-ta quiet qz-prompt"
          rows={2}
          value={d.prompt}
          placeholder="Question"
          aria-label={`Question ${n}`}
          onChange={(e) => onChange({ ...d, prompt: e.target.value })}
        />
        <select
          className="fv-in qz-kind"
          value={d.kind}
          disabled={locked}
          aria-label={`Question ${n} type`}
          title={
            locked
              ? "Students have handed this in, so its type is fixed."
              : undefined
          }
          onChange={(e) => onChange(withKind(d, e.target.value as QuizKind))}
        >
          {QUIZ_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </div>

      {src ? (
        <div className="qz-src">
          <span className="fv-sub">From p.{src.page}</span>
          {pick ? (
            <span className="lq-srcstate pick">Check the answer</span>
          ) : null}
        </div>
      ) : null}

      <div className={`lq-bfigure${d.figure_path ? "" : " bare"}`}>
        {d.figure_path ? (
          <Figure path={d.figure_path} alt={`Picture for question ${n}`} />
        ) : null}
        <div className="lq-bfigbtns">
          {d.figure_path ? (
            <>
              <button
                type="button"
                className="lq-linkish"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? "Uploading…" : "Replace image"}
              </button>
              <button
                type="button"
                className="lq-linkish"
                disabled={uploading}
                onClick={() => onChange({ ...d, figure_path: null })}
              >
                Remove
              </button>
            </>
          ) : (
            <button
              type="button"
              className="lq-linkish"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? "Uploading…" : "+ Image"}
            </button>
          )}
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => void pickImage(e.target.files?.[0])}
      />

      {hasOptions(d.kind) ? (
        <div
          className="qz-opts"
          role="group"
          aria-label={`Options for question ${n}`}
        >
          {d.options.map((o, i) => {
            const right = d.correct.includes(i);
            return (
              <div key={i} className={`qz-opt${right ? " right" : ""}`}>
                <button
                  type="button"
                  role={d.kind === "mc" ? "radio" : "checkbox"}
                  aria-checked={right}
                  aria-label={`Option ${optionLetter(i)} is right`}
                  className={`qz-mark ${d.kind === "mc" ? "radio" : "box"}`}
                  title={
                    right
                      ? "Right answer · click to unmark"
                      : "Mark as a right answer"
                  }
                  onClick={() => toggleCorrect(i)}
                >
                  {right ? <Ic name="check" size={12} /> : null}
                </button>
                <input
                  className="fv-in quiet qz-optin"
                  value={o}
                  placeholder={`Option ${i + 1}`}
                  aria-label={`Question ${n}, option ${optionLetter(i)}`}
                  onChange={(e) => setOption(i, e.target.value)}
                />
                {d.options.length > 2 && !locked ? (
                  <button
                    type="button"
                    className="lq-optx"
                    aria-label={`Remove option ${optionLetter(i)}`}
                    onClick={() => removeOption(i)}
                  >
                    <Ic name="close" size={12} />
                  </button>
                ) : null}
              </div>
            );
          })}
          {d.options.length < MAX_OPTIONS && !locked ? (
            <button
              type="button"
              className="lq-linkish qz-addopt"
              onClick={() => onChange({ ...d, options: [...d.options, ""] })}
            >
              + Add option
            </button>
          ) : null}
          <p className="qz-hint">
            {keyed
              ? d.kind === "multi"
                ? "Right only when a student ticks exactly the options marked."
                : "Click the circle beside the right answer."
              : d.kind === "multi"
                ? "Tick every right option to mark it, or leave them all unticked and it isn’t marked."
                : "Click the circle beside the right answer to mark it, or leave it and it isn’t marked."}
          </p>
        </div>
      ) : d.kind === "number" ? (
        <div className="lq-keybox">
          <label className="fv-field">
            <span className="fv-eyebrow">Right answer</span>
            <input
              className="fv-in fv-num"
              inputMode="decimal"
              value={d.answer}
              placeholder="e.g. 9.8"
              aria-label={`Question ${n} answer`}
              onChange={(e) => settle({ answer: e.target.value })}
            />
          </label>
          <label className="fv-field">
            <span className="fv-eyebrow">Unit</span>
            <input
              className="fv-in"
              value={d.unit}
              placeholder="m/s²"
              aria-label={`Question ${n} unit`}
              onChange={(e) => onChange({ ...d, unit: e.target.value })}
            />
          </label>
          <label className="fv-field">
            <span className="fv-eyebrow">Right within ±</span>
            <input
              className="fv-in fv-num"
              inputMode="decimal"
              value={d.tolerance}
              placeholder="0"
              aria-label={`Question ${n} tolerance`}
              onChange={(e) => settle({ tolerance: e.target.value })}
            />
          </label>
          <span className="lq-keyhint">
            {answer !== null && tol !== null && Number(tol) > 0
              ? `Accepts ${tidyNum(Number(answer) - Number(tol))} to ${tidyNum(Number(answer) + Number(tol))}${d.unit.trim() ? ` ${d.unit.trim()}` : ""}`
              : answer === null
                ? "Leave the answer empty and it isn’t marked."
                : null}
          </span>
        </div>
      ) : d.kind === "short" || d.kind === "expression" ? (
        <div className="lq-keybox expr">
          <span className="fv-eyebrow">
            {d.kind === "short"
              ? "Answers that count · capitals and spaces don’t matter"
              : "Answers that count · any equivalent form counts"}
          </span>
          <div className="lq-accept">
            {d.accept.map((a) => (
              <span key={a} className="lq-acceptchip">
                <code>{a}</code>
                <button
                  type="button"
                  aria-label={`Remove ${a}`}
                  onClick={() =>
                    settle({ accept: d.accept.filter((x) => x !== a) })
                  }
                >
                  <Ic name="close" size={11} />
                </button>
              </span>
            ))}
            <input
              className="fv-in lq-acceptin"
              value={adding}
              placeholder={
                d.accept.length
                  ? "Add another"
                  : d.kind === "short"
                    ? "e.g. Newton"
                    : "e.g. F/2"
              }
              aria-label={`Question ${n}, add an answer that counts`}
              onChange={(e) => setAdding(e.target.value)}
              onBlur={addAccepted}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addAccepted();
                }
              }}
            />
          </div>
          {!keyed ? (
            <p className="qz-hint">
              Add none and it isn’t marked: you read the answers.
            </p>
          ) : null}
        </div>
      ) : d.kind === "paragraph" ? (
        <div className="qz-preview">
          <div className="qz-fakelong">Long answer</div>
          <p className="qz-hint">Not marked: you read what they write.</p>
        </div>
      ) : (
        <div className="qz-preview">
          <div className="qz-scaleedit">
            <label className="qz-scaleend">
              <span>1</span>
              <input
                className="fv-in quiet"
                value={d.options[0] ?? ""}
                placeholder="Label (optional)"
                aria-label={`Question ${n}, what 1 means`}
                onChange={(e) =>
                  onChange({
                    ...d,
                    options: [e.target.value, d.options[1] ?? ""],
                  })
                }
              />
            </label>
            <div className="qz-scaledots" aria-hidden="true">
              {SCALE.map((s) => (
                <span key={s}>{s}</span>
              ))}
            </div>
            <label className="qz-scaleend">
              <span>5</span>
              <input
                className="fv-in quiet"
                value={d.options[1] ?? ""}
                placeholder="Label (optional)"
                aria-label={`Question ${n}, what 5 means`}
                onChange={(e) =>
                  onChange({
                    ...d,
                    options: [d.options[0] ?? "", e.target.value],
                  })
                }
              />
            </label>
          </div>
          <p className="qz-hint">Not marked: you see how the class answered.</p>
        </div>
      )}

      {neverMarked(d.kind) ? null : (
        <label className="qz-explain">
          <span className="fv-eyebrow">
            Explanation · shown with the right answer
          </span>
          <textarea
            className="fv-ta quiet"
            rows={2}
            value={d.explanation}
            placeholder="Why the right answer is right (optional)"
            aria-label={`Question ${n} explanation`}
            onChange={(e) => onChange({ ...d, explanation: e.target.value })}
          />
        </label>
      )}

      {pick && src?.note ? (
        <div className="lq-agentnote">
          <p className="warn">{src.note}</p>
        </div>
      ) : null}

      <div className="qz-bqfoot">
        {neverMarked(d.kind) ? (
          <span className="fv-sub">Not marked</span>
        ) : (
          <label className="qz-points">
            <input
              className="fv-in fv-num"
              inputMode="decimal"
              value={d.points}
              aria-label={`Question ${n} points`}
              onChange={(e) => onChange({ ...d, points: e.target.value })}
            />
            <span className="fv-sub">
              {keyed ? "points" : "points once it has an answer"}
            </span>
          </label>
        )}
        <span className="qz-footbtns">
          {locked ? null : (
            <>
              <button
                type="button"
                className="fv-iconbtn"
                aria-label={`Move question ${n} up`}
                title="Move up"
                disabled={first}
                onClick={() => onMove(-1)}
              >
                <span className="qz-up">
                  <Ic name="chevronLeft" size={15} />
                </span>
              </button>
              <button
                type="button"
                className="fv-iconbtn"
                aria-label={`Move question ${n} down`}
                title="Move down"
                disabled={last}
                onClick={() => onMove(1)}
              >
                <span className="qz-down">
                  <Ic name="chevronRight" size={15} />
                </span>
              </button>
              <button
                type="button"
                className="fv-iconbtn"
                aria-label={`Duplicate question ${n}`}
                title="Duplicate"
                onClick={onDuplicate}
              >
                <Ic name="copy" size={15} />
              </button>
              <button
                type="button"
                className="fv-iconbtn"
                aria-label={`Remove question ${n}`}
                title="Remove"
                disabled={onlyOne}
                onClick={onRemove}
              >
                <Ic name="trash" size={15} />
              </button>
            </>
          )}
        </span>
      </div>
    </article>
  );
}
