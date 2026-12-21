"use client";

// One edit_criteria draft, drawn against the rubric as it is right now.
//
// Recomputed whenever the rubric screen saves a change, as SectionsCard is on
// every render: a criterion she retyped between the answer and the press has
// to show up here before Apply, not as a surprise after it. While that rubric
// is not open the draft is drawn against the rubric as it was when she asked,
// and waits: Apply writes through the rubric screen's own edits, so it needs
// the screen.

import { useEffect, useMemo, useState } from "react";
import type { CriteriaProposal } from "@/assistant/types";
import { AppliedCard } from "./AppliedCard";
import type { CriteriaHandle } from "./formBridge";
import {
  applyCriteria,
  isEmptyPlan,
  planCriteria,
  recordIsEmpty,
  criteriaOutcomeText,
  undoCriteria,
  type CriteriaRecord,
} from "./criteriaEdit";
import type { DraftStatus, CriteriaAsked } from "./thread";

const quote = (s: string) => `“${s}”`;
const award = (n: number) => (n >= 0 ? `+${n}` : String(n));
const outOf = (n: number | null) => (n === null ? "no points of its own" : `out of ${n}`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function CriteriaCard(props: {
  proposal: CriteriaProposal;
  asked: CriteriaAsked;
  /** The rubric open now, if any. Apply and Undo run only through the one the draft was written against. */
  open: CriteriaHandle | null;
  status: DraftStatus;
  outcome?: string;
  record?: CriteriaRecord;
  onApplied: (outcome: string, record: CriteriaRecord) => void;
  onUndone: (outcome: string) => void;
  /** Re-read the class. Asked for after a failed Undo, before any retry. */
  onRefresh: () => void;
  onDismiss: () => void;
}): JSX.Element {
  const { proposal, asked, status, record } = props;
  const open = props.open?.id === asked.id ? props.open : null;
  const title = asked.state.activity.title;
  // The handle is registered again on every saved change, so this re-plans
  // exactly when the rubric moves.
  const plan = useMemo(
    () =>
      open
        ? planCriteria(proposal, asked.refs, open.read(), open.canAuthor)
        : planCriteria(proposal, asked.refs, asked.state, asked.canAuthor),
    [proposal, asked, open],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // How many submissions each re-scored criterion moves. A courtesy: the
  // preview stands without it, so a failed count says nothing.
  const rescored = plan.itemEdits.filter((e) => e.deduction).map((e) => e.id);
  const key = rescored.join(",");
  const marks = open?.marks;
  const [marked, setMarked] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    if (status !== "open" || !marks || !key) return;
    let live = true;
    Promise.all(key.split(",").map((id) => marks.criterion(id).then((n): [string, number] => [id, n])))
      .then((pairs) => {
        if (live) setMarked(new Map(pairs));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [status, marks, key]);

  async function apply() {
    if (!open) return;
    setBusy(true);
    setError(null);
    try {
      const out = await applyCriteria(plan, open.ops);
      // Refused at the first write: nothing to undo, so the draft stays as it
      // was, redrawn against the rubric the refusal put back.
      if (out.error && recordIsEmpty(out.record)) setError(out.error);
      else props.onApplied(criteriaOutcomeText(out.record, out.error), out.record);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  const toOpen = `Open the rubric for ${quote(title)} to`;

  if (status === "dismissed") return <div className="fv-as-quiet">Draft discarded — nothing was changed.</div>;
  if (status === "applied" || status === "undone") {
    return (
      <AppliedCard
        status={status}
        outcome={props.outcome}
        undo={record && open ? () => undoCriteria(record, open.read(), open.ops, open.marks, open.canAuthor) : undefined}
        blocked={record && !open ? `${toOpen} undo this.` : undefined}
        subject="the rubric"
        loaded={open}
        onUndone={props.onUndone}
        onRefresh={props.onRefresh}
      />
    );
  }

  const nothing = isEmptyPlan(plan);
  const ready = !nothing && !plan.problems.length;

  return (
    <div className="fv-as-draft">
      <span className="fv-eyebrow">Rubric · {title}</span>

      {plan.problems.length ? (
        <>
          <span className="fv-eyebrow">Can't apply this draft</span>
          <ul className="fv-as-warn">
            {plan.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <div className="fv-as-quiet" style={{ marginTop: 4 }}>
            Nothing changed. Ask again, naming the question or criterion as the rubric shows it.
          </div>
        </>
      ) : null}

      {nothing && !plan.problems.length ? <div>Nothing to change — the rubric already says that.</div> : null}

      {plan.newQuestions.length ? (
        <>
          <span className="fv-eyebrow">{plural(plan.newQuestions.length, "new question", "new questions")}</span>
          <ul>
            {plan.newQuestions.map((q) => (
              <li key={q.label}>
                <strong>{q.label}</strong> · {outOf(q.points)}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {plan.questionEdits.length ? (
        <>
          <span className="fv-eyebrow">Questions</span>
          <ul>
            {plan.questionEdits.map((q) => (
              <li key={q.id}>
                {q.label ? (
                  <>
                    {q.label.from} <span className="fv-as-arrow">→</span> <strong>{q.label.to}</strong>
                  </>
                ) : (
                  q.heading
                )}
                {q.points ? (
                  <>
                    {" "}
                    · <span className="fv-as-arrow">{outOf(q.points.from)} →</span> <strong>out of {q.points.to}</strong>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {plan.adds.length ? (
        <>
          <span className="fv-eyebrow">{plural(plan.adds.length, "new criterion", "new criteria")}</span>
          <ul>
            {plan.adds.map((a, i) => (
              <li key={`${i}-${a.description}`}>
                <strong>{award(a.award)}</strong> {quote(a.description)}{" "}
                <span className="fv-as-arrow">· {a.heading}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {plan.itemEdits.length ? (
        <>
          <span className="fv-eyebrow">{plural(plan.itemEdits.length, "criterion changes", "criteria change")}</span>
          <ul>
            {plan.itemEdits.map((e) => {
              const n = marked.get(e.id);
              return (
                <li key={e.id}>
                  {e.description ? (
                    <>
                      {quote(e.description.from)} <span className="fv-as-arrow">→</span>{" "}
                      <strong>{quote(e.description.to)}</strong>
                    </>
                  ) : (
                    quote(e.name)
                  )}{" "}
                  <span className="fv-as-arrow">· {e.heading}</span>
                  {e.award ? (
                    <>
                      {" "}
                      · <span className="fv-as-arrow">{award(e.award.from)} →</span> <strong>{award(e.award.to)}</strong>
                    </>
                  ) : null}
                  {e.deduction && n !== undefined ? (
                    <span className="fv-as-arrow">
                      {" "}
                      · {n ? `${plural(n, "submission is", "submissions are")} marked with it` : "nobody is marked with it yet"}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      {plan.total ? (
        <>
          <span className="fv-eyebrow">Out of</span>
          <div>
            The activity <span className="fv-as-arrow">— {plan.total.from} →</span> <strong>{plan.total.to}</strong> pts
          </div>
        </>
      ) : null}

      {plan.shifts.length ? (
        <ul className="fv-as-warn" style={{ marginTop: 8 }}>
          {plan.shifts.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      ) : null}

      {plan.notApplied.length ? (
        <>
          <span className="fv-eyebrow">Left out</span>
          <ul className="fv-as-warn">
            {plan.notApplied.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </>
      ) : null}

      <div className="fv-as-quiet" style={{ marginTop: 10 }}>
        {rescored.length
          ? "Changing what a criterion awards re-scores every submission marked with it, released grades included. "
          : ""}
        {plan.total ? "A new total re-scores every submission on the activity, released grades included. " : ""}
        Nothing else on the rubric is written, and nothing is deleted.
      </div>
      {!open && ready ? (
        <div className="fv-as-quiet" style={{ marginTop: 6 }}>
          {toOpen} apply this — from Activities, then Rubric.
        </div>
      ) : null}
      {error ? <div className="fv-as-msg error" style={{ marginTop: 8 }}>{error}</div> : null}
      <div className="fv-as-btns">
        {ready ? (
          <button type="button" className="fv-btn primary sm" disabled={busy || !open} onClick={() => void apply()}>
            {busy ? "Applying…" : "Apply"}
          </button>
        ) : null}
        <button type="button" className="fv-btn outline sm" disabled={busy} onClick={props.onDismiss}>
          {ready ? "Discard" : "Dismiss"}
        </button>
      </div>
    </div>
  );
}
