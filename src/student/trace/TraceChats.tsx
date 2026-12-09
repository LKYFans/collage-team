"use client";

// The chat reader, from the student's side: their own chats that they chose to
// include, and one of them in full, with a marker where each upload starts.
// Two changes a student can make here, and neither can be undone:
//   - redact a message: the text is gone for everyone, and the teaching team
//     sees only that a message was there;
//   - delete the whole chat: it leaves the record with nothing in its place, so
//     the teaching team never sees it, and Collage Capture won't record it again
//     unless the student adds it back (ORCHESTRATION rule 13).
//
// A teammate's chats aren't listed: a chat is its author's (ORCHESTRATION rule 13).
//
// It reads like a chat in claude.ai, where students had it: a list of chats on
// the left, one centred conversation, the student's messages in bubbles on the
// right, Claude's as plain text, and a bar where claude.ai's message box is.

import { useCallback, useEffect, useState } from "react";
import {
  TraceAccessError,
  chipLabel,
  formatDay,
  type ChatMessage,
  type ChatSummary,
  type ChatThread,
  type TimelineEntry,
  type TraceData,
} from "@/trace";
import { SIcon } from "../icons";
import { ChatColumn, ChatMessages } from "@/trace-ui/ChatView";
import { plural } from "./format";
import "./trace.css";

type List = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; chats: ChatSummary[]; entries: TimelineEntry[] };
type Open = { state: "none" } | { state: "loading"; id: string } | { state: "missing"; id: string } | { state: "error"; id: string } | { state: "ready"; thread: ChatThread };

export function TraceChats({
  data,
  chatId,
  onPick,
  onBack,
  onAddChats,
}: {
  data: Pick<TraceData, "studentChats" | "studentChat" | "redactMessage" | "deleteChat" | "studentProgress">;
  /** The chat to open; null opens the newest. */
  chatId: string | null;
  onPick: (chatId: string) => void;
  onBack: () => void;
  /** Opens "Add chats from claude.ai". Without it, the button isn't shown. */
  onAddChats?: () => void;
}) {
  const [list, setList] = useState<List>({ state: "loading" });
  const [open, setOpen] = useState<Open>({ state: "none" });
  const [redactError, setRedactError] = useState<string | null>(null);
  // Deleting the open chat: asked, then busy while it goes. `deleted` is the title of the last one deleted.
  const [del, setDel] = useState<{ confirming: boolean; busy: boolean; error: string | null }>({ confirming: false, busy: false, error: null });
  const [deleted, setDeleted] = useState<string | null>(null);
  // On a narrow screen the list folds away behind a button, as in the claude.ai app.
  const [listOpen, setListOpen] = useState(false);

  const readList = useCallback(async () => {
    try {
      const [chats, view] = await Promise.all([data.studentChats(), data.studentProgress()]);
      setList({ state: "ready", chats, entries: view.entries });
    } catch (e) {
      setList({
        state: "error",
        message: e instanceof TraceAccessError ? e.message : "Your chats didn't load. Check your connection and try again.",
      });
    }
  }, [data]);

  useEffect(() => {
    void readList();
  }, [readList]);

  const chats = list.state === "ready" ? list.chats : [];
  const currentId = chats.find((c) => c.id === chatId)?.id ?? (chatId && list.state === "ready" ? chatId : chats[0]?.id ?? null);

  const readChat = useCallback(
    async (id: string) => {
      setOpen({ state: "loading", id });
      try {
        const thread = await data.studentChat(id);
        setOpen(thread ? { state: "ready", thread } : { state: "missing", id });
      } catch {
        setOpen({ state: "error", id });
      }
    },
    [data],
  );

  useEffect(() => {
    setRedactError(null);
    setDel({ confirming: false, busy: false, error: null });
    if (currentId) void readChat(currentId);
    else setOpen({ state: "none" });
  }, [currentId, readChat]);

  /** Resolves true once the message is redacted and the chat re-read. */
  const redact = async (thread: ChatThread, m: ChatMessage): Promise<boolean> => {
    setRedactError(null);
    try {
      await data.redactMessage(thread.id, m.id);
      const [fresh, chatsNow] = await Promise.all([data.studentChat(thread.id), data.studentChats()]);
      if (fresh) setOpen({ state: "ready", thread: fresh });
      setList((l) => (l.state === "ready" ? { ...l, chats: chatsNow } : l));
      return true;
    } catch (e) {
      setRedactError(
        e instanceof TraceAccessError ? e.message : "That message wasn't redacted. Nothing changed. Try again in a moment.",
      );
      return false;
    }
  };

  /** Deletes the open chat once confirmed, then opens the one next to it in the list (or none). */
  const deleteChat = async (thread: ChatThread) => {
    setDel({ confirming: true, busy: true, error: null });
    try {
      await data.deleteChat(thread.id);
    } catch (e) {
      // If it's already gone (deleted from another tab, say), that's what was asked for.
      const still = await data.studentChats().catch(() => null);
      if (!still || still.some((c) => c.id === thread.id)) {
        setDel({
          confirming: true,
          busy: false,
          error: e instanceof TraceAccessError ? e.message : "That chat wasn't deleted. Nothing changed. Try again in a moment.",
        });
        return;
      }
    }
    const before = chats.findIndex((c) => c.id === thread.id);
    const [chatsNow, view] = await Promise.all([data.studentChats(), data.studentProgress()]).catch(() => [null, null] as const);
    setDeleted(thread.title);
    setDel({ confirming: false, busy: false, error: null });
    if (chatsNow && view) setList({ state: "ready", chats: chatsNow, entries: view.entries });
    else void readList();
    const next = chatsNow?.[Math.min(Math.max(before, 0), chatsNow.length - 1)];
    if (next) onPick(next.id);
    else setOpen({ state: "none" });
  };

  const back = (
    <button type="button" className="sv-btn link sv-ch-back" onClick={onBack}>
      <SIcon name="chevronLeft" size={16} />
      Progress
    </button>
  );

  if (list.state !== "ready") {
    return (
      <section className="sv-screen" aria-label="Your chats" aria-busy={list.state === "loading"}>
        <div className="sv-head sv-pg-head">
          <div className="sv-pg-headtext">
            {back}
            <h1 className="sv-h1">Your chats</h1>
          </div>
        </div>
        {list.state === "loading" ? (
          <p className="sv-pg-empty" role="status">
            Loading your chats…
          </p>
        ) : (
          <>
            <p className="sv-pg-error" role="alert">
              {list.message}
            </p>
            <div>
              <button type="button" className="sv-btn outline sm" onClick={() => void readList()}>
                Try again
              </button>
            </div>
          </>
        )}
      </section>
    );
  }

  const labelOf = new Map(list.entries.map((e) => [e.id, chipLabel(e)]));
  const t = open.state === "ready" && open.thread.id === currentId ? open.thread : null;

  return (
    <section className="sv-screen" aria-label="Your chats">
      <div className="sv-head sv-pg-head">
        <div className="sv-pg-headtext">
          {back}
          <h1 className="sv-h1">Your chats</h1>
        </div>
        <span className="sv-pg-scan">Only you and your teaching team can read these.</span>
        {onAddChats && (
          <button type="button" className="sv-btn outline sm" onClick={onAddChats}>
            <SIcon name="upload" size={15} />
            Add chats from claude.ai
          </button>
        )}
      </div>

      {deleted && (
        <p className="sv-ch-done" role="status">
          Deleted &ldquo;{deleted}&rdquo;. It&rsquo;s off your record, and your teaching team won&rsquo;t see it.
        </p>
      )}

      {chats.length === 0 ? (
        <p className="sv-pg-empty">
          No chats on your record yet. When you include a conversation from claude.ai, it shows up here.
        </p>
      ) : (
        <div className="sv-ch-body">
          <button
            type="button"
            className="sv-ch-listtoggle"
            aria-expanded={listOpen}
            aria-controls="tr-chat-list"
            onClick={() => setListOpen((o) => !o)}
          >
            <SIcon name="chat" size={16} />
            {listOpen ? "Hide your chats" : `All your chats (${chats.length})`}
            <span className={"chev" + (listOpen ? " open" : "")} aria-hidden="true">
              <SIcon name="chevronRight" size={16} />
            </span>
          </button>
          <nav id="tr-chat-list" className={"sv-ch-list" + (listOpen ? " open" : "")} aria-label="Your chats, newest first">
            <h2>{plural(chats.length, "chat")}</h2>
            {chats.map((c) => (
              <button
                key={c.id}
                type="button"
                className="sv-ch-item"
                aria-current={c.id === currentId ? "true" : undefined}
                onClick={() => {
                  setListOpen(false);
                  setDeleted(null);
                  onPick(c.id);
                }}
              >
                <span className="txt">
                  <span className="t">{c.title}</span>
                  <span className="m">
                    {[formatDay(c.startedAt), plural(c.messageCount, "message"), c.redactedCount ? `${c.redactedCount} redacted` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </nav>

          <ChatColumn className="sv-ch-article" labelledBy="tr-chat-title">
            {open.state === "loading" && (
              <p className="sv-pg-empty" role="status">
                Opening the chat…
              </p>
            )}
            {open.state === "missing" && (
              <p className="sv-pg-error" role="alert">
                This chat isn&rsquo;t one of yours, or you didn&rsquo;t include it, so it can&rsquo;t be opened here.
              </p>
            )}
            {open.state === "error" && (
              <>
                <p className="sv-pg-error" role="alert">
                  This chat didn&rsquo;t open. Check your connection and try again.
                </p>
                <div>
                  <button type="button" className="sv-btn outline sm" onClick={() => void readChat(open.id)}>
                    Try again
                  </button>
                </div>
              </>
            )}
            {t && (
              <>
                <header className="sv-ch-top">
                  <h2 id="tr-chat-title">{t.title}</h2>
                  <div className="sv-pg-scan">
                    {[
                      `Started ${formatDay(t.startedAt)}`,
                      plural(t.messageCount, "message"),
                      plural(t.captureCount, "upload"),
                      t.redactedCount ? `${t.redactedCount} redacted` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                  {t.sourceIds.length > 0 && (
                    <div className="sv-pg-links">
                      <span className="sv-eyebrow">Sources</span>
                      {t.sourceIds.map((id) => (
                        <span key={id} className="sv-pg-chip static">
                          {labelOf.get(id) ?? "A source"}
                        </span>
                      ))}
                    </div>
                  )}
                  {!del.confirming && (
                    <div className="sv-ch-acts">
                      <button
                        type="button"
                        className="sv-ch-delete"
                        onClick={() => {
                          setDeleted(null);
                          setDel({ confirming: true, busy: false, error: null });
                        }}
                      >
                        <SIcon name="trash" size={14} />
                        Delete chat
                      </button>
                    </div>
                  )}
                  {del.confirming && (
                    <div className="tu-confirm sv-ch-confirm" role="group" aria-label="Confirm deleting this chat">
                      <span>
                        Delete this chat from your record? You can&rsquo;t undo this. Your teaching team won&rsquo;t see it or
                        that it was here, and Collage Capture won&rsquo;t record it again unless you add it back.
                      </span>
                      <button
                        type="button"
                        className="tu-btn"
                        onClick={() => setDel({ confirming: false, busy: false, error: null })}
                        disabled={del.busy}
                      >
                        Keep it
                      </button>
                      <button type="button" className="tu-btn danger" onClick={() => void deleteChat(t)} disabled={del.busy}>
                        {del.busy ? "Deleting…" : "Delete chat"}
                      </button>
                    </div>
                  )}
                  {del.error && (
                    <p className="sv-pg-error" role="alert">
                      {del.error}
                    </p>
                  )}
                </header>

                {redactError && (
                  <p className="sv-pg-error" role="alert">
                    {redactError}
                  </p>
                )}

                <ChatMessages
                  thread={t}
                  student={{ name: "You", own: true }}
                  uploadLabel={(u) =>
                    `Upload ${u.index} · ${formatDay(u.at)} · ${u.via} · ${plural(u.newMessages, u.index === 1 ? "message" : "new message")}`
                  }
                  redactedText={(m) =>
                    `Redacted by you${m.redactedAt ? ` on ${formatDay(m.redactedAt)}` : ""}. Your teaching team sees that a message was here, not what it said.`
                  }
                  endNote="That’s everything recorded so far. New messages appear here after your next upload."
                  continueUrl={t.claudeUrl}
                  onRedact={(m) => redact(t, m)}
                />
              </>
            )}
          </ChatColumn>
        </div>
      )}
    </section>
  );
}
