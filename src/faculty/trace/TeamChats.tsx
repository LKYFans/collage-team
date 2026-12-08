"use client";

// A team's chats with Claude, read in full: the list on the left, filtered by
// whose chat it is, and the open chat on the right exactly as it arrived,
// upload by upload. A redacted message shows that it was redacted and when,
// never what it said. Read-only: staff can export a chat, not change it.

import { useEffect, useMemo, useState } from "react";
import {
  CAPTURE_SOURCE_LABEL,
  chipLabel,
  formatDay,
  threadItems,
  type ChatSummary,
  type ChatThread,
  type Team,
  type TimelineEntry,
  type StaffTraceReads,
} from "@/trace";
import { FAvatar, FIcon } from "../icons";
import { captureLabel, chatCounts, chatMarkdown, formatTime, nameIn, plural, provenanceOf, redactedLine } from "./view";

export function TeamChats({
  trace,
  team,
  chats,
  entries,
  chatId,
  onPick,
}: {
  trace: StaffTraceReads;
  team: Team;
  chats: ChatSummary[];
  entries: TimelineEntry[];
  chatId: string | null;
  onPick: (chatId: string) => void;
}) {
  const authors = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of chats) n.set(c.authorId, (n.get(c.authorId) ?? 0) + 1);
    return [...n].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count);
  }, [chats]);
  const [who, setWho] = useState<string | null>(null);
  const tintOf = (id: string) => team.members.find((p) => p.id === id)?.tint;
  const shown = who ? chats.filter((c) => c.authorId === who) : chats;
  // The chat on the URL, else the newest one in view.
  const open = chats.find((c) => c.id === chatId) ?? shown[0] ?? null;

  if (chats.length === 0) {
    return (
      <div className="fv-scroll">
        <div className="fv-card fp-empty">
          <div className="fp-emptytitle">No chats yet</div>
          <p className="fv-sub">When a member of {team.name} uploads a chat with Claude and includes it, it appears here.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fp-chats">
      <aside className="fp-chatside" aria-label="Chats">
        {authors.length > 1 ? (
          <div className="fp-filter" role="group" aria-label="Whose chats">
            <button type="button" className={`fp-pill${who === null ? " on" : ""}`} onClick={() => setWho(null)}>
              Everyone · {chats.length}
            </button>
            {authors.map((a) => (
              <button key={a.id} type="button" className={`fp-pill${who === a.id ? " on" : ""}`} onClick={() => setWho(a.id)}>
                {nameIn(team.members, a.id)} · {a.count}
              </button>
            ))}
          </div>
        ) : null}
        <ul className="fp-chatlist">
          {shown.map((c) => {
            const name = nameIn(team.members, c.authorId);
            const on = open?.id === c.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  className={`fp-chatrow${on ? " on" : ""}`}
                  aria-current={on ? "true" : undefined}
                  onClick={() => onPick(c.id)}
                >
                  <FAvatar name={name} tint={tintOf(c.authorId)} size={26} />
                  <span className="fp-chatrowtext">
                    <span className="fp-chatrowtitle">{c.title}</span>
                    <span className="fp-chatrowmeta">{[name, formatDay(c.startedAt), chatCounts(c)].join(" · ")}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      {open ? <ChatView key={open.id} trace={trace} team={team} summary={open} entries={entries} /> : null}
    </div>
  );
}

function ChatView({
  trace,
  team,
  summary,
  entries,
}: {
  trace: StaffTraceReads;
  team: Team;
  summary: ChatSummary;
  entries: TimelineEntry[];
}) {
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    trace
      .staffChat(team.id, summary.id)
      .then((t) => {
        if (!live) return;
        if (t) setThread(t);
        else setProblem("This chat is no longer part of the team's record.");
      })
      .catch(() => live && setProblem("Couldn't load this chat. Reload the page to try again."));
    return () => {
      live = false;
    };
  }, [trace, team.id, summary.id]);

  const author = nameIn(team.members, summary.authorId);
  const items = useMemo(() => (thread ? threadItems(thread) : []), [thread]);
  const sources = useMemo(() => {
    const byId = new Map(entries.map((e) => [e.id, e]));
    return summary.sourceIds.flatMap((id) => byId.get(id) ?? []);
  }, [entries, summary.sourceIds]);

  const exportIt = () => {
    if (!thread) return;
    const md = chatMarkdown({ thread, items, team: team.name, author, sources: sources.map(chipLabel) });
    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${team.name} - ${thread.title}`.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 120) + ".md";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <article className="fp-chat fv-scroll" aria-label={summary.title}>
      <header className="fp-chathead">
        <div className="fp-chatheadtop">
          <h2 className="fp-chattitle">{summary.title}</h2>
          <button type="button" className="fv-btn outline sm" onClick={exportIt} disabled={!thread}>
            <FIcon name="download" size={14} />
            Export
          </button>
        </div>
        <div className="fp-chatby">
          <FAvatar name={author} tint={team.members.find((p) => p.id === summary.authorId)?.tint} size={22} />
          <span>
            {[author, formatDay(summary.startedAt), plural(summary.messageCount, "message"), plural(summary.captureCount, "upload")].join(" · ")}
          </span>
          {thread?.integrity === "unchanged" ? (
            <span className="fp-integrity ok">
              <FIcon name="check" size={12} />
              Unchanged since recorded
            </span>
          ) : null}
        </div>
        {thread?.integrity === "changed" ? (
          <div className="pj-note" role="alert">
            This chat no longer matches what was first recorded.
          </div>
        ) : null}
        {thread?.integrity === "unchecked" ? (
          <div className="fp-provenance">{provenanceOf(thread, (v) => CAPTURE_SOURCE_LABEL[v])}</div>
        ) : null}
        {sources.length ? (
          <div className="fp-links">
            <span className="fp-linkslabel">Sources</span>
            {sources.map((s) => (
              <span key={s.id} className="fp-chip" title={s.redacted ? undefined : s.title}>
                {chipLabel(s)}
              </span>
            ))}
          </div>
        ) : null}
      </header>

      {problem ? (
        <div className="pj-note" role="alert">
          {problem}
        </div>
      ) : null}
      {!thread && !problem ? <div className="fv-sub">Loading…</div> : null}
      {thread ? (
        <>
          <ol className="fp-thread">
            {items.map((it) => {
              if (it.type === "capture") {
                return (
                  <li key={it.key} className="fp-upload">
                    <span>{captureLabel(it)}</span>
                  </li>
                );
              }
              const m = it.message;
              const whoSaid = m.role === "student" ? author : "Claude";
              const gone = m.redactedAt !== null || m.text === null;
              return (
                <li key={it.key} className={`fp-msg ${m.role}${gone ? " redacted" : ""}`}>
                  <div className="fp-msgwho">
                    {whoSaid} · {formatTime(m.at)}
                  </div>
                  {gone ? (
                    <p className="fp-redacted">{redactedLine(m.redactedAt ?? m.at)}</p>
                  ) : (
                    <div className="fp-msgtext">{m.text}</div>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="fp-end">That's everything recorded so far.</p>
        </>
      ) : null}
    </article>
  );
}
