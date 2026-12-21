"use client";

// Roster and teams.
//
// The page is the faculty mockup's: a header with Add students and Form
// teams, the teams students are on as cards, and the roster under them. Form
// teams opens a draft beside its settings (FormTeams.tsx) that writes nothing
// until Apply.
//
// The handoff drew only the roster card. Three things it leaves out are kept
// here because the rest of the app depends on them: the email address (the only
// join key between a roster row and a login), file/paste import (nobody types
// sixteen names twice), and a route to the team builder (team-scope activities,
// the gradebook and the student view all read teams).

import { useEffect, useMemo, useRef, useState } from "react";
import { TeamsPillar } from "@/checkins/TeamsPillar";
import {
  addSection,
  addStudents,
  setActivityTeamSet,
  setStudentEmail,
  setStudentName,
  setStudentsSection,
} from "@/checkins/data";
import { teamsOf } from "@/checkins/rosters";
import { applySectionPlan, planSectionImport, type SectionPlan } from "@/checkins/sectionImport";
import {
  NO_SECTION,
  groupBySection,
  inFilter,
  sectionKey,
  teamSectionKeys,
  teamsIn,
  type SectionFilter,
} from "@/checkins/sections";
import {
  clearRoster,
  previewRosterRemoval,
  removeStudentWithStorage,
  type RosterRemoval,
} from "@/checkins/purge";
import {
  countWorkForStudent,
  courseMemberRoles,
  setMemberRole,
  type AccountRole,
} from "@/faculty/facultyData";
import {
  decodeRosterFile,
  isSupportedRosterFile,
  parseRoster,
  type ParsedStudent,
} from "@/checkins/rosterImport";
import { reconcileRoster } from "@/checkins/rosterReconcile";
import {
  applyTeamPlan,
  hasTeamNumbers,
  missReason,
  planTeamImport,
  KEEPS_THEIR_TEAM,
  NOTHING_IS_DELETED,
  type TeamImportOutcome,
  type TeamPlan,
} from "@/checkins/teamImport";
import { teammateHistory } from "@/checkins/teammateHistory";
import { getTutorialSheet, studentMarks } from "@/checkins/tutorial";
import { applyTeamUndo, planTeamUndo, teamUndoText, undoNewSet } from "@/checkins/teamUndo";
import { TeamHistory } from "./TeamHistory";
import { activityLabel, type Activity, type Student, type TeamWithMembers } from "@/checkins/types";
import type { SeatRecord } from "./assistant/seating";
import { FormTeams, TeamCard, byWeek, layoutText } from "./FormTeams";
import {
  canvasColumns,
  canvasCsv,
  checkInColumns,
  checkInCsv,
  downloadCsv,
  safeFilename,
  type CheckInGradeRow,
} from "./exportTerm";
import { ConfirmDialog } from "./ConfirmDialog";
import { ImportUndoBar } from "./ImportUndoBar";
import { importRecord } from "./importUndo";
import { useLastImport } from "./lastImport";
import { InviteCodeCard } from "./InviteCodeCard";
import { SectionsPanel } from "./SectionsPanel";
import { stintKey, stintText } from "./teammateLog";
import { FAvatar, FIcon } from "./icons";
import { FacultyError, type FacultyData } from "./FacultyApp";
import "@/checkins/checkins.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The most a class list can weigh. A roster of 500 with addresses is about
 * 30 KB, so this is fifty times the biggest real one and still small enough
 * that reading it cannot hurt.
 *
 * The cap exists because the wrong file is the normal accident: a video or a
 * disk image dropped on the same target is read whole into memory, parsed line
 * by line, and reconciled against the roster — which is quadratic in the number
 * of rows — and the first thing the instructor sees is a tab that stops
 * answering, with nothing to say why. Refusing it by name and size takes a
 * sentence, and .csv on the end of a huge file does not make it a roster.
 */
const MAX_ROSTER_BYTES = 2 * 1024 * 1024;

/** What an import would do, shown before anything is written. */
interface Preview {
  /** Named in the summary so the user knows which input this came from. */
  source: string;
  /** Everything the file said, kept so the teams can be re-planned after an add. */
  rows: ParsedStudent[];
  fresh: ParsedStudent[];
  emailFills: { student: Student; email: string }[];
  /** Rows the file spells differently — see rosterReconcile. Applied only with
   *  `fixNames` on, which is a checkbox beside the list of them. */
  nameFixes: { student: Student; from: string; to: string }[];
  unchanged: number;
  /** Null when the file carries no team numbers, which is every roster import. */
  plan: TeamPlan | null;
  /** What the file's Section column changes (0069). Null when it has none, or the course cannot hold sections. */
  sections: SectionPlan | null;
  warnings: string[];
  /**
   * The roster half, when it has already been written and only the teams are
   * left to retry — so Undo still knows who this import added.
   */
  done?: RosterDone;
}

/** What the roster half of an import wrote, for Undo. See importUndo.ts. */
interface RosterDone {
  /** The teams as they were before the press. */
  before: TeamWithMembers[];
  added: Student[];
  emails: { student: Student; email: string }[];
  names: { student: Student; to: string }[];
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Enough of a miss list to see the shape of the problem, not eighty lines of it. */
const SHOW_MISSES = 6;

/**
 * What importing the team column would do — teams, sizes, and every student the
 * file does not settle.
 *
 * The counts are the point. Names would be eighty lines for a class this size,
 * and the thing Kelly has to be able to see at a glance is that team 4 has one
 * student in it because a row above it is spelled wrong.
 */
function TeamPlanPreview(props: { plan: TeamPlan }): JSX.Element {
  const { plan } = props;
  const named = plan.teams.filter((t) => t.number != null);
  const emptied = plan.teams.filter((t) => t.emptied);
  const stay = plan.teams.reduce((n, t) => n + t.kept.length, 0);
  const byName = plan.placements.filter((p) => p.by === "name").length;
  const notes: string[] = [];

  if (plan.notInFile.length || plan.noNumber.length) {
    notes.push(
      `${plural(plan.notInFile.length + plan.noNumber.length, "student is", "students are")} ` +
        `on the roster with no team in this file. ${KEEPS_THEIR_TEAM}` +
        (stay ? ` ${stay} of them ${stay === 1 ? "is" : "are"} on a team today, and stay on it.` : ""),
    );
  }
  if (emptied.length) {
    notes.push(
      `${emptied.map((t) => t.name).join(", ")} ${emptied.length === 1 ? "ends" : "end"} up with ` +
        `nobody on ${emptied.length === 1 ? "it" : "them"}, and ${emptied.length === 1 ? "is" : "are"} ` +
        `left in place. Deleting a team deletes its photos and recordings, so that stays on Form teams.`,
    );
  }
  notes.push(NOTHING_IS_DELETED);

  return (
    <>
      <div className="fv-eyebrow" style={{ marginTop: 12 }}>
        Teams
      </div>
      <div style={{ fontSize: "var(--fv-xs)", marginTop: 4, lineHeight: 1.6 }}>
        {plural(named.length, "team", "teams")} ·{" "}
        {plural(plan.placements.length, "student placed", "students placed")}
        {byName ? ` · ${byName} matched on name, not email` : ""}
      </div>
      <ul
        style={{
          margin: "6px 0 0",
          paddingLeft: 18,
          fontSize: "var(--fv-2xs)",
          lineHeight: 1.6,
        }}
      >
        {named.map((t) => (
          <li key={`${t.number}-${t.name}`}>
            <strong>{t.name}</strong> · {plural(t.members.length, "student", "students")}
            {t.existingId === null
              ? " — new"
              : t.name === `Team ${t.number}`
                ? ""
                : ` — team ${t.number} in the file, keeping its name`}
            {t.kept.length ? `, ${t.kept.length} of them already there` : ""}
          </li>
        ))}
      </ul>
      {plan.unplaced.length ? (
        <ul
          style={{
            margin: "6px 0 0",
            paddingLeft: 18,
            fontSize: "var(--fv-2xs)",
            color: "var(--fv-amber)",
            lineHeight: 1.6,
          }}
        >
          {plan.unplaced.slice(0, SHOW_MISSES).map((u, i) => (
            <li key={`${i}-${u.row.name}`}>{missReason(u)}</li>
          ))}
          {plan.unplaced.length > SHOW_MISSES ? (
            <li>
              {plan.unplaced.length - SHOW_MISSES} more rows the roster has nobody for. Nothing was
              moved for any of them.
            </li>
          ) : null}
        </ul>
      ) : null}
      <ul
        style={{
          margin: "6px 0 0",
          paddingLeft: 18,
          fontSize: "var(--fv-2xs)",
          color: "var(--fv-muted)",
          lineHeight: 1.6,
        }}
      >
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </>
  );
}

/**
 * The roster as the file will leave it: the rows that are there today, plus the
 * ones this import is about to insert.
 *
 * The teams are planned against THIS, not against the roster on screen. Kelly's
 * file is name, email and team number for a class that has not entered the code
 * yet, so on the roster as it stands every row in it matches nobody: the plan
 * came out "0 teams · 0 students placed" with a line per student saying they
 * are not on the roster and a dead Set teams button, which reads as "this file
 * can only do names and addresses". Nothing was wrong underneath — adding the
 * names and pressing again did seat everyone — but the screen said the opposite
 * of that, on the one screen where the file is the whole of the setup.
 *
 * The ids are placeholders and never reach the database: they exist so the plan
 * can be drawn, and the write re-plans against the rows the insert hands back.
 */
function rosterAfterImport(
  roster: Student[],
  fresh: ParsedStudent[],
  courseId: string,
  startPos: number,
): Student[] {
  return [
    ...roster,
    ...fresh.map(
      (p, i): Student => ({
        id: `pending:${i}`,
        user_id: null,
        course_id: courseId,
        name: p.name,
        email: p.email ?? null,
        avatar_tint: null,
        position: startPos + i,
        created_at: "",
      }),
    ),
  ];
}

/** What the first confirmation says about the work that would go. */
function wipeCostLine(cost: RosterRemoval | null, failed: boolean): string {
  if (failed) {
    return (
      "Their work could not be counted just now, so this cannot say how much goes with them — " +
      "only that it does, and that none of it comes back."
    );
  }
  if (cost === null) return "Counting what would go with them…";
  if (!cost.work && !cost.files) return "Nothing has been handed in yet, so there is no work to lose.";
  return (
    `Their work goes with them: ${plural(cost.work, "mark or submission", "marks and submissions")}` +
    (cost.files
      ? `, and ${plural(cost.files, "recording or PDF", "recordings and PDFs")} of theirs`
      : "") +
    ". None of it can be brought back."
  );
}

/**
 * A class list arriving from somewhere other than the dropzone — the assistant,
 * which rewrites whatever was pasted into it as name, email and team. `key`
 * tells one arrival from the next, so the same list sent twice opens twice.
 */
export interface Incoming {
  text: string;
  source: string;
  key: number;
}

export function TeamsScreen(props: {
  data: FacultyData;
  onChanged: () => void;
  onError: (e: unknown) => void;
  incoming?: Incoming | null;
  /** Called once the incoming list is in the importer, so it is not taken twice. */
  onIncomingTaken?: () => void;
}): JSX.Element {
  const { data, onChanged, onError, incoming, onIncomingTaken } = props;
  const { course, roster, activities, checkIns, results, teams, tfs } = data;

  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [paste, setPaste] = useState("");
  const [pending, setPending] = useState<Preview | null>(null);
  /** Whether the import also writes the names the file spells differently. On
   *  by default — a mangled name is the usual reason one differs — and off is
   *  one click, beside the list of exactly which names would change. */
  const [fixNames, setFixNames] = useState(true);
  const [builder, setBuilder] = useState(false);
  /** The set the builder opens on, when it was reached from team history. */
  const [builderSet, setBuilderSet] = useState<string | null>(null);
  /** Team history: every arrangement the course has had, each in its own box. */
  const [showHistory, setShowHistory] = useState(false);
  /** A draft of new teams is open (FormTeams). Nothing is written until Apply. */
  const [forming, setForming] = useState(false);
  /** What the last Apply did, with what Undo needs; record null once undone. */
  const [formed, setFormed] = useState<{ text: string; record: SeatRecord | null } | null>(null);
  const [undoingForm, setUndoingForm] = useState(false);
  /** An activity just handed back to the class's teams, with the set Undo points it at again. */
  const [handedBack, setHandedBack] = useState<{ text: string; undo: { activity: Activity; setId: string } | null } | null>(
    null,
  );
  /** window.confirm is suppressed here, so removals take two clicks. */
  const [armedRemove, setArmedRemove] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState<Set<string>>(new Set());
  // Removing a student cascades away every submission and mark of theirs. Say
  // how much before the confirming click, not after it.
  const [removeCost, setRemoveCost] = useState<string | null>(null);
  // WHAT IS OPEN, and never more than one thing.
  //
  // The class code, the Canvas export and the importer used to be three cards
  // stacked permanently above the roster — the code and the export always
  // expanded, the export carrying four paragraphs of prose about how Canvas
  // matches rows. Between the heading and the first student's name there could
  // be most of a screen of things nobody had asked for, and the roster, which
  // is what this page IS, started below the fold.
  //
  // None of it is gone; all three are a press away on the toolbar, and opening
  // one closes the others so the page never grows a second wall. The dropzone
  // still opens itself when the roster is empty, because then it IS the point
  // of the screen.
  const [panel, setPanel] = useState<"code" | "grades" | "import" | "sections" | null>(null);
  const importOpen = panel === "import";
  const closePanel = () => setPanel(null);
  const [armedClear, setArmedClear] = useState<string | null>(null);
  /**
   * Emptying the whole roster, which is asked twice.
   *
   * "asked" is the question with the cost in it; "sure" is the same question
   * with nothing left to read, because by then the only thing worth checking is
   * whether the press was meant. Two dialogs and not one, because this is the
   * single control on the screen that can destroy a term of work in one press,
   * and it sits on the same row as the button she presses every week.
   */
  const [wiping, setWiping] = useState<null | "asked" | "sure">(null);
  /** Null while it is still being counted — the dialog says so rather than 0. */
  const [wipeCost, setWipeCost] = useState<RosterRemoval | null>(null);
  /** The count itself failed. Said out loud: a dialog stuck on "counting…" is
   *  indistinguishable from a slow one, and this question deserves better. */
  const [wipeCountFailed, setWipeCountFailed] = useState(false);
  /** Only addresses being edited right now. Everything else reads the props,
   *  so a saved — or deleted — address is never shadowed by a stale draft. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** The same, for names being retyped right now. */
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});
  /** Null means "whichever week the course is on" — see `gradeWeek` below. */
  const [pickedWeek, setPickedWeek] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportProblem, setExportProblem] = useState<string | null>(null);
  const file = useRef<HTMLInputElement | null>(null);
  /** The last import on this course, for Undo — kept across screens and reloads. */
  const [lastImport, setLastImport] = useLastImport(course.id);
  /**
   * The roster as it stood when the last import was remembered. Undo waits
   * until the refresh after the import has replaced it: planned against the
   * roster from BEFORE, it would find none of the students it added.
   */
  const importedOn = useRef<Student[] | null>(null);
  /** What the last Undo did, shown where its button was. */
  const [undoNote, setUndoNote] = useState<string | null>(null);
  useEffect(() => setUndoNote(null), [course.id]);
  // A draft and its Undo belong to the course they were made on.
  useEffect(() => {
    setForming(false);
    setFormed(null);
    setHandedBack(null);
  }, [course.id]);

  // SECTIONS (0069). Null is a database without them; empty, a course that has
  // named none. One section at a time is what the page shows when one is
  // picked: its students, and the teams they are on. A TF opens on the
  // section they lead.
  const sections = data.sections ?? null;
  const [sectionAsked, setSectionAsked] = useState<SectionFilter | null>(null);
  useEffect(() => setSectionAsked(null), [course.id]);
  const known = useMemo(() => new Set((sections ?? []).map((s) => s.id)), [sections]);
  const groups = useMemo(() => groupBySection(roster, sections ?? []), [roster, sections]);
  const sectionName = useMemo(() => new Map(groups.map((g) => [g.key, g.name])), [groups]);
  const mine = data.mySectionIds?.find((id) => groups.some((g) => g.key === id));
  const wanted = sectionAsked ?? mine ?? "all";
  const section: SectionFilter = sections?.length && groups.some((g) => g.key === wanted) ? wanted : "all";
  const shownRoster = useMemo(
    () => (section === "all" ? roster : roster.filter((s) => inFilter(section, s, known))),
    [roster, section, known],
  );
  const shownTeams = useMemo(() => teamsIn(section, teams, known), [section, teams, known]);
  // Teams with people from two sections: the thing sections exist to prevent.
  const mixed = useMemo(
    () => (sections?.length ? teams.filter((t) => teamSectionKeys(t, known).length > 1) : []),
    [sections, teams, known],
  );
  const [sectionBusy, setSectionBusy] = useState(false);
  async function moveToSection(s: Student, sectionId: string | null) {
    setSectionBusy(true);
    setError(null);
    try {
      await setStudentsSection([s.id], sectionId);
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setSectionBusy(false);
    }
  }
  /** The import preview, scrolled to when a list arrives from the assistant. */
  const preview = useRef<HTMLDivElement | null>(null);
  /** Which arrival is on screen, and which one has been scrolled to. */
  const [arrived, setArrived] = useState(0);
  const scrolledFor = useRef(0);

  const fail = (e: unknown) => {
    setError(String((e as Error)?.message ?? e));
    onError(e);
  };

  const teamOf = useMemo(() => {
    const m = new Map<string, string>();
    teams.forEach((t) => t.members.forEach((mem) => m.set(mem.id, t.name)));
    return m;
  }, [teams]);

  // By id, not by name: the export asks tutorial.ts for one member's marks and
  // that call is keyed on the team row, not on what the team is called.
  const teamIdOf = useMemo(() => {
    const m = new Map<string, string>();
    teams.forEach((t) => t.members.forEach((mem) => m.set(mem.id, t.id)));
    return m;
  }, [teams]);

  const nextPosition = useMemo(
    () => roster.reduce((n, s) => Math.max(n, s.position), -1) + 1,
    [roster],
  );

  // Activities with something recorded on them keep the teams it was recorded
  // with (0045), so their teams are not anyone's to change any more.
  const locked = useMemo(() => new Set(data.frozenTeams?.keys() ?? []), [data.frozenTeams]);
  // Activities running with teams of their own (0068), in week order.
  const ownActivities = useMemo(
    () =>
      activities.filter((a) => a.team_set_id && a.team_set_id !== data.teamSetId).sort(byWeek),
    [activities, data.teamSetId],
  );

  const history = useMemo(
    () => (data.teamLog && logOpen.size ? teammateHistory(data.teamLog, new Date()) : null),
    [data.teamLog, logOpen],
  );
  const nameOf = useMemo(() => new Map(roster.map((s) => [s.id, s.name])), [roster]);
  const toggleLog = (id: string) =>
    setLogOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // A TF's address on a student row is a hazard, not a cosmetic clash — and the
  // direction matters. At sign-in the TF list wins: RoleRouter calls
  // claimTFRows() and returns "tf" in BOTH role branches before it ever reaches
  // claimStudentRows() (app/ck/page.tsx), so whoever holds that address gets the
  // teaching-fellow view of this course, and the student row is never claimed —
  // it stays on a team and ungraded forever, with nothing able to hand in
  // against it. Only the owner loads `tfs` (a TF may read just their own row),
  // and the owner is also the only one who can act on it.
  const tfByEmail = useMemo(() => {
    const m = new Map<string, string>();
    tfs.forEach((t) => {
      if (t.email) m.set(t.email.toLowerCase(), t.name);
    });
    return m;
  }, [tfs]);

  // A list from the assistant goes through the same door as a dropped file:
  // propose() parses it, reconciles it with the roster and plans the teams, and
  // the preview below is the one she already knows. Once per arrival — the key,
  // not the text, because sending the same list again should open it again.
  useEffect(() => {
    if (!incoming || !data.can.manageRoster) return;
    setBuilder(false);
    setShowHistory(false);
    setForming(false);
    setPanel("import");
    setArrived(incoming.key);
    propose(incoming.text, incoming.source);
    onIncomingTaken?.();
    // propose reads the roster and teams of THIS render, which is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming?.key]);

  // The importer sits under the roster, which for a class of eighty is a long
  // way down — so the list she just sent would otherwise be off the screen.
  // Keyed on the arrival rather than a flag, so a list that turned out to have
  // nothing to add does not leave a scroll waiting for her next manual drop.
  useEffect(() => {
    if (arrived === scrolledFor.current) return;
    scrolledFor.current = arrived;
    if (pending) preview.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [arrived, pending]);

  // ---------------- email ----------------

  const draftFor = (s: Student) => drafts[s.id] ?? s.email ?? "";
  const dirty = (s: Student) => draftFor(s).trim() !== (s.email ?? "");
  const nameDraftFor = (s: Student) => nameDrafts[s.id] ?? s.name;
  const renaming = (s: Student) => nameDraftFor(s).trim() !== s.name;
  /** One Save for the row, because one row is one person. */
  const rowDirty = (s: Student) => renaming(s) || dirty(s);

  const editEmail = (id: string, value: string) =>
    setDrafts((prev) => ({ ...prev, [id]: value }));

  const editName = (id: string, value: string) =>
    setNameDrafts((prev) => ({ ...prev, [id]: value }));

  const without = (prev: Record<string, string>, id: string) => {
    const next = { ...prev };
    delete next[id];
    return next;
  };

  const dropDraft = (id: string) => {
    setDrafts((prev) => without(prev, id));
    setNameDrafts((prev) => without(prev, id));
  };

  /** Why this address cannot go on this row, or null. */
  function emailRefusal(s: Student, next: string): string | null {
    if (!EMAIL_RE.test(next)) {
      return `"${next}" is not an email address — it is what matches this row to the account they join with, so it has to be exact.`;
    }
    // Two rows on one address means whoever signs in claims an arbitrary one.
    const taken = roster.find(
      (o) => o.id !== s.id && (o.email ?? "").toLowerCase() === next.toLowerCase(),
    );
    if (taken) return `${next} is already on ${taken.name}'s row.`;
    // A TF's address on a student row is refused outright: nothing about it
    // looks wrong at the time, and the damage lands later at their sign-in.
    const tf = tfByEmail.get(next.toLowerCase());
    if (tf) {
      return (
        `${next} is ${tf}'s address on this course's TF roster. At sign-in the TF list wins, so ` +
        `they would get the teaching-fellow view of this course and this row would never be ` +
        `claimed — it would sit on a team, ungraded, with no way to hand anything in. Take ` +
        `them off the TF roster first if they are really taking the course.`
      );
    }
    return null;
  }

  /**
   * Save whichever of the two fields on this row has changed.
   *
   * The name is here at all because it is the one field of a roster row that
   * nothing else can repair: an address identifies the row, so a later import
   * can find it and fill it in, while a name is only ever displayed and an
   * import that matches on address leaves whatever is there. A class list that
   * was not saved as UTF-8 therefore put a replacement character in the middle
   * of a student's name for the rest of the term, and the only way out was
   * deleting the row — which takes their submissions with it.
   */
  async function commitRow(s: Student) {
    const nextName = nameDraftFor(s).trim();
    const nextEmail = draftFor(s).trim();
    const renames = renaming(s);
    const rewritesEmail = nextEmail !== (s.email ?? "");
    if (!renames && !rewritesEmail) return;

    if (renames && !nextName) {
      setNote(
        `Every row needs a name — it is what ${s.name} is called on the roster, on their team ` +
          `and in the gradebook. Press Escape to put it back.`,
      );
      return;
    }

    if (rewritesEmail) {
      if (!nextEmail) {
        // Clearing an address leaves an unclaimed row with nothing a join can
        // match, so it is armed first and only cleared on the second click.
        // The name goes with it — one press of Save, one confirmation.
        if (armedClear !== s.id) {
          setArmedClear(s.id);
          return;
        }
      } else {
        const refused = emailRefusal(s, nextEmail);
        if (refused) {
          setNote(refused);
          return;
        }
      }
    }

    setBusy(true);
    setError(null);
    try {
      // The name first: it cannot be refused by anything downstream, so if the
      // address write fails the row is at least called the right thing.
      if (renames) await setStudentName(s.id, nextName);
      if (rewritesEmail) await setStudentEmail(s.id, nextEmail || null);
      setArmedClear(null);
      dropDraft(s.id);
      setNote(
        [
          renames ? `${s.name} is now ${nextName}.` : "",
          rewritesEmail
            ? nextEmail
              ? `${renames ? nextName : s.name}'s row now matches ${nextEmail}.`
              : `Cleared ${renames ? nextName : s.name}'s address.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  // What account type each signed-in person on this roster picked. A course
  // owner cannot read anyone else's profile row, so this comes through 0024's
  // scoped function; without it there is no way to SEE a wrong pick, let alone
  // fix one.
  const [roles, setRoles] = useState<Map<string, AccountRole>>(new Map());
  const [roleBusy, setRoleBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    courseMemberRoles(data.course.id)
      .then((m) => {
        if (alive) setRoles(m);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [data.course.id, data.roster]);

  async function fixRole(userId: string, role: AccountRole) {
    setRoleBusy(userId);
    setError(null);
    try {
      await setMemberRole(userId, role);
      setRoles((prev) => new Map(prev).set(userId, role));
      setNote(
        role === "student"
          ? "Switched to a student account. They will land in the course next time they sign in."
          : "Switched to a faculty account.",
      );
    } catch (e) {
      fail(e);
    } finally {
      setRoleBusy(null);
    }
  }

  async function drop(s: Student) {
    setArmedRemove(null);
    setBusy(true);
    setError(null);
    try {
      // Their files go with them, and in that order — the helper owns why. The
      // confirm says the work goes; this is what makes that true.
      await removeStudentWithStorage(s.id);
      setNote(`Removed ${s.name}.`);
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  // ---------------- the whole roster ----------------

  /** Open the first question, and start counting what it is asking about. */
  function askToWipe() {
    setWipeCost(null);
    setWipeCountFailed(false);
    setWiping("asked");
    setNote(null);
    previewRosterRemoval(course.id)
      .then((cost) => setWipeCost(cost))
      .catch(() => setWipeCountFailed(true));
  }

  function stopWiping() {
    setWiping(null);
    setWipeCost(null);
    setWipeCountFailed(false);
  }

  async function wipeRoster() {
    setBusy(true);
    setError(null);
    try {
      const out = await clearRoster(course.id);
      stopWiping();
      setNote(
        `Removed ${plural(out.students, "student", "students")} from the roster` +
          (out.work ? `, with ${plural(out.work, "piece", "pieces")} of their work` : "") +
          (out.files ? ` and ${plural(out.files, "file", "files")}` : "") +
          `. The teams are still here, empty — re-import your class list and everyone lands ` +
          `back on the team it gives them.`,
      );
      onChanged();
    } catch (e) {
      // Closed, not left standing. The error banner lives on the page BEHIND
      // the dialog, so a failure with the dialog still up is a failure nobody
      // can read. The roster may be half emptied; pressing again is safe,
      // because the whole thing re-counts from the database.
      stopWiping();
      setNote(
        "The roster was not fully cleared. Some students may still be there — the numbers are " +
          "read again each time, so clearing again is safe.",
      );
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  // ---------------- import ----------------

  /**
   * `reading` is what the bytes-to-text step had to say — a file that was not
   * UTF-8 is read anyway, and says so here rather than silently.
   */
  function propose(text: string, source: string, reading: string[] = []) {
    const parsed = parseRoster(text);
    const rec = reconcileRoster<Student>(roster, parsed.students);
    // A file with a team column has something to do even when every name on it
    // is already here and correct — which is the normal case now that students
    // arrive by class code, and used to be reported as "nothing to add".
    //
    // Planned against the roster this import PRODUCES, so a three-column file
    // dropped on an empty course previews the teams it makes rather than a list
    // of students who are not there yet. See rosterAfterImport.
    const plan = hasTeamNumbers(parsed.students)
      ? planTeamImport({
          roster: rosterAfterImport(roster, rec.fresh, course.id, nextPosition),
          rows: parsed.students,
          teams,
        })
      : null;
    // The Section column, planned the same way: against the roster the import
    // leaves behind, so a new student's section is counted before they exist.
    const sectionRows = sections !== null && parsed.students.some((s) => s.section);
    const sectionPlan = sectionRows
      ? planSectionImport(rosterAfterImport(roster, rec.fresh, course.id, nextPosition), parsed.students, sections)
      : null;
    const placing = sectionPlan?.place.length ? sectionPlan : null;
    if (!rec.fresh.length && !rec.emailFills.length && !rec.nameFixes.length && !plan && !placing) {
      setPending(null);
      setNote(
        [
          parsed.students.length
            ? `Nothing to add — all ${plural(parsed.students.length, "name", "names")} are already on the roster.`
            : `No names found in ${source}.`,
          ...reading,
          ...parsed.warnings,
        ].join(" "),
      );
      return;
    }
    // The same hazard as typing one in, caught before the write: a class list
    // that happens to carry a TF's address would add a row nobody can ever
    // claim. Said rather than blocked — this panel has a Cancel, and the roster
    // is the instructor's to decide.
    const tfHits = new Map<string, string>();
    for (const email of [
      ...rec.fresh.map((p) => p.email),
      ...rec.emailFills.map((f) => f.email),
    ]) {
      const tf = email ? tfByEmail.get(email.toLowerCase()) : undefined;
      if (email && tf) tfHits.set(email.toLowerCase(), tf);
    }

    // A file that had to be decoded as something other than UTF-8 may have
    // turned one letter of one name into another. The preview counts rows and
    // shows no names, so name the ones actually at risk — the accented ones —
    // and she can see in a glance whether the file needs re-saving before any
    // of it is written.
    const accented = parsed.students
      .map((p) => p.name)
      .filter((n) => /[^\u0020-\u007e]/.test(n));
    const checkTheseNames =
      reading.length && accented.length
        ? [
            `${plural(accented.length, "name carries", "names carry")} an accent or a mark: ` +
              `${accented.slice(0, 3).map((n) => `“${n}”`).join(", ")}` +
              `${accented.length > 3 ? ", …" : ""}.`,
          ]
        : [];

    setNote(null);
    setFixNames(true);
    setPending({
      source,
      rows: parsed.students,
      fresh: rec.fresh,
      emailFills: rec.emailFills,
      nameFixes: rec.nameFixes,
      unchanged: rec.unchanged,
      plan,
      sections: placing,
      warnings: [
        ...reading,
        ...checkTheseNames,
        ...parsed.warnings,
        ...Array.from(
          tfHits,
          ([email, tf]) =>
            `${email} is ${tf}'s address on this course's TF roster — at sign-in the TF list wins, ` +
            `so a row here would never be claimed and would sit on a team, ungraded.`,
        ),
      ],
    });
  }

  async function takeFile(f: File | null | undefined) {
    if (!f) return;
    if (!isSupportedRosterFile(f.name)) {
      setNote(`${f.name} is not a text roster — export it as .csv and try again.`);
      return;
    }
    if (f.size > MAX_ROSTER_BYTES) {
      setNote(
        `${f.name} is ${Math.round(f.size / 1024 / 1024)} MB, which is far larger than any class ` +
          `list — a roster of 500 students is about 30 KB. Nothing was read. Check it is the ` +
          `right file, and that it was exported as CSV rather than as a workbook.`,
      );
      return;
    }
    try {
      // The bytes, not f.text(): that call is UTF-8 only, and a class list out
      // of Excel very often is not. See decodeRosterFile. Blob.arrayBuffer is
      // everywhere a modern browser is, and where it is not, reading the file
      // as UTF-8 is still better than refusing to read it at all.
      const read =
        typeof f.arrayBuffer === "function"
          ? decodeRosterFile(await f.arrayBuffer())
          : { text: await f.text(), warnings: [] };
      propose(read.text, f.name, read.warnings);
    } catch (e) {
      fail(e);
    }
  }

  /** Keep what an import wrote, so the bar at the top can offer to undo it. */
  function remember(wrote: RosterDone, placed: TeamImportOutcome["record"] | null, source: string) {
    const record = importRecord({ ...wrote, teams: placed });
    const any =
      record.added.length || record.emails.length || record.names.length ||
      record.teams.moved.length || record.teams.created.length || record.teams.renamed.length;
    if (!any) return;
    importedOn.current = roster;
    setLastImport({ record, source });
    setUndoNote(null);
  }

  async function applyImport() {
    const p = pending;
    if (!p) return;
    const before = teams;
    setBusy(true);
    setError(null);
    try {
      let after = roster;
      let added: Student[] = [];
      if (p.fresh.length) {
        added = await addStudents(
          course.id,
          p.fresh.map((s) => ({ name: s.name, email: s.email })),
          nextPosition,
        );
        after = [...roster, ...added];
      }
      for (const fillIn of p.emailFills) {
        await setStudentEmail(fillIn.student.id, fillIn.email);
      }
      const renames = fixNames ? p.nameFixes : [];
      for (const fix of renames) {
        await setStudentName(fix.student.id, fix.to);
      }
      const wrote: RosterDone = {
        before,
        added,
        emails: p.emailFills,
        names: renames.map((f) => ({ student: f.student, to: f.to })),
      };
      // The sections next, against the rows the insert handed back. A failure
      // here is said and stepped over: the students are in, and pressing the
      // button again would add every one of them a second time.
      let sectioned = "";
      if (p.sections && sections) {
        try {
          const n = await applySectionPlan(planSectionImport(after, p.rows, sections), sections, {
            make: (name, position) => addSection(course.id, name, position),
            put: setStudentsSection,
          });
          sectioned = n ? `Put ${plural(n, "student", "students")} in the section the file gives them.` : "";
        } catch (e) {
          sectioned = `The sections were not set (${(e as Error)?.message ?? e}) — drop the file again to set them.`;
        }
      }
      const done = [
        p.fresh.length ? `Added ${plural(p.fresh.length, "student", "students")}.` : "",
        p.emailFills.length
          ? `Filled in ${plural(p.emailFills.length, "address", "addresses")}.`
          : "",
        renames.length ? `Corrected ${plural(renames.length, "name", "names")}.` : "",
        sectioned,
      ]
        .filter(Boolean)
        .join(" ");

      if (p.plan) {
        // One press does both halves, because the file is one statement: these
        // people, on these teams. The preview above was drawn against exactly
        // the rows that were just inserted, so there is nothing left to review
        // between the two writes — and stopping here to ask again was the step
        // that made a three-column file look like it could only carry two.
        //
        // Re-planned against the rows the insert HANDED BACK, not against the
        // placeholders the preview used: `roster` is a refresh behind us and
        // would match none of them.
        const plan = planTeamImport({ roster: after, rows: p.rows, teams });
        let out;
        try {
          out = await applyTeamPlan(course.id, plan);
        } catch (e) {
          // The students are in and only the teams failed. Take the add half
          // off the pending import before anything else: leaving it there
          // means the obvious response — press it again — inserts all of them
          // a second time, and a duplicated roster row is the one thing on
          // this screen that cannot be undone by importing a corrected file.
          setPending({
            ...p,
            fresh: [],
            emailFills: [],
            nameFixes: [],
            unchanged: p.rows.length,
            plan,
            sections: null,
            done: wrote,
          });
          // The students are in, so they can be undone even if the teams
          // never land — and the screen has to re-read to show them.
          remember(wrote, null, p.source);
          onChanged();
          setNote(`${done} Nobody was put on a team — press Set teams to try that half again.`);
          throw e;
        }
        remember(wrote, out.record, p.source);
        closePanel();
        setNote(
          `${done} ${plural(out.moved, "student is", "students are")} on the teams from ` +
            `${p.source}` +
            (out.created ? `, and ${plural(out.created, "team was", "teams were")} added` : "") +
            ". Nothing was deleted.",
        );
        setPending(null);
        setPaste("");
      } else {
        remember(wrote, null, p.source);
        closePanel();
        setNote(done);
        setPending(null);
        setPaste("");
      }
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  /** Write the teams the file describes. Moves and creates only — see teamImport. */
  async function applyTeams() {
    const p = pending;
    if (!p?.plan) return;
    setBusy(true);
    setError(null);
    try {
      const before = teams;
      const out = await applyTeamPlan(course.id, p.plan);
      // After a failed one-press import, the students it added are part of
      // this same import, and Undo has to take them too.
      remember(p.done ?? { before, added: [], emails: [], names: [] }, out.record, p.source);
      closePanel();
      setNote(
        `${plural(out.moved, "student is", "students are")} on the teams from ${p.source}` +
          (out.created ? `, and ${plural(out.created, "team was", "teams were")} added` : "") +
          ". Nothing was deleted.",
      );
      setPending(null);
      setPaste("");
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  // ---------------- grades out ----------------
  //
  // On this screen and not on Activities, because everything the file is made of
  // is here: one row per student, and the column Canvas matches on is the email
  // address sitting on every roster row below. The screen where a missing
  // address gets fixed is the screen that should say which students will not
  // match — anywhere else and she downloads first and finds out in Canvas.

  const gradeWeeks = useMemo(
    () =>
      [...new Set(activities.map((a) => a.week).filter((w): w is number => w != null))].sort(
        (a, b) => b - a,
      ),
    [activities],
  );

  // The live week if there is one, else the newest — the week she has just
  // finished marking is the one she is exporting, and it is one click to change.
  const gradeWeek =
    pickedWeek ??
    (course.live_week != null && gradeWeeks.includes(course.live_week)
      ? course.live_week
      : (gradeWeeks[0] ?? null));

  const weekActivities = useMemo(
    () => activities.filter((a) => a.week === gradeWeek),
    [activities, gradeWeek],
  );

  const gradeCols = useMemo(
    () => canvasColumns(weekActivities, checkIns),
    [weekActivities, checkIns],
  );
  // An activity nobody has priced pays 0 into the total, and it does that
  // silently — the file opens, the arithmetic is right, and the week is short by
  // five points. Say which one, and where the number lives.
  const unpriced = gradeCols.filter((c) => c.worth === 0);
  const gradeTotal = gradeCols.reduce((n, c) => n + c.worth, 0);

  const named = (what: string) =>
    `${safeFilename(course.code?.trim() || course.name, course.term, what)}.csv`;

  const takeCanvas = () => {
    setExportProblem(null);
    try {
      downloadCsv(
        named(`week-${gradeWeek}-canvas`),
        canvasCsv({ students: roster, activities: weekActivities, checkIns, results }),
      );
    } catch (e) {
      setExportProblem(String((e as Error)?.message ?? e));
    }
  };

  const takeCheckIns = async () => {
    setExporting(true);
    setExportProblem(null);
    try {
      // One read per activity in the week, in parallel: tutorial_marks is keyed
      // by activity and a week holds one or two of them. Two round trips on a
      // button press, none at load.
      const sheets = await Promise.all(weekActivities.map((a) => getTutorialSheet(a.id)));
      const rows: CheckInGradeRow[] = [];
      weekActivities.forEach((a, i) => {
        const sheet = sheets[i];
        // The team each student was on FOR THIS ACTIVITY (0045), once anything
        // was recorded on it — never today's team for an old week, which is
        // how a re-form handed earlier weeks' marks to the new teams.
        const rosters = sheet.rosters ?? [];
        const teamOn = rosters.length
          ? new Map(rosters.map((r) => [r.student_id, r.team_id]))
          : teamIdOf;
        for (const s of roster) {
          const teamId = teamOn.get(s.id);
          // Nobody has marked a student who is on no team — the sheet is walked
          // team by team, so there is no row for them to be in or out of.
          if (!teamId) continue;
          const slots = studentMarks(sheet.marks, sheet.absences, teamId, s.id);
          if (slots.length) rows.push({ activityId: a.id, studentId: s.id, slots });
        }
      });
      // Refused rather than written when the week holds nothing. A check-in file
      // with no columns still carries every student, a blank Total and nothing
      // else — it looks like some other export rather than like an empty one,
      // and reading it as "the wrong CSV" is the correct reading of it. Asked of
      // checkInColumns and not of `rows`: a row whose slots were opened but
      // never scored is out of nothing, so it makes no column, and this has to
      // agree with the file or it is the same bug one step later.
      const forExport = { students: roster, activities: weekActivities, rows };
      if (!checkInColumns(forExport).length) {
        setExportProblem(
          `Nothing has been marked on the week ${gradeWeek} check-in, so there is no file to ` +
            `write and nothing was downloaded. Check the week above, and that these are the ` +
            `teams that were in the room — marks belong to the teams they were given to, and ` +
            `re-forming teams deletes them.`,
        );
        return;
      }
      downloadCsv(named(`week-${gradeWeek}-check-ins`), checkInCsv(forExport));
    } catch (e) {
      setExportProblem(String((e as Error)?.message ?? e));
    } finally {
      setExporting(false);
    }
  };

  // ---------------- team builder ----------------

  if (builder) {
    return (
      <div className="fv-panel">
        <div className="fv-topbar">
          <button
            type="button"
            className="fv-back"
            aria-label="Back to roster and teams"
            onClick={() => {
              setBuilder(false);
              setBuilderSet(null);
            }}
          >
            <FIcon name="chevronLeft" size={18} />
          </button>
          <span className="fv-sub">
            Roster and teams · editing teams for {plural(roster.length, "student", "students")}
          </span>
        </div>
        <div className="fv-scroll">
          <TeamsPillar
            courseId={course.id}
            currentSetId={course.current_team_set_id}
            initialSetId={builderSet}
            roster={roster}
            activities={activities}
            refresh={async () => {
              onChanged();
            }}
          />
        </div>
      </div>
    );
  }

  if (showHistory) {
    return (
      <TeamHistory
        courseId={course.id}
        currentSetId={course.current_team_set_id}
        roster={roster}
        activities={activities}
        section={section}
        sectionName={sectionName.get(section)}
        knownSections={known}
        sectionNames={sectionName}
        canEdit={data.can.manageRoster}
        onBack={() => setShowHistory(false)}
        onEdit={(setId) => {
          setBuilderSet(setId);
          setBuilder(true);
        }}
        onChanged={onChanged}
      />
    );
  }

  // ---------------- roster ----------------

  const withoutEmail = roster.filter((s) => !s.email).length;
  /**
   * Imported rows nobody has claimed. No longer everyone the student code is
   * for — it now admits people who are on no list at all — but still the people
   * a rotation would strand holding a dead code, which is what the card wants.
   */
  const notJoined = roster.filter((s) => !s.user_id).length;

  // A teaching fellow sees who is in the class, and nothing they can change:
  // every roster write is owner-only in RLS, so the controls would only ever
  // produce an error.
  const canEdit = data.can.manageRoster;

  /** Teams students are on now, and anyone on none of them. */
  const inUseSizes = shownTeams.map((t) => t.members.length).filter((n) => n > 0);
  const unseated = shownRoster.filter((s) => !teamOf.has(s.id));
  const inSection = section === "all" ? "" : ` in ${sectionName.get(section) ?? "this section"}`;
  /** A team's section beside its name, where more than one is on screen. */
  const tagOf = (t: TeamWithMembers) => {
    if (!sections?.length || !t.members.length) return undefined;
    const keys = teamSectionKeys(t, known);
    if (keys.length > 1) return { text: "Mixed sections", warn: true };
    return section === "all" ? { text: sectionName.get(keys[0]) ?? "" } : undefined;
  };
  /** The import opens as its own card at the top; on an empty roster it is the roster. */
  const importOnTop = canEdit && importOpen && roster.length > 0;

  // One thing open at the top of the page at a time: the importer, or a draft.
  const toggleImport = () => {
    if (importOpen) {
      closePanel();
      setPending(null);
      return;
    }
    setForming(false);
    setPanel("import");
  };

  const toggleForming = () => {
    if (forming) {
      setForming(false);
      return;
    }
    if (importOpen) {
      closePanel();
      setPending(null);
    }
    setFormed(null);
    setForming(true);
  };

  /** Put the class back on the teams it had before Apply. See undoNewSet. */
  async function undoForm() {
    const record = formed?.record;
    if (!record) return;
    setUndoingForm(true);
    setError(null);
    try {
      // One section's teams were made beside the others' (applyIntoSet):
      // its students go back, and the teams Apply made go if they are bare.
      if (!record.newSet) {
        const out = await applyTeamUndo(planTeamUndo(record, roster, teams));
        setFormed({ record: null, text: [teamUndoText(out), ...out.notes].join(" ") });
        onChanged();
        return;
      }
      const out = await undoNewSet(record);
      const replaced = record.newSet?.replaced;
      const back =
        replaced?.kind === "activity"
          ? activities.find((a) => a.id === replaced.activityId)
          : undefined;
      setFormed({
        record: null,
        text:
          [
            out.switchedBack
              ? `${replaced?.kind === "activity" ? (back ? activityLabel(back) : "The activity") : "The class"} is back on the teams it had.`
              : "",
            out.removed ? `Removed the ${plural(out.removed, "team", "teams")} Apply made.` : "",
            ...out.notes,
          ]
            .filter(Boolean)
            .join(" ") || "Nothing was left to undo.",
      });
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setUndoingForm(false);
    }
  }

  /** Put one activity back on the class's teams. Its own set is kept, for Undo. */
  async function handBack(a: Activity) {
    const setId = a.team_set_id;
    if (!setId) return;
    setBusy(true);
    setError(null);
    try {
      await setActivityTeamSet(a.id, null);
      setHandedBack({ text: `${activityLabel(a)} is back on the class's teams.`, undo: { activity: a, setId } });
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function undoHandBack() {
    const undo = handedBack?.undo;
    if (!undo) return;
    setBusy(true);
    setError(null);
    try {
      await setActivityTeamSet(undo.activity.id, undo.setId);
      setHandedBack({ text: `${activityLabel(undo.activity)} has its own teams again.`, undo: null });
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  const gradesPanel =
    data.can.grade && gradeWeek != null ? (
          <div className="fv-card" style={{ padding: 16, marginBottom: 14 }}>
            <div className="fv-eyebrow">Grades out</div>

            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                gap: 10,
                flexWrap: "wrap",
                marginTop: 8,
              }}
            >
              <div className="fv-field" style={{ width: 130 }}>
                <label className="fv-eyebrow" htmlFor="fv-grade-week">
                  Week
                </label>
                <select
                  id="fv-grade-week"
                  className="fv-in quiet"
                  value={gradeWeek}
                  onChange={(e) => setPickedWeek(Number(e.target.value))}
                >
                  {gradeWeeks.map((w) => (
                    <option key={w} value={w}>
                      Week {w}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="fv-btn primary sm"
                disabled={roster.length === 0 || gradeCols.length === 0}
                onClick={takeCanvas}
              >
                <FIcon name="fileUpload" size={15} />
                Canvas points (CSV)
              </button>

              {/* A TF without the check-in permission can read no tutorial_marks
                  at all, so this would hand them an empty file rather than an
                  error and they would have no way to tell which it was. */}
              {data.can.runCheckIns ? (
                <button
                  type="button"
                  className="fv-btn outline sm"
                  disabled={exporting || roster.length === 0}
                  onClick={() => void takeCheckIns()}
                >
                  <FIcon name="fileUpload" size={15} />
                  {exporting ? "Reading the sheet…" : "Check-in scores (CSV)"}
                </button>
              ) : null}
            </div>

            <div className="fv-sub" style={{ maxWidth: "72ch", lineHeight: 1.55, marginTop: 10 }}>
              One row per student. Completion marks are written as points, not as the words
              Complete and Not complete — a gradebook adds a column, it does not read one. The
              total is the sum of the columns beside it: work that is in but not released yet is
              left blank rather than scored 0, so a mark nobody has made cannot arrive in Canvas
              as a fail. The check-in file scores each session day as the <strong>average</strong>{" "}
              of its marked 1&ndash;5 numbers, out of 5 — a 0 there is an absence.
            </div>

            {gradeCols.length ? (
              <div className="fv-sub" style={{ maxWidth: "72ch", lineHeight: 1.55, marginTop: 6 }}>
                Week {gradeWeek} is <strong>{gradeTotal} points</strong>:{" "}
                {gradeCols.map((c, i) => (
                  <span key={c.activity.id}>
                    {i ? " + " : ""}
                    {c.label} ({c.worth})
                  </span>
                ))}
              </div>
            ) : (
              <div className="fv-sub" style={{ maxWidth: "72ch", lineHeight: 1.55, marginTop: 6 }}>
                Week {gradeWeek} has nothing students are marked on their own for, so there is no
                Canvas file to write. Team-only activities are left out — Canvas grades people.
              </div>
            )}

            {unpriced.length ? (
              <div
                className="fv-sub"
                style={{ maxWidth: "72ch", lineHeight: 1.55, marginTop: 6, color: "var(--fv-amber)" }}
              >
                {unpriced.map((c) => c.label).join(", ")}{" "}
                {unpriced.length === 1 ? "is" : "are"} not worth anything yet, so{" "}
                {unpriced.length === 1 ? "its column comes out" : "those columns come out"} as
                zeros. Set what it is out of on the activity — that number is what a Complete
                pays here.
              </div>
            ) : null}

            <div className="fv-sub" style={{ maxWidth: "72ch", lineHeight: 1.55, marginTop: 6 }}>
              Canvas matches these rows on <strong>email</strong>. This course holds no SIS id —
              there is no column for one — so if your Canvas matches on that instead, the headers
              are plain English with the points in brackets and map by hand.{" "}
              {withoutEmail > 0
                ? `${plural(withoutEmail, "student has", "students have")} no address on this roster and will not match.`
                : null}
            </div>

            {exportProblem ? (
              <div
                className="fv-sub"
                style={{ marginTop: 8, lineHeight: 1.55, color: "var(--fv-destructive)" }}
              >
                {exportProblem}
              </div>
            ) : null}
          </div>
    ) : null;

  const importUi = (
    <>
          <input
            ref={file}
            type="file"
            accept=".csv,.tsv,.txt"
            style={{ display: "none" }}
            onChange={(e) => {
              void takeFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className={`fv-dz${over ? " over" : ""}`}
            style={{ width: "100%", font: "inherit", color: "inherit", gap: 9 }}
            disabled={busy}
            onClick={() => file.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void takeFile(e.dataTransfer.files?.[0]);
            }}
          >
            <span style={{ color: "var(--fv-muted)" }}>
              <FIcon name="fileUpload" size={30} />
            </span>
            <span
              style={{
                fontFamily: "var(--fv-serif)",
                fontSize: "var(--fv-lg)",
                fontWeight: 700,
                color: "var(--fv-navy)",
              }}
            >
              {roster.length === 0 ? "Add students in advance" : "Add students, or upload teams"}
            </span>
            <span
              style={{
                fontSize: "var(--fv-xs)",
                color: "var(--fv-muted)",
                maxWidth: "46ch",
                lineHeight: 1.5,
              }}
            >
              Drop a <strong>.csv</strong>, <strong>.tsv</strong> or <strong>.txt</strong> here, or
              click to choose. Names, optionally with emails, and a <strong>team number</strong> if
              you already have your teams in a spreadsheet — other columns are ignored.
            </span>
          </button>

          <div className="fv-divider" style={{ margin: "16px 0 12px" }}>
            <span style={{ flex: 1, height: 1, background: "var(--fv-neutral-200)" }} />
            <span className="fv-eyebrow">or paste them</span>
            <span style={{ flex: 1, height: 1, background: "var(--fv-neutral-200)" }} />
          </div>

          <div style={{ display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
            <span style={{ flex: 1, minWidth: 240 }}>
              <textarea
                className="fv-ta"
                rows={2}
                placeholder="…or paste names — one per line"
                aria-label="Paste students"
                value={paste}
                disabled={busy}
                onChange={(e) => setPaste(e.target.value)}
              />
            </span>
            <button
              type="button"
              className="fv-btn primary sm"
              disabled={busy || !paste.trim()}
              onClick={() => propose(paste, "what you pasted")}
            >
              Add to roster
            </button>
          </div>

          {pending ? (
            <div
              ref={preview}
              style={{
                marginTop: 12,
                padding: "11px 12px",
                border: "1px solid var(--fv-neutral-200)",
                borderRadius: "var(--fv-r-md)",
                background: "var(--fv-cream-300)",
              }}
            >
              <div className="fv-eyebrow">From {pending.source}</div>
              <div style={{ fontSize: "var(--fv-xs)", marginTop: 6, lineHeight: 1.6 }}>
                {plural(pending.fresh.length, "new student", "new students")} ·{" "}
                {plural(pending.emailFills.length, "row gains", "rows gain")} an email ·{" "}
                {pending.nameFixes.length
                  ? `${plural(pending.nameFixes.length, "name is", "names are")} spelled differently · `
                  : ""}
                {pending.unchanged} already correct
              </div>
              {pending.sections ? (
                <div style={{ fontSize: "var(--fv-xs)", marginTop: 4, lineHeight: 1.6 }}>
                  {plural(pending.sections.place.length, "student goes", "students go")} into the section
                  the file gives them
                  {pending.sections.create.length
                    ? ` · ${plural(pending.sections.create.length, "new section", "new sections")}: ${pending.sections.create.join(", ")}`
                    : ""}
                  . Nobody changes team.
                </div>
              ) : null}

              {/* Named one by one, old → new. This is the only thing an import
                  overwrites, so it is never a count on its own: the reason it
                  exists is a name nothing else can repair, and the reason it
                  can be turned off is a name the instructor fixed by hand that
                  the registrar's file still has wrong. */}
              {pending.nameFixes.length ? (
                <div style={{ marginTop: 8 }}>
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      fontSize: "var(--fv-xs)",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={fixNames}
                      disabled={busy}
                      onChange={(e) => setFixNames(e.target.checked)}
                    />
                    Correct {plural(pending.nameFixes.length, "name", "names")} on the roster
                  </label>
                  <ul
                    style={{
                      margin: "4px 0 0",
                      paddingLeft: 18,
                      fontSize: "var(--fv-2xs)",
                      color: fixNames ? "var(--fv-ink)" : "var(--fv-muted)",
                      lineHeight: 1.6,
                    }}
                  >
                    {pending.nameFixes.slice(0, SHOW_MISSES).map((f) => (
                      <li key={f.student.id}>
                        {f.from} → <strong>{f.to}</strong>
                      </li>
                    ))}
                    {pending.nameFixes.length > SHOW_MISSES ? (
                      <li>{pending.nameFixes.length - SHOW_MISSES} more.</li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
              {pending.warnings.length ? (
                <ul
                  style={{
                    margin: "6px 0 0",
                    paddingLeft: 18,
                    fontSize: "var(--fv-2xs)",
                    color: "var(--fv-muted)",
                    lineHeight: 1.6,
                  }}
                >
                  {pending.warnings.map((w, i) => (
                    <li key={`${i}-${w}`}>{w}</li>
                  ))}
                </ul>
              ) : null}
              {pending.plan ? <TeamPlanPreview plan={pending.plan} /> : null}
              <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                {/* ONE button for what the file says, not one per table it
                    writes. A name/email/team file adds the students and seats
                    them together — offering "Add to roster" first and "Set
                    teams" after left the second one dead on an empty roster,
                    which read as a file the app could only half understand. */}
                {pending.fresh.length || pending.emailFills.length || pending.sections ||
                (pending.nameFixes.length && fixNames) ? (
                  <button
                    type="button"
                    className="fv-btn primary sm"
                    disabled={busy}
                    onClick={() => void applyImport()}
                  >
                    {busy
                      ? pending.plan
                        ? "Adding and seating…"
                        : "Saving…"
                      : pending.fresh.length
                        ? pending.plan
                          ? "Add to roster and set teams"
                          : "Add to roster"
                        : pending.plan
                          ? "Update the roster and set teams"
                          : "Update the roster"}
                  </button>
                ) : pending.plan ? (
                  // Nobody to add: the file is a re-seating of the roster that
                  // is already here.
                  <button
                    type="button"
                    className="fv-btn primary sm"
                    disabled={busy || pending.plan.placements.length === 0}
                    title={
                      pending.plan.placements.length === 0
                        ? "Nobody in the file matches a student on the roster, so there is no team to set."
                        : undefined
                    }
                    onClick={() => void applyTeams()}
                  >
                    {busy ? "Setting teams…" : "Set teams"}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="fv-btn outline sm"
                  disabled={busy}
                  onClick={() => setPending(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
    </>
  );

  const teamsSection =
    roster.length === 0 ? null : (
      <section className="fv-tm-section" aria-labelledby="fv-teams-h">
        <div className="fv-sechead">
          <div>
            <h2 className="fv-h2" id="fv-teams-h">
              Teams
            </h2>
            <div className="fv-sub">
              {shownTeams.length
                ? `${layoutText(inUseSizes)}${inSection}. These are the teams students see now.`
                : `No teams yet${inSection}.`}
            </div>
          </div>
          <div style={{ flex: 1 }} />
          {/* The builder: renames, moves, deletes and the earlier sets. Form
              teams draws a whole new arrangement; this edits the one there. */}
          {/* Every arrangement so far, one box each; a TF can look too. */}
          <button type="button" className="fv-btn outline sm" onClick={() => setShowHistory(true)}>
            <FIcon name="copy" size={15} />
            Team history
          </button>
          {canEdit ? (
            <button type="button" className="fv-btn outline sm" onClick={() => setBuilder(true)}>
              <FIcon name="edit" size={15} />
              Edit teams
            </button>
          ) : null}
        </div>
        {shownTeams.length ? (
          <div className="fv-tcards wide">
            {shownTeams.map((t) => (
              <TeamCard key={t.id} name={t.name} members={t.members} tag={tagOf(t)} />
            ))}
          </div>
        ) : (
          <div className="fv-emptybox">
            {canEdit
              ? `Press Form teams to draw teams from the ${plural(shownRoster.length, "student", "students")}${inSection || " on the roster"}. Nothing changes for students until you press Apply.`
              : `No teams have been formed yet${inSection}.`}
          </div>
        )}
        {mixed.length ? (
          <div className="fv-sub" role="status" style={{ marginTop: 10, lineHeight: 1.5, color: "var(--fv-amber)" }}>
            {mixed.length === 1
              ? `${mixed[0].name} has people from more than one section.`
              : `${plural(mixed.length, "team", "teams")} have people from more than one section: ${mixed
                  .slice(0, 8)
                  .map((t) => t.name)
                  .join(", ")}${mixed.length > 8 ? ", …" : ""}.`}{" "}
            {canEdit ? "Move them with Edit teams, or draw that section again with Form teams." : ""}
          </div>
        ) : null}
        {shownTeams.length && unseated.length ? (
          <div className="fv-sub" style={{ marginTop: 10, lineHeight: 1.5 }}>
            {plural(unseated.length, "student is", "students are")} on no team:{" "}
            {unseated
              .slice(0, 8)
              .map((s) => s.name)
              .join(", ")}
            {unseated.length > 8 ? `, and ${unseated.length - 8} more` : ""}.
          </div>
        ) : null}
        {ownActivities.length ? (
          <div className="fv-ownteams">
            <div className="fv-eyebrow" id="fv-own-h">
              Activities with their own teams
            </div>
            <ul aria-labelledby="fv-own-h">
              {ownActivities.map((a) => {
                const isLocked = locked.has(a.id);
                const sizes = (data.ownTeams?.get(a.id) ?? []).map((t) => t.members.length).filter((n) => n > 0);
                const why = "Marks are recorded on it, so it keeps the teams they were recorded with.";
                return (
                  <li key={a.id} className="fv-ownrow">
                    <span className="fv-ownrow-name">{activityLabel(a)}</span>
                    <span className="fv-badge secondary fv-num">{layoutText(sizes)}</span>
                    {isLocked ? (
                      <span className="fv-actopt-lock" role="img" aria-label="Locked" title={why}>
                        <FIcon name="lock" size={14} />
                      </span>
                    ) : null}
                    {canEdit ? (
                      <button
                        type="button"
                        className="fv-btn ghost sm"
                        disabled={busy || isLocked}
                        title={isLocked ? why : undefined}
                        onClick={() => void handBack(a)}
                      >
                        Use class teams
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </section>
    );

  return (
    <div className="fv-panel">
      <div className="fv-head">
        <div>
          <h1 className="fv-h1">Roster and teams</h1>
          <div className="fv-sub">
            {course.code ?? course.name} · {plural(roster.length, "student", "students")}
            {sections?.length ? ` in ${plural(sections.length, "section", "sections")}` : ""}. Teams are
            assigned by faculty; self-selection is not offered.
          </div>
        </div>
        <div style={{ flex: 1 }} />
        {canEdit ? (
          <div className="fv-headbtns">
            {/* Not while the roster is empty: the dropzone shows itself then,
                and a button claiming to open what is already open is worse
                than no button. */}
            {roster.length > 0 ? (
              <button
                type="button"
                className="fv-btn outline"
                aria-expanded={importOpen}
                onClick={toggleImport}
              >
                Add students
              </button>
            ) : null}
            <button
              type="button"
              className="fv-btn primary"
              aria-expanded={forming}
              disabled={roster.length === 0}
              title={
                roster.length === 0
                  ? "Nobody has joined yet — teams are formed from the roster, and the roster fills as students enter the code."
                  : undefined
              }
              onClick={toggleForming}
            >
              Form teams
            </button>
          </div>
        ) : null}
      </div>

      <FacultyError error={error} onClear={() => setError(null)} />

      <div className="fv-scroll">
        {formed ? (
          <div role="status" className="fv-statusbar">
            <span style={{ flex: 1 }}>{formed.text}</span>
            {formed.record ? (
              <button
                type="button"
                className="fv-btn outline sm"
                disabled={undoingForm}
                onClick={() => void undoForm()}
              >
                {undoingForm ? "Undoing…" : "Undo"}
              </button>
            ) : null}
            <button
              type="button"
              className="fv-iconbtn"
              style={{ width: 22, height: 22 }}
              aria-label="Hide"
              onClick={() => setFormed(null)}
            >
              <FIcon name="close" size={14} />
            </button>
          </div>
        ) : null}

        {handedBack ? (
          <div role="status" className="fv-statusbar">
            <span style={{ flex: 1 }}>{handedBack.text}</span>
            {handedBack.undo ? (
              <button type="button" className="fv-btn outline sm" disabled={busy} onClick={() => void undoHandBack()}>
                Undo
              </button>
            ) : null}
            <button
              type="button"
              className="fv-iconbtn"
              style={{ width: 22, height: 22 }}
              aria-label="Hide"
              onClick={() => setHandedBack(null)}
            >
              <FIcon name="close" size={14} />
            </button>
          </div>
        ) : null}

        {canEdit && lastImport ? (
          <ImportUndoBar
            last={lastImport}
            roster={roster}
            teams={teams}
            stale={importedOn.current === roster}
            onUndone={(result) => {
              setLastImport(null);
              setUndoNote(result);
              // The import's own "Added 4 students…" no longer describes the roster.
              setNote(null);
              onChanged();
            }}
            onRefresh={onChanged}
            onDismiss={() => setLastImport(null)}
          />
        ) : undoNote ? (
          <div role="status" className="fv-statusbar">
            <span style={{ flex: 1 }}>{undoNote}</span>
            <button
              type="button"
              className="fv-iconbtn"
              style={{ width: 22, height: 22 }}
              aria-label="Hide"
              onClick={() => setUndoNote(null)}
            >
              <FIcon name="close" size={14} />
            </button>
          </div>
        ) : null}

        {importOnTop ? (
          <section className="fv-card fv-cardpad fv-stack" aria-labelledby="fv-import-h">
            <div className="fv-sechead">
              <div>
                <h2 className="fv-h2" id="fv-import-h">
                  Add students
                </h2>
                <div className="fv-sub">
                  A class list, or names pasted one per line. Nothing is written until you confirm.
                </div>
              </div>
              <div style={{ flex: 1 }} />
              <button type="button" className="fv-btn ghost sm" onClick={toggleImport}>
                Done
              </button>
            </div>
            {importUi}
            {note ? <div className="fv-sub fv-note">{note}</div> : null}
          </section>
        ) : null}

        {/* One section at a time, or everyone. Over the teams and the roster
            both, because a section is the people and the teams they are on. */}
        {sections?.length && roster.length > 0 ? (
          <div className="fv-secbar" role="radiogroup" aria-label="Section shown">
            {[{ key: "all", name: "All sections", n: roster.length }, ...groups.map((g) => ({ key: g.key, name: g.name, n: g.students.length }))].map(
              (c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={section === c.key}
                  className={`fv-secchip${section === c.key ? " on" : ""}`}
                  onClick={() => setSectionAsked(c.key)}
                >
                  {c.name}
                  <span className="fv-secchip-n">{c.n}</span>
                </button>
              ),
            )}
          </div>
        ) : null}

        {forming && canEdit && roster.length > 0 ? (
          <FormTeams
            key={`${course.id}:${section}`}
            course={course}
            roster={roster}
            activities={activities}
            tfs={tfs}
            currentSetId={data.teamSetId ?? null}
            locked={locked}
            inUseSize={data.teamSetSize ?? null}
            log={data.teamLog ?? null}
            sections={sections ?? []}
            initialScope={section}
            teams={teams}
            activityTeams={(id) => teamsOf(data, id)}
            onApplied={(text, record) => {
              setForming(false);
              setFormed({ text, record });
              onChanged();
            }}
            onDiscard={() => setForming(false)}
            onError={onError}
          />
        ) : (
          teamsSection
        )}

        <section className="fv-card fv-cardpad" aria-labelledby="fv-roster-h">
          <div className="fv-sechead">
            <div>
              <h2 className="fv-h2" id="fv-roster-h">
                Roster
              </h2>
              <div className="fv-sub">
                {section === "all"
                  ? plural(roster.length, "student", "students")
                  : `${shownRoster.length} of ${plural(roster.length, "student", "students")} · ${sectionName.get(section) ?? ""}`}
                {notJoined > 0 ? ` · ${notJoined} not joined yet` : ""}
              </div>
            </div>
            <div style={{ flex: 1 }} />
            {/* Everything this page can do to the class list that is not the
                list itself. Each opens its panel under this line and closes
                whichever was open, so the first student stays near the top. */}
            <div className="fv-headbtns">
              {data.can.isOwner ? (
                <button
                  type="button"
                  className={`fv-btn ${panel === "code" ? "line" : "outline"} sm`}
                  aria-expanded={panel === "code"}
                  onClick={() => setPanel(panel === "code" ? null : "code")}
                >
                  <FIcon name="copy" size={15} />
                  Class code
                  {/* The one number worth carrying on the button: rows that were
                      typed in and that nobody has claimed by joining. */}
                  {notJoined > 0 ? <span className="fv-toolcount">{notJoined}</span> : null}
                </button>
              ) : null}

              {canEdit ? (
                <button
                  type="button"
                  className={`fv-btn ${panel === "sections" ? "line" : "outline"} sm`}
                  aria-expanded={panel === "sections"}
                  disabled={sections === null}
                  title={sections === null ? "Needs supabase/migrations/0069_sections.sql on the database." : undefined}
                  onClick={() => setPanel(panel === "sections" ? null : "sections")}
                >
                  <FIcon name="groups" size={15} />
                  Sections
                  {sections?.length && groups.some((g) => g.key === NO_SECTION) ? (
                    <span className="fv-toolcount" title="Students in no section yet">
                      {groups.find((g) => g.key === NO_SECTION)?.students.length}
                    </span>
                  ) : null}
                </button>
              ) : null}

              {gradesPanel ? (
                <button
                  type="button"
                  className={`fv-btn ${panel === "grades" ? "line" : "outline"} sm`}
                  aria-expanded={panel === "grades"}
                  onClick={() => setPanel(panel === "grades" ? null : "grades")}
                >
                  <FIcon name="fileUpload" size={15} />
                  Grades out
                </button>
              ) : null}

              {/* Last on the row and destructive-coloured, because it is the one
                  control here that can take a term of work with it. Hidden
                  while there is nobody to remove. */}
              {canEdit && roster.length > 0 ? (
                <button
                  type="button"
                  className="fv-btn outline sm"
                  style={{ color: "var(--fv-destructive)" }}
                  onClick={askToWipe}
                >
                  <FIcon name="close" size={15} />
                  Clear roster
                </button>
              ) : null}
            </div>
          </div>

          {/* A TF gets this screen too and must not see the code — and would not
              anyway, since course_invites has no read policy but the owner's. */}
          {data.can.isOwner && panel === "code" ? (
            <InviteCodeCard
              courseId={course.id}
              courseName={course.name}
              section={course.code}
              kind="student"
              waiting={notJoined}
            />
          ) : null}

          {panel === "grades" ? gradesPanel : null}

          {canEdit && sections && panel === "sections" ? (
            <SectionsPanel
              courseId={course.id}
              sections={sections}
              roster={roster}
              tfs={tfs}
              onChanged={onChanged}
              onError={onError}
            />
          ) : null}

          <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 14 }}>
            {shownRoster.map((s) => {
              const changed = rowDirty(s);
              // Emptying an address that IS there — not merely an empty box.
              // The button appears for a rename too now, and a student who has
              // no address yet was being offered a red "Clear" for a change
              // that does not touch their address at all.
              const cleared = dirty(s) && !draftFor(s).trim();
              // Read from the saved address, not the draft: this is a fact about
              // the row as it stands, and the write path refuses new ones.
              const alsoTF = s.email ? tfByEmail.get(s.email.toLowerCase()) : undefined;
              return (
                <div
                  key={s.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "5px 4px",
                    borderBottom: "1px solid var(--fv-neutral-200)",
                    flexWrap: "wrap",
                  }}
                >
                  <FAvatar name={s.name} tint={s.avatar_tint} size={22} />
                  {/* A name, until you put the cursor in it. Quiet on purpose:
                      the roster is a list of people to read, and renaming one
                      is a repair, not the thing you came to do. */}
                  {!canEdit ? (
                    <span
                      style={{
                        flex: "1 1 140px",
                        minWidth: 0,
                        fontSize: "var(--fv-xs)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {s.name}
                    </span>
                  ) : (
                    <input
                      className="fv-in quiet"
                      style={{
                        flex: "1 1 140px",
                        minWidth: 0,
                        height: 26,
                        padding: "0 6px",
                        fontSize: "var(--fv-xs)",
                      }}
                      aria-label={`Name for ${s.name}`}
                      value={nameDraftFor(s)}
                      disabled={busy}
                      onChange={(e) => editName(s.id, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void commitRow(s);
                        if (e.key === "Escape") {
                          setArmedClear(null);
                          dropDraft(s.id);
                        }
                      }}
                    />
                  )}

                  {!canEdit ? (
                    <span
                      style={{
                        width: 208,
                        flex: "none",
                        fontSize: "var(--fv-2xs)",
                        color: s.email ? "var(--fv-muted)" : "var(--fv-amber)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {s.email ?? "no address — cannot be matched"}
                    </span>
                  ) : (
                  <input
                    className="fv-in"
                    style={{
                      width: 208,
                      flex: "none",
                      height: 26,
                      padding: "0 8px",
                      fontSize: "var(--fv-2xs)",
                    }}
                    type="email"
                    placeholder="no address — cannot be matched"
                    aria-label={`Email for ${s.name}`}
                    value={draftFor(s)}
                    disabled={busy}
                    onChange={(e) => {
                      if (armedClear === s.id) setArmedClear(null);
                      editEmail(s.id, e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void commitRow(s);
                      if (e.key === "Escape") {
                        setArmedClear(null);
                        dropDraft(s.id);
                      }
                    }}
                  />
                  )}
                  {canEdit && changed ? (
                    <button
                      type="button"
                      className="fv-btn sm"
                      style={{
                        height: 22,
                        padding: "0 8px",
                        flex: "none",
                        color: cleared ? "var(--fv-destructive)" : "var(--fv-navy-700)",
                      }}
                      disabled={busy}
                      onClick={() => void commitRow(s)}
                    >
                      {armedClear === s.id ? "Clear it?" : cleared ? "Clear" : "Save"}
                    </button>
                  ) : null}

                  {/* The account only exists once the student signs up under
                      that address, so the row has to say which state it is in. */}
                  {s.user_id ? (
                    roles.get(s.user_id) === "faculty" ? (
                      // Their account says Faculty but they are on a student
                      // roster: "Faculty" is the default button at sign-up, so
                      // this is the common wrong pick and it strands them in an
                      // empty gradebook. Say so where it is visible, and offer
                      // the fix rather than a support conversation.
                      <button
                        type="button"
                        className="fv-btn outline sm"
                        style={{ flex: "none", color: "var(--fv-amber)" }}
                        disabled={roleBusy === s.user_id}
                        onClick={() => void fixRole(s.user_id as string, "student")}
                        title={
                          "This account signed up as Faculty, so it opens an empty gradebook " +
                          "instead of this course. Switch it to a student account."
                        }
                      >
                        {roleBusy === s.user_id ? "Switching…" : "Signed up as faculty — fix"}
                      </button>
                    ) : (
                      <span
                        className="fv-badge"
                        style={{ flex: "none", color: "var(--fv-emerald)" }}
                        title="This student has signed in and claimed their row."
                      >
                        signed in
                      </span>
                    )
                  ) : null}

                  {/* Whichever screen made the overlap, it surfaces here: this
                      compares the two rosters on render rather than guarding one
                      write, so a row added from the TFs side shows it too. */}
                  {alsoTF ? (
                    <span
                      className="fv-badge"
                      style={{ flex: "none", color: "var(--fv-amber)" }}
                      title={
                        `${alsoTF} is on this course's TF roster under the same address. At sign-in ` +
                        `the TF list wins: they get the teaching-fellow view of this course — ` +
                        `everyone's submissions, and grading if TFs may grade — and this row is ` +
                        `never claimed, so it sits on a team and counts as ungraded forever. If ` +
                        `they are a student here, take them off the TF roster: that is what grants ` +
                        `the access, and removing this row alone leaves it.`
                      }
                    >
                      also a TF
                    </span>
                  ) : null}

                  {/* Their section. Changing it moves nobody between teams:
                      a team left with two sections on it is said above. */}
                  {!sections?.length ? null : canEdit ? (
                    <select
                      className={`fv-select fv-rowselect${sectionKey(s, known) === NO_SECTION ? " unset" : ""}`}
                      aria-label={`Section for ${s.name}`}
                      value={sectionKey(s, known)}
                      disabled={busy || sectionBusy}
                      onChange={(e) => void moveToSection(s, e.target.value === NO_SECTION ? null : e.target.value)}
                    >
                      <option value={NO_SECTION}>No section</option>
                      {sections.map((sec) => (
                        <option key={sec.id} value={sec.id}>
                          {sec.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span style={{ fontSize: "var(--fv-2xs)", color: "var(--fv-muted)", whiteSpace: "nowrap" }}>
                      {sectionName.get(sectionKey(s, known)) ?? "No section"}
                    </span>
                  )}

                  <span
                    style={{
                      fontSize: "var(--fv-2xs)",
                      color: "var(--fv-muted)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {teamOf.get(s.id) ?? "no team"}
                  </span>

                  {data.teamLog ? (
                    <button
                      type="button"
                      className="fv-teamlog-btn"
                      aria-expanded={logOpen.has(s.id)}
                      aria-controls={`fv-teamlog-${s.id}`}
                      aria-label={`Teammates so far for ${s.name}`}
                      onClick={() => toggleLog(s.id)}
                    >
                      Teammates so far
                    </button>
                  ) : null}

                  {!canEdit ? null : armedRemove === s.id ? (
                    <button
                      type="button"
                      className="fv-btn sm"
                      style={{
                        height: 22,
                        padding: "0 8px",
                        flex: "none",
                        color: "var(--fv-destructive)",
                      }}
                      disabled={busy}
                      onClick={() => void drop(s)}
                      onBlur={() => {
                        setArmedRemove(null);
                        setRemoveCost(null);
                      }}
                      title={removeCost ?? undefined}
                    >
                      {removeCost ? "Remove and delete their work?" : "Remove?"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="fv-iconbtn"
                      style={{ width: 22, height: 22, flex: "none" }}
                      aria-label={`Remove ${s.name}`}
                      disabled={busy}
                      onClick={() => {
                        setArmedRemove(s.id);
                        setRemoveCost(null);
                        void countWorkForStudent(s.id)
                          .then((n) =>
                            setRemoveCost(
                              n === 0
                                ? null
                                : `${n} submission${n === 1 ? "" : "s"} of theirs will be deleted too.`,
                            ),
                          )
                          .catch(() => setRemoveCost(null));
                      }}
                    >
                      <FIcon name="close" size={15} />
                    </button>
                  )}

                  {history && logOpen.has(s.id) ? (
                    <div className="fv-teamlog" id={`fv-teamlog-${s.id}`}>
                      {history.stintsOf.get(s.id)?.length ? (
                        <ul>
                          {history.stintsOf.get(s.id)?.map((entry) => (
                            <li key={stintKey(entry)}>
                              {stintText(entry, nameOf)}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        "No teams yet."
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {/* An empty roster used to mean "you have not done the import yet",
                and Kelly would sit waiting on herself. Names now arrive on
                their own, so the first thing this says is that there is nothing
                to wait for; the import is offered second, as the thing it now
                is. */}
            {roster.length === 0 ? (
              <div className="fv-sub" style={{ padding: "10px 4px", lineHeight: 1.5 }}>
                {canEdit
                  ? "No students yet. Names appear here as students enter the class code — you do not have to add anyone first. Drop a class list below to put the names in place before they join, and if it carries a team number the teams are made at the same time."
                  : "No students yet. Names appear here as students enter the class code."}
              </div>
            ) : null}
          </div>

          {withoutEmail > 0 ? (
            <div className="fv-sub" style={{ margin: "0 4px 12px", lineHeight: 1.5 }}>
              {plural(withoutEmail, "student has", "students have")} no address — a row added by
              name only. The class code still gets them in, but nothing ties their account to this
              row, so they arrive as a second one and this stays here unclaimed. Fill the address
              in, or delete the row and let their own join make it.
            </div>
          ) : null}

          {/* An empty roster IS the importer: the names are what this page is
              waiting for, so the drop zone is where the list would be. */}
          {canEdit && roster.length === 0 ? importUi : null}

          {/* Outside the import panel, not inside it: notes come from the email
              field too, and every refusal from commitRow — a malformed
              address, one already on another row, a TF's — used to be set into
              state and then never rendered, so pressing Enter looked like it
              had simply done nothing. */}
          {note && !importOnTop ? <div className="fv-sub fv-note">{note}</div> : null}
        </section>
      </div>

      {/* ASKED TWICE, and the two questions are not the same question. The
          first is the cost — how many students, how much of their work, and
          what survives — and it is there to be read. The second has nothing
          left to read, because by then the only thing still worth checking is
          whether the press was meant. Cancel holds the focus in both. */}
      {wiping === "asked" ? (
        <ConfirmDialog
          title={`Remove all ${plural(roster.length, "student", "students")} from the roster?`}
          body={
            <>
              <p style={{ margin: 0, lineHeight: 1.6 }}>{wipeCostLine(wipeCost, wipeCountFailed)}</p>
              <p style={{ margin: "8px 0 0", lineHeight: 1.6 }}>
                The teams stay, empty — team photos, team recordings and team scores belong to the
                team and survive this. Re-import your class list and everyone lands back on the
                team it gives them. The class code still works, so anyone can join again.
              </p>
            </>
          }
          confirmLabel={`Remove all ${plural(roster.length, "student", "students")}`}
          busy={busy}
          onConfirm={() => setWiping("sure")}
          onCancel={stopWiping}
        />
      ) : null}

      {wiping === "sure" ? (
        <ConfirmDialog
          title="Sure? This cannot be undone."
          body={
            <p style={{ margin: 0, lineHeight: 1.6 }}>
              {plural(roster.length, "student", "students")}
              {wipeCost?.work ? ` and ${plural(wipeCost.work, "mark", "marks")}` : ""} on{" "}
              {course.code ?? course.name} — gone, with no copy anywhere.
            </p>
          }
          confirmLabel="Yes, clear the roster"
          busy={busy}
          onConfirm={() => void wipeRoster()}
          onCancel={stopWiping}
        />
      ) : null}
    </div>
  );
}
