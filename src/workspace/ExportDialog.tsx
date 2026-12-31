"use client";

// The ledger as a spreadsheet file: whose, over how long, and whether only AI
// use or everything. It says what the file will hold before it is downloaded.

import { useEffect, useMemo, useRef, useState } from "react";
import { WIcon } from "./icons";
import { loadLedgerWhole, type Ledger, type LedgerScope } from "./ledgerData";
import { buildRows, csvName, exportRows, sayExport, toCsv } from "./ledgerView";
import { Dialog } from "./ui";

/** A team and its students, or the students on none (`team` null), as an export can be asked for. */
export interface ExportGroup {
  team: { id: string; name: string } | null;
  students: { id: string; name: string }[];
}

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** "teams:<id>", "students:<id>" or "all", as the ledger's scope. */
const scopeOf = (key: string): LedgerScope =>
  key === "all" ? "all" : key.startsWith("teams:") ? { team: key.slice(6) } : { student: key.slice(9) };

export function ExportDialog({
  projectId,
  nameOf,
  groups,
  own,
  first,
  loaded,
  onClose,
  onDone,
}: {
  projectId: string;
  nameOf: (studentId: string) => string;
  /** Who can be picked. Without it the export is of `own`. */
  groups?: ExportGroup[];
  /** The one ledger there is to export, when nobody can be picked. */
  own?: { key: string; name: string };
  /** Who is picked to begin with. */
  first: string;
  /** A ledger the page has already read. */
  loaded?: { key: string; ledger: Ledger };
  onClose: () => void;
  onDone: (filename: string) => void;
}) {
  const [who, setWho] = useState(groups ? first : (own?.key ?? first));
  const [days, setDays] = useState(0);
  const [all, setAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = useRef(new Map<string, Ledger>(loaded ? [[loaded.key, loaded.ledger]] : []));
  const [ledger, setLedger] = useState<Ledger | null>(read.current.get(who) ?? null);

  useEffect(() => {
    const have = read.current.get(who);
    setLedger(have ?? null);
    setError(null);
    if (have) return;
    let alive = true;
    loadLedgerWhole(projectId, scopeOf(who)).then(
      (got) => {
        read.current.set(who, got);
        if (alive) setLedger(got);
      },
      (e: unknown) => alive && setError(messageOf(e)),
    );
    return () => {
      alive = false;
    };
  }, [projectId, who]);

  const rows = useMemo(() => (ledger ? exportRows(buildRows(ledger.events, ledger.messages), { all, days }) : null), [ledger, all, days]);
  const holds = rows && sayExport(rows);

  const whoName = () => {
    if (!groups) return own?.name ?? "Ledger";
    if (who === "all") return "Whole class";
    if (who.startsWith("teams:")) return groups.find((g) => g.team?.id === who.slice(6))?.team?.name ?? "Team";
    return nameOf(who.slice(9));
  };
  const download = () => {
    if (!rows?.length) return;
    const filename = csvName(all, whoName());
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([toCsv(rows, nameOf)], { type: "text/csv" }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    onDone(filename);
    onClose();
  };

  return (
    <Dialog title="Export AI use" icon="FileDownload" onClose={onClose}>
      <form
        className="wk-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          download();
        }}
      >
        {groups ? (
          <>
            <label className="wk-lab" htmlFor="lg-ex-who">
              Who
            </label>
            <span className="wk-dd">
              <select className="wk-f" id="lg-ex-who" value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="all">Whole class</option>
                {groups.map((g) => (
                  <optgroup key={g.team?.id ?? "none"} label={g.team?.name ?? "No team"}>
                    {g.team ? <option value={`teams:${g.team.id}`}>All of {g.team.name}</option> : null}
                    {g.students.map((s) => (
                      <option key={s.id} value={`students:${s.id}`}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <WIcon name="ExpandMore" />
            </span>
          </>
        ) : null}
        <label className="wk-lab" htmlFor="lg-ex-when">
          When
        </label>
        <span className="wk-dd">
          <select className="wk-f" id="lg-ex-when" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={0}>All time</option>
            <option value={7}>Last 7 days</option>
            <option value={1}>Today</option>
          </select>
          <WIcon name="ExpandMore" />
        </span>
        <label className="wk-ck">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          <span>Include other actions, such as doc edits</span>
        </label>
        <p className="lg-sum" role="status">
          {error ? (
            error
          ) : !rows || !holds ? (
            "Counting…"
          ) : rows.length ? (
            <>
              <b>{holds.what}</b>
              {groups ? ` from ${holds.students.toLocaleString("en-US")} ${holds.students === 1 ? "student" : "students"}` : ""}. Each prompt
              comes with Claude’s full reply.{groups ? " The file has student names, so share it with care." : ""}
            </>
          ) : (
            `Nothing to export. Try another ${groups ? "person or time" : "time"}.`
          )}
        </p>
        <div className="wk-row">
          <button type="button" className="wk-b end" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="wk-b p" disabled={!rows?.length}>
            <WIcon name="FileDownload" />
            Download CSV
          </button>
        </div>
      </form>
    </Dialog>
  );
}
