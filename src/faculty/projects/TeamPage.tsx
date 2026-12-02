"use client";

// One team on a project: its score, then its graders — a row each with a dot
// for how far they've got. Press a grader to open their sheet, which is where
// their scores and reasons are; or add another grader. A grader is in progress
// only while there's something on their sheet, and then has "Reset" beside
// them, which puts the slot back to not started.

import { useState } from "react";
import type { TeamWithMembers } from "@/checkins/types";
import { clearGrading } from "@/projects/data";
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

  /** The slot they're being asked about, and whether it's going. */
  const [asking, setAsking] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  /** Put a slot back to not started, scores and all. Always asked about first. */
  const reset = async (slot: number) => {
    setBusy(true);
    try {
      await clearGrading({ projectId: project.id, teamId: team.id, slot });
      onGrading(null, { team_id: team.id, slot });
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
      setAsking(null);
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
            const state = stateOf(g, scoresOf(snap.scores, team.id, slot));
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
                    title="Put this slot back to not started"
                    aria-label={`Reset Grader ${slot}`}
                    onClick={() => setAsking(slot)}
                  >
                    Reset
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
          busy={busy}
          busyLabel="Resetting…"
          onConfirm={() => void reset(asking)}
          onCancel={() => setAsking(null)}
        />
      ) : null}
    </div>
  );
}
