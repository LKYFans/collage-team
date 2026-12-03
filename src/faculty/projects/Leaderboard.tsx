"use client";

// A measured category (0062) as a leaderboard: the Leaderboard tab on a
// project, left up on a TF's laptop that's mirrored to the big screen while
// the fair runs. Every team and its number, highest first.
//
// It borrows from boards people already read from across a room — a timing
// tower's tight stack of place, name and one number, gold, silver and bronze
// for the top three, a new time lit up for a moment as it lands — and has
// nothing else on it. The rows grow to fill the space, so all the teams fit
// without scrolling until there are too many to read. Full screen splits them
// into two columns, so they can be twice the size. The number is the average
// of what the team's graders typed, live (see leaderboard in model.ts), and
// the open project already re-reads as anyone writes, so the board keeps up.

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { TeamWithMembers } from "@/checkins/types";
import { boardPlaces, leaderboard, unitHugs, type BoardRow } from "@/projects/model";
import type { ProjectCategory, ProjectSnapshot } from "@/projects/types";
import { FIcon } from "../icons";

/** How long a time that just came in stays lit. */
export const FRESH_MS = 5000;
/** Past this many teams, full screen puts them in two columns. */
const ONE_COLUMN_MAX = 10;
const MEDALS = ["gold", "silver", "bronze"] as const;

export function Leaderboard({
  snap,
  teams,
  category,
  full,
  boxRef,
  onExit,
}: {
  snap: ProjectSnapshot;
  teams: TeamWithMembers[];
  category: ProjectCategory;
  full: boolean;
  /** The element full screen is asked for on. */
  boxRef: RefObject<HTMLDivElement>;
  onExit: () => void;
}) {
  const teamIds = useMemo(() => teams.map((t) => t.id), [teams]);
  const rows = useMemo(
    () => leaderboard(snap, teamIds, category.id),
    [snap, teamIds, category.id],
  );
  const places = boardPlaces(snap.scores, category.id);
  const names = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);
  const fresh = useFresh(rows, category.id);

  const split = full && rows.length > ONE_COLUMN_MAX;
  const perColumn = split ? Math.ceil(rows.length / 2) : Math.max(rows.length, 1);
  const columns = split ? [rows.slice(0, perColumn), rows.slice(perColumn)] : [rows];
  const unit = category.unit.trim();

  return (
    <div ref={boxRef} className={`pj-lbbox${full ? " full" : ""}`}>
      {full ? (
        <div className="pj-lbhead">
          <h2 className="pj-lbtitle">
            {snap.project.title} · {category.name}
          </h2>
          <button
            type="button"
            className="pj-lbexit"
            aria-label="Leave full screen"
            title="Leave full screen"
            onClick={onExit}
          >
            <FIcon name="close" size={18} />
          </button>
        </div>
      ) : null}
      <div className="pj-lb" style={{ ["--rows" as string]: perColumn }}>
        {columns.map((col, i) => (
          <ol
            key={i}
            className="pj-lbcol"
            aria-label={i === 0 ? `${category.name} leaderboard` : undefined}
          >
            {col.map((r) => (
              <Line
                key={r.teamId}
                row={r}
                name={names.get(r.teamId) ?? ""}
                places={places}
                unit={unit}
                fresh={fresh.has(r.teamId)}
              />
            ))}
          </ol>
        ))}
      </div>
    </div>
  );
}

function Line({
  row,
  name,
  places,
  unit,
  fresh,
}: {
  row: BoardRow;
  name: string;
  places: number;
  unit: string;
  fresh: boolean;
}) {
  const medal = row.rank !== null && row.rank <= 3 ? ` top ${MEDALS[row.rank - 1]}` : "";
  return (
    <li className={`pj-lbrow${medal}${row.state === "ranked" ? "" : " pending"}${fresh ? " fresh" : ""}`}>
      <span className="pj-lbpos">{row.rank ?? ""}</span>
      <span className="pj-lbteam">
        <span className="pj-lbname">{name}</span>
        {fresh ? <span className="pj-lbnew">NEW</span> : null}
      </span>
      {row.state === "ranked" ? (
        <span className="pj-lbtime">
          {(row.value as number).toFixed(places)}
          {unit ? <span className={`pj-lbunit${unitHugs(unit) ? " hug" : ""}`}>{unit}</span> : null}
        </span>
      ) : row.state === "dnf" ? (
        <span className="pj-lbtime" title="Scored, with no number: the run didn't finish">
          DNF
        </span>
      ) : (
        <span className="pj-lbtime" title="Not yet">
          –
        </span>
      )}
    </li>
  );
}

/**
 * The teams whose number just appeared or changed, each for FRESH_MS. Nothing
 * is lit when the board first opens, or when it switches to another category:
 * those numbers aren't news.
 */
function useFresh(rows: BoardRow[], categoryId: string): ReadonlySet<string> {
  const seen = useRef<{ categoryId: string; values: Map<string, number | null> } | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const before = seen.current;
    seen.current = { categoryId, values: new Map(rows.map((r) => [r.teamId, r.value])) };
    if (!before || before.categoryId !== categoryId) {
      for (const t of timers.current.values()) clearTimeout(t);
      timers.current.clear();
      setFresh((f) => (f.size ? new Set() : f));
      return;
    }
    const arrived = rows.filter((r) => r.value !== null && before.values.get(r.teamId) !== r.value);
    if (!arrived.length) return;
    setFresh((f) => new Set([...f, ...arrived.map((r) => r.teamId)]));
    for (const { teamId } of arrived) {
      clearTimeout(timers.current.get(teamId));
      timers.current.set(
        teamId,
        setTimeout(() => {
          timers.current.delete(teamId);
          setFresh((f) => {
            const next = new Set(f);
            next.delete(teamId);
            return next;
          });
        }, FRESH_MS),
      );
    }
  }, [rows, categoryId]);

  useEffect(() => {
    const live = timers.current;
    return () => {
      for (const t of live.values()) clearTimeout(t);
    };
  }, []);

  return fresh;
}
