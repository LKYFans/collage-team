"use client";

// One session of a student's, played back on the canvas from its rows in the
// ledger (replay.ts). The canvas shows what the current row left, the list
// beside it says which row that is, and the slider runs over the rows: nothing
// changes between two of them, so there is nothing between them to stop at.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LinkBody, TextBody } from "./BlockBody";
import { CanvasView } from "./CanvasView";
import { MessageList } from "./ChatBody";
import { loadSession, type SessionRecord } from "./data";
import { fmtAt, sayEvent, type LedgerEvent } from "./ledger";
import { everywhere, replay, waitAfter, type Replay, type ReplayBlock } from "./replay";
import type { AiMessage } from "./types";
import "./workspace.css";
import "./ledger.css";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

const SPEEDS = [1, 2, 4, 8];

export function SessionReplay({
  projectId,
  studentId,
  session,
  title,
  asker,
  button,
  onBack,
}: {
  projectId: string;
  studentId: string;
  session: string;
  title: string;
  asker: string;
  button: string;
  onBack: () => void;
}) {
  const [record, setRecord] = useState<SessionRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadSession(projectId, studentId, session).then(
      (r) => {
        if (!alive) return;
        if (r) setRecord(r);
        else setError("That session isn’t in this ledger.");
      },
      (e: unknown) => alive && setError(messageOf(e)),
    );
    return () => {
      alive = false;
    };
  }, [projectId, studentId, session]);
  const played = useMemo(() => record && replay(record.steps, session), [record, session]);

  return (
    <section className="wk wk-replay" aria-label={`Replay of ${title}`}>
      <div className="wk-replayhead">
        <button type="button" className={button} onClick={onBack}>
          Back to sessions
        </button>
        <h2>{played ? `${title} · ${fmtAt(played.rows[0].at)}` : title}</h2>
      </div>
      {error ? <div role="alert">{error}</div> : null}
      {played && record ? (
        <Player played={played} messages={record.messages} asker={asker} button={button} />
      ) : error ? null : (
        <div>Loading…</div>
      )}
    </section>
  );
}

function Player({
  played: { rows, canvases },
  messages,
  asker,
  button,
}: {
  played: Replay;
  messages: Map<number, AiMessage>;
  asker: string;
  button: string;
}) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const last = rows.length - 1;
  const frame = useMemo(() => everywhere(canvases), [canvases]);

  useEffect(() => {
    if (!playing) return;
    if (at === last) return setPlaying(false);
    const timer = setTimeout(() => setAt(at + 1), waitAfter(rows[at], rows[at + 1]) / speed);
    return () => clearTimeout(timer);
  }, [playing, at, last, rows, speed]);

  /** By hand, which stops it playing. */
  const go = (to: number) => {
    setPlaying(false);
    setAt(Math.min(last, Math.max(0, to)));
  };
  const row = rows[at];

  return (
    <div className="wk-player">
      <div className="wk-screen">
        <CanvasView
          blocks={canvases[at]}
          frame={frame}
          mark={row.blockId}
          body={(b) => <Body block={b} messages={messages} asker={asker} />}
        />
        <div className="wk-controls" role="group" aria-label="Playback">
          <button type="button" className={button} disabled={at === 0} onClick={() => go(at - 1)}>
            Previous
          </button>
          <button
            type="button"
            className="wk-btn primary"
            onClick={() => {
              if (!playing && at === last) setAt(0);
              setPlaying(!playing);
            }}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button type="button" className={button} disabled={at === last} onClick={() => go(at + 1)}>
            Next
          </button>
          <input
            type="range"
            aria-label="Action"
            aria-valuetext={`${at + 1} of ${rows.length}: ${sayEvent(row)}`}
            min={0}
            max={last}
            value={at}
            onChange={(e) => go(Number(e.target.value))}
          />
          <output aria-label="Where it is">{`${at + 1} of ${rows.length}`}</output>
          <div className="wk-tabs" role="group" aria-label="Speed">
            {SPEEDS.map((s) => (
              <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)}>
                {s}×
              </button>
            ))}
          </div>
        </div>
      </div>
      <Rows rows={rows} at={at} onPick={go} />
    </div>
  );
}

function Body({ block, messages, asker }: { block: ReplayBlock; messages: Map<number, AiMessage>; asker: string }) {
  if (block.kind === "link") return <LinkBody block={block} fresh={false} />;
  if (block.kind === "chat") {
    const said = block.messages.flatMap((id) => messages.get(id) ?? []);
    return (
      <div className="wk-chat">
        <MessageList title={block.title} messages={said} asker={asker}>
          {said.length ? null : <p>No messages yet</p>}
        </MessageList>
      </div>
    );
  }
  if (block.textLost) return <div className="wk-link">What this said at the time wasn’t kept.</div>;
  return <TextBody block={{ ...block, kind: block.kind }} fresh={false} />;
}

function Rows({ rows, at, onPick }: { rows: LedgerEvent[]; at: number; onPick: (at: number) => void }) {
  const list = useRef<HTMLOListElement>(null);
  // Only the list scrolls to the current row: scrollIntoView would take the page too.
  useLayoutEffect(() => {
    const el = list.current;
    const row = el?.children[at];
    if (!el || !row) return;
    const box = el.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.top < box.top) el.scrollTop -= box.top - r.top;
    else if (r.bottom > box.bottom) el.scrollTop += r.bottom - box.bottom;
  }, [at]);
  return (
    <ol className="wk-rows" ref={list} aria-label="Actions in this session">
      {rows.map((e, i) => (
        <li key={e.id}>
          <button type="button" aria-current={i === at ? "step" : undefined} onClick={() => onPick(i)}>
            <span className="wk-rowtop">
              <span>{fmtAt(e.at)}</span>
              <b>{e.blockTitle}</b>
            </span>
            {sayEvent(e)}
          </button>
        </li>
      ))}
    </ol>
  );
}
