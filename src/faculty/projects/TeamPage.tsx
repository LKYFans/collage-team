"use client";

// One team on a project: its score, then its graders — a row each with a dot
// for how far they've got. Press a grader to open their sheet, which is where
// their scores and reasons are. A team has as many graders as the project
// asks for: the instructor sets that on the project. A grader is in progress
// only while there's something on their sheet, and then has "Reset" beside
// them, which puts the slot back to not started. A measured category (0062)
// shows its number too: the average under the score, and each done grader's
// on their row.
//
// A panel's rubric (0067): a weighted rubric's score is its percentage, with
// the points under it; each requirement says how the done graders found it
// ("Met by 2 of 3"); and every notes box shows what each grader has written
// in it so far, done or not, under their name — the staff's own page, so
// "Judges only" notes are here too.

import { useState } from "react";
import type { TeamWithMembers } from "@/checkins/types";
import { clearGrading } from "@/projects/data";
import {
  fmt,
  fmtMeasure,
  fmtPercent,
  fmtTally,
  graderLabel,
  gradingOf,
  isCheck,
  isMeasured,
  isNote,
  isScored,
  outOf,
  scoresOf,
  slotsFor,
  stateOf,
  teamResult,
  total,
  weightedPercent,
  weightsOf,
} from "@/projects/model";
import { type ProjectGrading, type ProjectSnapshot } from "@/projects/types";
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
  const measured = categories.filter(isMeasured);
  const scored = categories.filter(isScored);
  const checks = categories.filter(isCheck);
  const notes = categories.filter(isNote);
  const weights = weightsOf(categories);
  /** A done grader's own percentage, on a weighted rubric. */
  const percentOf = (slot: number) => {
    if (!weights) return null;
    const theirs = scoresOf(snap.scores, team.id, slot);
    return weightedPercent(weights, new Map(theirs.map((s) => [s.category_id, s.score])));
  };
  /** How many requirements a grader said aren't met. */
  const notMetBy = (slot: number) =>
    scoresOf(snap.scores, team.id, slot).filter((s) => s.met === false && checks.some((c) => c.id === s.category_id))
      .length;
  /** A done grader's numbers, as they'd say them: "18.4 s". */
  const numbersOf = (slot: number) => {
    const theirs = scoresOf(snap.scores, team.id, slot);
    return measured
      .map((c) => theirs.find((s) => s.category_id === c.id)?.value)
      .map((v, i) => (v == null ? null : fmtMeasure(v, measured[i].unit)))
      .filter((v): v is string => v !== null);
  };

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
            {weights ? (
              <div className="pj-big">{fmtPercent(result.percent)}</div>
            ) : (
              <div className="pj-big">
                {fmt(result.total)}
                <span className="pj-outof"> / {max}</span>
              </div>
            )}
            <div className="fv-sub">
              {result.graders
                ? `Average of ${result.graders} ${result.graders === 1 ? "grader" : "graders"}${
                    weights ? ` · weighted · ${fmt(result.total)} / ${max} points` : ""
                  }`
                : "No grader is done yet"}
            </div>
          </div>
          {result.graders ? (
            <dl className="pj-avgs">
              {scored.map((c) => (
                <div key={c.id}>
                  <dt>{c.name}</dt>
                  <dd>{fmt(result.byCategory.get(c.id) ?? null)}</dd>
                  {isMeasured(c) ? (
                    <dd className="pj-avgmeasure">{fmtMeasure(result.byValue.get(c.id), c.unit)}</dd>
                  ) : null}
                  {weights ? <dd className="pj-avgweight">{fmt(weights.get(c.id) ?? 0)}%</dd> : null}
                </div>
              ))}
            </dl>
          ) : null}
        </div>

        {checks.length && result.graders ? (
          <div className="fv-card pj-checks">
            <span className="fv-eyebrow">Requirements</span>
            <ul aria-label="Requirements">
              {checks.map((c) => {
                const t = result.checks.get(c.id);
                return (
                  <li key={c.id} className={t?.notMet ? "notmet" : t?.met ? "met" : undefined}>
                    <span className="pj-checkname">{c.name}</span>
                    <span className="pj-checktally">{fmtTally(t)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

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
                      ? [
                          scored.length ? `Done · ${total(scoresOf(snap.scores, team.id, slot))} / ${max}` : "Done",
                          ...(weights ? [fmtPercent(percentOf(slot))] : []),
                          ...numbersOf(slot),
                          ...(notMetBy(slot) ? [`${notMetBy(slot)} not met`] : []),
                        ].join(" · ")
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

        {notes.map((c) => {
          const written = slots
            .map((slot) => ({
              slot,
              text: scoresOf(snap.scores, team.id, slot).find((s) => s.category_id === c.id)?.reason.trim() ?? "",
            }))
            .filter((w) => w.text);
          return (
            <section key={c.id} className="fv-card pj-notes" aria-label={c.name}>
              <h3 className="pj-catname">
                {c.name}
                {c.staff_only ? <span className="pj-staffonlytag">Judges only</span> : null}
              </h3>
              {written.length ? (
                <ul>
                  {written.map((w) => (
                    <li key={w.slot}>
                      <span className="pj-noteby">{graderLabel(gradingOf(snap.gradings, team.id, w.slot), w.slot)}</span>
                      <p className="pj-whyread">{w.text}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="fv-sub">Nothing written yet.</p>
              )}
            </section>
          );
        })}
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
