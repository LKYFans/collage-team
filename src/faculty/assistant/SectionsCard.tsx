"use client";

// One set_sections draft, drawn against the course as it is right now.
//
// Recomputed from the draft on every render, as SeatingCard is: a section
// renamed in another tab, or a student moved by hand between the answer and
// the press, has to show up here before Apply, not as a surprise after it.

import { useMemo, useState } from "react";
import type { SectionsProposal } from "@/assistant/types";
import type { CourseSection, CourseTF, Student, TeamWithMembers } from "@/checkins/types";
import { AppliedCard } from "./AppliedCard";
import {
  applySections,
  applySectionsUndo,
  planSections,
  planSectionsUndo,
  sectionsOutcomeText,
  type SectionsRecord,
} from "./sectioning";
import type { Refs } from "./snapshot";
import type { DraftStatus } from "./thread";

/** Enough of a long list to see its shape; the rest is one press away. */
const SHOW = 12;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function SectionsCard(props: {
  courseId: string;
  proposal: SectionsProposal;
  refs: Refs;
  roster: Student[];
  /** Null on a database without sections (0069). */
  sections: CourseSection[] | null;
  teams: TeamWithMembers[];
  tfs: CourseTF[];
  status: DraftStatus;
  outcome?: string;
  record?: SectionsRecord;
  onApplied: (outcome: string, record: SectionsRecord) => void;
  onUndone: (outcome: string) => void;
  /** Re-read the class. Asked for after a failed Apply, before any retry. */
  onRefresh: () => void;
  onDismiss: () => void;
}): JSX.Element {
  const { proposal, refs, roster, sections, teams, status, record } = props;
  const plan = useMemo(
    () => planSections(proposal, refs, roster, sections, teams),
    [proposal, refs, roster, sections, teams],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  /** As on SeatingCard: no retry until the class has been re-read. */
  const [failedOn, setFailedOn] = useState<Student[] | null>(null);
  const reloading = failedOn !== null && failedOn === roster;

  const nothing = !plan.changes.length && !plan.renames.length && !plan.create.length;
  const shown = all ? plan.changes : plan.changes.slice(0, SHOW);

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const out = await applySections(props.courseId, plan);
      props.onApplied(sectionsOutcomeText(out), out.record);
    } catch (e) {
      // Writes are one at a time, so some may have landed. The redrawn preview
      // joins a section the first press made rather than making it again.
      setFailedOn(roster);
      props.onRefresh();
      setError(
        `${(e as Error)?.message ?? e} Some of it may have been written — the preview above ` +
          "is redrawn from the class as it is now, so pressing Apply again finishes the rest.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (status === "dismissed") return <div className="fv-as-quiet">Draft discarded — nothing was changed.</div>;
  if (status === "applied" || status === "undone") {
    return (
      <AppliedCard
        status={status}
        outcome={props.outcome}
        undo={record ? () => applySectionsUndo(planSectionsUndo(record, roster, sections ?? [], props.tfs)) : undefined}
        loaded={roster}
        onUndone={props.onUndone}
        onRefresh={props.onRefresh}
      />
    );
  }

  return (
    <div className="fv-as-draft">
      {plan.problems.length ? (
        <>
          <span className="fv-eyebrow">Can't apply this draft</span>
          <ul className="fv-as-warn">
            {plan.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <div className="fv-as-quiet" style={{ marginTop: 4 }}>
            Nothing changed. Ask again with exact names.
          </div>
        </>
      ) : null}

      {nothing && !plan.problems.length ? (
        <div>Nothing to change — everyone is already in the section this draft puts them in.</div>
      ) : null}

      {plan.changes.length ? (
        <>
          <span className="fv-eyebrow">{plural(plan.changes.length, "student changes section", "students change section")}</span>
          <ul>
            {shown.map((c) => (
              <li key={c.student.id}>
                {c.student.name} <span className="fv-as-arrow">— {c.from ?? "no section"} →</span>{" "}
                <strong>{c.to ?? "no section"}</strong>
                {c.toNew ? " (new)" : ""}
              </li>
            ))}
          </ul>
          {plan.changes.length > SHOW ? (
            <button type="button" className="fv-btn ghost sm" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show all ${plan.changes.length}`}
            </button>
          ) : null}
        </>
      ) : null}

      {plan.renames.length ? (
        <>
          <span className="fv-eyebrow">Renamed</span>
          <ul>
            {plan.renames.map((r) => (
              <li key={r.sectionId}>
                {r.from} <span className="fv-as-arrow">→</span> <strong>{r.to}</strong>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {plan.after.length ? (
        <>
          <span className="fv-eyebrow">Afterwards</span>
          <div className="fv-as-after">
            {plan.after.map((a, i) => (
              <span key={`${i}-${a.name}`}>
                <strong>{a.name}</strong>
                {a.isNew ? " (new)" : ""} · {plural(a.count, "student", "students")}
              </span>
            ))}
          </div>
        </>
      ) : null}

      {plan.unresolved.length ? (
        <>
          <span className="fv-eyebrow">Not moved</span>
          <ul className="fv-as-warn">
            {plan.unresolved.map((u, i) => (
              <li key={`${i}-${u.entry}`}>
                <strong>{u.entry}</strong> — {u.reason}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {plan.mixed.length ? (
        <div className="fv-as-warn" style={{ marginTop: 8 }}>
          Afterwards {plan.mixed.join(", ")} {plan.mixed.length === 1 ? "has" : "have"} people from two sections,
          and Roster and teams will mark {plan.mixed.length === 1 ? "it" : "them"} as mixed.
        </div>
      ) : null}

      <div className="fv-as-quiet" style={{ marginTop: 10 }}>
        {plan.emptied.length
          ? `${plan.emptied.join(", ")} ${plan.emptied.length === 1 ? "ends" : "end"} up empty and ` +
            `${plan.emptied.length === 1 ? "stays" : "stay"} in place. `
          : ""}
        Nobody else moves, and no one's team changes. Nothing is deleted.
      </div>
      {error ? <div className="fv-as-msg error" style={{ marginTop: 8 }}>{error}</div> : null}
      <div className="fv-as-btns">
        {!nothing && !plan.problems.length ? (
          <button type="button" className="fv-btn primary sm" disabled={busy || reloading} onClick={() => void apply()}>
            {busy ? "Applying…" : reloading ? "Checking the class…" : "Apply"}
          </button>
        ) : null}
        <button type="button" className="fv-btn outline sm" disabled={busy} onClick={props.onDismiss}>
          {nothing || plan.problems.length ? "Dismiss" : "Discard"}
        </button>
      </div>
    </div>
  );
}
