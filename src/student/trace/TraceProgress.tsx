"use client";

// Progress, from the student's side: where the team stands, as a timeline of
// what it has recorded (chats, sources, its own evidence) and the course's
// milestones, grouped by teaching week with what's coming up on top. Beside it,
// an assistant that answers from that timeline only.
//
// Reads TraceData only (no tables), and takes "today" from the view's asOf, so
// what's "Coming up" here is what the milestone statuses say is coming up.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  TraceAccessError,
  chipLabel,
  entryMeta,
  formatDay,
  groupTimeline,
  linksOf,
  traceBibliography,
  type ChatEntry,
  type MilestoneEntry,
  type Person,
  type StudentProgressView,
  type StudentRecord,
  type Style,
  type TimelineEntry,
  type TraceAssistant,
  type TraceData,
} from "@/trace";
import { SIcon } from "../icons";
import { intentOf } from "./assistant";
import { formatTime } from "./format";
import { AddSourceDialog, HandInDialog, LinkSourcesDialog, ProjectNameDialog } from "./RecordControls";
import "./trace.css";

interface Turn {
  id: number;
  role: "you" | "ai";
  text: string;
  refs: string[];
  /** Show the reference list under this answer. */
  bibliography?: boolean;
  offline?: boolean;
}

const ICON: Record<TimelineEntry["kind"], string> = {
  chat: "chat",
  source: "book",
  evidence: "mic",
  milestone: "flag",
};

type Load = { state: "loading" } | { state: "error"; message: string; retry: boolean } | { state: "ready"; view: StudentProgressView };

export function TraceProgress({
  data,
  assistant,
  onOpenChat,
  onAddChats,
  record,
  back,
}: {
  data: Pick<TraceData, "studentProgress">;
  assistant: TraceAssistant;
  onOpenChat: (chatId: string) => void;
  /** Opens "Add chats from claude.ai". Without it, the button isn't shown. */
  onAddChats?: () => void;
  /** Where sources, links, the project's name and hand-ins go. Without it, the timeline is read-only. */
  record?: StudentRecord;
  /** A way back to where Progress was opened from (the Workspace), above the title. */
  back?: Back;
}) {
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const read = useCallback(async () => {
    try {
      setLoad({ state: "ready", view: await data.studentProgress() });
    } catch (e) {
      setLoad(
        e instanceof TraceAccessError
          ? { state: "error", message: e.message, retry: false }
          : { state: "error", message: "Your progress didn't load. Check your connection and try again.", retry: true },
      );
    }
  }, [data]);

  useEffect(() => {
    void read();
  }, [read]);

  if (load.state === "loading") {
    return (
      <section className="sv-screen" aria-label="Progress" aria-busy="true">
        <Head eyebrow="" scan={null} onAddChats={onAddChats} back={back} />
        <p className="sv-pg-empty" role="status">
          Loading your progress…
        </p>
      </section>
    );
  }
  if (load.state === "error") {
    return (
      <section className="sv-screen" aria-label="Progress">
        <Head eyebrow="" scan={null} onAddChats={onAddChats} back={back} />
        <p className="sv-pg-error" role="alert">
          {load.message}
        </p>
        {load.retry && (
          <div>
            <button type="button" className="sv-btn outline sm" onClick={() => void read()}>
              Try again
            </button>
          </div>
        )}
      </section>
    );
  }
  return (
    <ProgressBody
      key={load.view.team.id}
      view={load.view}
      assistant={assistant}
      onOpenChat={onOpenChat}
      onAddChats={onAddChats}
      record={record}
      reload={read}
      back={back}
    />
  );
}

type Back = { label: string; onClick: () => void };

function Head({
  eyebrow,
  scan,
  onAddChats,
  onAddSource,
  projectAction,
  back,
}: {
  eyebrow: string;
  scan: string | null;
  onAddChats?: () => void;
  onAddSource?: () => void;
  /** "Name your project" or "Rename", after the eyebrow. */
  projectAction?: React.ReactNode;
  back?: Back;
}) {
  return (
    <div className="sv-head sv-pg-head">
      <div className="sv-pg-headtext">
        {back && (
          <button type="button" className="sv-back" onClick={back.onClick}>
            <span aria-hidden="true">‹</span> {back.label}
          </button>
        )}
        {(eyebrow || projectAction) && (
          <div className="sv-eyebrow">
            {eyebrow}
            {projectAction}
          </div>
        )}
        <h1 className="sv-h1">Progress</h1>
      </div>
      {scan && <span className="sv-pg-scan">{scan}</span>}
      {onAddSource && (
        <button type="button" className="sv-btn outline sm" onClick={onAddSource}>
          <SIcon name="book" size={15} />
          Add a source
        </button>
      )}
      {onAddChats && (
        <button type="button" className="sv-btn outline sm" onClick={onAddChats}>
          <SIcon name="upload" size={15} />
          Add chats from claude.ai
        </button>
      )}
    </div>
  );
}

type Dialog =
  | { kind: "source" }
  | { kind: "project" }
  | { kind: "handIn"; milestone: MilestoneEntry }
  | { kind: "links"; chat: ChatEntry };

const anchor = (id: string) => `tr-entry-${id.replace(/[^a-z0-9-]/gi, "-")}`;

function ProgressBody({
  view,
  assistant,
  onOpenChat,
  onAddChats,
  record,
  reload,
  back,
}: {
  view: StudentProgressView;
  assistant: TraceAssistant;
  onOpenChat: (chatId: string) => void;
  onAddChats?: () => void;
  record?: StudentRecord;
  reload: () => Promise<void>;
  back?: Back;
}) {
  const groups = useMemo(() => groupTimeline(view.entries, view.asOf, view.course.weekOneMonday), [view]);
  const byId = useMemo(() => new Map(view.entries.map((e) => [e.id, e])), [view.entries]);
  const people = useMemo(() => new Map(view.team.members.map((p) => [p.id, p])), [view.team.members]);
  const insights = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const i of view.insights) m.set(i.entryId, [...(m.get(i.entryId) ?? []), i.text]);
    return m;
  }, [view.insights]);

  // The newest thing on the timeline starts open, so the page says something before anyone clicks.
  const [sel, setSel] = useState<string | null>(() => groups.find((g) => !g.upcoming)?.entries[0]?.id ?? null);
  const [agentOpen, setAgentOpen] = useState(true);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [style, setStyle] = useState<Style>("apa");
  const [copied, setCopied] = useState<"" | "copied" | "failed">("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [saved, setSaved] = useState("");
  const nextId = useRef(0);
  const logRef = useRef<HTMLDivElement | null>(null);
  const jumpTo = useRef<string | null>(null);

  const ask = useCallback(
    async (question: string) => {
      const base = nextId.current;
      nextId.current += 2;
      const bibliography = intentOf(question, view.entries) === "bibliography";
      if (bibliography && /harvard/i.test(question)) setStyle("harvard");
      setAgentOpen(true);
      setTurns((t) => [...t, { id: base, role: "you", text: question, refs: [] }]);
      setBusy(true);
      try {
        const r = await assistant.ask(question, view);
        const refs = r.refs.filter((id) => byId.has(id) && !byId.get(id)?.redacted);
        setTurns((t) => [...t, { id: base + 1, role: "ai", text: r.text, refs, bibliography, offline: r.offline }]);
      } catch {
        setTurns((t) => [...t, { id: base + 1, role: "ai", text: "The assistant didn't answer. Try again in a moment.", refs: [] }]);
      } finally {
        setBusy(false);
      }
    },
    [assistant, view, byId],
  );

  // Open with an answer to the question everyone has.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void ask("How am I doing?");
  }, [ask]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length]);

  useEffect(() => {
    if (!jumpTo.current) return;
    const el = document.getElementById(anchor(jumpTo.current));
    jumpTo.current = null;
    el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    el?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }, [sel]);

  const select = (id: string) => {
    jumpTo.current = id;
    setSel(id);
  };

  const send = () => {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void ask(text);
  };

  const bib = useMemo(() => traceBibliography(view.entries, style), [view.entries, style]);
  // traceBibliography leaves redacted sources out; say how many, so the list doesn't look complete when it isn't.
  const redactedSources = useMemo(() => view.entries.filter((e) => e.kind === "source" && e.redacted).length, [view.entries]);
  const bibText = useMemo(
    () => [style === "apa" ? "References" : "Reference list", "", ...bib.entries.flatMap((e) => [e.plain, ""])].join("\n").trimEnd(),
    [bib, style],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bibText);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([bibText + "\n"], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = style === "apa" ? "references-apa.txt" : "references-harvard.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const chip = (id: string) => {
    const e = byId.get(id);
    if (!e) return null;
    return (
      <button key={id} type="button" className="sv-pg-chip" onClick={() => select(id)} title={e.title || undefined}>
        {chipLabel(e)}
      </button>
    );
  };

  const myChats = useMemo(
    () => view.entries.filter((e): e is ChatEntry => e.kind === "chat" && e.byId === view.me.id).reverse(),
    [view.entries, view.me.id],
  );
  const teamSources = useMemo(
    () => view.entries.filter((e) => (e.kind === "source" || e.kind === "evidence") && !e.redacted).reverse(),
    [view.entries],
  );
  /** After a change: read the timeline again, say what happened, and open what changed. */
  const changed = async (message: string, open?: string) => {
    await reload();
    setSaved(message);
    if (open) select(open);
  };

  const scan = view.lastScanAt
    ? `Collage Capture last checked ${formatDay(view.lastScanAt)}, ${formatTime(view.lastScanAt)}`
    : null;
  const empty = view.entries.every((e) => e.kind === "milestone");

  return (
    <section className="sv-screen sv-pg-screen" aria-label="Progress">
      <Head
        eyebrow={[view.course.code, view.team.name, view.team.project].filter(Boolean).join(" · ")}
        scan={scan}
        onAddChats={onAddChats}
        onAddSource={record ? () => setDialog({ kind: "source" }) : undefined}
        back={back}
        projectAction={
          record ? (
            <button type="button" className="sv-pg-textbtn sv-pg-namebtn" onClick={() => setDialog({ kind: "project" })}>
              {view.team.project ? "Rename" : "Name your project"}
            </button>
          ) : undefined
        }
      />
      <p className="sv-visually-hidden" role="status">
        {saved}
      </p>
      <div className="sv-pg-body">
        <div className="sv-pg-tl" role="region" aria-label="Timeline" tabIndex={-1}>
          {empty && (
            <p className="sv-pg-empty">
              Nothing recorded yet. Chats you include and sources you add show up here, by week, next to the
              course&rsquo;s milestones.
            </p>
          )}
          {groups.map((g) => (
            <section key={g.key} className="sv-pg-group" aria-labelledby={`tr-g-${g.key}`}>
              <h2 id={`tr-g-${g.key}`}>{g.title}</h2>
              <div className="sv-pg-entries">
                <span aria-hidden="true" className={"sv-pg-line" + (g.upcoming ? " ahead" : "")} />
                {g.entries.map((e) => (
                  <EntryRow
                    key={e.id}
                    e={e}
                    entries={view.entries}
                    me={view.me}
                    people={people}
                    notes={insights.get(e.id) ?? []}
                    open={sel === e.id}
                    onToggle={() => setSel(sel === e.id ? null : e.id)}
                    chip={chip}
                    onAsk={() => void ask(e.title)}
                    onOpenChat={onOpenChat}
                    onHandIn={record && e.kind === "milestone" ? () => setDialog({ kind: "handIn", milestone: e }) : undefined}
                    onLinkSources={record && e.kind === "chat" && e.byId === view.me.id ? () => setDialog({ kind: "links", chat: e }) : undefined}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>

        {agentOpen && (
          <aside className="sv-pg-agent" aria-label="Assistant">
            <div className="sv-pg-agenthead">
              <span className="sv-pg-spark">
                <SIcon name="sparkle" size={18} />
              </span>
              <h2 className="name">Assistant</h2>
              <button
                type="button"
                className="sv-pg-iconbtn"
                aria-label="Hide the assistant"
                title="Hide"
                onClick={() => setAgentOpen(false)}
              >
                <SIcon name="sidePanel" size={18} />
              </button>
            </div>

            <div className="sv-pg-log" ref={logRef} aria-live="polite" role="log" aria-label="Conversation with the assistant">
              {turns.map((t) => (
                <div key={t.id} className="sv-pg-turn">
                  {t.role === "you" ? (
                    <div className="sv-pg-you">{t.text}</div>
                  ) : (
                    <div className="sv-pg-ai">{t.text}</div>
                  )}
                  {t.refs.length > 0 && (
                    <div className="sv-pg-chips" role="group" aria-label="Entries this answer is based on">
                      {t.refs.map(chip)}
                    </div>
                  )}
                  {t.bibliography && bib.entries.length > 0 && (
                    <div className="sv-pg-bib" aria-label="Reference list" role="group">
                      <div className="sv-pg-seg" role="group" aria-label="Referencing style">
                        {(["apa", "harvard"] as const).map((s) => (
                          <button
                            key={s}
                            type="button"
                            aria-pressed={style === s}
                            onClick={() => {
                              setStyle(s);
                              setCopied("");
                            }}
                          >
                            {s === "apa" ? "APA" : "Harvard"}
                          </button>
                        ))}
                      </div>
                      <ol className="sv-pg-refs">
                        {bib.entries.map((r) => (
                          <li key={r.key}>
                            {r.parts.map((p, i) => (p.italic ? <em key={i}>{p.text}</em> : <span key={i}>{p.text}</span>))}
                            {r.problems
                              .filter((p) => p.severity === "fix")
                              .map((p) => (
                                <span key={p.code} className="sv-pg-refnote">
                                  {p.message}
                                </span>
                              ))}
                          </li>
                        ))}
                      </ol>
                      {redactedSources > 0 && (
                        <p className="sv-pg-refnote">
                          {redactedSources === 1 ? "1 redacted source is" : `${redactedSources} redacted sources are`} left out.
                        </p>
                      )}
                      <div className="sv-pg-bibbtns">
                        <button type="button" className="sv-btn primary sm" onClick={() => void copy()}>
                          {copied === "copied" ? "Copied" : `Copy ${style === "apa" ? "APA" : "Harvard"} list`}
                        </button>
                        <button type="button" className="sv-btn outline sm" onClick={download}>
                          Download
                        </button>
                        <span role="status" className="sv-pg-scan">
                          {copied === "copied" ? "Copied to your clipboard." : copied === "failed" ? "Couldn't copy. Use Download instead." : ""}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {busy && <p className="sv-pg-scan">Thinking…</p>}
            </div>

            <div className="sv-pg-compose">
              <div className="sv-pg-quick">
                <button type="button" className="strong" onClick={() => void ask("Create a bibliography from all my sources")}>
                  Bibliography
                </button>
                <button type="button" onClick={() => void ask("What’s weak?")}>
                  What&rsquo;s weak?
                </button>
                <button type="button" onClick={() => void ask("What should we do next?")}>
                  What&rsquo;s next?
                </button>
              </div>
              <div className="sv-pg-inputrow">
                <textarea
                  aria-label="Ask about your progress"
                  rows={2}
                  value={draft}
                  placeholder="Ask about your progress"
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                />
                <button type="button" className="sv-pg-send" aria-label="Send" onClick={send} disabled={busy}>
                  <SIcon name="send" size={15} />
                </button>
              </div>
              {turns.some((t) => t.offline) && (
                <p className="sv-pg-fine">Answers come from your timeline only. They don&rsquo;t use AI yet.</p>
              )}
            </div>
          </aside>
        )}
      </div>

      {record && dialog?.kind === "source" && (
        <AddSourceDialog
          myChats={myChats}
          onClose={() => setDialog(null)}
          onSave={async (s) => {
            const id = await record.addSource(s);
            await changed(s.kind === "source" ? "Source added to your team's record." : "Evidence added to your team's record.", id);
            return id;
          }}
        />
      )}
      {record && dialog?.kind === "links" && (
        <LinkSourcesDialog
          chat={dialog.chat}
          sources={teamSources}
          onClose={() => setDialog(null)}
          onSave={async (add, remove) => {
            for (const id of add) await record.linkSource(dialog.chat.id, id);
            for (const id of remove) await record.unlinkSource(dialog.chat.id, id);
            await changed("Saved which sources this chat used.", dialog.chat.id);
          }}
        />
      )}
      {record && dialog?.kind === "project" && (
        <ProjectNameDialog
          current={view.team.project}
          onClose={() => setDialog(null)}
          onSave={async (title) => {
            await record.nameProject(title);
            await changed("Project name saved.");
          }}
        />
      )}
      {record && dialog?.kind === "handIn" && (
        <HandInDialog
          milestone={dialog.milestone}
          onClose={() => setDialog(null)}
          onSave={async (body) => {
            await record.handIn(dialog.milestone.id, body);
            await changed(`Handed in: ${dialog.milestone.title}.`, dialog.milestone.id);
          }}
        />
      )}

      {!agentOpen && (
        <button type="button" className="sv-pg-fab" onClick={() => setAgentOpen(true)}>
          <SIcon name="sparkle" size={17} />
          Assistant
        </button>
      )}
    </section>
  );
}

function EntryRow({
  e,
  entries,
  me,
  people,
  notes,
  open,
  onToggle,
  chip,
  onAsk,
  onOpenChat,
  onHandIn,
  onLinkSources,
}: {
  e: TimelineEntry;
  entries: TimelineEntry[];
  me: Person;
  people: Map<string, Person>;
  notes: string[];
  open: boolean;
  onToggle: () => void;
  chip: (id: string) => React.ReactNode;
  onAsk: () => void;
  onOpenChat: (chatId: string) => void;
  /** Hand work in for this milestone (or a new version). */
  onHandIn?: () => void;
  /** Say which of the team's sources this chat of the student's own used. */
  onLinkSources?: () => void;
}) {
  const ahead = e.kind === "milestone" && (e.status === "upcoming" || e.status === "due_soon");
  const overdue = e.kind === "milestone" && (e.status === "missed" || e.status === "late");
  const dot = ["sv-pg-dot", e.kind, ahead ? "upcoming" : "", overdue ? "overdue" : ""].filter(Boolean).join(" ");
  const detailId = `${anchor(e.id)}-detail`;
  const mine = e.byId === me.id;
  const by = e.byId ? people.get(e.byId) : undefined;
  const title = e.redacted ? (mine ? "Redacted by you" : by ? `Redacted by ${by.name}` : "Redacted by student") : e.title;
  const links = linksOf(e, entries);
  const linkLabel = e.kind === "source" || e.kind === "evidence" ? "Used in" : "Builds on";

  return (
    <div id={anchor(e.id)} className="sv-pg-entry" data-kind={e.kind}>
      <span aria-hidden="true" className={dot}>
        <SIcon name={ICON[e.kind]} size={15} />
      </span>
      <div className={"sv-pg-card" + (open ? " open" : "") + (e.redacted ? " redacted" : "")}>
        <button type="button" className="sv-pg-row" aria-expanded={open} aria-controls={detailId} onClick={onToggle}>
          <span className="sv-pg-title">{title}</span>
          <span className={"sv-pg-meta" + (overdue ? " overdue" : "")}>{entryMeta(e)}</span>
          <span className={"sv-pg-chev" + (open ? " open" : "")} aria-hidden="true">
            <SIcon name="chevronRight" size={16} />
          </span>
        </button>
        {open && (
          <div className="sv-pg-detail" id={detailId}>
            {e.redacted ? (
              <p className="sv-pg-summary sv-pg-muted">
                {mine ? "You redacted this. " : ""}Nobody can see what it said, and the teaching team sees only that
                something was here.
              </p>
            ) : (
              <>
                {e.kind === "milestone" && e.claim && <blockquote className="sv-pg-claim">{e.claim}</blockquote>}
                {e.summary && <p className="sv-pg-summary">{e.summary}</p>}
                {e.kind === "source" && e.source && (
                  <>
                    <p className="sv-pg-summary sv-pg-muted">As recorded: {e.source.recorded}</p>
                    {e.source.note && <p className="sv-pg-summary">{e.source.note}</p>}
                  </>
                )}
                {e.kind === "evidence" && e.fileName && <p className="sv-pg-summary sv-pg-muted">File: {e.fileName}</p>}
                {notes.map((n) => (
                  <p key={n} className="sv-pg-note">
                    <span className="sv-pg-spark" aria-hidden="true">
                      <SIcon name="sparkle" size={14} />
                    </span>
                    <span>
                      <span className="sv-visually-hidden">Assistant&rsquo;s note: </span>
                      {n}
                    </span>
                  </p>
                ))}
                {by && !mine && e.kind !== "milestone" && (
                  <p className="sv-pg-summary sv-pg-muted">
                    {e.kind === "chat" ? `${by.name}’s chat.` : `Added by ${by.name}.`}
                  </p>
                )}
                {e.kind === "milestone" && by && <p className="sv-pg-summary sv-pg-muted">Handed in by {mine ? "you" : by.name}.</p>}
                {links.length > 0 && (
                  <div className="sv-pg-links">
                    <span className="sv-eyebrow">{linkLabel}</span>
                    {links.map((l) => chip(l.key))}
                  </div>
                )}
                <div className="sv-pg-actions">
                  <button type="button" className="sv-pg-act" onClick={onAsk}>
                    <span className="sv-pg-spark">
                      <SIcon name="sparkle" size={14} />
                    </span>
                    Ask about this
                  </button>
                  {e.kind === "source" && e.source && (e.source.doi || e.source.url) && (
                    <a
                      className="sv-pg-act"
                      href={e.source.doi ? `https://doi.org/${e.source.doi}` : e.source.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <SIcon name="openInNew" size={14} />
                      Open the source
                    </a>
                  )}
                  {e.kind === "milestone" && onHandIn && (
                    <button type="button" className="sv-pg-act" onClick={onHandIn}>
                      <SIcon name="upload" size={14} />
                      {e.claim ? "Hand in a new version" : "Hand in"}
                    </button>
                  )}
                  {e.kind === "chat" && mine && onLinkSources && (
                    <button type="button" className="sv-pg-act" onClick={onLinkSources}>
                      <SIcon name="book" size={14} />
                      Sources it used
                    </button>
                  )}
                  {e.kind === "chat" && mine && (
                    <>
                      <button type="button" className="sv-pg-act" onClick={() => onOpenChat(e.chatId)}>
                        <SIcon name="chatLines" size={14} />
                        Read the whole chat
                      </button>
                      {e.claudeUrl && (
                        <a className="sv-pg-act" href={e.claudeUrl} target="_blank" rel="noreferrer">
                          <SIcon name="openInNew" size={14} />
                          Open in claude.ai
                        </a>
                      )}
                      {/* Both happen in the chat itself, where the student can see what they're taking back. */}
                      <button type="button" className="sv-pg-textbtn" onClick={() => onOpenChat(e.chatId)}>
                        Redact or delete
                      </button>
                    </>
                  )}
                  {e.kind === "chat" && !mine && (
                    <span className="sv-pg-scan">Only {by?.name ?? "its author"} can open this chat.</span>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
