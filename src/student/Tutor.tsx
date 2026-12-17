"use client";

// AI for students (docs/buckets.md): a tutor beside the student's work that
// helps them think rather than answering for them. Every question and answer
// is kept, and the student is told plainly that their instructor reads them.
//
// Before each question the draft in the box is saved, so the tutor talks
// about the work as it is now, and the question is tagged with that draft.

import { type FormEvent, useEffect, useRef, useState } from "react";
import { TUTOR_LIMITS, type TutorMessage } from "@/assistant/studentAi";
import { dayLabel, timeLabel } from "@/work/model";
import { askTutor, exchanges, loadTutorMessages } from "@/work/tutor";

const CSS = `
.sv-tutor-log { display: flex; flex-direction: column; gap: 10px; max-height: 420px; overflow-y: auto;
  margin-top: 12px; padding: 2px; }
.sv-tutor-msg { max-width: 85%; padding: 9px 12px; border-radius: var(--radius-md); font-size: var(--text-sm);
  line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--navy); }
.sv-tutor-msg.you { align-self: flex-end; background: var(--cream-300); border: 1px solid var(--cream-500); }
.sv-tutor-msg.tutor { align-self: flex-start; background: #fff; border: 1px solid var(--cream-500); }
.sv-tutor-msg small { display: block; margin-top: 4px; color: var(--muted-foreground); font-size: var(--text-2xs); }
.sv-tutor-missing { align-self: flex-start; font-size: var(--text-xs); color: var(--muted-foreground); font-style: italic; }
`;

const NEAR_LIMIT = TUTOR_LIMITS.question - 200;

function stamp(m: TutorMessage): string {
  const at = `${dayLabel(m.created_at)} ${timeLabel(m.created_at)}`;
  return m.draft_n ? `${at} · at draft ${m.draft_n}` : at;
}

export function Tutor(props: {
  activityId: string;
  studentId: string;
  /** Saves what's in the answer box, so the tutor sees it. */
  flush: () => Promise<unknown>;
  /** Why asking is closed (the work is graded), or null when it's open. */
  closed: string | null;
}) {
  const { activityId, studentId, flush, closed } = props;
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true;
    setReadError(null);
    loadTutorMessages(activityId, studentId)
      .then((ms) => {
        if (live) setMessages(ms);
      })
      .catch(() => {
        if (live)
          setReadError("Your earlier questions couldn't be read just now.");
      });
    return () => {
      live = false;
    };
  }, [activityId, studentId]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, asking]);

  const question = text.trim();
  const tooLong = question.length > TUTOR_LIMITS.question;
  const canAsk = !closed && !asking && question.length > 0 && !tooLong;

  async function ask(e?: FormEvent) {
    e?.preventDefault();
    if (!canAsk) return;
    setAsking(true);
    setError(null);
    try {
      // The tutor reads the latest saved draft. If saving fails, it reads
      // the one before; the question still goes.
      await flush().catch(() => undefined);
      const out = await askTutor(activityId, question);
      if (out.ok) {
        setMessages((ms) => [...ms, out.question, out.answer]);
        setText("");
      } else {
        const kept = out.question;
        if (kept) setMessages((ms) => [...ms, kept]);
        setError(out.error);
      }
    } finally {
      setAsking(false);
    }
  }

  const pairs = exchanges(messages);

  return (
    <div className="sv-card" style={{ marginTop: 14 }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <span className="sv-eyebrow" style={{ flex: 1 }}>
          Ask the tutor
        </span>
        <span className="sv-sub">
          Your instructor can read this conversation. It helps them see how you
          worked; it isn&apos;t graded.
        </span>
      </div>
      <p className="sv-sub" style={{ margin: "6px 0 0" }}>
        The tutor helps you think it through: it asks questions back and points
        at what to look at. It won&apos;t write your answer.
      </p>

      <div className="sv-tutor-log" ref={logRef} aria-live="polite">
        {readError ? (
          <div className="sv-tutor-missing" role="alert">
            {readError}
          </div>
        ) : null}
        {pairs.map(({ question: q, answer: a }) => (
          <div key={q.id} style={{ display: "contents" }}>
            <div className="sv-tutor-msg you">
              {q.body}
              <small>You · {stamp(q)}</small>
            </div>
            {a ? (
              <div className="sv-tutor-msg tutor">
                {a.body}
                <small>Tutor · {timeLabel(a.created_at)}</small>
              </div>
            ) : (
              <div className="sv-tutor-missing">
                No answer came back for this one.
              </div>
            )}
          </div>
        ))}
        {asking ? (
          <div className="sv-tutor-missing">The tutor is thinking…</div>
        ) : null}
      </div>

      {closed ? (
        <p className="sv-sub" style={{ marginTop: 10 }}>
          {closed}
        </p>
      ) : (
        <form onSubmit={(e) => void ask(e)} style={{ marginTop: 12 }}>
          <label
            htmlFor="sv-tutor-q"
            className="sv-sub"
            style={{ display: "block", marginBottom: 4 }}
          >
            Your question
          </label>
          <textarea
            id="sv-tutor-q"
            rows={3}
            value={text}
            placeholder="What are you stuck on?"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void ask();
            }}
            style={{
              width: "100%",
              padding: "8px 10px",
              border: "1px solid var(--neutral-200)",
              borderRadius: "var(--radius-md)",
              background: "#fff",
              color: "var(--navy)",
              font: "inherit",
              fontSize: "var(--text-sm)",
              resize: "vertical",
            }}
          />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              marginTop: 6,
              flexWrap: "wrap",
            }}
          >
            <button
              type="submit"
              className="sv-btn primary sm"
              disabled={!canAsk}
            >
              {asking ? "Asking…" : "Ask"}
            </button>
            {question.length > NEAR_LIMIT ? (
              <span
                className="sv-sub"
                style={{ color: tooLong ? "var(--danger-fg)" : undefined }}
              >
                {question.length.toLocaleString("en-US")} /{" "}
                {TUTOR_LIMITS.question.toLocaleString("en-US")} characters
              </span>
            ) : null}
            {error ? (
              <span
                role="alert"
                className="sv-sub"
                style={{ color: "var(--danger-fg)" }}
              >
                {error}
              </span>
            ) : null}
          </div>
        </form>
      )}
    </div>
  );
}
