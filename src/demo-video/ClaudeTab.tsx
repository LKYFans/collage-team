"use client";

// A stand-in for the student's chat tab: a plain chat page in the team's
// project, where Bilal asks one question and the answer streams in. Not
// claude.ai's design; just enough to show where the chats come from.

import { useEffect, useRef, useState } from "react";
import { CHAT_ANSWER, CHAT_PROJECT_NAME, CHAT_QUESTION, CHAT_TITLE, RECENTS } from "./claudeChats";

const WORD_MS = 55;

export function ClaudeTab({ onTitle }: { onTitle: (title: string) => void }) {
  const [draft, setDraft] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [shown, setShown] = useState(0);
  const words = CHAT_ANSWER.split(" ");
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current) window.clearInterval(timer.current);
  }, []);

  const send = () => {
    const q = draft.trim();
    if (!q || asked) return;
    setAsked(q);
    setDraft("");
    onTitle(CHAT_TITLE);
    window.setTimeout(() => {
      timer.current = window.setInterval(() => {
        setShown((n) => {
          if (n + 1 >= words.length && timer.current) window.clearInterval(timer.current);
          return n + 1;
        });
      }, WORD_MS);
    }, 700);
  };

  return (
    <div className="dv-claude">
      <aside className="dv-claude-side">
        <div className="dv-claude-brand">Claude</div>
        <button type="button" className="dv-claude-new">
          + New chat
        </button>
        <div className="dv-claude-label">Project</div>
        <div className="dv-claude-project">{CHAT_PROJECT_NAME}</div>
        <div className="dv-claude-label">Recents</div>
        <ul className="dv-claude-recents">
          {asked ? <li className="on">{CHAT_TITLE}</li> : null}
          {RECENTS.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <div className="dv-claude-me">
          <span className="dv-claude-avatar">BA</span>
          Bilal A.
        </div>
      </aside>
      <main className="dv-claude-main">
        <div className="dv-claude-crumb">
          {CHAT_PROJECT_NAME}
          {asked ? <span> / {CHAT_TITLE}</span> : null}
        </div>
        <div className="dv-claude-thread">
          {!asked ? (
            <div className="dv-claude-hello">
              <div className="dv-claude-hellot">Back at it, Bilal?</div>
              <div className="dv-claude-hellos">New chat in {CHAT_PROJECT_NAME}</div>
            </div>
          ) : (
            <>
              <div className="dv-claude-you">{asked}</div>
              <div className="dv-claude-ai" data-testid="claude-answer">
                {shown === 0 ? <span className="dv-claude-dots" aria-label="Thinking" /> : words.slice(0, shown).join(" ")}
              </div>
            </>
          )}
        </div>
        <div className="dv-claude-compose">
          <textarea
            aria-label="Message"
            data-testid="claude-input"
            rows={2}
            placeholder={asked ? "Reply…" : "How can I help you today?"}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button type="button" className="dv-claude-send" aria-label="Send" onClick={send} disabled={!draft.trim()}>
            ↑
          </button>
        </div>
      </main>
    </div>
  );
}

export const CLAUDE_QUESTION = CHAT_QUESTION;
