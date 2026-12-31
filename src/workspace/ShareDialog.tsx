"use client";

// Who a student's canvas is shared with (0079), and who else in the class it
// could be: pick somebody by name, or take it back from them.

import { useCallback, useEffect, useRef, useState } from "react";
import { loadClassmates, shareWorkspace, stopSharingWorkspace } from "./data";
import type { Classmate } from "./types";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** The names with every word typed somewhere in them, in the order they came. */
export function findByName<T extends Classmate>(people: T[], typed: string): T[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return people.filter((p) => words.every((w) => p.name.toLowerCase().includes(w)));
}

export function ShareDialog({
  workspaceId,
  session,
  onClose,
}: {
  workspaceId: string;
  session: () => string;
  onClose: () => void;
}) {
  const [people, setPeople] = useState<(Classmate & { shared: boolean })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  /** Who is being shared with, or taken back from, right now. */
  const [busy, setBusy] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const read = useCallback(async () => setPeople(await loadClassmates(workspaceId)), [workspaceId]);
  useEffect(() => {
    read().catch((e: unknown) => setError(messageOf(e)));
  }, [read]);

  const change = async (who: Classmate, to: typeof shareWorkspace) => {
    setBusy(who.id);
    setError(null);
    try {
      await to(workspaceId, who.id, session());
      await read();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(null);
  };

  const row = (who: Classmate, label: string, to: typeof shareWorkspace) => (
    <li key={who.id}>
      <span>{who.name}</span>
      <button type="button" className="wk-btn" aria-label={`${label} ${who.name}`} disabled={busy !== null} onClick={() => void change(who, to)}>
        {label.split(" ")[0]}
      </button>
    </li>
  );
  const shared = people?.filter((p) => p.shared) ?? [];
  const others = people?.filter((p) => !p.shared) ?? [];
  const found = findByName(others, typed);

  return (
    <dialog className="wk-dialog" ref={dialog} aria-labelledby="wk-share-title" onClose={onClose}>
      <div className="wk-dialoghead">
        <h2 id="wk-share-title">Share my canvas</h2>
        <button type="button" className="wk-btn primary" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </div>
      <p>They can see everything on it, chats and pictures too, and copy your docs, notes and links. They can’t change it.</p>
      {error ? (
        <div className="wk-alert" role="alert">
          {error}
        </div>
      ) : null}
      {people ? (
        <>
          <h3>Shared with</h3>
          {shared.length ? (
            <ul aria-label="Shared with">{shared.map((p) => row(p, "Remove", stopSharingWorkspace))}</ul>
          ) : (
            <p>Nobody yet</p>
          )}
          <h3>
            <label htmlFor="wk-share-find">Find a classmate</label>
          </h3>
          <input id="wk-share-find" type="search" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          {found.length ? (
            <ul className="wk-classmates" aria-label="Classmates">
              {found.map((p) => row(p, "Share with", shareWorkspace))}
            </ul>
          ) : (
            <p>{others.length ? "No classmate with that name" : "No other classmates"}</p>
          )}
        </>
      ) : error ? null : (
        <p>Loading…</p>
      )}
    </dialog>
  );
}
