"use client";

// What is inside a doc, a note or a link. Without the handlers it is somebody
// else's: the same words, not to be changed.

import { useState } from "react";
import { WIcon } from "./icons";
import type { Drawn } from "./types";

/** The most each may hold, as 0074 checks. */
const MOST = { doc: 200_000, note: 5_000 };

export function TextBody({
  block,
  fresh,
  onText,
}: {
  block: Drawn & { kind: "doc" | "note" };
  fresh: boolean;
  onText?: (text: string) => void;
}) {
  return (
    <textarea
      className="wk-text"
      data-scrolls
      aria-label={`Text of ${block.title}`}
      value={block.body}
      readOnly={!onText}
      maxLength={MOST[block.kind]}
      autoFocus={fresh}
      onChange={(e) => onText?.(e.target.value)}
    />
  );
}

/** What was typed as a web address, or null when it isn't one. "docs.google.com/…" is. */
export function webAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    const web = url.protocol === "https:" || url.protocol === "http:";
    return web && url.hostname.includes(".") && url.href.length <= 2000 ? url.href : null;
  } catch {
    return null;
  }
}

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

export function LinkBody({
  block,
  fresh,
  onLink,
  onOpen,
}: {
  block: Drawn;
  fresh: boolean;
  onLink?: (url: string) => void;
  onOpen?: () => void;
}) {
  const [changing, setChanging] = useState(false);
  const [bad, setBad] = useState(false);

  if (onLink && (changing || !block.body)) {
    return (
      <form
        className="wk-link"
        onSubmit={(e) => {
          e.preventDefault();
          const url = webAddress(String(new FormData(e.currentTarget).get("url") ?? ""));
          setBad(!url);
          if (!url) return;
          setChanging(false);
          if (url !== block.body) onLink(url);
        }}
      >
        <label htmlFor={`wk-url-${block.id}`}>Web address</label>
        <div className="wk-linkrow">
          <input
            id={`wk-url-${block.id}`}
            name="url"
            inputMode="url"
            autoComplete="off"
            defaultValue={block.body}
            autoFocus={fresh || changing}
            aria-invalid={bad}
          />
          <button type="submit" className="wk-btn primary">
            Set link
          </button>
        </div>
        {bad ? <div role="alert">That isn’t a web address</div> : null}
      </form>
    );
  }
  if (!block.body) return <div className="wk-link">No link yet</div>;
  return (
    <div className="wk-link">
      <div className="wk-linkrow">
        <a className="wk-btn primary" href={block.body} target="_blank" rel="noreferrer" onClick={onOpen}>
          Open {hostOf(block.body)} <WIcon name="out" size={16} />
        </a>
        {onLink ? (
          <button type="button" className="wk-btn" onClick={() => setChanging(true)}>
            Change
          </button>
        ) : null}
      </div>
      <div className="wk-url">{block.body}</div>
    </div>
  );
}
