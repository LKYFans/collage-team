"use client";

// Who a student's canvas is shared with (0079), and who else in the class it
// could be: pick somebody by name, or take it back from them.

import { useCallback, useEffect, useState } from "react";
import { WIcon } from "./icons";
import { loadClassmates, shareWorkspace, stopSharingWorkspace } from "./data";
import type { Classmate } from "./types";
import { Avatar, Dialog } from "./ui";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** The names with every word typed somewhere in them, in the order they came. */
export function findByName<T extends Classmate>(people: T[], typed: string): T[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return people.filter((p) => words.every((w) => p.name.toLowerCase().includes(w)));
}

export function ShareDialog({
  workspaceId,
  session,
  team,
  onClose,
}: {
  workspaceId: string;
  session: () => string;
  /** The student's team on this project, who can always view. */
  team?: { name: string; members: Classmate[] } | null;
  onClose: () => void;
}) {
  const [people, setPeople] = useState<(Classmate & { shared: boolean })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  /** Who is being shared with, or taken back from, right now. */
  const [busy, setBusy] = useState<string | null>(null);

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

  const row = (who: Classmate, label: "Add" | "Remove", to: typeof shareWorkspace) => (
    <li key={who.id}>
      <Avatar name={who.name} />
      <span>{who.name}</span>
      <button type="button" className="wk-b mini" aria-label={`${label} ${who.name}`} disabled={busy !== null} onClick={() => void change(who, to)}>
        {label}
      </button>
    </li>
  );
  const always = (name: string, who: string) => (
    <li key={who}>
      <Avatar name={name} />
      <span>{name}</span>
      <strong>Always</strong>
    </li>
  );
  const mates = new Set(team?.members.map((m) => m.id));
  const shared = people?.filter((p) => p.shared && !mates.has(p.id)) ?? [];
  const others = people?.filter((p) => !p.shared && !mates.has(p.id)) ?? [];
  const found = findByName(others, typed);

  return (
    <Dialog title="Share my workspace" icon="PersonAdd" wide onClose={onClose}>
      <label className="wk-s">
        <WIcon name="Search" />
        <input
          className="wk-f"
          type="search"
          autoComplete="off"
          placeholder="Add a classmate"
          aria-label="Add a classmate"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
      {error ? (
        <div className="wk-err" role="alert">
          {error}
        </div>
      ) : null}
      <h3 className="wk-lab">Who can view</h3>
      <ul className="wk-people" aria-label="Who can view">
        {team ? always(team.name, "team") : null}
        {always("Your instructor", "staff")}
        {shared.map((p) => row(p, "Remove", stopSharingWorkspace))}
      </ul>
      {people ? (
        <>
          <h3 className="wk-lab">Classmates</h3>
          {found.length ? (
            <ul className="wk-people scroll" aria-label="Classmates">
              {found.map((p) => row(p, "Add", shareWorkspace))}
            </ul>
          ) : (
            <p>{others.length ? "No classmate with that name" : "No other classmates"}</p>
          )}
        </>
      ) : error ? null : (
        <p>Loading…</p>
      )}
      <p>People you add can view everything and copy your docs, notes and links.</p>
      <div className="wk-row">
        <button type="button" className="wk-b p" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}
