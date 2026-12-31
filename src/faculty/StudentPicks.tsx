"use client";

// Students choosing their own teams (0075), from the instructor's side: what
// Form teams asks before it opens a set to them, and the line on Roster and
// teams that says how it is going and closes it.

import { useEffect, useState } from "react";
import { closePicks, openPicks, picksOpen, whenPast } from "@/checkins/picks";
import type { TeamSet, TeamWithMembers } from "@/checkins/types";
import { fromLocalInput, toLocalInput } from "./ActivityDetail";

/** "Tue, Jan 5, 5:00 PM", in the reader's own zone. */
export function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** The empty teams students will be shown. */
export function EmptyTeams({ names, size }: { names: string[]; size: number }): JSX.Element {
  return (
    <div className="fv-tcards">
      {names.map((name) => (
        <section key={name} className="fv-tcard empty" aria-label={name}>
          <div className="fv-tcard-head">
            <span className="fv-tcard-name">{name}</span>
            <span className="fv-tcard-count">
              {size} {size === 1 ? "seat" : "seats"}
            </span>
          </div>
        </section>
      ))}
    </div>
  );
}

/**
 * One set students choose on, or chose on: whether they still can, how many
 * have, and the way to close it, change when it closes, or open it again.
 */
export function PicksLine({
  set,
  name,
  teams,
  students,
  canEdit,
  onChanged,
  onError,
}: {
  set: TeamSet;
  /** What the teams are for, when it is not the class. */
  name?: string;
  teams: TeamWithMembers[];
  /** How many students could be on one. */
  students: number;
  canEdit: boolean;
  onChanged: () => void;
  onError: (e: unknown) => void;
}): JSX.Element {
  const [busy, setBusy] = useState(false);
  // The closing time passes while the page is open.
  const [, tick] = useState(0);
  useEffect(() => whenPast(set.picks_close_at, () => tick((n) => n + 1)), [set.picks_close_at]);

  const open = picksOpen(set);
  const seated = new Set(teams.flatMap((t) => t.members.map((m) => m.id))).size;
  const inputId = `fv-picks-${set.id}`;

  async function run(write: () => Promise<void>) {
    setBusy(true);
    try {
      await write();
      onChanged();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fv-picks" role="group" aria-label={`Students choose ${name ?? "class teams"}`}>
      <span className={`fv-picks-state${open ? " open" : ""}`}>
        {open ? "Students are choosing" : "Choosing is closed"}
      </span>
      {name ? <b>{name}</b> : null}
      <span className="fv-num" data-seated={seated}>
        {seated} of {students} on a team
      </span>
      <span className="fv-picks-gap" />
      {canEdit && open ? (
        <label className="fv-picks-when" htmlFor={inputId}>
          Closes
          <input
            id={inputId}
            // Uncontrolled: it is written when she leaves it, and the saved time is what it opens with.
            key={set.picks_close_at ?? ""}
            type="datetime-local"
            className="fv-in"
            defaultValue={toLocalInput(set.picks_close_at ?? null)}
            disabled={busy}
            onBlur={(e) => {
              const at = fromLocalInput(e.target.value);
              if (toLocalInput(at) !== toLocalInput(set.picks_close_at ?? null)) void run(() => openPicks(set.id, at));
            }}
          />
        </label>
      ) : open && set.picks_close_at ? (
        <span>Closes {fmtWhen(set.picks_close_at)}</span>
      ) : null}
      {canEdit ? (
        <button
          type="button"
          className="fv-btn outline sm"
          disabled={busy}
          onClick={() => void run(() => (open ? closePicks(set.id) : openPicks(set.id, null)))}
        >
          {open ? "Close now" : "Open again"}
        </button>
      ) : null}
    </div>
  );
}
