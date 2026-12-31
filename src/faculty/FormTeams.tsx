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
// JUST FOR CHOSEN ACTIVITIES AND PROJECTS makes the set theirs instead
// (0068, 0073): any mix of activities and projects is ticked, ONE set is made,
// and every one ticked is pointed at it, so they all run with the same teams
// while the class keeps the ones it has. An activity with something recorded
// on it is locked — it keeps the teams it was recorded with (0045) whatever it
// is pointed at — and so is a project with a grade on it (0059), so neither
// can be ticked. What is on offer, and how each is written, is ownTeams.ts.
//
// AVOID REPEAT TEAMMATES reads the course's team log (0067,
// teammateHistory.ts): everyone a student has worked with this term, on any
// team, including teams since edited or deleted, every team an activity was
// recorded with — one made for chosen activities alone included — and every
// team a project grades in a set of its own, from Apply. The
// team-former keeps those pairs apart, and when it cannot, it keeps the pair
// who worked together least often and longest ago.
//
// SECTION (0069). A team works inside one section, so a draft is drawn section
// by section and never across two; the students in no section are drawn among
// themselves. A name can be moved between teams of its own section only. All
// sections draws every one; picking one draws that section alone, and Apply
// then leaves the other sections on the teams they have: in the set in use
// (applyIntoSet) for the class, carried over as they are for chosen work —
// which they can only be when it all has the same teams now.
//
// STUDENTS CHOOSE (0075) makes the same new set with its teams empty and open:
// students seat themselves until it closes. There is nothing to draw, so it
// asks for seats, or for a number of teams, and shows the teams they will see.
// Always every section: the database keeps a team inside one.

import { useEffect, useMemo, useState, type DragEvent } from "react";
import { pairWeights, teammateHistory, type TeamLog } from "@/checkins/teammateHistory";
import {
  formBySection,
  freeTeamNames,
  groupBySection,
  tfsOf,
  type DraftTeam,
  type SectionFilter,
} from "@/checkins/sections";
import type { Activity, Course, CourseSection, CourseTF, Student, TeamWithMembers } from "@/checkins/types";
import { planSeats } from "@/checkins/picks";
import { applyIntoSet, applyNewSet, type SeatRecord, type TeamsFor } from "./assistant/seating";
import { fromLocalInput } from "./ActivityDetail";
import { FIcon } from "./icons";
import { pickedText, setNameFor, type OwnTeams } from "./ownTeams";
import { EmptyTeams, fmtWhen } from "./StudentPicks";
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

/** The sizes on offer. The one in use joins them when it is not among them. */
const SIZES = [2, 3, 4, 5];
const DEFAULT_SIZE = 4;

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
  /** The team's section, beside its name; `warn` when it mixes two. */
  tag?: { text: string; warn?: boolean };
  /** Student id → the names of the teammates on this card they have worked with before. */
  workedWith?: Map<string, string[]>;
  /** Present on a draft: the name picked up, and where it can be put down. */
  move?: {
    picked: string | null;
    /** The picked student is on this team. */
    holdsPicked: boolean;
    /** False when the name picked up or being dragged is from another section. Default true. */
    takes?: boolean;
    /** A drag has started on this name (null: it ended), so other cards know whose it is. */
    onGrab?: (studentId: string | null) => void;
    onPick: (studentId: string | null) => void;
    onDrop: (studentId: string) => void;
    disabled?: boolean;
  };
}): JSX.Element {
  const { name, members, workedWith, move, tag } = props;
  const [over, setOver] = useState(false);
  const takes = move?.takes !== false;
  const target = Boolean(move?.picked && !move.holdsPicked && takes);
  const repeat = members.some((m) => workedWith?.has(m.id));

  const dropProps = move
    ? {
        onDragOver: (e: DragEvent) => {
          // Not preventing the default is what refuses the drop.
          if (move.disabled || !takes) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          const id = e.dataTransfer.getData("text/x-student") || e.dataTransfer.getData("text/plain");
          if (id && takes) move.onDrop(id);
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
        <span className="fv-tcard-name">
          {name}
          {tag ? <span className={`fv-tcard-tag${tag.warn ? " warn" : ""}`}>{tag.text}</span> : null}
        </span>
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
                      move.onGrab?.(m.id);
                    }}
                    onDragEnd={(e) => {
                      e.currentTarget.classList.remove("dragging");
                      move.onGrab?.(null);
                    }}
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
  /** The course's activities: only to say why none is on offer. */
  activities: Activity[];
  /** What can have teams of its own, in order (ownTeamsChoices). */
  choices: OwnTeams[];
  tfs: CourseTF[];
  /** The set in use now — what Undo goes back to. */
  currentSetId: string | null;
  inUseSize: number | null;
  /** Who has worked with whom; null when it could not be read. */
  log: TeamLog | null;
  /** The course's sections (0069), in order. Empty: it has none, and the class is drawn as one. */
  sections: CourseSection[];
  /** The section the page is showing, which is the one first offered here. */
  initialScope?: SectionFilter;
  /** The class's teams now: what one section's new teams are made beside. */
  teams?: TeamWithMembers[];
  /** Choices to open with ticked, the switch on: a project page's "Form teams". */
  initialPicks?: string[];
  onApplied: (text: string, record: SeatRecord) => void;
  onDiscard: () => void;
  onError: (e: unknown) => void;
}

export function FormTeams(props: FormTeamsProps): JSX.Element {
  const { course, roster, activities, choices, tfs, sections } = props;

  /** Who puts students on the teams: this draft, or the students. */
  const [by, setBy] = useState<"draw" | "students">("draw");
  /** The number of teams typed for students to choose between; null, as many as the size makes. */
  const [teamsAsked, setTeamsAsked] = useState<string | null>(null);
  /** When choosing closes, as the input has it. */
  const [closes, setCloses] = useState("");
  // Who the draft is for: the class, or the activities and projects ticked.
  const [own, setOwn] = useState(Boolean(props.initialPicks?.length));
  const [pickIds, setPickIds] = useState<string[]>(props.initialPicks ?? []);
  const [size, setSize] = useState<number | null>(null);
  const [avoid, setAvoid] = useState(true);
  const [seed, setSeed] = useState(1);
  const [draft, setDraft] = useState<DraftTeam[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  /** The name being dragged, so a team of another section can refuse it. */
  const [grabbed, setGrabbed] = useState<string | null>(null);
  const [scopeAsked, setScope] = useState<SectionFilter>(props.initialScope ?? "all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const log = useMemo(() => {
    if (!props.log) return null;
    const now = new Date();
    const history = teammateHistory(props.log, now);
    return { history, weights: pairWeights(history, now) };
  }, [props.log]);

  // Who the draft draws from. A section nobody is in is not on offer, and a
  // pick that has gone (its last student moved out) falls back to everyone.
  const groups = useMemo(() => groupBySection(roster, sections), [roster, sections]);
  const scope: SectionFilter = by === "draw" && groups.some((g) => g.key === scopeAsked) ? scopeAsked : "all";
  const scoped = useMemo(() => (scope === "all" ? groups : groups.filter((g) => g.key === scope)), [groups, scope]);
  const scopedRoster = useMemo(() => scoped.flatMap((g) => g.students), [scoped]);
  const partial = scope !== "all" && groups.length > 1;

  const sizeAsked = size ?? props.inUseSize ?? DEFAULT_SIZE;
  const teamsTyped = by === "students" && teamsAsked ? Number.parseInt(teamsAsked, 10) : NaN;
  const seats = planSeats(
    groups.map((g) => g.students.length),
    teamsTyped >= 1 ? { by: "teams", teams: teamsTyped } : { by: "size", size: sizeAsked },
  );
  const teamSize = seats.size;
  const sizes = SIZES.includes(teamSize) ? SIZES : [...SIZES, teamSize].sort((a, b) => a - b);
  const closesAt = fromLocalInput(closes);
  const closesPast = closesAt !== null && Date.parse(closesAt) <= Date.now();

  // The draft, drawn again whenever what it is drawn from changes. Seeded, so
  // the same settings give the same teams and "Draw teams again" is a new seed.
  const drawn = useMemo(() => {
    if (!scopedRoster.length) return null;
    return formBySection(
      scoped,
      {
        teamSize,
        avoidCurrent: false,
        avoidColumns: [],
        balance: [],
        pastPairs: avoid && log ? log.weights : undefined,
      },
      seed,
    );
  }, [scoped, scopedRoster, log, avoid, teamSize, seed]);

  useEffect(() => {
    setDraft(drawn ?? []);
    setPicked(null);
  }, [drawn]);

  const byId = useMemo(() => new Map(roster.map((s) => [s.id, s])), [roster]);
  const nameOf = useMemo(() => new Map(roster.map((s) => [s.id, s.name])), [roster]);
  const pastPairs = useMemo(
    () => (log ? pairsSoFar(log.history, scopedRoster.map((s) => s.id)) : 0),
    [log, scopedRoster],
  );
  const repeats = useMemo(
    () => (avoid && log ? repeatsIn(draft.map((t) => t.ids), log.history) : []),
    [avoid, draft, log],
  );
  const workedWith = useMemo(() => {
    const out = new Map<string, string[]>();
    const add = (id: string, mate: string) => out.set(id, [...(out.get(id) ?? []), nameOf.get(mate) ?? "?"]);
    for (const r of repeats) {
      add(r.a, r.b);
      add(r.b, r.a);
    }
    return out;
  }, [repeats, nameOf]);
  const filled = draft.filter((t) => t.ids.length);

  const edited = drawn !== null && draft !== drawn;
  /** The section group a drafted student is in. */
  const keyOf = (studentId: string | null) =>
    studentId ? (draft.find((t) => t.ids.includes(studentId))?.key ?? null) : null;
  const held = picked ?? grabbed;
  const heldKey = keyOf(held);

  const moveTo = (studentId: string, teamIndex: number) => {
    setDraft((prev) => {
      const from = prev.find((t) => t.ids.includes(studentId));
      // A team is in one section: a name goes to a team of its own, or nowhere.
      if (!from || from.key !== prev[teamIndex]?.key) return prev;
      return prev.map((t, i) => {
        const without = t.ids.filter((id) => id !== studentId);
        return { ...t, ids: i === teamIndex && !t.ids.includes(studentId) ? [...without, studentId] : without };
      });
    });
    setPicked(null);
    setGrabbed(null);
  };

  const sectionName = course.code ?? course.name;
  const ownOffered = choices.length > 0;
  // In list order, whatever order they were ticked in. A choice locked since
  // it was ticked drops out.
  const chosen = useMemo(
    () => choices.filter((c) => pickIds.includes(c.key) && !c.locked),
    [choices, pickIds],
  );
  const toggle = (key: string) =>
    setPickIds((ids) => (ids.includes(key) ? ids.filter((k) => k !== key) : [...ids, key]));
  const scopeName = partial ? (scoped[0]?.name ?? null) : null;
  const chosenText = chosen.length ? pickedText(chosen) : "chosen activities and projects";
  const targetName = (!own ? (scopeName ?? sectionName) : chosenText) + (own && scopeName ? ` · ${scopeName}` : "");

  // Where one section's draft lands. `others` is everyone it does not draw,
  // on the teams they have now: the other sections.
  const { teams: classTeams, currentSetId } = props;
  const landing = useMemo(() => {
    const drawnIds = new Set(scopedRoster.map((s) => s.id));
    // Chosen work keeps its other sections' teams, which is only one thing
    // to keep when it all runs with the same teams now: the class's, or one
    // set of its own.
    const mixed = own && partial && new Set(chosen.map((c) => c.ownSetId)).size > 1;
    const now = !partial || mixed ? [] : !own ? (classTeams ?? []) : (chosen[0]?.teams ?? []);
    const others = now
      .map((t) => ({ name: t.name, studentIds: t.members.filter((m) => !drawnIds.has(m.id)).map((m) => m.id) }))
      .filter((t) => t.studentIds.length);
    // The class's other sections stay on their rows, so the new teams are made
    // beside them in the set in use. Nobody else seated: a new set, as ever.
    const inSetId = !own && others.length ? currentSetId : null;
    // For chosen work the other sections' teams come along as they are: the
    // work is the whole course's, and its set has to seat them too.
    const carried = own ? others : [];
    // Every name the new teams must not take: each row of the set they join.
    const taken = inSetId ? now.map((t) => t.name) : carried.map((t) => t.name);
    return { now, inSetId, carried, taken, mixed };
  }, [partial, own, chosen, currentSetId, scopedRoster, classTeams]);
  const target: TeamsFor | null = !own
    ? { kind: "class", currentSetId }
    : chosen.length && !landing.mixed
      ? { kind: "own", work: chosen.map((c) => c.target) }
      : null;
  const draftNames = freeTeamNames(draft.length, landing.taken);
  const emptyNames = freeTeamNames(seats.teams, []);

  /** Make the set with its teams empty, open to students. */
  async function openToStudents() {
    if (!target || closesPast) return;
    setBusy(true);
    setError(null);
    try {
      const out = await applyNewSet(course.id, {
        size: teamSize,
        target,
        groups: emptyNames.map((name) => ({ name, studentIds: [] })),
        baseName: target.kind === "own" ? setNameFor(chosen) : `Chosen by students · teams of ${teamSize}`,
        picks: { closesAt },
      });
      props.onApplied(
        `Students can now choose from ${plural(out.created, "team", "teams")} of ${teamSize}` +
          `${target.kind === "own" ? ` for ${targetName}` : ""}${closesAt ? `, until ${fmtWhen(closesAt)}` : ""}.`,
        out.record,
      );
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      props.onError(e);
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!filled.length || !target) return;
    setBusy(true);
    setError(null);
    try {
      const { now, inSetId, carried } = landing;
      // Numbered in the order they are on screen, emptied ones left out: a
      // team nobody is on is not a team anyone can be called to.
      const names = freeTeamNames(filled.length, landing.taken);
      if (inSetId) {
        const out = await applyIntoSet(
          inSetId,
          now,
          filled.map((t, i) => ({ name: names[i], studentIds: t.ids })),
        );
        props.onApplied(
          `Made ${plural(out.created, "team", "teams")} for ${scopeName}. Everyone in the other sections is on ` +
            "the team they were on, and nothing recorded on any team was touched.",
          out.record,
        );
        return;
      }

      const out = await applyNewSet(course.id, {
        size: teamSize,
        target,
        groups: [...filled.map((t, i) => ({ name: names[i], studentIds: t.ids })), ...carried],
        baseName: target.kind === "own" ? setNameFor(chosen) : `Whole session · teams of ${teamSize}`,
      });
      props.onApplied(
        target.kind === "own"
          ? `Made ${plural(filled.length, "team", "teams")} for ${targetName}, in "${out.setName}".`
          : `Made ${plural(out.created, "team", "teams")} in "${out.setName}" and moved the class onto them.`,
        out.record,
      );
    } catch (e) {
      setError(`${(e as Error)?.message ?? e} Check the teams below before trying again.`);
      props.onError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fv-tm-grid">
      <div className="fv-card fv-cardpad">
        <h2 className="fv-h2">Form teams</h2>

        <div className="fv-seg fv-ft-by" role="radiogroup" aria-label="Who forms the teams">
          {(
            [
              ["draw", "Draw teams"],
              ["students", "Students choose"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={by === key}
              className={by === key ? "on" : ""}
              disabled={busy}
              onClick={() => setBy(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {by === "draw" ? (
          <>
            <label className="fv-flabel" htmlFor="fv-ft-section">
              Section
            </label>
            {/* A team works inside one section, so this picks whose teams are
                drawn: every section, each on its own, or one alone. */}
            <select
              id="fv-ft-section"
              className="fv-select"
              value={scope}
              disabled={busy || groups.length < 2}
              title={
                sections.length
                  ? undefined
                  : "This course has no sections. Add them under Sections, on the roster below, to form teams section by section."
              }
              onChange={(e) => setScope(e.target.value)}
            >
              {groups.length > 1 ? (
                <option value="all">
                  All sections · {plural(roster.length, "student", "students")}, each section drawn on its own
                </option>
              ) : null}
              {groups.map((g) => (
                <option key={g.key} value={groups.length > 1 ? g.key : "all"}>
                  {[
                    sections.length ? g.name : sectionName,
                    g.section ? tfsOf(g.section.id, tfs).join(", ") : sections.length ? "" : tfs.map((t) => t.name).join(", "),
                    plural(g.students.length, "student", "students"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </option>
              ))}
            </select>
          </>
        ) : null}

        <div className="fv-optrow">
          <span className="fv-opttitle" id="fv-ft-own">
            Just for chosen activities and projects
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={own}
            aria-labelledby="fv-ft-own"
            title={
              !ownOffered
                ? activities.length
                  ? "Needs supabase/migrations/0068_activity_teams.sql on the database."
                  : "No activities or projects yet."
                : undefined
            }
            className={`fv-switch${own ? " on" : ""}`}
            disabled={busy || !ownOffered}
            onClick={() => setOwn(!own)}
          />
        </div>
        {own ? (
          <div className="fv-actpick" role="group" aria-labelledby="fv-ft-own">
            {choices.map((c) => {
              const on = !c.locked && pickIds.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  className={`fv-actopt${on ? " on" : ""}`}
                  disabled={busy || Boolean(c.locked)}
                  title={c.locked ?? undefined}
                  onClick={() => toggle(c.key)}
                >
                  <span className="fv-actopt-box" aria-hidden="true">
                    {on ? <FIcon name="check" size={12} /> : null}
                  </span>
                  <span className="fv-actopt-name">{c.label}</span>
                  {c.ownSetId ? (
                    <span className="fv-badge secondary" title={`Runs with "${c.ownSetName}" now. Apply replaces them.`}>
                      Own teams
                    </span>
                  ) : null}
                  {c.locked ? (
                    <span className="fv-actopt-lock" role="img" aria-label="Locked">
                      <FIcon name="lock" size={14} />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}
        {landing.mixed ? (
          <div className="fv-galert" role="alert" style={{ marginTop: 10 }}>
            These have different teams now, so their other sections have no one set of teams to keep. Draw all
            sections, or choose ones that have the same teams.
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
              onClick={() => {
                setSize(n);
                setTeamsAsked(null);
              }}
            >
              {n}
            </button>
          ))}
        </div>

        {by === "students" ? (
          <>
            <label className="fv-flabel" htmlFor="fv-ft-count">
              Number of teams
            </label>
            <input
              id="fv-ft-count"
              className="fv-in fv-ft-in fv-num"
              type="number"
              min={groups.length}
              value={teamsAsked ?? String(seats.teams)}
              disabled={busy}
              onChange={(e) => setTeamsAsked(e.target.value)}
              onBlur={() => setTeamsAsked(teamsTyped >= 1 ? String(seats.teams) : null)}
            />
            <label className="fv-flabel" htmlFor="fv-ft-closes">
              Closes (optional)
            </label>
            <input
              id="fv-ft-closes"
              className="fv-in fv-ft-in"
              type="datetime-local"
              value={closes}
              disabled={busy}
              aria-invalid={closesPast}
              onChange={(e) => setCloses(e.target.value)}
            />
            {closesPast ? (
              <div className="fv-galert" role="alert" style={{ marginTop: 10 }}>
                That time has already passed.
              </div>
            ) : null}
          </>
        ) : (
          <>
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
          </>
        )}
      </div>

      <div className="fv-draft">
        <div className="fv-drafthead">
          <h2 className="fv-h2 fv-drafttitle">
            {by === "students" ? "Teams" : "Draft"} for {targetName}
          </h2>
          {by === "draw" && repeats.length ? (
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
            disabled={busy || !target || (by === "students" ? closesPast : !filled.length)}
            title={target || landing.mixed ? undefined : "Choose at least one first."}
            onClick={() => void (by === "students" ? openToStudents() : apply())}
          >
            {by === "students" ? (busy ? "Opening…" : "Open to students") : busy ? "Applying…" : "Apply"}
          </button>
        </div>

        {error ? (
          <div role="alert" style={{ color: "var(--fv-destructive)", marginBottom: 10 }}>
            {error}
          </div>
        ) : null}

        {by === "students" ? <EmptyTeams names={emptyNames} size={teamSize} /> : null}
        {(by === "draw" ? scoped : []).map((g) => (
          <div key={g.key} className="fv-draftgroup">
            {scoped.length > 1 ? (
              <div className="fv-label fv-draftgroup-h">
                {g.name} · {plural(g.students.length, "student", "students")}
              </div>
            ) : null}
            <div className="fv-tcards">
              {draft.map((t, i) =>
                t.key !== g.key ? null : (
                  <TeamCard
                    key={i}
                    name={draftNames[i]}
                    members={t.ids.map((id) => byId.get(id)).filter((s): s is Student => Boolean(s))}
                    workedWith={workedWith}
                    move={{
                      picked,
                      holdsPicked: picked !== null && t.ids.includes(picked),
                      takes: heldKey === null || heldKey === t.key,
                      onGrab: setGrabbed,
                      onPick: setPicked,
                      onDrop: (id) => moveTo(id, i),
                      disabled: busy,
                    }}
                  />
                ),
              )}
            </div>
          </div>
        ))}
        <div className="fv-vh" role="status">
          {picked ? `${nameOf.get(picked) ?? ""} picked up. Press Move here on another team.` : ""}
        </div>
      </div>
    </div>
  );
}
