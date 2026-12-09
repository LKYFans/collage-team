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
// graded. Everyone on the staff sees whether it's out, beside "Out of".
//
// A weighted rubric (0067) shows each team's percentage instead of its
// points, and a team any done grader found short of a requirement says how
// many, so the panel's chair sees it from the list.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TeamWithMembers } from "@/checkins/types";
import { setProjectReleased } from "@/projects/data";
import { downloadCsv } from "../exportTerm";
import {
  fmt,
  fmtPercent,
  graderLabel,
  isCheck,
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
  weightsOf,
} from "@/projects/model";
import type { Project, ProjectSnapshot } from "@/projects/types";
import { ConfirmDialog } from "../ConfirmDialog";
import { FIcon } from "../icons";
import { fmtDay } from "../teameval/format";
import { Leaderboard } from "./Leaderboard";
import { TopBar } from "./TopBar";

const STATE_WORD = { empty: "not started", started: "in progress", done: "done" } as const;

export function ProjectPage({
  snap,
  teams,
  canEdit,
  canRelease,
  fixedToOtherSet,
  board,
  onBoard,
  onBack,
  onEdit,
  onTeam,
  onGrade,
  onReleased,
  onError,
}: {
  snap: ProjectSnapshot;
  teams: TeamWithMembers[];
  canEdit: boolean;
  /** Only the instructor releases results to students (0063). */
  canRelease: boolean;
  /** Its grades are on a team set the class has since moved on from. */
  fixedToOtherSet: boolean;
  /** The Leaderboard tab is open (on the URL, so a reload keeps it). */
  board: boolean;
  onBoard: (open: boolean) => void;
  onBack: () => void;
  onEdit: () => void;
  onTeam: (teamId: string) => void;
  onGrade: (teamId: string, slot: number) => void;
  /** The project as it is after releasing or hiding its results. */
  onReleased: (project: Project) => void;
  onError: (e: unknown) => void;
}) {
  const { project, categories } = snap;
  const total = outOf(categories);
  const weighted = weightsOf(categories) !== null;
  const checks = categories.filter(isCheck);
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

  // Releasing asks first — students see it the moment it's out. Hiding doesn't.
  const released = Boolean(project.released_at);
  const [askRelease, setAskRelease] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const release = async (on: boolean) => {
    setReleasing(true);
    try {
      onReleased(await setProjectReleased(project.id, on));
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

  const exportCsv = () =>
    downloadCsv(
      `${project.title.replace(/[^\w\- ]+/g, "").trim() || "project"} - results.csv`,
      toProjectCsv(resultsRows(snap, teams)),
    );

  return (
    <div className="fv-panel te-fac pj">
      {showBoard ? (
        <TopBar onBack={onBack} label="Back to projects" title={project.title} />
      ) : (
        <TopBar
          onBack={onBack}
          label="Back to projects"
          title={project.title}
          sub={
            <>
              {weighted ? `Weighted percentage (out of ${total} points)` : `Out of ${total}`} ·{" "}
              <span className={released ? "pj-released" : undefined}>{releaseLine}</span>
            </>
          }
        >
          <button type="button" className="fv-btn outline sm" onClick={exportCsv} disabled={!teams.length}>
            Download results
          </button>
          {canRelease ? (
            <button
              type="button"
              className={`fv-btn ${released ? "outline" : "primary"} sm`}
              disabled={releasing}
              onClick={() => (released ? void release(false) : setAskRelease(true))}
            >
              <FIcon name={released ? "eyeOff" : "eye"} size={14} />
              {released ? "Hide results" : "Release results"}
            </button>
          ) : null}
          {canEdit ? (
            <button type="button" className="fv-btn outline sm" onClick={onEdit}>
              <FIcon name="edit" size={14} /> Edit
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
      ) : (
        <>
          <div className="pj-summary">
            <span>
              <b>{prog.teamsComplete}</b> of {teams.length} teams done
            </span>
            <span className="pj-legend" aria-hidden="true">
              <span className="pj-dot done" /> done
              <span className="pj-dot started" /> in progress
              <span className="pj-dot empty" /> not started
            </span>
          </div>

          {fixedToOtherSet ? (
            <div className="pj-note" role="note">
              <FIcon name="groups" size={15} />
              <span>
                These are the teams this project was graded with. The class has moved to different teams
                since; grades stay with the teams that earned them.
              </span>
            </div>
          ) : null}

          {categories.length === 0 ? (
            <div className="pj-note" role="note">
              <FIcon name="assignment" size={15} />
              <span>This project has no rubric yet{canEdit ? " — add a category before grading." : "."}</span>
            </div>
          ) : null}

          <div className="fv-scroll">
            {teams.length === 0 ? (
              <div className="fv-card pj-empty">
                <div className="pj-emptytitle">No teams yet</div>
                <p className="fv-sub">Form them on the Teams tab and they&rsquo;ll appear here, one row each.</p>
              </div>
            ) : (
              <ul className="pj-teams" aria-label="Teams">
                {teams.map((t) => {
                  const slots = slotsFor(project, snap.gradings, t.id);
                  const r = teamResult(snap, t.id);
                  const short = checks.filter((c) => (r.checks.get(c.id)?.notMet ?? 0) > 0);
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
                        ) : weighted ? (
                          fmtPercent(r.percent)
                        ) : (
                          <>
                            {fmt(r.total)}
                            <span className="pj-outof"> / {total}</span>
                          </>
                        )}
                        {short.length ? (
                          <span
                            className="pj-notmet"
                            title={`Not met, according to at least one grader: ${short.map((c) => c.name).join("; ")}`}
                          >
                            {short.length} not met
                          </span>
                        ) : null}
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
              Each student will see the rubric, their own team&rsquo;s score in every category and the
              reason each grader gave &mdash; not who gave it. Only gradings marked done are shown, and
              anything a grader changes afterwards shows up for students too.
              {categories.some((c) => c.staff_only)
                ? " Categories marked “Judges only” stay hidden from students."
                : null}
              {ungraded > 0 ? (
                <>
                  {" "}
                  <strong>
                    {ungraded} of {teams.length} {teams.length === 1 ? "team" : "teams"}{" "}
                    {ungraded === 1 ? "has" : "have"} no grading done yet
                  </strong>
                  ; {ungraded === 1 ? "its" : "their"} students will see that nothing is graded.
                </>
              ) : null}{" "}
              You can hide the results again at any time.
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
