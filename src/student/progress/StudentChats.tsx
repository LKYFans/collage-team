"use client";

// The chat reader (0064): every chat the team has on record, and one of them
// in full — each upload marked where it starts, every message as it was
// recorded. The chat's owner can redact a message here, one at a time. That
// cannot be undone: the text is erased, and what stays is a note that a
// message was there, which is also all the teaching team sees.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Enrolment } from "@/checkins/studentData";
import { loadTrail, loadTranscript, ProgressNotInstalledError, redactMessage } from "@/progress/data";
import { shortName } from "@/progress/bibliography";
import { chatStats, fmtDay, fmtTime, plural, statsLine } from "@/progress/model";
import type { Chat, ChatTranscript, Message, Trail, Upload } from "@/progress/types";
import { SIcon } from "../icons";
import "./progress.css";

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

const VIA: Record<Upload["via"], string> = {
  extension: "Collage Capture",
  export: "claude.ai export",
};

export function StudentChats({
  enrolment,
  chatId,
  onPick,
  onBack,
}: {
  enrolment: Enrolment;
  chatId: string | null;
  onPick: (chatId: string) => void;
  onBack: () => void;
}) {
  const team = enrolment.team;
  const me = enrolment.student.id;
  const names = useMemo(
    () => new Map(enrolment.teammates.map((s) => [s.id, firstName(s.name)])),
    [enrolment.teammates],
  );

  const [trail, setTrail] = useState<Trail | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<ChatTranscript | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [loadingChat, setLoadingChat] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [redacting, setRedacting] = useState<string | null>(null);
  const [redactError, setRedactError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    if (!team) return;
    try {
      setTrail(await loadTrail(enrolment.course.id, team.id));
      setListError(null);
    } catch (e) {
      setListError(
        e instanceof ProgressNotInstalledError ? e.message : `Couldn’t load your team’s chats: ${(e as Error).message}`,
      );
    }
  }, [enrolment.course.id, team]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Newest first, the way the timeline reads.
  const chats = useMemo(
    () => (trail ? [...trail.chats].sort((a, b) => b.started_at.localeCompare(a.started_at) || a.id.localeCompare(b.id)) : []),
    [trail],
  );
  const current: Chat | null = chats.find((c) => c.id === chatId) ?? chats[0] ?? null;
  const currentId = current?.id ?? null;

  const loadChat = useCallback(async (id: string) => {
    setLoadingChat(true);
    try {
      const t = await loadTranscript(id);
      setTranscript(t);
      setReadError(t ? null : "This chat isn’t on your team’s record.");
    } catch (e) {
      setReadError(`Couldn’t open this chat: ${(e as Error).message}`);
    } finally {
      setLoadingChat(false);
    }
  }, []);

  useEffect(() => {
    setConfirming(null);
    setRedactError(null);
    if (currentId) void loadChat(currentId);
    else setTranscript(null);
  }, [currentId, loadChat]);

  const nameOf = (studentId: string) => (studentId === me ? "you" : names.get(studentId) ?? "a teammate");

  const redact = async (m: Message) => {
    setRedacting(m.id);
    setRedactError(null);
    try {
      const at = await redactMessage(m.id);
      setTranscript((t) =>
        t
          ? { ...t, messages: t.messages.map((x) => (x.id === m.id ? { ...x, body: null, redacted_at: at } : x)) }
          : t,
      );
      setTrail((t) =>
        t ? { ...t, messages: t.messages.map((x) => (x.id === m.id ? { ...x, redacted_at: at } : x)) } : t,
      );
      setConfirming(null);
    } catch (e) {
      setRedactError(`Couldn’t redact that message: ${(e as Error).message}`);
    } finally {
      setRedacting(null);
    }
  };

  const back = (
    <button type="button" className="sv-btn link sv-ch-back" onClick={onBack}>
      <SIcon name="chevronLeft" size={16} />
      Progress
    </button>
  );

  if (!team) {
    return (
      <section className="sv-screen">
        {back}
        <p className="sv-pg-empty">You&rsquo;re not on a team yet, so there are no chats to show.</p>
      </section>
    );
  }

  if (listError && !trail) {
    return (
      <section className="sv-screen">
        {back}
        <p className="sv-pg-error" role="alert">
          {listError}
        </p>
      </section>
    );
  }

  if (!trail) {
    return (
      <section className="sv-screen">
        {back}
        <p className="sv-pg-empty">Loading…</p>
      </section>
    );
  }

  const sourceTitle = new Map(trail.sources.map((s) => [s.id, s]));
  const linked = current
    ? trail.links.filter((l) => l.chat_id === current.id).map((l) => sourceTitle.get(l.source_id)).filter((s) => !!s)
    : [];
  const mine = current?.student_id === me;
  const t = transcript && transcript.chat.id === currentId ? transcript : null;

  return (
    <section className="sv-screen" aria-label="Chats">
      <div className="sv-head sv-pg-head">
        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
          {back}
          <h1 className="sv-h1">Chats</h1>
        </div>
      </div>

      {chats.length === 0 ? (
        <p className="sv-pg-empty">
          No chats on your team&rsquo;s record yet. When you include a conversation from claude.ai, it shows up here.
        </p>
      ) : (
        <div className="sv-ch-body">
          <nav className="sv-ch-list" aria-label="Your team’s chats">
            <h2>{plural(chats.length, "chat")}</h2>
            {chats.map((c) => {
              const st = chatStats(trail, c.id);
              const who = c.student_id === me ? null : names.get(c.student_id) ?? "A teammate";
              return (
                <button
                  key={c.id}
                  type="button"
                  className="sv-ch-item"
                  aria-current={c.id === currentId ? "true" : undefined}
                  onClick={() => onPick(c.id)}
                >
                  <span className="ico" aria-hidden="true">
                    <SIcon name="chat" size={16} />
                  </span>
                  <span className="txt">
                    <span className="t">{c.title}</span>
                    <span className="m">
                      {[fmtDay(c.started_at), who, plural(st.messages, "message"), st.redacted ? `${st.redacted} redacted` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          {current && (
            <article className="sv-ch-article" aria-labelledby="sv-ch-title" data-testid="chat-reader">
              <div className="sv-ch-titlerow">
                <div style={{ flex: "1 1 320px", minWidth: 0 }}>
                  <div className="sv-eyebrow">
                    {mine ? "Your chat" : `${names.get(current.student_id) ?? "A teammate"}’s chat`} · started{" "}
                    {fmtDay(current.started_at)}
                  </div>
                  <h2 id="sv-ch-title">{current.title}</h2>
                  <div className="sv-pg-scan">{statsLine(chatStats(trail, current.id))}</div>
                </div>
                {mine && current.claude_url && (
                  <a className="sv-btn outline sm" href={current.claude_url} target="_blank" rel="noreferrer">
                    <SIcon name="openInNew" size={15} />
                    Open in claude.ai
                  </a>
                )}
              </div>

              {linked.length > 0 && (
                <div className="sv-pg-links">
                  <span className="sv-eyebrow">Sources</span>
                  {linked.map((s) => (
                    <span key={s.id} className="sv-pg-chip static" title={s.title}>
                      {shortName(s)}
                    </span>
                  ))}
                </div>
              )}

              {redactError && (
                <p className="sv-pg-error" role="alert">
                  {redactError}
                </p>
              )}
              {readError && (
                <p className="sv-pg-error" role="alert">
                  {readError}
                </p>
              )}
              {!t && !readError && <p className="sv-pg-empty">{loadingChat ? "Opening…" : ""}</p>}

              {t && (
                <div className="sv-ch-msgs">
                  {t.uploads.map((u, i) => {
                    const msgs = t.messages.filter((m) => m.upload_id === u.id);
                    return (
                      <div key={u.id} className="sv-ch-msgs">
                        <div className="sv-ch-marker">
                          <span className="rule" />
                          <span className="pill">
                            {i === 0
                              ? `Upload 1 · ${fmtDay(u.captured_at)} · ${VIA[u.via]} · ${plural(msgs.length, "message")}`
                              : `Upload ${i + 1} · ${fmtDay(u.captured_at)} · ${VIA[u.via]} · ${plural(msgs.length, "new message")}`}
                          </span>
                          <span className="rule" />
                        </div>
                        {msgs.map((m) => (
                          <MessageCard
                            key={m.id}
                            m={m}
                            author={m.role === "claude" ? "Claude" : current.student_id === me ? "You" : names.get(current.student_id) ?? "Teammate"}
                            owner={nameOf(current.student_id)}
                            canRedact={mine}
                            confirming={confirming === m.id}
                            busy={redacting === m.id}
                            onAsk={() => {
                              setRedactError(null);
                              setConfirming(m.id);
                            }}
                            onCancel={() => setConfirming(null)}
                            onConfirm={() => void redact(m)}
                          />
                        ))}
                      </div>
                    );
                  })}
                  <p className="sv-ch-end">
                    That&rsquo;s everything recorded so far. New messages appear here after the next upload.
                  </p>
                </div>
              )}
            </article>
          )}
        </div>
      )}
    </section>
  );
}

function MessageCard({
  m,
  author,
  owner,
  canRedact,
  confirming,
  busy,
  onAsk,
  onCancel,
  onConfirm,
}: {
  m: Message;
  author: string;
  /** "you", or the owner's first name: who redacted it, when it was redacted. */
  owner: string;
  canRedact: boolean;
  confirming: boolean;
  busy: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  // The question opens under the message, which for the last one on screen is
  // below the fold: bring it into view, or Redact looks like it did nothing.
  const confirmRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (confirming) confirmRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [confirming]);
  if (m.redacted_at || m.body === null) {
    const when = m.redacted_at ? ` on ${fmtDay(m.redacted_at)}` : "";
    return (
      <div className="sv-ch-msg redacted" data-testid="chat-message" data-redacted="true">
        <div className="sv-ch-msghead">
          <span className="who">{author}</span>
          <span className="when">{fmtTime(m.sent_at)}</span>
        </div>
        <p className="sv-ch-gone">
          {owner === "you"
            ? `Redacted by you${when}. Your teaching team sees that a message was here, not what it said.`
            : `Redacted by ${owner}${when}.`}
        </p>
      </div>
    );
  }
  return (
    <div className={"sv-ch-msg" + (m.role === "student" ? " student" : "")} data-testid="chat-message">
      <div className="sv-ch-msghead">
        <span className="who">{author}</span>
        <span className="when">{fmtTime(m.sent_at)}</span>
        <span className="gap" />
        {canRedact && !confirming && (
          <button type="button" className="sv-btn link sm" onClick={onAsk} aria-label={`Redact ${author}’s message from ${fmtTime(m.sent_at)}`}>
            Redact
          </button>
        )}
      </div>
      <p className="sv-ch-text">{m.body}</p>
      {confirming && (
        <div ref={confirmRef} className="sv-ch-confirm" role="group" aria-label="Confirm redaction">
          <span>
            Redact this message? You can&rsquo;t undo this. Your teaching team will see that a message was here, not
            what it said.
          </span>
          <button type="button" className="sv-btn outline sm" onClick={onCancel} disabled={busy}>
            Keep it
          </button>
          <button type="button" className="sv-btn danger sm" onClick={onConfirm} disabled={busy}>
            {busy ? "Redacting…" : "Redact"}
          </button>
        </div>
      )}
    </div>
  );
}
