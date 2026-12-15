"use client";

// Progress: what each team has done on its project, for the teaching team.
// Read-only.
//
// Two levels: the course's teams, each with its milestones and how much it has
// recorded; and one team, as a timeline grouped by teaching week or as its
// chats with Claude in full. Everything comes through @/trace's TraceData, so
// these screens don't know where the data lives. A message a student redacted
// arrives without its words and is shown as redacted.
//
// Only on a dev build (NEXT_PUBLIC_TRACE_DEV=1): see src/trace/flags.ts.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FIXTURE_COURSE_ID,
  FIXTURE_STAFF,
  formatDay,
  getCaptureLink,
  getCoursePlanning,
  getTraceData,
  traceDataMode,
  TraceAccessError,
  type CaptureLink,
  type ChatSummary,
  type CoursePlanning,
  type MilestoneMark,
  type StaffCourseProgress,
  type StaffTeamProgressView,
  type StaffTeamSummary,
  type StaffTraceReads,
} from "@/trace";
import { DEMO_STAFF, getIdeaBoard } from "@/workspace";
import { FAvatar } from "../icons";
import { BoardReplay } from "../workspace/BoardReplay";
import { TopBar } from "../projects/TopBar";
import { CoursePlanPage } from "./CoursePlan";
import { TeamChats } from "./TeamChats";
import { TeamTimeline } from "./TeamTimeline";
import { attentionOf, countsLine, milestoneWords } from "./view";
import { AT_COURSE, readProgressWhere, writeProgressWhere, type ProgressWhere } from "./where";
import "@/projects/projects.css";
import "./progress.css";

/** What went wrong, in words for the page. */
export function problemOf(e: unknown, what: string): string {
  if (e instanceof TraceAccessError) return "You don't teach this team, so there is nothing here for you to see.";
  if (e instanceof Error && e.name === "ProgressNotInstalledError") return "Team progress isn't switched on for this copy of the site yet.";
  return `Couldn't load ${what}. Reload the page to try again.`;
}

export function ProgressScreen({
  courseId: openCourse,
  home,
  reads,
  captureLink,
  planning,
}: {
  /** The course open in the faculty app. */
  courseId: string;
  /** Bumped when the sidebar's Progress tab is pressed: back to the teams. */
  home: number;
  /**
   * Where the teams' records come from; getTraceData's by default. Only the
   * teaching team's reads: nothing on these screens can change a record.
   */
  reads?: StaffTraceReads;
  /** Collage Capture's status for the team's students (read only); getCaptureLink's by default. */
  captureLink?: CaptureLink;
  /**
   * The course plan (week 1, the own-evidence target, milestones): the
   * instructor changes it, a TF reads it. getCoursePlanning's by default. It
   * is the course's, not a team's record.
   */
  planning?: CoursePlanning;
}): JSX.Element {
  const [where, setWhere] = useState<ProgressWhere>(AT_COURSE);
  const [ready, setReady] = useState(false);
  const trace = useMemo<StaffTraceReads>(() => reads ?? getTraceData(FIXTURE_STAFF), [reads]);
  const link = useMemo<CaptureLink>(() => captureLink ?? getCaptureLink(FIXTURE_STAFF), [captureLink]);
  const plan = useMemo<CoursePlanning>(() => planning ?? getCoursePlanning(FIXTURE_STAFF), [planning]);
  // The demo team lives in its own course; the dev database reads this one.
  const courseId = traceDataMode() === "fixture" ? FIXTURE_COURSE_ID : openCourse;

  // Read after the first render: this component server-renders.
  useEffect(() => {
    setWhere(readProgressWhere(window.location.search));
    setReady(true);
    const onPop = () => setWhere(readProgressWhere(window.location.search));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((w: ProgressWhere, mode: "push" | "replace" = "push") => {
    setWhere(w);
    writeProgressWhere(w, mode);
  }, []);

  const homeSeen = useRef(home);
  useEffect(() => {
    if (home === homeSeen.current) return;
    homeSeen.current = home;
    go(AT_COURSE);
  }, [home, go]);

  if (!ready) return <div className="fv-panel fp" />;
  if (where.team) {
    return <TeamPage key={where.team} trace={trace} link={link} teamId={where.team} where={where} go={go} />;
  }
  if (where.plan) {
    return <CoursePlanPage planning={plan} courseId={courseId} onBack={() => go(AT_COURSE)} />;
  }
  return <CoursePage trace={trace} courseId={courseId} onOpen={(team) => go({ ...AT_COURSE, team })} onPlan={() => go({ ...AT_COURSE, plan: true })} />;
}

// ------------------------------------------------------------------ course

function CoursePage({
  trace,
  courseId,
  onOpen,
  onPlan,
}: {
  trace: StaffTraceReads;
  courseId: string;
  onOpen: (teamId: string) => void;
  /** Opens the course plan: week 1, the own-evidence target, milestones and deadlines. */
  onPlan: () => void;
}) {
  const [view, setView] = useState<StaffCourseProgress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setProblem(null);
    trace
      .staffCourseProgress(courseId)
      .then((v) => live && setView(v))
      .catch((e: unknown) => live && setProblem(problemOf(e, "the teams' progress")));
    return () => {
      live = false;
    };
  }, [trace, courseId]);

  return (
    <div className="fv-panel fp">
      <div className="fv-head">
        <div>
          <h1 className="fv-h1">Progress</h1>
          <div className="fv-sub">
            What each team has recorded on its project: chats with Claude, sources, and milestones. Read-only.
          </div>
        </div>
        <button type="button" className="fv-btn outline sm" onClick={onPlan}>
          Course plan
        </button>
      </div>
      <div className="fv-scroll">
        {problem ? (
          <div className="pj-note" role="alert">
            {problem}
          </div>
        ) : null}
        {!view && !problem ? <div className="fv-sub">Loading…</div> : null}
        {view && view.teams.length === 0 ? (
          <div className="fv-card fp-empty">
            <div className="fp-emptytitle">No teams yet</div>
            <p className="fv-sub">Progress is recorded per team. Set up teams on the Teams tab first.</p>
          </div>
        ) : null}
        {view && view.teams.length > 0 && view.teams.every((t) => t.milestones.length === 0) ? (
          <p className="fp-hint">
            No milestones yet. Set them, with their deadlines, in the{" "}
            <button type="button" className="fp-linkbtn" onClick={onPlan}>
              course plan
            </button>
            .
          </p>
        ) : null}
        {view && view.teams.length > 0 ? (
          <ul className="fp-teams">
            {view.teams.map((s) => (
              <li key={s.team.id}>
                <TeamRow s={s} onOpen={() => onOpen(s.team.id)} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function TeamRow({ s, onOpen }: { s: StaffTeamSummary; onOpen: () => void }) {
  const attention = attentionOf(s);
  const missed = s.milestones.some((m) => m.status === "missed");
  return (
    <button type="button" className="fv-card fp-team" onClick={onOpen}>
      <span className="fp-teamtop">
        <span className="fp-teamname">{s.team.name}</span>
        <span className="fp-members" aria-label={s.team.members.map((m) => m.name).join(", ")}>
          {s.team.members.slice(0, 6).map((m) => (
            <FAvatar key={m.id} name={m.name} tint={m.tint} size={20} />
          ))}
        </span>
        {attention ? <span className={`fp-flag${missed ? " bad" : ""}`}>{attention}</span> : null}
      </span>
      <span className="fp-project">{s.team.project || <em>No project title yet</em>}</span>
      {s.milestones.length ? <MilestoneDots list={s.milestones} /> : null}
      <span className="fp-teammeta">
        {countsLine(s)}
        {s.lastActivityAt ? ` · last recorded ${formatDay(s.lastActivityAt)}` : ""}
      </span>
    </button>
  );
}

function MilestoneDots({ list }: { list: MilestoneMark[] }) {
  return (
    <span className="fp-dots">
      {list.map((m) => (
        <span key={m.id} className={`fp-dot ${m.status}`} title={milestoneWords(m)} aria-label={milestoneWords(m)} />
      ))}
    </span>
  );
}

// -------------------------------------------------------------------- team

function TeamPage({
  trace,
  link,
  teamId,
  where,
  go,
}: {
  trace: StaffTraceReads;
  link: CaptureLink;
  teamId: string;
  where: ProgressWhere;
  go: (w: ProgressWhere, mode?: "push" | "replace") => void;
}) {
  const [view, setView] = useState<StaffTeamProgressView | null>(null);
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([trace.staffTeamProgress(teamId), trace.staffTeamChats(teamId)])
      .then(([v, c]) => {
        if (!live) return;
        setView(v);
        setChats(c);
      })
      .catch((e: unknown) => live && setProblem(problemOf(e, "this team's progress")));
    return () => {
      live = false;
    };
  }, [trace, teamId]);

  const team = view?.team;

  return (
    <div className="fv-panel fp">
      <TopBar
        onBack={() => go(AT_COURSE)}
        label="Back to all teams"
        title={team?.name ?? "Team"}
        sub={
          team ? (
            <span className="fp-topsub">
              {team.project ? <span className="fp-topproject">{team.project}</span> : null}
              {team.members.length ? <span>{team.members.map((m) => m.name).join(", ")}</span> : null}
            </span>
          ) : undefined
        }
      >
        <div className="fv-seg fp-seg" role="tablist" aria-label="View">
          {(["progress", "chats", "board"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={where.view === v}
              className={where.view === v ? "on" : ""}
              onClick={() => go({ team: teamId, view: v, chat: null }, "replace")}
            >
              {v === "progress" ? "Progress" : v === "chats" ? "Chats" : "Idea board"}
            </button>
          ))}
        </div>
      </TopBar>
      {problem ? (
        <div className="pj-note" role="alert">
          {problem}
        </div>
      ) : null}
      {!view && !problem ? <div className="fv-sub">Loading…</div> : null}
      {view && chats && where.view === "progress" ? (
        <TeamTimeline view={view} chats={chats} onReadChat={(chat) => go({ team: teamId, view: "chats", chat })} />
      ) : null}
      {view && where.view === "board" ? (
        <BoardReplay
          data={getIdeaBoard(DEMO_STAFF)}
          teamId={teamId}
          who={where.who ?? null}
          onWho={(who) => go({ team: teamId, view: "board", chat: null, ...(who ? { who } : {}) }, "replace")}
        />
      ) : null}
      {view && chats && where.view === "chats" ? (
        <TeamChats
          trace={trace}
          link={link}
          team={view.team}
          chats={chats}
          entries={view.entries}
          chatId={where.chat}
          onPick={(chat) => go({ team: teamId, view: "chats", chat }, "replace")}
        />
      ) : null}
    </div>
  );
}
