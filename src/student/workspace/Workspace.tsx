"use client";

// The student Workspace: a place for the tools a team works on its project
// with, as tiles. Two so far: the idea board, and Progress (the team's record,
// src/student/trace), which opens from here rather than from a tab of its own.
// Behind isWorkspaceEnabled() (NEXT_PUBLIC_TRACE_DEV=1), like Progress.
//
// The board saves every change as a step (src/workspace/board.ts) and shows
// the steps played back, so teammates working at once see each other's notes
// land, and the teaching team can replay how the board was built.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BoardAccessError,
  BoardNotInstalledError,
  fold,
  votesLeft,
  type BoardEvent,
  type BoardStep,
  type BoardView,
  type IdeaBoardData,
} from "@/workspace";
import { Avatar, IdeaBoard } from "@/workspace-ui/IdeaBoard";
import "./workspace.css";

/** Progress's tile: a timeline in miniature, in the kinds' colours (src/trace/registry.ts). */
const TIMELINE: { color: string; width: string }[] = [
  { color: "#0e7c57", width: "56%" }, // milestone
  { color: "#6d28d9", width: "78%" }, // chat
  { color: "#0369a1", width: "64%" }, // source
  { color: "#b45309", width: "46%" }, // own evidence
];

/** The Workspace's front page: its tools, as tiles. Progress shows when there is somewhere to open it. */
export function WorkspaceHome({
  eyebrow,
  onOpenBoard,
  onOpenProgress,
}: {
  eyebrow: string;
  onOpenBoard: () => void;
  onOpenProgress?: () => void;
}) {
  return (
    <section className="sv-screen" aria-label="Workspace">
      <div className="sv-head ws-head">
        {eyebrow ? <div className="sv-eyebrow">{eyebrow}</div> : null}
        <h1 className="sv-h1">Workspace</h1>
      </div>
      <div className="sv-scroll">
        <ul className="ws-tools" aria-label="Tools">
          <li>
            <button type="button" className="ws-tool" onClick={onOpenBoard}>
              <span className="ws-art" aria-hidden="true">
                <i style={{ background: "#dcecfa", transform: "rotate(-5deg)" }} />
                <i style={{ background: "#ffe9b3", transform: "rotate(4deg)" }} />
                <i style={{ background: "#d9f2e3", transform: "rotate(3deg)" }} />
                <i style={{ background: "#fbe0ec", transform: "rotate(-3deg)" }} />
              </span>
              <b>Idea board</b>
            </button>
          </li>
          {onOpenProgress && (
            <li>
              <button type="button" className="ws-tool" onClick={onOpenProgress}>
                <span className="ws-art tl" aria-hidden="true">
                  {TIMELINE.map((t) => (
                    <span key={t.color} className="ws-tl-row">
                      <span className="ws-tl-dot" style={{ background: t.color }} />
                      <span className="ws-tl-bar" style={{ width: t.width }} />
                    </span>
                  ))}
                </span>
                <b>Progress</b>
              </button>
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}

export function problemOf(e: unknown): string {
  if (e instanceof BoardAccessError) return e.message;
  if (e instanceof BoardNotInstalledError) return "The idea board isn't switched on for this copy of the site yet.";
  return "Couldn't load the board. Reload the page to try again.";
}

/** Steps put together: no step twice, in the order they were recorded. */
function merged(a: BoardStep[], b: BoardStep[]): BoardStep[] {
  const seen = new Set(a.map((s) => s.id));
  return [...a, ...b.filter((s) => !seen.has(s.id))].sort((x, y) => x.seq - y.seq);
}

/** The team's idea board, to work on. */
export function BoardScreen({ data, onBack }: { data: IdeaBoardData; onBack: () => void }) {
  const [view, setView] = useState<BoardView | null>(null);
  const [steps, setSteps] = useState<BoardStep[]>([]);
  /** Steps taken here and not yet recorded: shown at once, played after the recorded ones. */
  const [pending, setPending] = useState<BoardStep[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const last = useRef(0);
  const local = useRef(0);

  useEffect(() => {
    let live = true;
    data
      .myBoard()
      .then((v) => {
        if (!live) return;
        setView(v);
        setSteps(v.steps);
        last.current = v.steps.at(-1)?.seq ?? 0;
      })
      .catch((e: unknown) => live && setProblem(problemOf(e)));
    return () => {
      live = false;
    };
  }, [data]);

  const teamId = view?.team.id ?? null;

  /** Anything recorded since we last looked, a teammate's or our own. */
  const sync = useCallback(async () => {
    if (!teamId) return;
    const more = await data.stepsAfter(teamId, last.current);
    if (!more.length) return;
    last.current = Math.max(last.current, more[more.length - 1].seq);
    setSteps((s) => merged(s, more));
  }, [data, teamId]);

  useEffect(() => {
    if (!teamId) return;
    const quiet = () => void sync().catch(() => undefined);
    // Read again once live too: a step that landed while the channel was joining gets no call of its own.
    const off = data.watch(teamId, quiet, quiet);
    const onVisible = () => document.visibilityState === "visible" && quiet();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", quiet);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", quiet);
    };
  }, [data, teamId, sync]);

  const onStep = useCallback(
    (event: BoardEvent) => {
      if (!teamId || !view) return;
      const mine: BoardStep = { id: `local-${++local.current}`, seq: Number.MAX_SAFE_INTEGER, at: "", by: view.me, event };
      setPending((p) => [...p, mine]);
      setSaveProblem(null);
      data
        .add(teamId, event)
        .then(() => sync())
        .catch((e: unknown) =>
          setSaveProblem(e instanceof BoardAccessError ? e.message : "That change didn't save. Check your connection and try again."),
        )
        // Playing a step twice changes nothing, so it can go once the recorded copy is in.
        .finally(() => setPending((p) => p.filter((x) => x !== mine)));
    },
    [data, teamId, view, sync],
  );

  const board = useMemo(() => fold([...steps, ...pending]), [steps, pending]);
  const left = view ? votesLeft(board, view.me) : 0;

  return (
    <section className="sv-screen ws-board" aria-label="Idea board">
      <div className="sv-head ws-bhead">
        <button type="button" className="sv-back" onClick={onBack}>
          <span aria-hidden="true">‹</span> Workspace
        </button>
        <div className="ws-titlerow">
          <h1 className="sv-h1">Idea board</h1>
          {view ? (
            <div className="ws-right">
              <span className="ws-faces" aria-label={view.people.map((p) => p.name).join(", ")}>
                {view.people.map((p) => (
                  <span key={p.id} className={p.id === view.me ? "me" : ""}>
                    <Avatar person={p} size={26} />
                  </span>
                ))}
              </span>
              <span key={shake} className={`ws-left${shake ? " shake" : ""}${left === 0 ? " none" : ""}`} aria-live="polite">
                <span aria-hidden="true">👍</span> {left} left
              </span>
            </div>
          ) : null}
        </div>
      </div>
      {problem ? (
        <div className="ws-note" role="alert">
          {problem}
        </div>
      ) : null}
      {saveProblem ? (
        <div className="ws-note" role="alert">
          {saveProblem}
        </div>
      ) : null}
      {!view && !problem ? <div className="sv-sub">Loading…</div> : null}
      {view ? (
        <IdeaBoard board={board} people={view.people} me={view.me} onStep={onStep} onOutOfVotes={() => setShake((n) => n + 1)} />
      ) : null}
    </section>
  );
}
