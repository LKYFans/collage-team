"use client";

// A chat with Claude, shown the way claude.ai shows it, so students and staff
// recognise it: one centred column, the student's messages in warm bubbles on
// the right, Claude's as plain serif text, when each was sent underneath, and a
// bar where claude.ai has its message box. Shared by the student's Chats and the
// teaching team's team chats; each screen keeps its own list and header.
//
// Only the student's own screen passes onRedact. Without it there is no control
// here that can change a record (F4).

import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatDay, threadItems, type ChatMessage, type ChatThread, type IsoTime, type ThreadItem } from "@/trace";
import "./chat.css";

type UploadItem = Extract<ThreadItem, { type: "capture" }>;

const TIME_FMT = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
/** "14:05", in London time, like formatDay. */
const timeOf = (at: IsoTime) => TIME_FMT.format(Date.parse(at));

const ICONS = {
  sparkle:
    '<path d="M10.5 3.5l1.7 4.8 4.8 1.7-4.8 1.7-1.7 4.8-1.7-4.8L4 10l4.8-1.7z"/><path d="M17.5 14.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/>',
  trash:
    '<path d="M4.5 6.5h15"/><path d="M9.5 6.5V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5"/><path d="M6.5 6.5l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12"/><path d="M10.5 10.5v6M13.5 10.5v6"/>',
  openInNew:
    '<path d="M14 4h6v6"/><path d="M20 4l-8.5 8.5"/><path d="M18.5 13.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7A1.5 1.5 0 0 1 5 5.5h5.5"/>',
};

function Icon({ name, size = 14 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: "none" }}
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}

/** The scrolling column a chat sits in. Give it the screen's own layout class. */
export function ChatColumn({
  className,
  label,
  labelledBy,
  children,
}: {
  className?: string;
  label?: string;
  labelledBy?: string;
  children: ReactNode;
}) {
  return (
    <article className={"tu-chat" + (className ? ` ${className}` : "")} aria-label={label} aria-labelledby={labelledBy}>
      {children}
    </article>
  );
}

export interface ChatMessagesProps {
  thread: ChatThread;
  /** The student whose chat it is: on their own screen "You", on a staff screen their name. */
  student: { name: string; own: boolean };
  /** The line between uploads, e.g. "Upload 2 · Tue 23 Feb · Collage Capture · 2 new messages". */
  uploadLabel: (item: UploadItem) => string;
  /** What a redacted message shows instead of its text. */
  redactedText: (m: ChatMessage) => string;
  /** The last line of the chat, e.g. "That’s everything recorded so far." */
  endNote: string;
  /**
   * The chat in claude.ai, for the student to carry on there. Only on the student's own
   * screen does it bring the bar where claude.ai has its message box; without it the end
   * note is plain text, so nothing looks like a box you could type into.
   */
  continueUrl?: string;
  /** The student's own screen only: redacts after they confirm; resolves true once done. */
  onRedact?: (m: ChatMessage) => Promise<boolean>;
}

/** The messages of one chat, upload by upload, and the end note under them. */
export function ChatMessages({ thread, student, uploadLabel, redactedText, endNote, continueUrl, onRedact }: ChatMessagesProps) {
  const carryOn = student.own ? continueUrl : undefined;
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => setConfirming(null), [thread.id]);

  const redact = async (m: ChatMessage) => {
    if (!onRedact) return;
    setBusy(m.id);
    try {
      if (await onRedact(m)) setConfirming(null);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="tu-msgs">
        {threadItems(thread).map((item) =>
          item.type === "capture" ? (
            <div key={item.key} className="tu-marker">
              <span className="rule" />
              <span className="label">{uploadLabel(item)}</span>
              <span className="rule" />
            </div>
          ) : (
            <Message
              key={item.key}
              m={item.message}
              student={student}
              redactedText={redactedText}
              redact={
                onRedact
                  ? {
                      confirming: confirming === item.message.id,
                      busy: busy === item.message.id,
                      ask: () => setConfirming(item.message.id),
                      cancel: () => setConfirming(null),
                      confirm: () => void redact(item.message),
                    }
                  : null
              }
            />
          ),
        )}
      </div>

      {carryOn ? (
        <div className="tu-replywrap">
          <div className="tu-reply">
            <p>{endNote}</p>
            <a className="tu-continue" href={carryOn} target="_blank" rel="noreferrer">
              Continue in claude.ai
              <Icon name="openInNew" size={15} />
            </a>
          </div>
        </div>
      ) : (
        <p className="tu-end">{endNote}</p>
      )}
    </>
  );
}

function Message({
  m,
  student,
  redactedText,
  redact,
}: {
  m: ChatMessage;
  student: ChatMessagesProps["student"];
  redactedText: (m: ChatMessage) => string;
  redact: { confirming: boolean; busy: boolean; ask: () => void; cancel: () => void; confirm: () => void } | null;
}) {
  const side = m.role === "claude" ? "claude" : "you";
  const gone = m.redactedAt !== null || m.text === null;
  // The question opens under the message, which for the last one on screen is
  // below the fold: bring it into view, or Redact looks like it did nothing.
  const confirmRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (redact?.confirming) confirmRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [redact?.confirming]);

  return (
    <div className={`tu-msg ${side}${gone ? " redacted" : ""}`}>
      <div className="tu-say">
        {/* Read first by a screen reader; the bubble and its side say it to everyone else. */}
        <span className="tu-hidden">{m.role === "claude" ? "Claude said:" : `${student.name} said:`} </span>
        {gone ? <p className="tu-gone">{redactedText(m)}</p> : <p className="tu-text">{m.text}</p>}
      </div>
      <div className="tu-acts">
        <span className="when">
          {m.role === "claude" && (
            <span className="tu-spark">
              <Icon name="sparkle" />
            </span>
          )}
          {m.role === "student" && !student.own ? `${student.name} · ` : ""}
          {formatDay(m.at)}, {timeOf(m.at)}
        </span>
        {redact && !gone && !redact.confirming && (
          <button
            type="button"
            className="tu-act"
            onClick={redact.ask}
            aria-label={`Redact ${m.role === "claude" ? "Claude’s" : "your"} message from ${timeOf(m.at)}`}
          >
            <Icon name="trash" />
            Redact
          </button>
        )}
      </div>
      {redact?.confirming && (
        <div ref={confirmRef} className="tu-confirm" role="group" aria-label="Confirm redaction">
          <span>
            Redact this message? You can&rsquo;t undo this. Your teaching team will see that a message was here, not what it
            said.
          </span>
          <button type="button" className="tu-btn" onClick={redact.cancel} disabled={redact.busy}>
            Keep it
          </button>
          <button type="button" className="tu-btn danger" onClick={redact.confirm} disabled={redact.busy}>
            {redact.busy ? "Redacting…" : "Redact"}
          </button>
        </div>
      )}
    </div>
  );
}
