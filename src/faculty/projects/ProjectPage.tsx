"use client";

// One project: every team, and a dot for each of its graders — green when
// they've marked their grading done, amber while they're on it, hollow when
// nobody has started. A team's score is its categories averaged over the done
// gradings. Press a team for its graders; press a dot to go straight to that
// grader's sheet.
//
// A project with a measured category (0062) has a second tab beside the
// teams: its leaderboard (Leaderboard.tsx), which a TF leaves up on the big
// screen. That tab is only the board — the title stays, the buttons and the
// "Out of" line go, since none of them are for the room.
//
// Releasing (0063) is the instructor's: it lets each student see their own
// team's scores and the graders' reasons on their Projects tab, never who
// graded. Everyone on the staff sees whether it's out, beside "Out of". On a
// video activity (0066) the same button also puts each member's grade in the
// gradebook, so the dialog says that too.
//
// A project that takes a video (0065) lists its teams as a table instead, from
// this grader's side: each team's video, whether it is graded, ready to grade,
// being watched by the AI or still waiting for its video, and its score, with
// "Grade next" opening the first team that is ready. While the list is open,
// and until results are released, it drafts one at a time every team that has
// a video, no draft about it and a grading slot not yet done (drafts.ts), so a
// team is usually drafted by the time a grader opens it.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TeamWithMembers } from "@/checkins/types";
import { downloadCsv } from "../exportTerm";
import {
  fmt,
  graderLabel,
  gradingOf,
  isMeasured,
  outOf,
  progressOf,
  resultsRows,
  scoresOf,
  slotsFor,
  stateOf,
  teamResult,
  toProjectCsv,
} from "@/projects/model";
import type { ProjectSnapshot } from "@/projects/types";
import { useAiOn, useDraftQueue, useDraftsRunning, type QueuedVideo } from "@/projects/drafts";
import {
  fmtClock,
  needsDraft,
  nextToGrade,
  teamRows,
  watchingLabel,
  type DraftIndex,
  type ProjectAiReview,
  type TeamRow,
  type VideoIndex,
} from "@/projects/video";
import { ConfirmDialog } from "../ConfirmDialog";
import { FIcon } from "../icons";
import { fmtDay } from "../teameval/format";
import { Leaderboard } from "./Leaderboard";
import { TopBar } from "./TopBar";

/** A video activity that students can't see yet. */
export interface HiddenFromStudents {
  /** Open it to them. Absent for someone who may not. */
  open?: () => void;
  opening: boolean;
}

/** One thing a project needs before it can be used: there, or still to do. */
function SetupRow({
  done,
  label,
  line,
  action,
}: {
  done: boolean;
  label: string;
  line: string;
  action?: { label: string; go: () => void; busy?: boolean };
}) {
  return (
    <li className={`pj-setuprow${done ? " done" : ""}`}>
      <span className="pj-setupmark" role="img" aria-label={done ? "Done" : "To do"}>
        {done ? (
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
            <path d="M2.5 6.2l2.4 2.4 4.6-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : null}
      </span>
      <span className="pj-setuptext">
        <span className="pj-setuplabel">{label}</span>
        <span className="pj-setupline">{line}</span>
      </span>
      {action ? (
        <button type="button" className="fv-btn outline sm" disabled={action.busy} onClick={action.go}>
          {action.label}
        </button>
      ) : null}
    </li>
  );
}

const STATE_WORD = { empty: "not started", started: "in progress", done: "done" } as const;

/** What the project page can do about its teams while nothing is graded. */
export interface TeamsControl {
  /** Open Form teams on Roster and teams, this project already ticked. */
  onForm: () => void;
  /** Put it back on the class's teams. Present while it has its own. */
  onClassTeams?: () => void;
  /** The set it just left for the class's, and the way back to it. */
  again?: { name: string; onAgain: () => void };
  busy?: boolean;
}

export function ProjectPage({
  snap,
  teams,
  canEdit,
  canGrade = canEdit,
  canRelease,
  postsGrades,
  ownTeams,
  fixedToOtherSet,
  teamsControl,
  board,
  onBoard,
  backLabel,
  onBack,
  onEdit,
  onTeam,
  onGrade,
  onRelease,
  onError,
  hidden,
  videos,
  drafts,
  me,
  onRubric,
  onLedger,
  onGradeTeam,
  onDrafted,
}: {
  snap: ProjectSnapshot;
  teams: TeamWithMembers[];
  canEdit: boolean;
  /**
   * May grade this course (can.grade): only then does the list ask for AI
   * drafts. Without it, the instructor's canEdit, since the instructor always grades.
   */
  canGrade?: boolean;
  /** May release results to students: the instructor on a project fair (0063). */
  canRelease: boolean;
  /** Releasing also posts each member's grade to the gradebook: a video activity (0066). */
  postsGrades: boolean;
  /** The name of the set it grades when that set is its own (0073), or null when it has none. */
  ownTeams?: string | null;
  /** Its grades are on a team set the class has since moved on from. */
  fixedToOtherSet: boolean;
  /**
   * Its teams can still change (no grade yet) and this person may form teams:
   * the way to Form teams with this project ticked, and, with teams of its
   * own, back to the class's. Absent otherwise.
   */
  teamsControl?: TeamsControl | null;
  /** The Leaderboard tab is open (on the URL, so a reload keeps it). */
  board: boolean;
  onBoard: (open: boolean) => void;
  backLabel: string;
  onBack: () => void;
  onEdit: () => void;
  onTeam: (teamId: string) => void;
  onGrade: (teamId: string, slot: number) => void;
  /** Release the results, or hide them; done when the page under it shows the change. */
  onRelease: (on: boolean) => Promise<void>;
  onError: (e: unknown) => void;
  /** A video activity students can't see yet, and the instructor's way to open it. */
  hidden?: HiddenFromStudents;
  /** A project that takes a video: which teams have one. Null until read, and always on any other project. */
  videos: VideoIndex | null;
  /** Which teams have a kept AI draft. Null until read (or when it couldn't be), and on any other project. */
  drafts: DraftIndex | null;
  /** The signed-in grader's name, for which slot is theirs. "" when unknown. */
  me: string;
  /** Open the project's Rubric page. */
  onRubric: () => void;
  /** Open the ledger of what students did in their workspaces (0074). Absent on a video activity, which has none. */
  onLedger?: () => void;
  /** Grade a team: this grader's slot on it, or the team's page when every slot is someone else's. */
  onGradeTeam: (teamId: string) => void;
  /** A draft landed for a team. */
  onDrafted: (teamId: string, review: ProjectAiReview) => void;
}) {
  const { project, categories } = snap;
  const total = outOf(categories);
  const video = project.takes_video;
  /** Each student hands in alone (0072): the rows are students, in teams of one. */
  const solo = project.individual;
  const prog = useMemo(
    () => progressOf(snap.gradings, project, teams.map((t) => t.id)),
    [snap.gradings, project, teams],
  );

  const measured = categories.filter(isMeasured);
  const showBoard = board && measured.length > 0;
  // More than one measured category: the board ranks one at a time.
  const [rankBy, setRankBy] = useState<string | null>(null);
  const ranked = measured.find((c) => c.id === rankBy) ?? measured[0];

  // Full screen: the browser's own where it has one, which hides its toolbars
  // too; the board covers the app regardless, so a browser without it (an
  // iPhone's) still gets the board and nothing else.
  const boxRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const enterFull = () => {
    setFull(true);
    void boxRef.current?.requestFullscreen?.().catch(() => undefined);
  };
  const exitFull = useCallback(() => {
    setFull(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!full) return;
    // Escape leaves the browser's full screen by itself; this hears that, and
    // takes Escape where there's only the cover.
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitFull();
    };
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("keydown", onKey);
    };
  }, [full, exitFull]);
  // Leaving the page leaves full screen with it.
  useEffect(
    () => () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    },
    [],
  );
  if (full && !showBoard) setFull(false);

  // A project that takes a video: each team as this grader sees it, once the
  // videos are read. Any other project asks nothing here: useAiOn(false) never
  // asks the route, and the queue never starts.
  const aiOn = useAiOn(video);
  const watching = useDraftsRunning(project.id);
  const rows = useMemo(
    () => (video && videos ? teamRows(snap, teams, videos, watching, me) : null),
    [video, videos, snap, teams, watching, me],
  );
  const next = rows ? nextToGrade(rows) : null;
  const nextName = next ? teams.find((t) => t.id === next.teamId)?.name : undefined;
  const released = Boolean(project.released_at);
  /** Every grading slot on the team is done: no grader is left to use a draft. */
  const allDone = (teamId: string) =>
    slotsFor(project, snap.gradings, teamId).every((slot) => Boolean(gradingOf(snap.gradings, teamId, slot)?.done_at));
  const toDraft: QueuedVideo[] =
    videos && drafts && !released
      ? teams.flatMap((t) => {
          const path = videos.get(t.id)?.path;
          return path && needsDraft(t.id, videos, drafts) && !allDone(t.id) ? [{ teamId: t.id, path }] : [];
        })
      : [];
  useDraftQueue(
    project.id,
    toDraft,
    video && aiOn === true && canGrade && categories.length > 0 && drafts !== null,
    onDrafted,
  );

  // Releasing asks first — students see it the moment it's out. Hiding doesn't.
  const [askRelease, setAskRelease] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const release = async (on: boolean) => {
    setReleasing(true);
    try {
      await onRelease(on);
    } catch (e) {
      onError(e);
    } finally {
      setReleasing(false);
      setAskRelease(false);
    }
  };
  /** Teams nobody has finished grading: their students will see nothing yet. */
  const ungraded = teams.filter((t) => !snap.gradings.some((g) => g.team_id === t.id && g.done_at)).length;
  const releaseLine = released
    ? `Results released to students ${fmtDay(project.released_at) ?? ""}`.trim()
    : "Results not released to students";

  /** The top bar's buttons: today's small ones, or full-size touch targets on a video project. */
  const size = video ? "pj-tt-act" : "sm";

  // Until it has a rubric and teams there is nothing here to grade, so the
  // page is the list of what it still needs — in place of a line about each.
  const settingUp = categories.length === 0 || teams.length === 0;
  const notes = (
    <>
      {settingUp ? (
        <section className="fv-card pj-setup" aria-label="Setting up">
          <h2 className="pj-setuptitle">{postsGrades ? "Before students hand in" : "Before grading"}</h2>
          <ul className="pj-setuplist">
            <SetupRow
              done={categories.length > 0}
              label="Rubric"
              line={
                categories.length
                  ? `${categories.length} ${categories.length === 1 ? "category" : "categories"}`
                  : "None yet"
              }
              action={categories.length === 0 && canEdit ? { label: "Add rubric", go: onRubric } : undefined}
            />
            <SetupRow
              done={teams.length > 0}
              label={solo ? "Roster" : "Teams"}
              line={
                solo
                  ? teams.length
                    ? `${teams.length} ${teams.length === 1 ? "student" : "students"}`
                    : "None yet"
                  : teams.length
                    ? `${teams.length} ${teams.length === 1 ? "team" : "teams"}`
                    : "None yet"
              }
            />
            {postsGrades ? (
              <SetupRow
                done={!hidden}
                label="Students"
                line={hidden ? "Hidden from students" : "Open to students"}
                action={
                  hidden?.open
                    ? { label: hidden.opening ? "Opening…" : "Open to students", go: hidden.open, busy: hidden.opening }
                    : undefined
                }
              />
            ) : null}
          </ul>
        </section>
      ) : hidden ? (
        <div className="pj-note pj-clash" role="note">
          <span>
            <strong>Hidden from students.</strong>
          </span>
          {hidden.open ? (
            <button type="button" className="fv-btn primary sm" disabled={hidden.opening} onClick={hidden.open}>
              <FIcon name="eye" size={14} /> {hidden.opening ? "Opening…" : "Open to students"}
            </button>
          ) : null}
        </div>
      ) : null}
      {ownTeams ? (
        <div className="pj-note pj-own" role="note">
          <FIcon name="groups" size={15} />
          <span className="pj-own-name">
            <strong>Own teams</strong> · {ownTeams}
          </span>
          {teamsControl ? (
            <span className="pj-own-acts">
              <button type="button" className="fv-btn sm" disabled={teamsControl.busy} onClick={teamsControl.onForm}>
                Change teams
              </button>
              {teamsControl.onClassTeams ? (
                <button
                  type="button"
                  className="fv-btn ghost sm"
                  disabled={teamsControl.busy}
                  onClick={teamsControl.onClassTeams}
                >
                  Use class teams
                </button>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : fixedToOtherSet && !solo ? (
        <div className="pj-note" role="note">
          <FIcon name="groups" size={15} />
          <span>
            Graded with an earlier set of teams.
          </span>
        </div>
      ) : teamsControl && !solo ? (
        <div className="pj-note pj-own" role="note">
          <FIcon name="groups" size={15} />
          <span className="pj-own-name">
            <strong>Class teams</strong>
          </span>
          <span className="pj-own-acts">
            <button type="button" className="fv-btn sm" disabled={teamsControl.busy} onClick={teamsControl.onForm}>
              Form teams
            </button>
            {teamsControl.again ? (
              <button
                type="button"
                className="fv-btn ghost sm"
                disabled={teamsControl.busy}
                onClick={teamsControl.again.onAgain}
              >
                Use {teamsControl.again.name} again
              </button>
            ) : null}
          </span>
        </div>
      ) : null}
    </>
  );

  const exportCsv = () =>
    downloadCsv(
      `${project.title.replace(/[^\w\- ]+/g, "").trim() || "project"} - results.csv`,
      toProjectCsv(resultsRows(snap, teams)),
    );

  return (
    <div className="fv-panel te-fac pj">
      {showBoard ? (
        <TopBar onBack={onBack} label={backLabel} title={project.title} />
      ) : (
        <TopBar
          onBack={onBack}
          label={backLabel}
          title={project.title}
          sub={
            video ? (
              <span className={`pj-tt-line${released ? " pj-released" : ""}`}>{releaseLine}</span>
            ) : (
              <>
                Out of {total} · <span className={released ? "pj-released" : undefined}>{releaseLine}</span>
              </>
            )
          }
        >
          {onLedger ? (
            <button type="button" className={`fv-btn outline ${size}`} onClick={onLedger}>
              Ledger
            </button>
          ) : null}
          <button type="button" className={`fv-btn outline ${size}`} onClick={exportCsv} disabled={!teams.length}>
            Download results
          </button>
          {canRelease ? (
            <button
              type="button"
              // On a video project "Grade next" is the one primary button.
              className={`fv-btn ${released || video ? "outline" : "primary"} ${size}`}
              disabled={releasing}
              onClick={() => (released ? void release(false) : setAskRelease(true))}
            >
              <FIcon name={released ? "eyeOff" : "eye"} size={14} />
              {released ? "Hide results" : "Release results"}
            </button>
          ) : null}
          {canEdit ? (
            <button type="button" className={`fv-btn outline ${size}`} onClick={onEdit}>
              <FIcon name="edit" size={14} /> Edit
            </button>
          ) : null}
          {video && canEdit ? (
            <button type="button" className={`fv-btn outline ${size}`} onClick={onRubric}>
              Rubric
            </button>
          ) : null}
          {next && nextName !== undefined ? (
            <button type="button" className={`fv-btn primary ${size}`} onClick={() => onGradeTeam(next.teamId)}>
              Grade next: {nextName}
            </button>
          ) : null}
        </TopBar>
      )}

      {measured.length ? (
        <div className="pj-tabs">
          <div className="fv-seg pj-tabseg" role="tablist" aria-label="Show">
            <button
              type="button"
              role="tab"
              aria-selected={!showBoard}
              className={showBoard ? "" : "on"}
              onClick={() => onBoard(false)}
            >
              Teams
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={showBoard}
              className={showBoard ? "on" : ""}
              onClick={() => onBoard(true)}
            >
              Leaderboard
            </button>
          </div>
          {showBoard && measured.length > 1 ? (
            <div className="fv-seg pj-tabseg" role="group" aria-label="Rank by">
              {measured.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={c.id === ranked.id}
                  className={c.id === ranked.id ? "on" : ""}
                  onClick={() => setRankBy(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>
          ) : null}
          {showBoard ? (
            <button
              type="button"
              className="pj-lbfull"
              aria-label="Full screen"
              title="Full screen"
              onClick={enterFull}
            >
              <FIcon name="expand" size={17} />
            </button>
          ) : null}
        </div>
      ) : null}

      {showBoard ? (
        <Leaderboard snap={snap} teams={teams} category={ranked} full={full} boxRef={boxRef} onExit={exitFull} />
      ) : video ? (
        <>
          {rows && teams.length ? <TeamCounts rows={rows} /> : null}
          {notes}
          {teams.length === 0 ? null : !rows ? (
            <div>Loading videos…</div>
          ) : (
            <div className="fv-scroll">
              <div className="pj-tt-card">
                <table className="pj-tt">
                  <thead>
                    <tr>
                      <th scope="col" className="pj-tt-teamcol">
                        {solo ? "Student" : "Team"}
                      </th>
                      <th scope="col" className="pj-tt-lencol">
                        Video
                      </th>
                      <th scope="col" className="pj-tt-statuscol">
                        Status
                      </th>
                      <th scope="col" className="pj-tt-scorecol">
                        Score
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => {
                      const t = teams[i];
                      const length = videos?.get(t.id)?.duration_s;
                      const r = teamResult(snap, t.id);
                      return (
                        <tr key={t.id} className={row.teamId === next?.teamId ? "next" : undefined}>
                          <th scope="row">
                            <button type="button" className="pj-tt-team" onClick={() => onTeam(t.id)}>
                              <span className="pj-tt-name">{t.name}</span>
                              {solo ? null : (
                                <span className="pj-tt-members">
                                  {t.members.length ? t.members.map((m) => m.name).join(", ") : "No members"}
                                </span>
                              )}
                            </button>
                          </th>
                          <td className="pj-tt-len">{length && length > 0 ? fmtClock(length) : ""}</td>
                          <td>
                            <Status row={row} team={t.name} length={length} onGrade={() => onGradeTeam(t.id)} />
                          </td>
                          <td className="pj-tt-score">{r.total === null ? "" : `${fmt(r.total)} / ${total}`}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="pj-summary">
            <span>
              <b>{prog.teamsComplete}</b> of {teams.length} {solo ? "students" : "teams"} done
            </span>
          </div>

          {notes}

          <div className="fv-scroll">
            {teams.length === 0 ? null : (
              <ul className="pj-teams" aria-label="Teams">
                {teams.map((t) => {
                  const slots = slotsFor(project, snap.gradings, t.id);
                  const r = teamResult(snap, t.id);
                  return (
                    <li key={t.id} className="fv-card pj-teamrow">
                      <button type="button" className="pj-teamopen" onClick={() => onTeam(t.id)}>
                        <span className="pj-teamname">{t.name}</span>
                        <span className="pj-members">
                          {t.members.length ? t.members.map((m) => m.name).join(", ") : "No members"}
                        </span>
                      </button>
                      <div className="pj-chips">
                        {slots.map((slot) => {
                          const g = gradingOf(snap.gradings, t.id, slot);
                          const state = stateOf(g, scoresOf(snap.scores, t.id, slot));
                          const who = graderLabel(g, slot);
                          return (
                            <button
                              key={slot}
                              type="button"
                              className={`pj-chip ${state}`}
                              title={`${who}: ${STATE_WORD[state]}`}
                              aria-label={`${t.name}, ${who}: ${STATE_WORD[state]}`}
                              onClick={() => onGrade(t.id, slot)}
                            >
                              <span className={`pj-dot ${state}`} />
                              <span className="pj-chipname">{g?.grader_name.trim() || `G${slot}`}</span>
                            </button>
                          );
                        })}
                      </div>
                      <span
                        className={`pj-teamscore${r.total === null ? " none" : ""}`}
                        title={r.total === null ? "No grader is done yet" : `Average of ${r.graders}`}
                      >
                        {r.total === null ? (
                          "—"
                        ) : (
                          <>
                            {fmt(r.total)}
                            <span className="pj-outof"> / {total}</span>
                          </>
                        )}
                      </span>
                      <FIcon name="chevronRight" size={16} />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}

      {askRelease ? (
        <ConfirmDialog
          title={`Release ${project.title} results to students?`}
          body={
            <>
              Students see the rubric, their {solo ? "own" : "team’s"} scores and each reason &mdash; not who gave it. Only
              gradings marked done are shown.
              {postsGrades
                ? solo
                  ? ` Each also gets their score, out of ${total}, in the gradebook.`
                  : ` Each member also gets the team's score, out of ${total}, in the gradebook.`
                : null}
              {ungraded > 0 ? (
                <>
                  {" "}
                  <strong>
                    {ungraded} of {teams.length}{" "}
                    {solo ? (teams.length === 1 ? "student" : "students") : teams.length === 1 ? "team" : "teams"}{" "}
                    {ungraded === 1 ? "has" : "have"} no grading done yet
                  </strong>
                  ; {solo ? "they" : ungraded === 1 ? "its students" : "their students"} will see that nothing is graded.
                </>
              ) : null}{" "}
              You can hide them again.
            </>
          }
          confirmLabel="Release results"
          busy={releasing}
          busyLabel="Releasing…"
          tone="primary"
          onConfirm={() => void release(true)}
          onCancel={() => setAskRelease(false)}
        />
      ) : null}
    </div>
  );
}

/** "3 of 19 graded", with its bar, and how many of the rest are ready or still waiting for a video. */
function TeamCounts({ rows }: { rows: TeamRow[] }) {
  const graded = rows.filter((r) => r.status === "graded").length;
  const ready = rows.filter((r) => r.status === "ready" || r.status === "watching").length;
  const waiting = rows.filter((r) => r.status === "waiting").length;
  return (
    <div className="pj-tt-progress">
      <div className="pj-tt-counts">
        <span>
          <b>
            {graded} of {rows.length}
          </b>{" "}
          graded
        </span>
        <span>
          {ready} ready · {waiting} waiting for a video
        </span>
      </div>
      <span className="pj-tt-bar" aria-hidden="true">
        <span style={{ width: `${(100 * graded) / rows.length}%` }} />
      </span>
    </div>
  );
}

/** A team's status, in words: colour only ever repeats what the words say. */
function Status({
  row,
  team,
  length,
  onGrade,
}: {
  row: TeamRow;
  team: string;
  length: number | null | undefined;
  onGrade: () => void;
}) {
  switch (row.status) {
    case "graded":
      return <span className="pj-tt-graded">Graded</span>;
    case "ready":
      return (
        <button type="button" className="pj-tt-ready" aria-label={`Ready to grade: ${team}`} onClick={onGrade}>
          Ready to grade
        </button>
      );
    case "watching":
      return <span>{watchingLabel(length)}</span>;
    case "waiting":
      return <span>Waiting for their video</span>;
  }
}
