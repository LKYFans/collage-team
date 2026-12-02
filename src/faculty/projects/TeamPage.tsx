"use client";

// One team on a project: its score, then its graders — a row each with a dot
// for how far they've got. Press a grader to open their sheet, which is where
// their scores and reasons are; or add another grader. A grader who's down as
// in progress has "Reset" beside them: a slot taken by mistake goes back to
// not started from here, without opening the sheet to find out how.

import { useState } from "react";
import type { TeamWithMembers } from "@/checkins/types";
import { clearGrading, releaseGrading } from "@/projects/data";
import { fmt, gradingOf, outOf, scoresOf, slotsFor, stateOf, teamResult, total } from "@/projects/model";
import { MAX_SLOTS, type ProjectGrading, type ProjectSnapshot } from "@/projects/types";
import { ConfirmDialog } from "../ConfirmDialog";
import { FIcon } from "../icons";
import { TopBar } from "./TopBar";

export function TeamPage({
  snap,
  team,
  canGrade,
  onBack,
  onOpen,
  onGrading,
  onError,
}: {
  snap: ProjectSnapshot;
  team: TeamWithMembers;
  canGrade: boolean;
  onBack: () => void;
  onOpen: (slot: number) => void;
  /** A grading thrown away. */
  onGrading: (row: ProjectGrading | null, key?: { team_id: string; slot: number }) => void;
  onError: (e: unknown) => void;
}) {
  const { project, categories } = snap;
  const slots = slotsFor(project, snap.gradings, team.id);
  const result = teamResult(snap, team.id);
  const max = outOf(categories);

  /** The slot being reset, and the one they're being asked about. */
  const [busy, setBusy] = useState<number | null>(null);
  const [asking, setAsking] = useState<number | null>(null);

  /**
   * Put a slot back to not started. A sheet with nothing on it goes without
   * asking, and only if the database agrees it's empty; anything on it —
   * here, or written from another phone meanwhile — is asked about first.
   */
  const reset = async (slot: number, confirmed: boolean) => {
    const k = { projectId: project.id, teamId: team.id, slot };
    const blank = scoresOf(snap.scores, team.id, slot).every((s) => s.score === null && !s.reason.trim());
    if (!confirmed && !blank) {
      setAsking(slot);
      return;
    }
    setBusy(slot);
    try {
      if (confirmed) await clearGrading(k);
      else if (!(await releaseGrading(k))) {
        setAsking(slot);
        return;
      }
      onGrading(null, { team_id: team.id, slot });
      setAsking(null);
    } catch (e) {
      onError(e);
      setAsking(null);
    } finally {
      setBusy(null);
    }
  };
  const askingName = asking === null ? "" : (gradingOf(snap.gradings, team.id, asking)?.grader_name.trim() ?? "");

  return (
    <div className="fv-panel te-fac pj">
      <TopBar
        onBack={onBack}
        label={`Back to ${project.title}`}
        title={team.name}
        sub={team.members.length ? team.members.map((m) => m.name).join(", ") : "No members"}
      />

      <div className="fv-scroll">
        <div className="fv-card pj-teamtotal">
          <div>
            <span className="fv-eyebrow">Team score</span>
            <div className="pj-big">
              {fmt(result.total)}
              <span className="pj-outof"> / {max}</span>
            </div>
            <div className="fv-sub">
              {result.graders
                ? `Average of ${result.graders} ${result.graders === 1 ? "grader" : "graders"}`
                : "No grader is done yet"}
            </div>
          </div>
          {result.graders ? (
            <dl className="pj-avgs">
              {categories.map((c) => (
                <div key={c.id}>
                  <dt>{c.name}</dt>
                  <dd>{fmt(result.byCategory.get(c.id) ?? null)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>

        <ul className="pj-graders" aria-label="Graders">
          {slots.map((slot) => {
            const g = gradingOf(snap.gradings, team.id, slot);
            const state = stateOf(g);
            const name = g?.grader_name.trim();
            return (
              <li key={slot} className="pj-graderrow">
                <button type="button" className={`fv-card pj-grader ${state}`} onClick={() => onOpen(slot)}>
                  <span className={`pj-dot ${state}`} aria-hidden="true" />
                  <span className="pj-gradername">
                    <span className="pj-slot">Grader {slot}</span>
                    {name ? <span> · {name}</span> : null}
                  </span>
                  <span className="pj-graderstate">
                    {state === "done"
                      ? `Done · ${total(scoresOf(snap.scores, team.id, slot))} / ${max}`
                      : state === "started"
                        ? "In progress"
                        : canGrade
                          ? "Grade"
                          : "Not started"}
                  </span>
                  <FIcon name="chevronRight" size={16} />
                </button>
                {canGrade && state === "started" ? (
                  <button
                    type="button"
                    className="fv-btn outline sm pj-reset"
                    disabled={busy !== null}
                    title="Put this slot back to not started"
                    aria-label={`Reset Grader ${slot}`}
                    onClick={() => void reset(slot, false)}
                  >
                    {busy === slot && asking === null ? "Resetting…" : "Reset"}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>

        {canGrade && slots.length < MAX_SLOTS ? (
          <button type="button" className="fv-btn ghost sm pj-addgrader" onClick={() => onOpen(slots.length + 1)}>
            <FIcon name="add" size={15} /> Add a grader
          </button>
        ) : null}
      </div>

      {asking !== null ? (
        <ConfirmDialog
          title={
            askingName
              ? `Reset ${askingName}'s grading of ${team.name}?`
              : `Reset Grader ${asking} for ${team.name}?`
          }
          body="Every score and reason on that sheet goes, and the slot is back to not started. This can't be undone."
          confirmLabel="Reset"
          busy={busy !== null}
          busyLabel="Resetting…"
          onConfirm={() => void reset(asking, true)}
          onCancel={() => setAsking(null)}
        />
      ) : null}
    </div>
  );
}
