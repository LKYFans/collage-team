"use client";

// A ledger on screen: whose it is and how much AI they used, then every action
// as a table, or the same work as recordings to play back. A prompt's row opens
// the prompt and its reply in full, a shared tab's opens its pictures, and a
// recording opens the player; each takes the whole screen and comes back to
// where the reader was. The instructor reads a student's or a team's here, and a
// student reads their own.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ExportDialog, type ExportGroup } from "./ExportDialog";
import { PicturesPage, PromptPage } from "./LedgerPages";
import { SessionReplay } from "./SessionReplay";
import { WatchedCanvas } from "./WatchedCanvas";
import type { LedgerWho } from "./data";
import { WIcon } from "./icons";
import { loadLedgerWhole, type Ledger } from "./ledgerData";
import {
  buildRows,
  clock,
  dayKey,
  holds,
  isAiRow,
  minutes,
  nextAfter,
  recordings,
  recordingsShown,
  said,
  sayAct,
  sayDayHead,
  sayMinutes,
  sayRecordings,
  saySpan,
  saySummary,
  summarise,
  tableRows,
  type Recording,
  type ViewRow,
} from "./ledgerView";
import { Avatar, RecordedDialog, firstName, useToast } from "./ui";
import "./wk.css";
import "./ledger.css";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

type Tab = "ledger" | "recordings" | "canvas";
const TABS: Record<Tab, string> = { ledger: "Ledger", recordings: "Recordings", canvas: "Canvas" };

function Parts({ parts }: { parts: { bold: boolean; text: string }[] }) {
  return <p>{parts.map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}</p>;
}

export function LedgerView({
  projectId,
  who,
  title,
  nameOf,
  mine = false,
  before,
  groups,
  canvas = false,
  session,
  onSession,
  onAlone,
}: {
  projectId: string;
  who: LedgerWho;
  /** Whose ledger this is, above it. */
  title: string;
  nameOf: (studentId: string) => string;
  /** The reader's own: it says so, and that their instructor reads the same. */
  mine?: boolean;
  /** What to wait for before reading: the reader's own unsaved work. */
  before?: () => Promise<void>;
  /** Who else an export can be of. Without it, an export is of this ledger. */
  groups?: ExportGroup[];
  /** Offer the student's canvas too, as it is now. */
  canvas?: boolean;
  /** The recording being played. */
  session: string | null;
  onSession: (play: { student: string; session: string } | null) => void;
  /** A prompt, a share's pictures or a recording has the screen to itself, or no longer has. */
  onAlone?: (alone: boolean) => void;
}) {
  const team = "team" in who;
  const whoKey = team ? `teams:${who.team}` : `students:${who.student}`;
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [aiOnly, setAiOnly] = useState(false);
  const [tab, setTab] = useState<Tab>(session ? "recordings" : "ledger");
  // Picking a team from a student's canvas: a team has none, so its ledger shows.
  const gone = tab === "canvas" && !(canvas && !team);
  useEffect(() => {
    if (gone) setTab("ledger");
  }, [gone]);
  const [open, setOpen] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const { toast, say } = useToast();

  const beforeRef = useRef(before);
  beforeRef.current = before;
  const read = useCallback(
    async (alive: () => boolean) => {
      try {
        await beforeRef.current?.();
        const got = await loadLedgerWhole(projectId, team ? { team: who.team } : { student: who.student });
        if (!alive()) return;
        setLedger(got);
        setError(null);
      } catch (e) {
        if (alive()) setError(messageOf(e));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectId, whoKey],
  );
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let alive = true;
    setLedger(null);
    setOpen(null);
    void read(() => alive);
    // Whoever it is about may have done more while the reader was elsewhere.
    const again = () => void read(() => alive);
    window.addEventListener("focus", again);
    return () => {
      alive = false;
      window.removeEventListener("focus", again);
    };
  }, [read, tries]);

  const rows = useMemo(() => buildRows(ledger?.events ?? [], ledger?.messages), [ledger]);
  const shown = useMemo(() => ({ find, aiOnly, nameOf }), [find, aiOnly, nameOf]);
  const table = useMemo(() => tableRows(rows, shown), [rows, shown]);
  const recs = useMemo(() => recordings(ledger?.events ?? []), [ledger]);
  const recsNow = useMemo(() => recordingsShown(recs, shown), [recs, shown]);

  const opened = open === null ? null : (rows.find((r) => r.id === open) ?? null);
  const alone = opened !== null || session !== null;
  useEffect(() => onAlone?.(alone), [alone, onAlone]);

  // Back from a page: the list is where it was left, and so is the keyboard.
  const scroller = useRef<HTMLDivElement>(null);
  const left = useRef<{ top: number; focus: string } | null>(null);
  const leave = (focus: string) => void (left.current = { top: scroller.current?.scrollTop ?? 0, focus });
  useLayoutEffect(() => {
    if (alone || !left.current || !scroller.current) return;
    scroller.current.scrollTop = left.current.top;
    scroller.current.querySelector<HTMLElement>(`[data-go="${left.current.focus}"] button`)?.focus({ preventScroll: true });
    left.current = null;
  }, [alone, ledger]);

  if (session) {
    const i = recsNow.findIndex((r) => r.id === session);
    const turn = (to: Recording | undefined) => to && onSession({ student: to.studentId, session: to.id });
    const student = recs.find((r) => r.id === session)?.studentId ?? ("student" in who ? who.student : null);
    if (!student) {
      return ledger ? <Gone what="That recording isn’t in this ledger." onBack={() => onSession(null)} /> : <p className="lg-wait">Loading…</p>;
    }
    return (
      <SessionReplay
        key={session}
        projectId={projectId}
        studentId={student}
        session={session}
        name={mine ? title : nameOf(student)}
        asker={mine ? "You" : nameOf(student)}
        place={i < 0 ? null : { at: i + 1, of: recsNow.length }}
        onPrevious={i > 0 ? () => turn(recsNow[i - 1]) : undefined}
        onNext={i >= 0 && i < recsNow.length - 1 ? () => turn(recsNow[i + 1]) : undefined}
        onBack={() => {
          setTab("recordings");
          onSession(null);
        }}
      />
    );
  }
  if (opened?.k === "tab") {
    return <PicturesPage row={opened} name={mine ? title : nameOf(opened.studentId)} onBack={() => setOpen(null)} />;
  }
  if (opened && opened.k !== "act") {
    const prompts = table.filter((r) => r.k === "prompt");
    const i = prompts.findIndex((r) => r.id === opened.id);
    const go = (to: ViewRow | undefined) => to && setOpen(to.id);
    return (
      <PromptPage
        row={opened}
        name={mine ? title : nameOf(opened.studentId)}
        next={nextAfter(rows, opened)}
        place={i < 0 ? null : { at: i + 1, of: prompts.length }}
        onPrevious={i > 0 ? () => go(prompts[i - 1]) : undefined}
        onNext={i >= 0 && i < prompts.length - 1 ? () => go(prompts[i + 1]) : undefined}
        onBack={() => setOpen(null)}
      />
    );
  }

  const rec = tab === "recordings";
  const tabs: Tab[] = ["ledger", "recordings", ...(canvas && !team ? (["canvas"] as const) : [])];
  const cols = team ? 5 : 4;
  const dayRow = (at: string) => (
    <tr className="day" key={`day-${dayKey(at)}`}>
      <th colSpan={cols} scope="rowgroup">
        {sayDayHead(at)}
      </th>
    </tr>
  );
  const student = (id: string) =>
    team ? (
      <td className="n">
        <div>
          <Avatar name={nameOf(id)} />
          {firstName(nameOf(id))}
        </div>
      </td>
    ) : null;

  return (
    <section className={`lg-main${mine ? " mine" : ""}`} aria-label={mine ? "My ledger" : `Ledger of ${title}`}>
      <div className="wk-hd">
        <div className="wk-ti">
          <h2>{mine ? "My ledger" : title}</h2>
          {ledger ? <Parts parts={rec ? sayRecordings(recs) : saySummary(summarise(ledger.events))} /> : <p>Loading…</p>}
        </div>
        <button type="button" className="wk-b end" disabled={!ledger} onClick={() => setExporting(true)}>
          <WIcon name="FileDownload" />
          Export AI use
        </button>
        {mine ? (
          <p className="wk-tell lg-tell">
            <WIcon name="Visibility" />
            Your instructor sees this same list.
            <button type="button" className="wk-ln" onClick={() => setRecorded(true)}>
              What is recorded
            </button>
          </p>
        ) : null}
      </div>

      <div className="lg-bar">
        {tab === "canvas" ? null : (
          <>
            <span className="wk-s">
              <WIcon name="Search" />
              <input
                className="wk-f"
                type="search"
                placeholder="Search"
                aria-label={rec ? "Search recordings" : "Search this ledger"}
                value={find}
                onChange={(e) => setFind(e.target.value)}
              />
            </span>
            <span className="wk-dd">
              <select className="wk-f" aria-label="Show" value={aiOnly ? "1" : "0"} onChange={(e) => setAiOnly(e.target.value === "1")}>
                <option value="0">{rec ? "All recordings" : "All actions"}</option>
                <option value="1">{rec ? "With AI prompts" : "AI only"}</option>
              </select>
              <WIcon name="ExpandMore" />
            </span>
          </>
        )}
        <div className="wk-pills" role="group" aria-label="View">
          {tabs.map((t) => (
            <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
              {TABS[t]}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="lg-fail" role="alert">
          <span>{error}</span>
          <button type="button" className="wk-b" onClick={() => setTries((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : null}

      {tab === "canvas" && "student" in who ? (
        <div className="lg-canvas">
          <WatchedCanvas key={who.student} projectId={projectId} studentId={who.student} name={title} />
        </div>
      ) : (
        <div className="lg-tw" ref={scroller}>
          {!ledger ? (
            error ? null : <p className="lg-none">Loading…</p>
          ) : rec ? (
            recsNow.length ? (
              <table className="lg-lt">
                <thead>
                  <tr>
                    <th aria-label="Play" />
                    <th>Time</th>
                    <th>Worked on</th>
                    <th>Length</th>
                    {team ? <th>Student</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {recsNow.flatMap((r, i) => {
                    const span = saySpan(r.startedAt, r.endedAt);
                    const play = () => {
                      leave(`rec-${r.id}`);
                      onSession({ student: r.studentId, session: r.id });
                    };
                    return [
                      i && dayKey(recsNow[i - 1].startedAt) === dayKey(r.startedAt) ? null : dayRow(r.startedAt),
                      <tr key={r.id} className="rc" data-go={`rec-${r.id}`} onClick={play}>
                        <td className="p">
                          <button
                            type="button"
                            className="wk-ib"
                            aria-label={`Play ${mine ? "my" : `${firstName(nameOf(r.studentId))}’s`} recording, ${span}`}
                          >
                            <WIcon name="PlayArrow" />
                          </button>
                        </td>
                        <td className="t">{span}</td>
                        <td className="a">
                          <div>
                            <p>
                              <span>
                                <b>{r.items.join(", ") || "Workspace"}</b>
                              </span>
                              <span>{holds(r)}</span>
                            </p>
                          </div>
                        </td>
                        <td className="l">{sayMinutes(minutes(r))}</td>
                        {student(r.studentId)}
                      </tr>,
                    ];
                  })}
                </tbody>
              </table>
            ) : (
              <p className="lg-none">{recs.length ? "No recordings match." : "No recordings yet."}</p>
            )
          ) : table.length ? (
            <table className="lg-lt">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Item</th>
                  {team ? <th>Student</th> : null}
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {table.flatMap((r, i) => {
                  const ai = isAiRow(r);
                  const read = () => {
                    leave(`row-${r.id}`);
                    setOpen(r.id);
                  };
                  return [
                    i && dayKey(table[i - 1].at) === dayKey(r.at) ? null : dayRow(r.at),
                    <tr key={r.id} className={ai ? "pr" : undefined} data-go={`row-${r.id}`} onClick={ai ? read : undefined}>
                      <td className="t">{clock(r.at)}</td>
                      <td className="a">
                        <div>
                          {r.k === "tab" ? (
                            <>
                              <WIcon name="ScreenShare" size={18} />
                              <p>
                                <span>
                                  <b>{r.say}</b> {said(r)}
                                </span>
                                <span>Prompts typed there are only in the pictures.</span>
                              </p>
                            </>
                          ) : r.k === "act" ? (
                            <span>{sayAct(r)}</span>
                          ) : (
                            <>
                              <WIcon name="AutoAwesome" size={18} />
                              <p>
                                <span>
                                  <b>{r.say}</b> {oneLine(said(r))}
                                </span>
                                {r.k === "prompt" ? (
                                  <span>{r.reply === null ? "No reply yet" : `Claude replied: ${oneLine(r.reply)}`}</span>
                                ) : null}
                              </p>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="w" title={r.item}>
                        {r.item}
                      </td>
                      {student(r.studentId)}
                      <td className="o">
                        {ai ? (
                          <button type="button" className="wk-ib" aria-label={r.k === "tab" ? "See the pictures" : "Read in full"}>
                            <WIcon name="ArrowForward" />
                          </button>
                        ) : null}
                      </td>
                    </tr>,
                  ];
                })}
              </tbody>
            </table>
          ) : (
            <p className="lg-none">{find.trim() || aiOnly ? "Nothing matches your search." : "Nothing recorded yet."}</p>
          )}
        </div>
      )}

      {exporting && ledger ? (
        <ExportDialog
          projectId={projectId}
          nameOf={nameOf}
          groups={groups}
          own={groups ? undefined : { key: whoKey, name: title }}
          first={whoKey}
          loaded={{ key: whoKey, ledger }}
          onClose={() => setExporting(false)}
          onDone={(file) => say(`${file} downloaded`)}
        />
      ) : null}
      {recorded ? <RecordedDialog onClose={() => setRecorded(false)} /> : null}
      {toast}
    </section>
  );
}

function Gone({ what, onBack }: { what: string; onBack: () => void }) {
  return (
    <div className="lg-page">
      <div className="wk-hd">
        <button type="button" className="wk-b" onClick={onBack}>
          <WIcon name="ArrowBack" />
          Back to recordings
        </button>
      </div>
      <p role="alert">{what}</p>
    </div>
  );
}
