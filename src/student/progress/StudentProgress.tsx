"use client";

// Progress, from the student's side (0064): where the team stands, as a
// timeline of what it has recorded — chats, sources, its own evidence, and the
// course's milestones — grouped by teaching week, with the milestones still to
// come on top. Beside it, an assistant that answers from that record only.
//
// Read-only. The one change a student can make to their trail from here is
// redacting a message, and that happens in the chat reader, one message at a
// time, with a confirmation that says what staff will see.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Enrolment } from "@/checkins/studentData";
import { loadTrail, ProgressNotInstalledError } from "@/progress/data";
import { bibliography, bibliographyText, type CiteStyle } from "@/progress/bibliography";
import { buildTimeline, fmtDay, fmtTime, type Entry, type Timeline } from "@/progress/model";
import {
  bibliographyReply,
  CANT_ANSWER,
  entryReply,
  routeQuestion,
  statusReply,
  weakReply,
  type Reply,
} from "@/progress/assistant";
import type { Trail } from "@/progress/types";
import { SIcon } from "../icons";
import "./progress.css";

interface Turn {
  id: number;
  role: "you" | "ai";
  text: string;
  chips: string[];
  bibliography?: boolean;
}

const ICON: Record<Entry["kind"], string> = {
  chat: "chat",
  source: "book",
  evidence: "mic",
  milestone: "flag",
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export function StudentProgress({
  enrolment,
  onOpenChat,
}: {
  enrolment: Enrolment;
  onOpenChat: (chatId: string) => void;
}) {
  const team = enrolment.team;
  const [trail, setTrail] = useState<Trail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notInstalled, setNotInstalled] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    if (!team) return;
    try {
      const t = await loadTrail(enrolment.course.id, team.id);
      setTrail(t);
      setNow(new Date());
      setError(null);
    } catch (e) {
      if (e instanceof ProgressNotInstalledError) setNotInstalled(true);
      setError(String((e as Error)?.message ?? e));
    }
  }, [enrolment.course.id, team]);

  useEffect(() => {
    void load();
  }, [load]);

  // A scan can land while the page is open in another tab: re-read on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const who = useMemo(
    () => ({
      me: enrolment.student.id,
      names: new Map(enrolment.teammates.map((s) => [s.id, firstName(s.name)])),
    }),
    [enrolment.student.id, enrolment.teammates],
  );
  const tl = useMemo(() => (trail ? buildTimeline(trail, who, now) : null), [trail, who, now]);

  if (!team) {
    return (
      <section className="sv-screen">
        <ProgressHead eyebrow={enrolment.course.name} scan={null} />
        <p className="sv-pg-empty">
          Progress follows your team&rsquo;s project. You&rsquo;re not on a team yet, so there&rsquo;s nothing to
          show. Your instructor puts you on one.
        </p>
      </section>
    );
  }

  if (error && !trail) {
    return (
      <section className="sv-screen">
        <ProgressHead eyebrow={team.name} scan={null} />
        <p className="sv-pg-error" role="alert">
          {notInstalled ? error : `Couldn’t load your progress: ${error}`}
        </p>
        {!notInstalled && (
          <div>
            <button type="button" className="sv-btn outline sm" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
      </section>
    );
  }

  if (!trail || !tl) {
    return (
      <section className="sv-screen">
        <ProgressHead eyebrow={team.name} scan={null} />
        <p className="sv-pg-empty">Loading…</p>
      </section>
    );
  }

  const lastUpload = trail.uploads.reduce<string | null>(
    (best, u) => (!best || u.captured_at > best ? u.captured_at : best),
    null,
  );

  return (
    <ProgressBody
      key={team.id}
      eyebrow={trail.project?.title || team.name}
      scan={lastUpload ? `Last recorded ${fmtDay(lastUpload)}, ${fmtTime(lastUpload)}` : "Nothing recorded yet"}
      trail={trail}
      tl={tl}
      now={now}
      onOpenChat={onOpenChat}
    />
  );
}

function ProgressHead({ eyebrow, scan }: { eyebrow: string; scan: string | null }) {
  return (
    <div className="sv-head sv-pg-head">
      <div style={{ flex: "1 1 260px", minWidth: 0 }}>
        <div className="sv-eyebrow">{eyebrow}</div>
        <h1 className="sv-h1">Progress</h1>
      </div>
      {scan && <span className="sv-pg-scan">{scan}</span>}
    </div>
  );
}

function ProgressBody({
  eyebrow,
  scan,
  trail,
  tl,
  now,
  onOpenChat,
}: {
  eyebrow: string;
  scan: string;
  trail: Trail;
  tl: Timeline;
  now: Date;
  onOpenChat: (chatId: string) => void;
}) {
  // The newest thing on the trail starts open, so the page says something
  // before anybody clicks.
  const [sel, setSel] = useState<string | null>(() => {
    const firstPast = tl.groups.find((g) => !g.ahead)?.entries[0];
    return firstPast?.key ?? null;
  });
  const [agentOpen, setAgentOpen] = useState(true);
  const [turns, setTurns] = useState<Turn[]>(() => {
    const r = statusReply(tl, trail, now);
    return [
      { id: 0, role: "you", text: "How am I doing?", chips: [] },
      { id: 1, role: "ai", text: r.text, chips: r.chips },
    ];
  });
  const [draft, setDraft] = useState("");
  const [bibStyle, setBibStyle] = useState<CiteStyle>("apa");
  const [copied, setCopied] = useState(false);
  const nextId = useRef(2);
  const logRef = useRef<HTMLDivElement | null>(null);
  const jumpTo = useRef<string | null>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length]);

  useEffect(() => {
    if (!jumpTo.current) return;
    const el = document.getElementById(entryAnchor(jumpTo.current));
    jumpTo.current = null;
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [sel]);

  const select = (key: string) => {
    jumpTo.current = key;
    setSel(key);
  };

  const ask = (question: string, reply: Reply) => {
    const base = nextId.current;
    nextId.current += 2;
    setAgentOpen(true);
    setTurns((t) => [
      ...t,
      { id: base, role: "you", text: question, chips: [] },
      { id: base + 1, role: "ai", text: reply.text, chips: reply.chips, bibliography: reply.bibliography },
    ]);
  };

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    const q = routeQuestion(text);
    ask(
      text,
      q === "status"
        ? statusReply(tl, trail, now)
        : q === "weak"
          ? weakReply(tl, trail, now)
          : q === "bibliography"
            ? bibliographyReply(trail)
            : CANT_ANSWER,
    );
  };

  const bib = useMemo(() => bibliography(trail.sources, bibStyle), [trail.sources, bibStyle]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bibliographyText(bib));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const download = () => {
    const blob = new Blob([bibliographyText(bib) + "\n"], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = bibStyle === "apa" ? "references-apa.txt" : "references-harvard.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const chip = (key: string) => {
    const e = tl.byKey.get(key);
    if (!e) return null;
    return (
      <button key={key} type="button" className="sv-pg-chip" onClick={() => select(key)} title={e.title}>
        {e.short}
      </button>
    );
  };

  const empty = tl.groups.every((g) => g.entries.length === 0);

  return (
    <section className="sv-screen sv-pg-screen" aria-label="Progress">
      <ProgressHead eyebrow={eyebrow} scan={scan} />
      <div className="sv-pg-body">
        <div className="sv-pg-tl" data-testid="progress-timeline">
          {empty && (
            <p className="sv-pg-empty">
              Nothing on your trail yet. Chats you include and sources you add show up here, grouped by week.
            </p>
          )}
          {tl.groups.map((g) => (
            <section key={g.key} className="sv-pg-group" aria-label={g.title}>
              <h2>{g.title}</h2>
              <div className="sv-pg-entries">
                <span aria-hidden="true" className={"sv-pg-line" + (g.ahead ? " ahead" : "")} />
                {g.entries.map((e) => (
                  <EntryRow
                    key={e.key}
                    e={e}
                    open={sel === e.key}
                    onToggle={() => setSel(sel === e.key ? null : e.key)}
                    chip={chip}
                    onAsk={() => ask(e.title, entryReply(e, tl, now))}
                    onOpenChat={onOpenChat}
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
              <span className="name">Assistant</span>
              <button
                type="button"
                className="sv-pg-iconbtn"
                aria-label="Collapse the assistant"
                title="Collapse"
                onClick={() => setAgentOpen(false)}
              >
                <SIcon name="sidePanel" size={18} />
              </button>
            </div>

            <div className="sv-pg-log" ref={logRef} aria-live="polite">
              {turns.map((t) => (
                <div key={t.id} className="sv-pg-turn">
                  {t.role === "you" ? <div className="sv-pg-you">{t.text}</div> : <div className="sv-pg-ai">{t.text}</div>}
                  {t.chips.length > 0 && <div className="sv-pg-chips">{t.chips.map(chip)}</div>}
                  {t.bibliography && (
                    <div className="sv-pg-bib" data-testid="bibliography">
                      <div className="sv-pg-seg" role="group" aria-label="Citation style">
                        <button
                          type="button"
                          aria-pressed={bibStyle === "apa"}
                          onClick={() => {
                            setBibStyle("apa");
                            setCopied(false);
                          }}
                        >
                          APA
                        </button>
                        <button
                          type="button"
                          aria-pressed={bibStyle === "harvard"}
                          onClick={() => {
                            setBibStyle("harvard");
                            setCopied(false);
                          }}
                        >
                          Harvard
                        </button>
                      </div>
                      <ol className="sv-pg-refs">
                        {bib.references.map((r) => (
                          <li key={r.source.id}>
                            {r.parts.map((p, i) => (p.italic ? <em key={i}>{p.text}</em> : <span key={i}>{p.text}</span>))}
                            {r.problems
                              .filter((p) => p.severity === "fix")
                              .map((p) => (
                                <span key={p.message} className="sv-pg-refnote">
                                  {p.message}
                                </span>
                              ))}
                          </li>
                        ))}
                      </ol>
                      <div className="sv-pg-bibbtns">
                        <button type="button" className="sv-btn primary sm" onClick={() => void copy()}>
                          {copied ? "Copied" : "Copy"}
                        </button>
                        <button type="button" className="sv-btn outline sm" onClick={download}>
                          Download
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="sv-pg-compose">
              <div className="sv-pg-quick">
                <button
                  type="button"
                  className="strong"
                  onClick={() => ask("Create a bibliography from all my sources", bibliographyReply(trail))}
                >
                  Bibliography
                </button>
                <button type="button" onClick={() => ask("What’s weak?", weakReply(tl, trail, now))}>
                  What&rsquo;s weak?
                </button>
                <button type="button" onClick={() => ask("How am I doing?", statusReply(tl, trail, now))}>
                  How am I doing?
                </button>
              </div>
              <div className="sv-pg-inputrow">
                <textarea
                  aria-label="Ask the assistant"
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
                <button type="button" className="sv-pg-send" aria-label="Send" onClick={send}>
                  <SIcon name="send" size={15} />
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {!agentOpen && (
        <button type="button" className="sv-pg-fab" onClick={() => setAgentOpen(true)}>
          <SIcon name="sparkle" size={17} />
          Assistant
        </button>
      )}
    </section>
  );
}

const entryAnchor = (key: string) => `pg-entry-${key.replace(/[^a-z0-9-]/gi, "-")}`;

function EntryRow({
  e,
  open,
  onToggle,
  chip,
  onAsk,
  onOpenChat,
}: {
  e: Entry;
  open: boolean;
  onToggle: () => void;
  chip: (key: string) => React.ReactNode;
  onAsk: () => void;
  onOpenChat: (chatId: string) => void;
}) {
  const dot = ["sv-pg-dot", e.kind, e.upcoming ? "upcoming" : "", e.overdue ? "overdue" : ""].filter(Boolean).join(" ");
  const detailId = `${entryAnchor(e.key)}-detail`;
  return (
    <div id={entryAnchor(e.key)} className="sv-pg-entry" data-testid="progress-entry" data-kind={e.kind}>
      <span aria-hidden="true" className={dot}>
        <SIcon name={ICON[e.kind]} size={15} />
      </span>
      <div className={"sv-pg-card" + (open ? " open" : "")}>
        <button type="button" className="sv-pg-row" aria-expanded={open} aria-controls={detailId} onClick={onToggle}>
          <span className="sv-pg-title">{e.title}</span>
          <span className={"sv-pg-meta" + (e.overdue ? " overdue" : "")}>{e.meta}</span>
          <span className={"sv-pg-chev" + (open ? " open" : "")} aria-hidden="true">
            <SIcon name="chevronRight" size={16} />
          </span>
        </button>
        {open && (
          <div className="sv-pg-detail" id={detailId}>
            {e.claim && <blockquote className="sv-pg-claim">{e.claim}</blockquote>}
            {e.summary && <p className="sv-pg-summary">{e.summary}</p>}
            {e.links.length > 0 && (
              <div className="sv-pg-links">
                <span className="sv-eyebrow">{e.linksLabel}</span>
                {e.links.map((k) => chip(k))}
              </div>
            )}
            <div className="sv-pg-actions">
              <button type="button" className="sv-pg-act" onClick={onAsk}>
                <span className="sv-pg-spark">
                  <SIcon name="sparkle" size={14} />
                </span>
                Ask
              </button>
              {e.kind === "chat" && (
                <>
                  <button type="button" className="sv-pg-act" onClick={() => onOpenChat(e.id)}>
                    <SIcon name="chatLines" size={14} />
                    Read the whole chat
                  </button>
                  {e.mine && e.claudeUrl && (
                    <a className="sv-pg-act" href={e.claudeUrl} target="_blank" rel="noreferrer">
                      Open in claude.ai
                    </a>
                  )}
                  {e.mine && (
                    <button type="button" className="sv-pg-textbtn" onClick={() => onOpenChat(e.id)}>
                      Redact a message
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
