"use client";

// The small parts the workspace and the ledger share: a face, a popup, a menu,
// a toast, and what the recording notice says.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { WIcon, type IconName } from "./icons";
import "./wk.css";

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** "NA" for Nora Adeyemi. */
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0]?.toUpperCase() ?? "")
    .join("");

export function Avatar({ name }: { name: string }) {
  return (
    <span className="wk-av" aria-hidden="true">
      {initials(name)}
    </span>
  );
}

export const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

// -------------------------------------------------------------- popup

/**
 * A popup over the page: an icon, a title and a close button, then whatever it
 * asks. Escape and the close button both call `onClose`.
 */
export function Dialog({
  title,
  icon,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  icon: IconName;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useRef(`wk-dialog-${Math.random().toString(36).slice(2)}`).current;
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog className={`wk wk-dialog${wide ? " wide" : ""}`} ref={ref} aria-labelledby={id} onClose={onClose}>
      <div className="wk-dh">
        <span className="wk-di">
          <WIcon name={icon} />
        </span>
        <h2 id={id}>{title}</h2>
        <button type="button" className="wk-ib c" aria-label="Close" title="Close" onClick={() => ref.current?.close()}>
          <WIcon name="Close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

// --------------------------------------------------------------- menu

export interface MenuItem<V extends string> {
  value: V;
  label: string;
  /** Before the label: a face, a colour, an icon. */
  before?: ReactNode;
  className?: string;
}

/**
 * A menu under the button that opened it. With `picked` it is a choice of one,
 * the current one ticked; without, a list of things to do. A null item is a
 * line between groups, and a string one a group's name.
 */
export function Menu<V extends string>({
  anchor,
  label,
  items,
  picked,
  wide = false,
  onPick,
  onClose,
}: {
  /** The button it hangs under, which gets the focus back. */
  anchor: HTMLElement;
  label: string;
  items: (MenuItem<V> | string | null)[];
  picked?: V | null;
  wide?: boolean;
  onPick: (value: V) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = anchor.getBoundingClientRect();
    setAt({
      left: Math.max(8, Math.min(window.innerWidth - el.offsetWidth - 8, r.left)),
      top: Math.max(8, Math.min(window.innerHeight - el.offsetHeight - 8, r.bottom + 4)),
    });
    (el.querySelector<HTMLElement>('[aria-checked="true"]') ?? el.querySelector("button"))?.focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !anchor.contains(t)) closeRef.current();
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [anchor]);

  const close = (refocus: boolean) => {
    onClose();
    if (refocus) anchor.focus({ preventScroll: true });
  };
  const choice = picked !== undefined;
  return (
    <div
      className={`wk-menu${wide ? " wide" : ""}`}
      ref={ref}
      role="menu"
      aria-label={label}
      style={at ? { left: at.left, top: at.top } : { visibility: "hidden" }}
      onKeyDown={(e) => {
        if (e.key === "Escape" || e.key === "Tab") {
          e.preventDefault();
          e.stopPropagation();
          return close(true);
        }
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const all = [...(ref.current?.querySelectorAll("button") ?? [])];
        const i = all.indexOf(document.activeElement as HTMLButtonElement);
        all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
      }}
    >
      {items.map((item, i) =>
        item === null ? (
          <hr key={i} />
        ) : typeof item === "string" ? (
          <p key={i}>{item}</p>
        ) : (
          <button
            key={item.value}
            type="button"
            role={choice ? "menuitemradio" : "menuitem"}
            aria-checked={choice ? item.value === picked : undefined}
            className={item.className}
            onClick={() => {
              close(true);
              onPick(item.value);
            }}
          >
            {item.before}
            <span>{item.label}</span>
            {choice && item.value === picked ? <WIcon name="Check" /> : null}
          </button>
        ),
      )}
    </div>
  );
}

// -------------------------------------------------------------- toast

export interface ToastSay {
  text: string;
  /** A button beside it, such as Undo. */
  action?: { label: string; run: () => void };
}

/** One line at the bottom of the screen, which goes after a few seconds or when answered. */
export function useToast(): { toast: ReactNode; say: (t: ToastSay | string) => void; clear: () => void } {
  const [now, setNow] = useState<ToastSay | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setNow(null);
  }, []);
  const say = useCallback((t: ToastSay | string) => {
    clearTimeout(timer.current);
    setNow(typeof t === "string" ? { text: t } : t);
    timer.current = setTimeout(() => setNow(null), 7000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const toast = now ? (
    <div className="wk-toast" role="status">
      <span>{now.text}</span>
      {now.action ? (
        <button
          type="button"
          className="wk-b"
          onClick={() => {
            const run = now.action!.run;
            clear();
            run();
          }}
        >
          {now.action.label}
        </button>
      ) : null}
      <button type="button" className="wk-ib c" aria-label="Dismiss" title="Dismiss" onClick={clear}>
        <WIcon name="Close" />
      </button>
    </div>
  ) : null;
  return { toast, say, clear };
}

// ----------------------------------------------------- what is recorded

/** The three things a student is told before a workspace opens, and can read again at any time. */
export function Recorded() {
  return (
    <dl className="wk-rcd">
      <dt>
        <WIcon name="History" />
        What is recorded
      </dt>
      <dd>
        Your prompts to the built-in Claude and its replies. What you add, edit, draw, copy, open, move or remove, and
        what each doc and note said along the way. Pictures of a browser tab, only while you share it.
      </dd>
      <dt>
        <WIcon name="Visibility" />
        Who can see it
      </dt>
      <dd>
        Your instructor and you see all of it. Your team, and classmates you share with, see your canvas, chats and
        shared-tab pictures, and can copy your docs, notes and links. Anthropic receives what you write to the built-in
        Claude.
      </dd>
      <dt>
        <WIcon name="Description" />
        How long it is kept
      </dt>
      <dd>Until your course is deleted, even if this project is deleted or you leave the class.</dd>
    </dl>
  );
}

export function RecordedDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Your work here is recorded" icon="Visibility" wide onClose={onClose}>
      <Recorded />
      <form method="dialog" className="wk-row">
        <button className="wk-b p" autoFocus>
          Done
        </button>
      </form>
    </Dialog>
  );
}
