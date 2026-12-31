"use client";

// One recording played back: a session of a student's, rebuilt on the canvas
// from its rows in the ledger (replay.ts). The canvas shows what the current
// row left, with the box it was done to picked out; the list beside it says
// which row that is; and the slider runs over the rows, with a mark above it
// at every prompt. Between two rows only a shared tab changes, so each of its
// pictures is a stop too.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LinkBody, NoteBody } from "./BlockBody";
import { CanvasView } from "./CanvasView";
import { MessageList } from "./ChatBody";
import { DocRead } from "./DocBody";
import { Turner } from "./LedgerPages";
import { loadSession, type SessionRecord } from "./data";
import { WIcon } from "./icons";
import { isAi, sayEvent, sayExcerpt, type LedgerEvent } from "./ledger";
import { clock, holds, sayDay, saySpan } from "./ledgerView";
import { shotAt } from "./picture";
import { everywhere, replay, stops, waitAfter, type Replay, type ReplayBlock } from "./replay";
import { TabPicture } from "./TabBody";
import type { Seen } from "./tabShots";
import type { AiMessage } from "./types";
import "./wk.css";
import "./workspace.css";
import "./ledger.css";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

const SPEEDS = [1, 2, 4];

/** What a row was about, under its action in the list. */
function about(e: LedgerEvent): string {
  if (e.kind === "prompt_sent" || e.kind === "ai_replied") return sayExcerpt(e.detail);
  return e.blockTitle ?? "Workspace";
}

export function SessionReplay({
  projectId,
  studentId,
  session,
  name,
  asker,
  place,
  onPrevious,
  onNext,
  onBack,
}: {
  projectId: string;
  studentId: string;
  session: string;
  /** Whose recording it is, above it. */
  name: string;
  /** Whose prompts these are, on a replayed chat: "You", or the student's name. */
  asker: string;
  /** Which of the listed recordings this is. */
  place?: { at: number; of: number } | null;
  onPrevious?: () => void;
  onNext?: () => void;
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
        else setError("That recording isn’t in this ledger.");
      },
      (e: unknown) => alive && setError(messageOf(e)),
    );
    return () => {
      alive = false;
    };
  }, [projectId, studentId, session]);
  const played = useMemo(() => record && replay(record.steps, session), [record, session]);
  const rows = played?.rows;

  return (
    <section className="lg-play" aria-label={`Recording of ${name}`}>
      <div className="wk-hd">
        <button type="button" className="wk-b" autoFocus onClick={onBack}>
          <WIcon name="ArrowBack" />
          Back to recordings
        </button>
        <div className="wk-ti">
          <h2>{name}</h2>
          {rows?.length ? (
            <p>
              {sayDay(rows[0].at)}, {saySpan(rows[0].at, rows[rows.length - 1].at)}.{" "}
              {holds({ prompts: rows.filter((r) => r.kind === "prompt_sent").length, events: rows })}.
            </p>
          ) : null}
        </div>
        <Turner what="Recording" place={place ?? null} onPrevious={onPrevious} onNext={onNext} />
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {played && record && played.rows.length ? (
        <Player played={played} messages={record.messages} shots={record.shots} asker={asker} />
      ) : error ? null : (
        <p>Loading…</p>
      )}
    </section>
  );
}

function Player({
  played: { rows, canvases },
  messages,
  shots,
  asker,
}: {
  played: Replay;
  messages: Map<number, AiMessage>;
  shots: Seen[];
  asker: string;
}) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const all = useMemo(() => stops(rows, shots), [rows, shots]);
  const last = all.length - 1;
  const frame = useMemo(() => everywhere(canvases), [canvases]);
  /** Where along the slider each prompt is, from 0 to 1. */
  const marks = useMemo(
    () => all.flatMap((s, i) => (!s.shot && rows[s.row].kind === "prompt_sent" ? [{ id: rows[s.row].id, p: last ? i / last : 0 }] : [])),
    [all, rows, last],
  );

  useEffect(() => {
    if (!playing) return;
    if (at === last) return setPlaying(false);
    const timer = setTimeout(() => setAt(at + 1), waitAfter(all[at], all[at + 1]) / speed);
    return () => clearTimeout(timer);
  }, [playing, at, last, all, speed]);

  // The next few pictures, fetched before they are wanted.
  useEffect(() => {
    for (const { shot } of all.slice(at + 1, at + 4)) {
      const url = shots.find((s) => s.id === shot?.id)?.url;
      if (url) new Image().src = url;
    }
  }, [all, at, shots]);

  /** By hand, which stops it playing. */
  const go = (to: number) => {
    setPlaying(false);
    setAt(Math.min(last, Math.max(0, to)));
  };
  const now = all[at];
  const row = rows[now.row];
  const marked = now.shot?.block_id ?? row.blockId;

  return (
    <div className="lg-rec">
      <div className="lg-scr">
        <div className="lg-stage">
          <CanvasView
            blocks={canvases[now.row]}
            frame={frame}
            mark={marked}
            pointer
            body={(b) => <Body block={b} messages={messages} shot={shotAt(shots, b.id, now.at)} asker={asker} />}
          />
        </div>
        <div className="lg-ctl" role="group" aria-label="Playback">
          <button
            type="button"
            className="wk-b p"
            onClick={() => {
              if (!playing && at === last) setAt(0);
              setPlaying(!playing);
            }}
          >
            <WIcon name={playing ? "Pause" : "PlayArrow"} />
            {playing ? "Pause" : "Play"}
          </button>
          <div className="lg-trk">
            {marks.map((m) => (
              <i key={m.id} style={{ "--p": m.p } as React.CSSProperties}>
                <WIcon name="AutoAwesome" size={16} />
              </i>
            ))}
            <input
              type="range"
              aria-label="Action"
              aria-valuetext={`${at + 1} of ${all.length}: ${now.shot ? `Picture of the shared tab, ${clock(now.at)}` : sayEvent(row)}`}
              min={0}
              max={last}
              value={at}
              disabled={last < 1}
              onChange={(e) => go(Number(e.target.value))}
            />
          </div>
          <output aria-label="Where it is">{`${at + 1} of ${all.length}`}</output>
          <button
            type="button"
            className="wk-b"
            aria-label="Playback speed"
            onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}
          >
            {speed}×
          </button>
        </div>
      </div>
      <Rows rows={rows} at={now.row} onPick={(i) => go(all.findIndex((s) => s.row === i))} />
    </div>
  );
}

function Body({
  block,
  messages,
  shot,
  asker,
}: {
  block: ReplayBlock;
  messages: Map<number, AiMessage>;
  shot: Seen | null;
  asker: string;
}) {
  if (block.kind === "tab") {
    return <div className="wk-tab">{shot ? <TabPicture title={block.title} shot={shot} /> : <p className="lg-lost">Nothing shared yet</p>}</div>;
  }
  if (block.kind === "link") return <LinkBody block={block} fresh={false} />;
  if (block.kind === "chat") {
    const said = block.messages.flatMap((id) => messages.get(id) ?? []);
    return (
      <div className="wk-chat">
        <MessageList title={block.title} messages={said} asker={asker}>
          {said.length ? null : <p className="lg-lost">No messages yet</p>}
        </MessageList>
      </div>
    );
  }
  if (block.textLost) return <p className="lg-lost">What this said at the time wasn’t kept.</p>;
  if (block.kind === "doc") return <DocRead body={block.body} title={block.title} />;
  return <NoteBody block={block} fresh={false} />;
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
    <aside className="lg-fol wk-card" aria-label="Actions in this recording">
      <h3>Actions</h3>
      <ol ref={list}>
        {rows.map((e, i) => (
          <li key={e.id}>
            <button type="button" aria-current={i === at ? "step" : undefined} onClick={() => onPick(i)}>
              <span>{clock(e.at)}</span>
              <b>
                {e.kind === "share_started" || e.kind === "share_stopped" ? (
                  <WIcon name="ScreenShare" size={16} />
                ) : isAi(e) ? (
                  <WIcon name="AutoAwesome" size={16} />
                ) : null}
                {sayEvent(e)}
              </b>
              <span>{about(e)}</span>
            </button>
          </li>
        ))}
      </ol>
    </aside>
  );
}
