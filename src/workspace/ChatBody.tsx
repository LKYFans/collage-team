"use client";

// A Claude chat on the canvas: what was said, and a box to say more. Without
// `session` it is somebody else's, to read.
//
// The messages are the database's, never this page's own idea of them: a prompt
// joins the list when its turn comes back recorded. Until then it is shown as
// being answered, and if it fails it goes back in the box with the reason.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { MAX_PROMPT } from "./chat";
import { WIcon } from "./icons";
import { sendPrompt } from "./chatClient";
import { loadMessages } from "./data";
import type { AiMessage, Block } from "./types";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

function merged(have: AiMessage[], got: AiMessage[]): AiMessage[] {
  const all = new Map([...have, ...got].map((m) => [m.id, m]));
  return [...all.values()].sort((a, b) => a.id - b.id);
}

export function ChatBody({
  block,
  fresh,
  asker,
  session,
  onFirst,
}: {
  block: Block;
  fresh: boolean;
  /** Whose prompts these are: "You", or a teammate's name. */
  asker: string;
  session?: () => string;
  /** The chat's first prompt was sent: it can be named for it. */
  onFirst?: (prompt: string) => void;
}) {
  const [messages, setMessages] = useState<AiMessage[] | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [unsent, setUnsent] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  /** Everything up to this message has been read. */
  const read = useRef(0);

  const take = useCallback((got: AiMessage[]) => setMessages((have) => merged(have ?? [], got)), []);

  // The block's row moves with every turn (0074), whoever's screen it was sent from.
  useEffect(() => {
    let alive = true;
    loadMessages(block.id, read.current).then(
      (got) => {
        if (!alive) return;
        read.current = Math.max(read.current, ...got.map((m) => m.id));
        take(got);
        setUnread(null);
      },
      (e: unknown) => alive && setUnread(messageOf(e)),
    );
    return () => {
      alive = false;
    };
  }, [block.id, block.updated_at, take]);

  const send = async () => {
    const prompt = draft.trim();
    if (!session || !prompt || sending !== null) return;
    setSending(prompt);
    setDraft("");
    setUnsent(null);
    const before = messages?.at(-1)?.id ?? 0;
    try {
      take(await sendPrompt({ blockId: block.id, session: session(), prompt }));
      if (messages?.length === 0) onFirst?.(prompt);
    } catch (e) {
      // The connection can drop after the turn was recorded: then it is there to read.
      const since = await loadMessages(block.id, before).catch(() => []);
      take(since);
      if (!since.some((m) => m.role === "user" && m.content === prompt)) {
        setUnsent(messageOf(e));
        setDraft((typed) => (typed.trim() ? `${prompt}\n\n${typed}` : prompt));
      }
    }
    setSending(null);
  };

  const error = unsent ?? unread;
  return (
    <div className="wk-chat">
      <MessageList title={block.title} messages={messages ?? []} sending={sending} asker={asker}>
        {messages === null && !error ? <p>Loading…</p> : null}
        {messages?.length === 0 && sending === null ? (
          <p className="wk-hello">{session ? "How can I help you today?" : "No messages yet"}</p>
        ) : null}
      </MessageList>
      {error ? (
        <div className="wk-chaterror" role="alert">
          {error}
        </div>
      ) : null}
      {session ? (
        <form
          className="wk-ask"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="wk-sr" htmlFor={`wk-ask-${block.id}`}>
            Message Claude
          </label>
          <div className="wk-askrow">
            <textarea
              id={`wk-ask-${block.id}`}
              data-scrolls
              rows={1}
              placeholder="Message Claude"
              value={draft}
              maxLength={MAX_PROMPT}
              autoFocus={fresh}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Enter while an input method is composing picks a word, it doesn't send.
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void send();
              }}
            />
            <button type="submit" className="wk-ib send" aria-label="Send" disabled={sending !== null || !draft.trim()}>
              <WIcon name="Send" />
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** What was said in a chat, scrolled to the last of it. */
export function MessageList({
  title,
  messages,
  sending = null,
  asker,
  children,
}: {
  title: string;
  messages: AiMessage[];
  /** A prompt on its way, below the rest. */
  sending?: string | null;
  asker: string;
  children?: ReactNode;
}) {
  // A new reply is read from its first line, so that is what is scrolled to.
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = list.current;
    const end = el?.lastElementChild as HTMLElement | null | undefined;
    if (el && end) el.scrollTop = end.offsetTop - 12;
  }, [messages.length, sending]);

  return (
    <div className="wk-said-list" data-scrolls ref={list} role="log" aria-label={`Messages in ${title}`}>
      {messages.map((m) => (
        <Message key={m.id} by={m.role === "user" ? asker : "Claude"} mine={m.role === "user"} text={m.content} />
      ))}
      {sending !== null ? (
        <>
          <Message by={asker} mine text={sending} />
          <p className="wk-wait">Claude is answering…</p>
        </>
      ) : null}
      {children}
    </div>
  );
}

function Message({ by, mine, text }: { by: string; mine: boolean; text: string }) {
  return (
    <article className={`wk-msg${mine ? " me" : " ai"}`}>
      <h3 className="wk-sr">{by}</h3>
      <div>{text}</div>
    </article>
  );
}
