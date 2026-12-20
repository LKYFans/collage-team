"use client";

// Form teams, on Roster and teams: a draft drawn in the browser, written only
// when Apply is pressed.
//
// The builder this sits beside forms teams by WRITING them — Auto-form drops
// the set's teams and makes new ones on the spot — so trying a different size
// cost the last try, and with it any photo or score filed on it. A draft costs
// nothing to redraw, so this one redraws on every change: the size, the
// repeat rule, "Draw teams again". Moving a student is a drag, or a press on
// their name and then on the team, and it is still only the draft.
//
// Apply makes the draft a NEW team set and moves the class onto it — the same
// write the assistant's "make new teams" does (seating.ts), for the same
// reason: the teams in use keep their rows and every check-in, hand-in and
// file on them. Undo moves the class back, and takes the new set away while
// nothing has been recorded on it.
//
// AVOID REPEAT TEAMMATES reads every set the course has had, not just the one
// in use: "new teammates each time" means anyone you have ever been teamed
// with. Each earlier set is handed to the team-former as one column of team
// ids, which is exactly its "keep apart anyone sharing a value" rule.

import { useEffect, useMemo, useState, type DragEvent } from "react";
import { listTeamSets, listTeams } from "@/checkins/data";
import type { Activity, Course, CourseTF, Student, TeamWithMembers } from "@/checkins/types";
import { formTeams, type Person } from "./assistant/formTeams";
import { applyNewSet, type SeatRecord } from "./assistant/seating";

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "4 teams of 3, 1 team of 2" — the bigger teams first. */
export function layoutText(sizes: number[]): string {
  const counts = new Map<number, number>();
  for (const s of sizes) counts.set(s, (counts.get(s) ?? 0) + 1);
  const parts = [...counts]
    .sort((a, b) => b[0] - a[0])
    .map(([size, n]) => `${plural(n, "team", "teams")} of ${size}`);
  return parts.length ? parts.join(", ") : "No teams";
}

/** The sizes on offer. The one in use joins them when it is not among them. */
const SIZES = [2, 3, 4, 5];
const DEFAULT_SIZE = 4;

/** What each earlier set says about who was with whom. */
interface History {
  /** Sets that ever had anyone on a team — "formed N times". */
  formed: number;
  /** Set id → student id → the team they were on in it. */
  teamOf: Map<string, Map<string, string>>;
  /** The size the set in use was made at, when it says. */
  inUseSize: number | null;
}

/** Pairs on one team who have been on one before, by name. */
function repeatsIn(draft: string[][], history: History | null): [string, string][] {
  if (!history) return [];
  const out: [string, string][] = [];
  for (const team of draft) {
    for (let i = 0; i < team.length; i++) {
      for (let j = i + 1; j < team.length; j++) {
        for (const of of history.teamOf.values()) {
          const a = of.get(team[i]);
          if (a && a === of.get(team[j])) {
            out.push([team[i], team[j]]);
            break;
          }
        }
      }
    }
  }
  return out;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * One team, as a card. The same card for the teams in use and for a draft;
 * only a draft's names can be picked up and moved.
 */
export function TeamCard(props: {
  name: string;
  members: Student[];
  /** Under the names, quietly: "Left out on Apply" for an emptied draft team. */
  note?: string;
  /** Present on a draft: the name picked up, and where it can be put down. */
  move?: {
    picked: string | null;
    /** The picked student is on this team. */
    holdsPicked: boolean;
    onPick: (studentId: string | null) => void;
    onDrop: (studentId: string) => void;
    disabled?: boolean;
  };
}): JSX.Element {
  const { name, members, move } = props;
  const [over, setOver] = useState(false);
  const pickedName = move?.picked ? members.find((m) => m.id === move.picked)?.name : undefined;

  const dropProps = move
    ? {
        onDragOver: (e: DragEvent) => {
          if (move.disabled) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          const id = e.dataTransfer.getData("text/x-student") || e.dataTransfer.getData("text/plain");
          if (id) move.onDrop(id);
        },
      }
    : {};

  return (
    <section
      className={`fv-tcard${over ? " over" : ""}${move?.picked && !move.holdsPicked ? " target" : ""}`}
      aria-label={name}
      {...dropProps}
    >
      <div className="fv-tcard-head">
        <span className="fv-tcard-name">{name}</span>
        {move?.picked && !move.holdsPicked ? (
          <button
            type="button"
            className="fv-tcard-here"
            disabled={move.disabled}
            onClick={() => move.picked && move.onDrop(move.picked)}
          >
            Move here
          </button>
        ) : (
          <span className="fv-tcard-count">{plural(members.length, "person", "people")}</span>
        )}
      </div>
      {members.length ? (
        <ul className="fv-tcard-list">
          {members.map((m) => (
            <li key={m.id}>
              {move ? (
                <button
                  type="button"
                  className={`fv-tcard-member${move.picked === m.id ? " picked" : ""}`}
                  draggable={!move.disabled}
                  aria-pressed={move.picked === m.id}
                  title={`Drag ${firstName(m.name)} to another team, or press to pick them up`}
                  disabled={move.disabled}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/x-student", m.id);
                    e.dataTransfer.setData("text/plain", m.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onClick={() => move.onPick(move.picked === m.id ? null : m.id)}
                >
                  {m.name}
                </button>
              ) : (
                m.name
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {props.note ? <div className="fv-tcard-note">{props.note}</div> : null}
      {pickedName ? (
        <div className="fv-tcard-note" role="status">
          {firstName(pickedName)} is picked up — press Move here on another team.
        </div>
      ) : null}
    </section>
  );
}

export interface FormTeamsProps {
  course: Course;
  roster: Student[];
  activities: Activity[];
  tfs: CourseTF[];
  /** The set in use now — what Undo goes back to. */
  currentSetId: string | null;
  /** Every section this account can switch between, for the Section field. */
  sections: Course[];
  onSection?: (courseId: string) => void;
  onApplied: (text: string, record: SeatRecord) => void;
  onDiscard: () => void;
  onError: (e: unknown) => void;
}

export function FormTeams(props: FormTeamsProps): JSX.Element {
  const { course, roster, activities, tfs, sections } = props;

  const [forId, setForId] = useState("");
  const [size, setSize] = useState<number | null>(null);
  const [avoid, setAvoid] = useState(true);
  const [seed, setSeed] = useState(1);
  const [history, setHistory] = useState<History | null>(null);
  /** The earlier teams could not be read: the draft is drawn without them. */
  const [historyFailed, setHistoryFailed] = useState(false);
  const [draft, setDraft] = useState<string[][]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Every set the course has had, with who was on which team in each.
  useEffect(() => {
    let alive = true;
    setHistory(null);
    setHistoryFailed(false);
    (async () => {
      const sets = await listTeamSets(course.id);
      const lists = await Promise.all(sets.map((s) => listTeams(s.id, roster)));
      const teamOf = new Map<string, Map<string, string>>();
      let formed = 0;
      sets.forEach((s, i) => {
        const of = new Map<string, string>();
        for (const t of lists[i] as TeamWithMembers[]) for (const m of t.members) of.set(m.id, t.id);
        if (of.size) {
          formed++;
          teamOf.set(s.id, of);
        }
      });
      const inUse = sets.find((s) => s.id === props.currentSetId);
      return { formed, teamOf, inUseSize: inUse?.team_size ?? null };
    })()
      .then((h) => {
        if (alive) setHistory(h);
      })
      .catch(() => {
        if (alive) setHistoryFailed(true);
      });
    return () => {
      alive = false;
    };
    // The set in use is read once with the rest; a change of it re-reads.
  }, [course.id, roster, props.currentSetId]);

  const ready = history !== null || historyFailed;
  const teamSize = size ?? history?.inUseSize ?? DEFAULT_SIZE;
  const sizes = SIZES.includes(teamSize) ? SIZES : [...SIZES, teamSize].sort((a, b) => a - b);

  // The draft, drawn again whenever what it is drawn from changes. Seeded, so
  // the same settings give the same teams and "Draw teams again" is a new seed.
  const drawn = useMemo(() => {
    if (!ready || !roster.length) return null;
    const cols = history && avoid ? [...history.teamOf.keys()] : [];
    const people: Person[] = roster.map((s) => ({
      id: s.id,
      values: Object.fromEntries(
        cols.flatMap((c) => {
          const t = history?.teamOf.get(c)?.get(s.id);
          return t ? [[c, t]] : [];
        }),
      ),
    }));
    return formTeams({
      people,
      currentTeam: new Map(),
      spec: { teamSize, avoidCurrent: false, avoidColumns: cols, balance: [] },
      seed,
    }).teams.map((t) => t.members);
  }, [ready, roster, history, avoid, teamSize, seed]);

  useEffect(() => {
    setDraft(drawn ?? []);
    setPicked(null);
  }, [drawn]);

  const byId = useMemo(() => new Map(roster.map((s) => [s.id, s])), [roster]);
  const repeats = useMemo(() => repeatsIn(draft, history), [draft, history]);
  const filled = draft.filter((t) => t.length);
  const edited = drawn !== null && draft !== drawn;

  const moveTo = (studentId: string, teamIndex: number) => {
    setDraft((prev) =>
      prev.map((t, i) => {
        const without = t.filter((id) => id !== studentId);
        return i === teamIndex && !t.includes(studentId) ? [...without, studentId] : without;
      }),
    );
    setPicked(null);
  };

  const forActivity = activities.find((a) => a.id === forId) ?? null;
  const sortedActivities = useMemo(
    () =>
      [...activities].sort(
        (a, b) => (a.week ?? Infinity) - (b.week ?? Infinity) || a.title.localeCompare(b.title),
      ),
    [activities],
  );
  const sectionName = course.code ?? course.name;

  async function apply() {
    if (!filled.length) return;
    setBusy(true);
    setError(null);
    try {
      const out = await applyNewSet(course.id, {
        size: teamSize,
        previousSetId: props.currentSetId,
        // Numbered in the order they are on screen, emptied ones left out: a
        // team nobody is on is not a team anyone can be called to.
        groups: filled.map((ids, i) => ({ name: `Team ${i + 1}`, studentIds: ids })),
        activityId: forActivity?.id ?? null,
        baseName: forActivity ? `${forActivity.title} teams` : `Whole session · teams of ${teamSize}`,
      });
      props.onApplied(
        `Made ${plural(out.created, "team", "teams")} in "${out.setName}" and moved the class onto ` +
          "them. The teams you had are kept exactly as they were, with every check-in and hand-in on them.",
        out.record,
      );
    } catch (e) {
      setError(`${(e as Error)?.message ?? e} Some of it may have been written — check the teams below before trying again.`);
      props.onError(e);
    } finally {
      setBusy(false);
    }
  }

  const formedLine = historyFailed
    ? "Earlier teams could not be read just now, so this draft does not know who has worked together."
    : !history
      ? "Reading earlier teams…"
      : history.formed === 0
        ? "No teams have been formed yet, so nobody has been teammates."
        : `Teams have been formed ${plural(history.formed, "time", "times")}. New teammates each time where possible.`;

  return (
    <div className="fv-tm-grid">
      <div className="fv-card fv-cardpad">
        <h2 className="fv-h2">Form teams</h2>

        <label className="fv-flabel" htmlFor="fv-ft-for">
          Teams for
        </label>
        <select
          id="fv-ft-for"
          className="fv-select"
          value={forId}
          disabled={busy}
          onChange={(e) => setForId(e.target.value)}
        >
          <option value="">From now on — not tied to one activity</option>
          {sortedActivities.map((a) => (
            <option key={a.id} value={a.id}>
              {a.week != null ? `Week ${a.week} · ${a.title}` : a.title}
            </option>
          ))}
        </select>

        <label className="fv-flabel" htmlFor="fv-ft-section">
          Section
        </label>
        {/* A section is its own class here, so choosing another one moves the
            whole page — the sidebar switcher, from where the teams are made. */}
        <select
          id="fv-ft-section"
          className="fv-select"
          value={course.id}
          disabled={busy || sections.length < 2 || !props.onSection}
          onChange={(e) => props.onSection?.(e.target.value)}
        >
          {(sections.length ? sections : [course]).map((c) =>
            c.id === course.id ? (
              <option key={c.id} value={c.id}>
                {[sectionName, tfs.length ? tfs.map((t) => t.name).join(", ") : "", plural(roster.length, "student", "students")]
                  .filter(Boolean)
                  .join(" · ")}
              </option>
            ) : (
              <option key={c.id} value={c.id}>
                {c.code ?? c.name}
              </option>
            ),
          )}
        </select>

        <div className="fv-flabel" id="fv-ft-size">
          Team size
        </div>
        <div className="fv-chips" role="radiogroup" aria-labelledby="fv-ft-size">
          {sizes.map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={teamSize === n}
              className={`fv-chip${teamSize === n ? " on" : ""}`}
              disabled={busy}
              onClick={() => setSize(n)}
            >
              {n}
            </button>
          ))}
        </div>

        <div className="fv-optrow">
          <span className="fv-opttext">
            <span className="fv-opttitle" id="fv-ft-avoid">
              Avoid repeat teammates
            </span>
            <span className="fv-optdesc">{formedLine}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={avoid}
            aria-labelledby="fv-ft-avoid"
            className={`fv-switch${avoid ? " on" : ""}`}
            disabled={busy || historyFailed}
            onClick={() => setAvoid(!avoid)}
          />
        </div>

        <button
          type="button"
          className="fv-btn primary full fv-draw"
          disabled={busy || !ready}
          onClick={() => setSeed((s) => s + 1)}
        >
          Draw teams again
        </button>
        <div className="fv-sub fv-drawnote">Nothing changes for students until you press Apply.</div>
      </div>

      <div className="fv-draft">
        <div className="fv-drafthead">
          <div className="fv-drafttitle">
            <h2 className="fv-h2">Draft for {sectionName}</h2>
            {filled.length ? (
              <div className="fv-sub fv-num">{layoutText(filled.map((t) => t.length))}</div>
            ) : null}
          </div>
          <button type="button" className="fv-btn ghost" disabled={busy} onClick={props.onDiscard}>
            Discard
          </button>
          <button
            type="button"
            className="fv-btn primary"
            disabled={busy || !filled.length}
            onClick={() => void apply()}
          >
            {busy ? "Applying…" : "Apply"}
          </button>
        </div>

        {error ? (
          <div className="fv-sub" role="alert" style={{ color: "var(--fv-destructive)", marginBottom: 10 }}>
            {error}
          </div>
        ) : null}

        {!ready ? (
          <div className="fv-sub">Drawing teams…</div>
        ) : (
          <>
            {avoid && history && history.formed > 0 ? (
              <div className="fv-sub fv-draftcheck">
                {repeats.length === 0
                  ? "Everyone has new teammates."
                  : `${plural(repeats.length, "pair has", "pairs have")} been teammates before: ` +
                    repeats
                      .slice(0, 3)
                      .map(([a, b]) => `${byId.get(a)?.name ?? "?"} and ${byId.get(b)?.name ?? "?"}`)
                      .join("; ") +
                    (repeats.length > 3 ? `; and ${repeats.length - 3} more` : "") +
                    (edited ? "." : ". No arrangement at this size avoids them all.")}
              </div>
            ) : null}
            <div className="fv-tcards">
              {draft.map((ids, i) => (
                <TeamCard
                  key={i}
                  name={`Team ${i + 1}`}
                  members={ids.map((id) => byId.get(id)).filter((s): s is Student => Boolean(s))}
                  note={ids.length ? undefined : "Nobody on it — left out on Apply."}
                  move={{
                    picked,
                    holdsPicked: picked !== null && ids.includes(picked),
                    onPick: setPicked,
                    onDrop: (id) => moveTo(id, i),
                    disabled: busy,
                  }}
                />
              ))}
            </div>
            <div className="fv-sub fv-drafthint">
              Drag a student to another team to move them, or press a name and then Move here.
            </div>
          </>
        )}
      </div>
    </div>
  );
}
