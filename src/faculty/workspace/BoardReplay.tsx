"use client";

// A team's idea board for the teaching team, as a replay. Pick one person and
// step through what they did on it, in order: the notes they added, where
// they moved things, what they voted for. Their notes stay bright and the rest
// fade. "Everyone" plays the whole team. Read only: nothing here can change
// the board.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BoardAccessError,
  BoardNotInstalledError,
  describe,
  effectiveSteps,
  fold,
  noteOf,
  tally,
  type BoardPerson,
  type BoardStep,
  type BoardView,
  type IdeaBoardData,
} from "@/workspace";
import { Avatar, IdeaBoard } from "@/workspace-ui/IdeaBoard";
import "./replay.css";

const SPEED_MS = 900;

function problemOf(e: unknown): string {
  if (e instanceof BoardAccessError) return "You don't teach this team, so there is nothing here for you to see.";
  if (e instanceof BoardNotInstalledError) return "The idea board isn't switched on for this copy of the site yet.";
  return "Couldn't load this team's board. Reload the page to try again.";
}

function when(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function tallyWords(t: ReturnType<typeof tally>): string {
  const parts = [
    t.notes ? `${t.notes} note${t.notes === 1 ? "" : "s"}` : "",
    t.moves ? `${t.moves} move${t.moves === 1 ? "" : "s"}` : "",
    t.votes ? `${t.votes} vote${t.votes === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : t.other ? "Tidied up" : "Nothing yet";
}

export function BoardReplay({
  data,
  teamId,
  who,
  onWho,
}: {
  data: IdeaBoardData;
  teamId: string;
  /** Whose steps to walk through (a roster id), or null for everyone's. */
  who: string | null;
  onWho: (who: string | null) => void;
}) {
  const [view, setView] = useState<BoardView | null>(null);
  const [steps, setSteps] = useState<BoardStep[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  /** How far into the chosen person's steps, 1-based; null is "now", the board as it is. */
  const [at, setAt] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const last = useRef(0);

  useEffect(() => {
    let live = true;
    data
      .teamBoard(teamId)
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
  }, [data, teamId]);

  // Steps the team takes while this is open arrive too.
  const sync = useCallback(async () => {
    const more = await data.stepsAfter(teamId, last.current);
    if (!more.length) return;
    last.current = more[more.length - 1].seq;
    setSteps((s) => [...s, ...more.filter((m) => !s.some((x) => x.id === m.id))]);
  }, [data, teamId]);
  useEffect(() => {
    if (!view) return undefined;
    const quiet = () => void sync().catch(() => undefined);
    return data.watch(teamId, quiet, quiet);
  }, [data, teamId, view, sync]);

  /** Only the steps that changed the board: a replay of no-ops would show nothing happening. */
  const real = useMemo(() => effectiveSteps(steps), [steps]);
  /** Indexes into `real` of the steps the replay walks through. */
  const path = useMemo(() => real.flatMap((s, i) => (!who || s.by === who ? [i] : [])), [real, who]);

  // A new person starts at their first step; everyone starts at now.
  useEffect(() => {
    setPlaying(false);
    setAt(who ? 1 : null);
  }, [who]);

  const pos = at === null ? path.length : Math.min(Math.max(at, path.length ? 1 : 0), path.length);
  const current = pos > 0 ? real[path[pos - 1]] : null;
  const upto = current ? path[pos - 1] + 1 : real.length;
  const board = useMemo(() => fold(real, upto), [real, upto]);
  const before = useMemo(() => (current ? fold(real, upto - 1) : null), [real, upto, current]);

  useEffect(() => {
    if (!playing) return;
    if (pos >= path.length) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => setAt(pos + 1), SPEED_MS);
    return () => window.clearTimeout(t);
  }, [playing, pos, path.length]);

  const people: BoardPerson[] = view?.people ?? [];
  const person = (id: string | null) => people.find((p) => p.id === id);
  const atNow = at === null || (!who && pos === path.length);

  const play = () => {
    if (playing) return setPlaying(false);
    if (pos >= path.length) setAt(1);
    setPlaying(true);
  };

  if (problem) {
    return (
      <div className="pj-note" role="alert">
        {problem}
      </div>
    );
  }
  if (!view) return <div className="fv-sub">Loading…</div>;

  return (
    <div className="br">
      <div className="br-people" role="radiogroup" aria-label="Whose steps to replay">
        <button type="button" role="radio" aria-checked={!who} className={`br-person${!who ? " on" : ""}`} onClick={() => onWho(null)}>
          <span className="br-name">Everyone</span>
          <span className="br-tally">
            {real.length} step{real.length === 1 ? "" : "s"}
          </span>
        </button>
        {people.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={who === p.id}
            className={`br-person${who === p.id ? " on" : ""}`}
            onClick={() => onWho(p.id)}
          >
            <Avatar person={p} size={24} />
            <span className="br-who">
              <span className="br-name">{p.name}</span>
              <span className="br-tally">{tallyWords(tally(real, p.id))}</span>
            </span>
          </button>
        ))}
      </div>

      {real.length === 0 ? (
        <p className="fp-hint">Nothing on this team's board yet.</p>
      ) : (
        <div className="br-bar">
          <button
            type="button"
            className="br-play"
            onClick={play}
            disabled={path.length === 0}
            aria-label={playing ? "Pause" : "Play"}
            title={playing ? "Pause" : "Play"}
          >
            {playing ? (
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <rect x="2.5" y="2" width="3" height="10" rx="1" fill="currentColor" />
                <rect x="8.5" y="2" width="3" height="10" rx="1" fill="currentColor" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M3.5 2.2v9.6L11.5 7z" fill="currentColor" />
              </svg>
            )}
          </button>
          <input
            className="br-scrub"
            type="range"
            min={path.length ? 1 : 0}
            max={path.length}
            step={1}
            value={pos}
            disabled={path.length === 0}
            aria-label="Step"
            aria-valuetext={current ? `Step ${pos} of ${path.length}` : "Now"}
            onChange={(e) => {
              setPlaying(false);
              setAt(Number(e.target.value));
            }}
          />
          <span className="br-count">{path.length === 0 ? "No steps" : `${pos} of ${path.length}`}</span>
          <p className="br-cap" aria-live="polite">
            {path.length === 0 ? (
              `${person(who)?.name ?? "They"} haven't done anything on the board yet.`
            ) : atNow ? (
              "The board as it is now."
            ) : current && before ? (
              <>
                <span className="br-when">{when(current.at)}</span>
                <b>{person(current.by)?.name ?? "Someone who has left"}</b> {describe(current.event, before)}
              </>
            ) : null}
          </p>
          {who || !atNow ? (
            <button
              type="button"
              className="fv-btn outline sm"
              onClick={() => {
                setPlaying(false);
                if (who) onWho(null);
                setAt(null);
              }}
            >
              Now
            </button>
          ) : null}
        </div>
      )}

      <IdeaBoard
        board={board}
        people={people}
        me={null}
        label={`${view.team.name}'s idea board`}
        focusNote={current && !atNow ? noteOf(current.event) : null}
        dim={who ? (n) => n.by !== who : undefined}
      />
    </div>
  );
}
