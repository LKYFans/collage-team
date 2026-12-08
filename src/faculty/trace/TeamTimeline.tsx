"use client";

// One team's trail, grouped the way the students' own Progress tab groups it
// (@/trace's groupTimeline): Coming up, This week, then each earlier teaching
// week. Each entry opens in place to show what it says and what it is linked
// to; a chat opens in full on the Chats view.

import { useMemo, useState } from "react";
import {
  ENTRY_KIND_INFO,
  groupTimeline,
  linksOf,
  type ChatSummary,
  type EntryKind,
  type MilestoneEntry,
  type StaffTeamProgressView,
  type TimelineEntry,
} from "@/trace";
import { FIcon } from "../icons";
import { staffEntryMeta, weekSpan } from "./view";

const ICON: Record<EntryKind, string> = { chat: "chat", source: "book", evidence: "mic", milestone: "flag" };

const LINKS_LABEL: Record<EntryKind, string> = { chat: "Sources", source: "Used in", evidence: "Used in", milestone: "Builds on" };

export function TeamTimeline({
  view,
  chats,
  onReadChat,
}: {
  view: StaffTeamProgressView;
  chats: ChatSummary[];
  onReadChat: (chatId: string) => void;
}) {
  // "Coming up" and "This week" as of the moment the view was worked out, like its statuses.
  const groups = useMemo(() => groupTimeline(view.entries, view.asOf, view.course.weekOneMonday), [view]);
  const milestones = view.entries.filter((e): e is MilestoneEntry => e.kind === "milestone");
  // The newest claim the team registered.
  const claim = [...milestones].reverse().find((m) => m.claim)?.claim;
  const chatById = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats]);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="fv-scroll">
      {milestones.length || claim ? (
        <section className="fp-summary" aria-label="Milestones">
          {claim ? (
            <blockquote className="fp-claim">
              <span className="fp-claimlabel">The team's claim</span>
              {claim}
            </blockquote>
          ) : null}
          {milestones.length ? (
            <ol className="fp-milestones">
              {[...milestones]
                .sort((a, b) => (a.due ?? a.at).localeCompare(b.due ?? b.at))
                .map((m) => (
                  <li key={m.id} className={`fp-ms ${m.status}`}>
                    <span className={`fp-dot ${m.status}`} aria-hidden="true" />
                    <span className="fp-mstitle">{m.title}</span>
                    <span className="fp-msstate">{staffEntryMeta(m, view.team.members)}</span>
                  </li>
                ))}
            </ol>
          ) : null}
        </section>
      ) : null}

      {groups.length === 0 ? (
        <div className="fv-card fp-empty">
          <div className="fp-emptytitle">Nothing recorded yet</div>
          <p className="fv-sub">
            When the team uploads a chat with Claude, adds a source or marks a milestone, it appears here.
          </p>
        </div>
      ) : null}

      {groups.map((g) => {
        const n = /^week-(\d+)$/.exec(g.key)?.[1];
        return (
          <section key={g.key} className={`fp-group${g.upcoming ? " ahead" : ""}`}>
            <h2 className="fp-grouphead">
              {g.title}
              {n ? <span className="fp-groupspan">{weekSpan(view.course.weekOneMonday, Number(n))}</span> : null}
            </h2>
            <ol className="fp-entries">
              {g.entries.map((e) => (
                <Entry
                  key={e.id}
                  e={e}
                  view={view}
                  chat={e.kind === "chat" ? chatById.get(e.chatId) : undefined}
                  open={open.has(e.id)}
                  onToggle={() => toggle(e.id)}
                  onReadChat={onReadChat}
                />
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

function Entry({
  e,
  view,
  chat,
  open,
  onToggle,
  onReadChat,
}: {
  e: TimelineEntry;
  view: StaffTeamProgressView;
  chat: ChatSummary | undefined;
  open: boolean;
  onToggle: () => void;
  onReadChat: (chatId: string) => void;
}) {
  const info = ENTRY_KIND_INFO[e.kind];
  const links = linksOf(e, view.entries);
  const claim = e.kind === "milestone" ? e.claim : undefined;
  const chatId = e.kind === "chat" ? e.chatId : null;
  const hasMore = !e.redacted && Boolean(claim || e.summary || links.length || chatId);
  const ahead = e.kind === "milestone" && (e.status === "upcoming" || e.status === "due_soon");
  const missed = e.kind === "milestone" && e.status === "missed";
  const cls = ["fp-entry", ahead ? "upcoming" : "", missed ? "missed" : "", open ? "open" : ""].filter(Boolean).join(" ");
  const colour = ahead || missed ? undefined : { color: info.fg, background: info.bg };
  return (
    <li className={cls}>
      <span className="fp-node" aria-hidden="true" style={colour}>
        <FIcon name={ICON[e.kind]} size={14} />
      </span>
      <div className="fp-entrybody">
        <button
          type="button"
          className="fp-entryhead"
          onClick={hasMore ? onToggle : undefined}
          aria-expanded={hasMore ? open : undefined}
          disabled={!hasMore}
        >
          <span className="fp-kind" style={missed ? undefined : { color: info.fg }}>
            {info.label}
          </span>
          <span className={`fp-entrytitle${e.redacted ? " gone" : ""}`}>{e.redacted ? "Redacted by student" : e.title}</span>
          <span className="fp-entrymeta">{staffEntryMeta(e, view.team.members, chat)}</span>
        </button>
        {open && hasMore ? (
          <div className="fp-more">
            {claim ? <blockquote className="fp-claim small">{claim}</blockquote> : null}
            {e.summary ? <p className="fp-summarytext">{e.summary}</p> : null}
            {links.length ? (
              <div className="fp-links">
                <span className="fp-linkslabel">{LINKS_LABEL[e.kind]}</span>
                {links.map((l) => (
                  <span key={l.key} className="fp-chip">
                    {l.label}
                  </span>
                ))}
              </div>
            ) : null}
            {chatId ? (
              <button type="button" className="fv-btn outline sm" onClick={() => onReadChat(chatId)}>
                <FIcon name="chat" size={14} />
                Read the whole chat
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}
