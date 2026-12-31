"use client";

// A student's own ledger: the same list their instructor reads, with the same
// search, recordings and export, and a line saying so.

import { useCallback, useState } from "react";
import { LedgerView } from "./LedgerTable";

export function MyLedger({
  projectId,
  studentId,
  name,
  before,
}: {
  projectId: string;
  studentId: string;
  /** The student's own name: on an export, and above a recording. */
  name: string;
  /** What to wait for before reading: their unsaved work. */
  before?: () => Promise<void>;
}) {
  /** The recording being played. */
  const [session, setSession] = useState<string | null>(null);
  const nameOf = useCallback(() => name, [name]);
  return (
    <div className={`wk lg-mine${session ? " alone" : ""}`}>
      <LedgerView
        projectId={projectId}
        who={{ student: studentId }}
        title={name}
        nameOf={nameOf}
        mine
        before={before}
        session={session}
        onSession={(play) => setSession(play?.session ?? null)}
      />
    </div>
  );
}
