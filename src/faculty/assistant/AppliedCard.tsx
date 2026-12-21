"use client";

// A draft that has been applied: what it did, and the button that puts it back.
//
// Undo is deterministic — it replays Apply's own record backwards, checked
// against the class as it is now (teamUndo.ts for teams, sectioning.ts for
// sections, criteriaEdit.ts for an activity's criteria) — so it needs no
// model and no second preview: what it will do is
// "put back what the line above says was done", and what it could not put
// back is listed once it has run.

import { useState } from "react";
import type { Student, TeamWithMembers } from "@/checkins/types";
import type { SeatRecord } from "./seating";
import { applyTeamUndo, planTeamUndo, teamUndoText, undoNewSet } from "@/checkins/teamUndo";

interface AppliedCardProps {
  status: "applied" | "undone";
  outcome?: string;
  /** Puts back what Apply wrote and says what it did. Absent: there is nothing to undo. */
  undo?: () => Promise<string>;
  /**
   * Why Undo cannot run yet, when it waits on her — a rubric's Undo runs
   * through the rubric's own screen, so it waits for her to open it. The
   * button stays, shut, with this beside it.
   */
  blocked?: string;
  /** What a failed Undo re-reads before a retry. "the class" unless said. */
  subject?: string;
  /**
   * The rows `undo` is planned from, as last read. After a failed Undo the
   * button stays shut until a re-read brings new ones (see SeatingCard).
   */
  loaded: unknown;
  onUndone: (outcome: string) => void;
  /** Re-read the class. Asked for after a failed Undo, before any retry. */
  onRefresh: () => void;
}

/** Undo for a team change: back onto the set it replaced, or each student back where they were. */
export async function undoTeams(record: SeatRecord, roster: Student[], teams: TeamWithMembers[]): Promise<string> {
  if (record.newSet) {
    const out = await undoNewSet(record);
    const head = out.switchedBack
      ? `Undone — the class is back on its previous teams${out.removed ? `, and "${record.newSet.name}" was removed` : ""}.`
      : out.removed
        ? `Undone — "${record.newSet.name}" was removed.`
        : "Nothing was left to undo.";
    return [head, ...out.notes].join("\n");
  }
  const out = await applyTeamUndo(planTeamUndo(record, roster, teams));
  return [teamUndoText(out), ...out.notes].join("\n");
}

export function AppliedCard(props: AppliedCardProps): JSX.Element {
  const { status, outcome, undo, loaded, blocked, subject = "the class" } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** As on Apply: no retry until the class has been re-read. See SeatingCard. */
  const [failedOn, setFailedOn] = useState<unknown>(null);
  const reloading = failedOn !== null && failedOn === loaded;

  async function run() {
    if (!undo) return;
    setBusy(true);
    setError(null);
    try {
      props.onUndone(await undo());
    } catch (e) {
      setFailedOn(loaded);
      props.onRefresh();
      setError(
        `${(e as Error)?.message ?? e} Some of it may already be back. Once ${subject} has been ` +
          "re-read, pressing Undo again finishes the rest.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (status === "undone") {
    return (
      <div className="fv-as-draft">
        <div className="fv-as-msg">{outcome ?? "Undone."}</div>
      </div>
    );
  }

  return (
    <div className="fv-as-draft">
      <div className="fv-as-done">{outcome ?? "Applied."}</div>
      {error ? (
        <div className="fv-as-msg error" style={{ marginTop: 8 }}>
          {error}
        </div>
      ) : null}
      {blocked && !undo ? (
        <div className="fv-as-quiet" style={{ marginTop: 8 }}>
          {blocked}
        </div>
      ) : null}
      {undo || blocked ? (
        <div className="fv-as-btns">
          <button type="button" className="fv-btn outline sm" disabled={!undo || busy || reloading} onClick={() => void run()}>
            {busy ? "Undoing…" : reloading ? `Checking ${subject}…` : "Undo"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
