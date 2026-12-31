"use client";

// The ledger as a table, newest first: when, who (for a team), what, and on
// which block. The instructor reads any student's or team's here, and a student
// reads their own. A prompt's row, or its reply's, opens both in full beside it.

import { useCallback, useEffect, useRef, useState } from "react";
import { loadLedger, loadTurn, settleLedger, type LedgerPage, type LedgerTurn, type LedgerWho } from "./data";
import { sayEvent, type LedgerEvent } from "./ledger";
import type { AiMessage } from "./types";
import "./ledger.css";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** To the second: a prompt and what came of it are often in the same minute. */
const fmtAt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });

const whoKey = (who: LedgerWho) => ("student" in who ? `student:${who.student}` : `team:${who.team}`);

export function LedgerTable({
  projectId,
  who,
  title,
  nameOf,
  button,
  before,
  onRefreshed,
}: {
  projectId: string;
  who: LedgerWho;
  /** Whose ledger this is, above it. */
  title: string;
  /** A student's name, which adds a column of them: a team's ledger. */
  nameOf?: (studentId: string) => string;
  /** The host app's small outlined button. */
  button: string;
  /** What to wait for before reading from the top: the reader's own unsaved work. */
  before?: () => Promise<void>;
  /** The ledger was read again from the top. */
  onRefreshed?: () => void;
}) {
  const key = whoKey(who);
  const [page, setPage] = useState<LedgerPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [open, setOpen] = useState<LedgerEvent | null>(null);
  /** Which read is newest: a pick made while one is out wins. */
  const read = useRef(0);
  const whoRef = useRef(who);
  whoRef.current = who;
  const beforeRef = useRef(before);
  beforeRef.current = before;

  const load = useCallback(
    async (from: LedgerPage | null) => {
      const mine = ++read.current;
      setBusy(true);
      setError(null);
      try {
        if (!from) {
          await beforeRef.current?.();
          await settleLedger(projectId);
        }
        const next = await loadLedger(projectId, whoRef.current, from?.older ?? null);
        if (mine !== read.current) return;
        setPage(from ? { events: [...from.events, ...next.events], older: next.older } : next);
      } catch (e) {
        if (mine === read.current) setError(messageOf(e));
      } finally {
        if (mine === read.current) setBusy(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    setPage(null);
    setOpen(null);
    void load(null);
    return () => {
      read.current += 1;
    };
  }, [load, key]);

  const opened = useRef<HTMLButtonElement | null>(null);
  const close = () => {
    setOpen(null);
    opened.current?.focus();
  };

  return (
    <div className={`wk-ledger${open ? " split" : ""}`}>
      <section className="wk-ledgermain" aria-label={title}>
        <div className="wk-ledgerhead">
          <h2>{title}</h2>
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => {
              void load(null);
              onRefreshed?.();
            }}
          >
            {busy && page ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        {error ? (
          <div className="wk-ledgernote" role="alert">
            {error}
          </div>
        ) : null}
        {!page ? (
          error ? null : <div className="wk-ledgernote">Loading…</div>
        ) : page.events.length === 0 ? (
          <div className="wk-ledgernote">Nothing yet</div>
        ) : (
          <div className="wk-ledgerscroll">
            <table className="wk-ledgertable">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  {nameOf ? <th scope="col">Student</th> : null}
                  <th scope="col">Action</th>
                  <th scope="col">Block</th>
                </tr>
              </thead>
              <tbody>
                {page.events.map((e) => {
                  const full = e.messageId !== null;
                  return (
                    <tr key={e.id} className={open?.id === e.id ? "on" : undefined}>
                      <td className="wk-when">{fmtAt(e.at)}</td>
                      {nameOf ? <td>{nameOf(e.studentId)}</td> : null}
                      <td className="wk-what">
                        {full ? (
                          <button
                            type="button"
                            aria-pressed={open?.id === e.id}
                            onClick={(ev) => {
                              opened.current = ev.currentTarget;
                              setOpen(e);
                            }}
                          >
                            {sayEvent(e)}
                          </button>
                        ) : (
                          sayEvent(e)
                        )}
                      </td>
                      <td>{e.blockTitle}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {page.older ? (
              <button type="button" className={`${button} wk-older`} disabled={busy} onClick={() => void load(page)}>
                {busy ? "Loading…" : "Show older"}
              </button>
            ) : null}
          </div>
        )}
      </section>
      {open ? <TurnPanel key={open.id} event={open} name={nameOf?.(open.studentId)} button={button} onClose={close} /> : null}
    </div>
  );
}

function TurnPanel({
  event,
  name,
  button,
  onClose,
}: {
  event: LedgerEvent;
  name?: string;
  button: string;
  onClose: () => void;
}) {
  const [turn, setTurn] = useState<LedgerTurn | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadTurn(event).then(
      (t) => alive && setTurn(t),
      (e: unknown) => alive && setError(messageOf(e)),
    );
    return () => {
      alive = false;
    };
  }, [event]);

  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <aside className="wk-turn" aria-labelledby="wk-turn-title">
      <div className="wk-ledgerhead">
        <h2 id="wk-turn-title" ref={head} tabIndex={-1}>
          {[name, event.blockTitle].filter(Boolean).join(" · ")}
        </h2>
        <button type="button" className={button} onClick={onClose}>
          Close
        </button>
      </div>
      <div className="wk-turnbody">
        {error ? <div role="alert">{error}</div> : !turn ? <div>Loading…</div> : null}
        {turn ? (
          <>
            <Said by="Prompt" message={turn.prompt} />
            <Said by="Claude's reply" message={turn.reply} />
          </>
        ) : null}
      </div>
    </aside>
  );
}

function Said({ by, message }: { by: string; message: AiMessage | null }) {
  return (
    <section>
      <h3>{by}</h3>
      {message ? (
        <>
          <p>{fmtAt(message.created_at)}</p>
          <div className="wk-said">{message.content}</div>
        </>
      ) : (
        <p>Not found</p>
      )}
    </section>
  );
}
