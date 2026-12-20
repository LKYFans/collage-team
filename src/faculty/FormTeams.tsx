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
// JUST FOR ONE ACTIVITY makes the set that activity's own (0066) instead: it
// runs with these teams and the class keeps the ones it has. An activity with
// something recorded on it is locked — it keeps the teams it was recorded
// with (0045) whatever it is pointed at — so it cannot be picked.
//
// AVOID REPEAT TEAMMATES reads the course's team log (0065,
// teammateHistory.ts): everyone a student has worked with this term, on any
// team, including teams since edited or deleted. The team-former keeps those
// pairs apart, and when it cannot, it keeps the pair who worked together least
// often and longest ago.

import { useEffect, useMemo, useState, type DragEvent } from "react";
import { pairWeights, teammateHistory, type TeamStint } from "@/checkins/teammateHistory";
import type { Activity, Course, CourseTF, Student } from "@/checkins/types";
import { formTeams } from "./assistant/formTeams";
import { applyNewSet, type SeatRecord, type TeamsFor } from "./assistant/seating";
import { FIcon } from "./icons";
import { pairsSoFar, repeatsIn, repeatsText } from "./teammateLog";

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

/** "Week 3 · Lab", or the title alone for an activity in no week. */
export function activityLabel(a: Pick<Activity, "week" | "title">): string {
  return a.week != null ? `Week ${a.week} · ${a.title}` : a.title;
}

/** Week order, then by title; activities in no week last. */
export function byWeek(a: Pick<Activity, "week" | "title">, b: Pick<Activity, "week" | "title">): number {
  return (a.week ?? Infinity) - (b.week ?? Infinity) || a.title.localeCompare(b.title);
}

/** The sizes on offer. The one in use joins them when it is not among them. */
const SIZES = [2, 3, 4, 5];
const DEFAULT_SIZE = 4;
const NONE: ReadonlySet<string> = new Set();

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** "Ada", "Ada and Alan", "Ada, Alan and Grace". */
function andList(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
}

/**
 * One team, as a card. The same card for the teams in use and for a draft;
 * only a draft's names can be picked up and moved.
 */
export function TeamCard(props: {
  name: string;
  members: Student[];
  /** Student id → the names of the teammates on this card they have worked with before. */
  workedWith?: Map<string, string[]>;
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
  const { name, members, workedWith, move } = props;
  const [over, setOver] = useState(false);
  const target = Boolean(move?.picked && !move.holdsPicked);
  const repeat = members.some((m) => workedWith?.has(m.id));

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
      className={`fv-tcard${over ? " over" : ""}${target ? " target" : ""}${members.length ? "" : " empty"}${repeat ? " repeat" : ""}`}
      aria-label={name}
      {...dropProps}
    >
      <div className="fv-tcard-head">
        <span className="fv-tcard-name">{name}</span>
        {move && target ? (
          <button
            type="button"
            className="fv-tcard-here"
            disabled={move.disabled}
            onClick={() => move.picked && move.onDrop(move.picked)}
          >
            Move here
          </button>
        ) : (
          <span className="fv-tcard-count">{members.length ? plural(members.length, "person", "people") : "Empty"}</span>
        )}
      </div>
      {members.length ? (
        <ul className={`fv-tcard-list${move ? " draft" : ""}`}>
          {members.map((m) => {
            const mates = workedWith?.get(m.id);
            const label = mates && `Worked with ${andList(mates)} before`;
            const marker = label ? (
              <>
                {" "}
                <span className="fv-tcard-repeat" role="img" aria-label={label} title={label}>
                  <FIcon name="repeat" size={13} />
                </span>
              </>
            ) : null;
            return (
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
                      // Fade the row only once the browser has taken its drag
                      // image, so the image is the row as it was grabbed. A
                      // class rather than state: dropped on another team, the
                      // row is a new element there and this one is thrown away.
                      const row = e.currentTarget;
                      setTimeout(() => row.classList.add("dragging"));
                    }}
                    onDragEnd={(e) => e.currentTarget.classList.remove("dragging")}
                    onClick={() => move.onPick(move.picked === m.id ? null : m.id)}
                  >
                    <FIcon name="grip" size={14} />
                    <span className="fv-tcard-who">{m.name}</span>
                    {marker}
                  </button>
                ) : (
                  <>
                    {m.name}
                    {marker}
                  </>
                )}
              </li>
            );
          })}
        </ul>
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
  /** Activities with something recorded on them: their teams are fixed (0045). */
  locked?: ReadonlySet<string>;
  inUseSize: number | null;
  stints: TeamStint[] | null;
  /** Every section this account can switch between, for the Section field. */
  sections: Course[];
  onSection?: (courseId: string) => void;
  onApplied: (text: string, record: SeatRecord) => void;
  onDiscard: () => void;
  onError: (e: unknown) => void;
}

export function FormTeams(props: FormTeamsProps): JSX.Element {
  const { course, roster, activities, tfs, sections } = props;

  // Who the draft is for: the class, or one activity once it is picked.
  const [one, setOne] = useState(false);
  const [pickId, setPickId] = useState<string | null>(null);
  const [size, setSize] = useState<number | null>(null);
  const [avoid, setAvoid] = useState(true);
  const [seed, setSeed] = useState(1);
  const [draft, setDraft] = useState<string[][]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const log = useMemo(() => {
    if (!props.stints) return null;
    const now = new Date();
    const history = teammateHistory(props.stints, now);
    return { history, weights: pairWeights(history, now) };
  }, [props.stints]);
  const teamSize = size ?? props.inUseSize ?? DEFAULT_SIZE;
  const sizes = SIZES.includes(teamSize) ? SIZES : [...SIZES, teamSize].sort((a, b) => a - b);

  // The draft, drawn again whenever what it is drawn from changes. Seeded, so
  // the same settings give the same teams and "Draw teams again" is a new seed.
  const drawn = useMemo(() => {
    if (!roster.length) return null;
    return formTeams({
      people: roster.map((s) => ({ id: s.id, values: {} })),
      currentTeam: new Map(),
      spec: {
        teamSize,
        avoidCurrent: false,
        avoidColumns: [],
        balance: [],
        pastPairs: avoid && log ? log.weights : undefined,
      },
      seed,
    }).teams.map((t) => t.members);
  }, [roster, log, avoid, teamSize, seed]);

  useEffect(() => {
    setDraft(drawn ?? []);
    setPicked(null);
  }, [drawn]);

  const byId = useMemo(() => new Map(roster.map((s) => [s.id, s])), [roster]);
  const nameOf = useMemo(() => new Map(roster.map((s) => [s.id, s.name])), [roster]);
  const pastPairs = useMemo(() => (log ? pairsSoFar(log.history, roster.map((s) => s.id)) : 0), [log, roster]);
  const repeats = useMemo(() => (avoid && log ? repeatsIn(draft, log.history) : []), [avoid, draft, log]);
  const workedWith = useMemo(() => {
    const out = new Map<string, string[]>();
    const add = (id: string, mate: string) => out.set(id, [...(out.get(id) ?? []), nameOf.get(mate) ?? "?"]);
    for (const r of repeats) {
      add(r.a, r.b);
      add(r.b, r.a);
    }
    return out;
  }, [repeats, nameOf]);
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

  const sortedActivities = useMemo(() => [...activities].sort(byWeek), [activities]);
  const locked = props.locked ?? NONE;
  const sectionName = course.code ?? course.name;
  // A database without 0066 reads activities with no team_set_id at all.
  const oneOffered = activities.some((a) => a.team_set_id !== undefined);
  const picked1 = activities.find((a) => a.id === pickId && !locked.has(a.id)) ?? null;
  const target: TeamsFor | null = !one
    ? { kind: "class", currentSetId: props.currentSetId }
    : picked1
      ? { kind: "activity", activity: picked1 }
      : null;
  const targetName = !one ? sectionName : picked1 ? activityLabel(picked1) : "one activity";

  async function apply() {
    if (!filled.length || !target) return;
    setBusy(true);
    setError(null);
    try {
      const out = await applyNewSet(course.id, {
        size: teamSize,
        target,
        // Numbered in the order they are on screen, emptied ones left out: a
        // team nobody is on is not a team anyone can be called to.
        groups: filled.map((ids, i) => ({ name: `Team ${i + 1}`, studentIds: ids })),
        baseName: target.kind === "activity" && picked1 ? `${picked1.title} teams` : `Whole session · teams of ${teamSize}`,
      });
      props.onApplied(
        target.kind === "activity"
          ? `Made ${plural(out.created, "team", "teams")} for ${targetName}, in "${out.setName}". ` +
              "The class's teams are as they were."
          : `Made ${plural(out.created, "team", "teams")} in "${out.setName}" and moved the class onto ` +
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

  return (
    <div className="fv-tm-grid">
      <div className="fv-card fv-cardpad">
        <h2 className="fv-h2">Form teams</h2>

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

        <div className="fv-optrow">
          <span className="fv-opttitle" id="fv-ft-one">
            Just for one activity
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={one}
            aria-labelledby="fv-ft-one"
            title={
              !oneOffered
                ? activities.length
                  ? "Needs supabase/migrations/0066_activity_teams.sql on the database."
                  : "No activities yet."
                : undefined
            }
            className={`fv-switch${one ? " on" : ""}`}
            disabled={busy || !oneOffered}
            onClick={() => setOne(!one)}
          />
        </div>
        {one ? (
          <div className="fv-actpick" role="radiogroup" aria-labelledby="fv-ft-one">
            {sortedActivities.map((a) => {
              const isLocked = locked.has(a.id);
              const on = picked1?.id === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={`fv-actopt${on ? " on" : ""}`}
                  disabled={busy || isLocked}
                  title={isLocked ? "Marks are recorded on it, so it keeps the teams they were recorded with." : undefined}
                  onClick={() => setPickId(a.id)}
                >
                  <span className="fv-actopt-name">{activityLabel(a)}</span>
                  {a.team_set_id ? (
                    <span className="fv-badge secondary" title="Has teams of its own now. Apply replaces them.">
                      Own teams
                    </span>
                  ) : null}
                  {isLocked ? (
                    <span className="fv-actopt-lock" role="img" aria-label="Locked">
                      <FIcon name="lock" size={14} />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}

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
          <span className="fv-opttitle" id="fv-ft-avoid">
            Avoid repeat teammates
          </span>
          {pastPairs ? (
            <span className="fv-badge secondary fv-num" id="fv-ft-pairs">
              {plural(pastPairs, "past pair", "past pairs")}
            </span>
          ) : null}
          <button
            type="button"
            role="switch"
            aria-checked={avoid}
            aria-labelledby="fv-ft-avoid"
            aria-describedby={pastPairs ? "fv-ft-pairs" : undefined}
            title={
              log ? undefined : "Earlier teams could not be read just now, so this draft does not know who has worked together."
            }
            className={`fv-switch${avoid ? " on" : ""}`}
            disabled={busy || !log}
            onClick={() => setAvoid(!avoid)}
          />
        </div>

        <button
          type="button"
          className="fv-btn primary full fv-draw"
          disabled={busy}
          onClick={() => setSeed((s) => s + 1)}
        >
          Draw teams again
        </button>
      </div>

      <div className="fv-draft">
        <div className="fv-drafthead">
          <h2 className="fv-h2 fv-drafttitle">
            Draft for {targetName}
          </h2>
          {repeats.length ? (
            <span className="fv-badge fv-repeats fv-num" title={repeatsText(repeats, nameOf, { unavoidable: !edited })}>
              <FIcon name="repeat" size={12} />
              {plural(repeats.length, "repeat", "repeats")}
            </span>
          ) : null}
          <button type="button" className="fv-btn ghost" disabled={busy} onClick={props.onDiscard}>
            Discard
          </button>
          <button
            type="button"
            className="fv-btn primary"
            disabled={busy || !filled.length || !target}
            title={target ? undefined : "Pick the activity first."}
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

        <div className="fv-tcards">
          {draft.map((ids, i) => (
            <TeamCard
              key={i}
              name={`Team ${i + 1}`}
              members={ids.map((id) => byId.get(id)).filter((s): s is Student => Boolean(s))}
              workedWith={workedWith}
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
        <div className="fv-vh" role="status">
          {picked ? `${nameOf.get(picked) ?? ""} picked up. Press Move here on another team.` : ""}
        </div>
      </div>
    </div>
  );
}
