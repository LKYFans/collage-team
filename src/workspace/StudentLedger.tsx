"use client";

// One student's ledger: every action, or the same thing as sessions, each of
// which can be replayed on the canvas. The instructor reads any student's here,
// with their canvas as it is now beside it, and a student reads their own.

import { useCallback, useEffect, useRef, useState } from "react";
import { LedgerTable } from "./LedgerTable";
import { SessionReplay } from "./SessionReplay";
import { WatchedCanvas } from "./WatchedCanvas";
import { loadSessions, settleLedger, type LedgerSession } from "./data";
import { fmtLength } from "./ledger";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

type Tab = "actions" | "sessions" | "canvas";
const TAB_NAME: Record<Tab, string> = { actions: "Actions", sessions: "Sessions", canvas: "Canvas" };

export function StudentLedger({
  projectId,
  studentId,
  title,
  asker,
  button,
  before,
  onRefreshed,
  canvas = false,
  session,
  onSession,
}: {
  projectId: string;
  studentId: string;
  /** Whose ledger this is, above it. */
  title: string;
  /** Whose prompts these are, on a replayed chat: "You", or the student's name. */
  asker: string;
  /** The host app's small outlined button. */
  button: string;
  /** What to wait for before reading: the reader's own unsaved work. */
  before?: () => Promise<void>;
  onRefreshed?: () => void;
  /** Offer their canvas too, as it is now. */
  canvas?: boolean;
  /** The session being replayed. */
  session: string | null;
  onSession: (session: string | null) => void;
}) {
  const [tab, setTab] = useState<Tab>(session ? "sessions" : "actions");
  if (session) {
    return (
      <SessionReplay
        key={session}
        projectId={projectId}
        studentId={studentId}
        session={session}
        title={title}
        asker={asker}
        button={button}
        onBack={() => {
          setTab("sessions");
          onSession(null);
        }}
      />
    );
  }
  const tabs = (
    <div className="wk-tabs" role="group" aria-label="Show as">
      {(["actions", "sessions", ...(canvas ? (["canvas"] as const) : [])] as const).map((t) => (
        <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
          {TAB_NAME[t]}
        </button>
      ))}
    </div>
  );
  if (tab === "canvas" && canvas) {
    return (
      <div className="wk-ledger">
        <section className="wk-ledgermain wk" aria-label={title}>
          <div className="wk-ledgerhead">
            <h2>{title}</h2>
            {tabs}
          </div>
          <WatchedCanvas key={studentId} projectId={projectId} studentId={studentId} name={title} />
        </section>
      </div>
    );
  }
  return tab !== "sessions" ? (
    <LedgerTable
      projectId={projectId}
      who={{ student: studentId }}
      title={title}
      button={button}
      tabs={tabs}
      before={before}
      onRefreshed={onRefreshed}
    />
  ) : (
    <SessionList
      key={studentId}
      projectId={projectId}
      studentId={studentId}
      title={title}
      button={button}
      tabs={tabs}
      before={before}
      onOpen={onSession}
    />
  );
}

function SessionList({
  projectId,
  studentId,
  title,
  button,
  tabs,
  before,
  onOpen,
}: {
  projectId: string;
  studentId: string;
  title: string;
  button: string;
  tabs: React.ReactNode;
  before?: () => Promise<void>;
  onOpen: (session: string) => void;
}) {
  const [sessions, setSessions] = useState<LedgerSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const beforeRef = useRef(before);
  beforeRef.current = before;
  const alive = useRef(true);
  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await beforeRef.current?.();
      await settleLedger(projectId);
      const got = await loadSessions(projectId, studentId);
      if (alive.current) setSessions(got);
    } catch (e) {
      if (alive.current) setError(messageOf(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [projectId, studentId]);
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  return (
    <div className="wk-ledger">
      <section className="wk-ledgermain" aria-label={title}>
        <div className="wk-ledgerhead">
          <h2>{title}</h2>
          {tabs}
          <button type="button" className={button} disabled={busy} onClick={() => void load()}>
            {busy && sessions ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        {error ? (
          <div className="wk-ledgernote" role="alert">
            {error}
          </div>
        ) : null}
        {!sessions ? (
          error ? null : <div className="wk-ledgernote">Loading…</div>
        ) : sessions.length === 0 ? (
          <div className="wk-ledgernote">No sessions yet</div>
        ) : (
          <div className="wk-ledgerscroll">
            <table className="wk-ledgertable wk-sessions">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Start</th>
                  <th scope="col">Length</th>
                  <th scope="col">Prompts</th>
                  <th scope="col">
                    <span className="wk-hidden">Replay</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>{fmtDay(s.startedAt)}</td>
                    <td className="wk-when">{fmtTime(s.startedAt)}</td>
                    <td>{fmtLength(Date.parse(s.endedAt) - Date.parse(s.startedAt))}</td>
                    <td>{s.prompts}</td>
                    <td>
                      <button
                        type="button"
                        className={button}
                        aria-label={`Replay ${fmtDay(s.startedAt)}, ${fmtTime(s.startedAt)}`}
                        onClick={() => onOpen(s.id)}
                      >
                        Replay
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
