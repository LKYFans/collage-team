"use client";

// What is inside a note or a link, and the popup a link is added with. Without
// the handlers it is somebody else's: the same words, not to be changed.

import { useState } from "react";
import { WIcon } from "./icons";
import type { Drawn } from "./types";
import { Dialog } from "./ui";

/** The most a note may hold, as 0074 checks. */
const MOST_NOTE = 5_000;

export function NoteBody({ block, fresh = false, onText }: { block: Drawn; fresh?: boolean; onText?: (text: string) => void }) {
  return (
    <textarea
      className="wk-note"
      data-scrolls
      aria-label={`Text of ${block.title}`}
      placeholder={onText ? "Write a note" : undefined}
      value={block.body}
      readOnly={!onText}
      maxLength={MOST_NOTE}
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

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** A Google Doc, Sheet or Slides file opens in place; any other site is a card with a button. */
export const isGoogleDoc = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "docs.google.com";
  } catch {
    return false;
  }
};

/** What a new link's box is called. */
export const linkTitle = (url: string) => (isGoogleDoc(url) ? "Google Doc" : hostOf(url));

export function LinkBody({ block, onOpen }: { block: Drawn; fresh?: boolean; onOpen?: () => void }) {
  if (!block.body) return <div className="wk-web">No link yet</div>;
  if (isGoogleDoc(block.body)) {
    return (
      <div className="wk-gdoc">
        <iframe src={block.body} title={block.title} loading="lazy" referrerPolicy="no-referrer" allow="clipboard-read; clipboard-write" />
        <a className="wk-ln" href={block.body} target="_blank" rel="noreferrer" onClick={onOpen}>
          Open in Google Docs <WIcon name="OpenInNew" size={16} />
        </a>
      </div>
    );
  }
  return (
    <div className="wk-web">
      <strong>{hostOf(block.body)}</strong>
      <span className="wk-url">{block.body}</span>
      <a className="wk-b" href={block.body} target="_blank" rel="noreferrer" onClick={onOpen}>
        Open site <WIcon name="OpenInNew" size={16} />
      </a>
    </div>
  );
}

/** Asks for the address of a link to add. */
export function LinkDialog({ onLink, onClose }: { onLink: (url: string) => void; onClose: () => void }) {
  const [bad, setBad] = useState(false);
  return (
    <Dialog title="Add a link" icon="Link" onClose={onClose}>
      <form
        className="wk-form"
        onSubmit={(e) => {
          e.preventDefault();
          const url = webAddress(String(new FormData(e.currentTarget).get("url") ?? ""));
          if (url) onLink(url);
          else setBad(true);
        }}
      >
        <label className="wk-lab" htmlFor="wk-new-link">
          Website or Google Doc
        </label>
        <input id="wk-new-link" name="url" className="wk-f" inputMode="url" autoComplete="off" placeholder="https://" autoFocus aria-invalid={bad} />
        {bad ? (
          <div className="wk-err" role="alert">
            Paste a full link, such as https://example.org
          </div>
        ) : null}
        <div className="wk-row">
          <button type="button" className="wk-b" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="wk-b p">
            Add link
          </button>
        </div>
      </form>
    </Dialog>
  );
}
