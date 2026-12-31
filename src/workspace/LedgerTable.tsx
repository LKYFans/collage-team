"use client";

// The ledger as a table, newest first: when, who (for a team), what, and on
// which block. The instructor reads any student's or team's here, and a student
// reads their own. A prompt's row, or its reply's, opens both in full beside it,
// and a shared tab's opens its pictures.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { loadLedger, loadTurn, settleLedger, type LedgerPage, type LedgerWho } from "./data";
import { fmtAt, sayEvent, type LedgerEvent } from "./ledger";
import { TabPicture } from "./TabBody";
import { loadShareShots } from "./tabShots";
import type { AiMessage } from "./types";
import "./ledger.css";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

const whoKey = (who: LedgerWho) => ("student" in who ? `student:${who.student}` : `team:${who.team}`);

export function LedgerTable({
  projectId,
  who,
  title,
  nameOf,
  button,
  tabs,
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
  /** Beside the title: what else there is to see of whoever this is. */
  tabs?: ReactNode;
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
          {tabs}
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
                  const full = e.messageId !== null || shareOf(e) !== null;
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
      {open ? (
        <Panel key={open.id} title={[nameOf?.(open.studentId), open.blockTitle].filter(Boolean).join(" · ")} button={button} onClose={close}>
          {shareOf(open) ? <Shots share={shareOf(open)!} title={open.blockTitle ?? ""} /> : <Turn event={open} />}
        </Panel>
      ) : null}
    </div>
  );
}

/** The share a row is about, whose pictures it opens. */
const shareOf = (e: LedgerEvent) => (e.kind === "share_started" || e.kind === "share_stopped" ? e.detail.share : null);

/** What is behind a row, read once: undefined until it is there. */
function useBehind<T>(read: () => Promise<T>): { got: T | undefined; error: string | null } {
  const [got, setGot] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const readRef = useRef(read);
  useEffect(() => {
    let alive = true;
    readRef.current().then(
      (t) => alive && setGot(t),
      (e: unknown) => alive && setError(messageOf(e)),
    );
    return () => {
      alive = false;
    };
  }, []);
  return { got, error };
}

function Panel({
  title,
  button,
  onClose,
  children,
}: {
  title: string;
  button: string;
  onClose: () => void;
  children: ReactNode;
}) {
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
          {title}
        </h2>
        <button type="button" className={button} onClick={onClose}>
          Close
        </button>
      </div>
      <div className="wk-turnbody">{children}</div>
    </aside>
  );
}

function Turn({ event }: { event: LedgerEvent }) {
  const { got: turn, error } = useBehind(() => loadTurn(event));
  if (error) return <div role="alert">{error}</div>;
  if (!turn) return <div>Loading…</div>;
  return (
    <>
      <Said by="Prompt" message={turn.prompt} />
      <Said by="Claude's reply" message={turn.reply} />
    </>
  );
}

function Shots({ share, title }: { share: string; title: string }) {
  const { got: shots, error } = useBehind(() => loadShareShots(share));
  if (error) return <div role="alert">{error}</div>;
  if (!shots) return <div>Loading…</div>;
  if (!shots.length) return <div>No pictures</div>;
  return (
    <ol className="wk-shots" aria-label="Pictures">
      {shots.map((s) => (
        <li key={s.id}>
          <TabPicture title={title} shot={s} opens />
        </li>
      ))}
    </ol>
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
