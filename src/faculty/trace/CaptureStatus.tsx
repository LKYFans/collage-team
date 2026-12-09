"use client";

// Collage Capture for one team, on the teaching team's Chats view: whose
// extension is linked, what its last scan found (counts only), and "Scan now".
// A scan records only what the student has already agreed to (chats they
// included, or chats in their team's Claude Project if they chose that and the
// chat doesn't look personal); anything new waits for the student. So this
// strip reads and asks, and changes no record.
//
// Shows nothing for a team where no one has linked Collage Capture.

import { useEffect, useState } from "react";
import { formatDay, scanSummary, TraceAccessError, type CaptureLink, type CaptureLinkStatus, type Team } from "@/trace";
import { nameIn } from "./view";

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const when = (at: string) => `${formatDay(at)} at ${TIME.format(Date.parse(at))}`;

export function CaptureStatus({ link, team }: { link: CaptureLink; team: Team }) {
  const [rows, setRows] = useState<CaptureLinkStatus[]>([]);
  const [asked, setAsked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    link
      .statusOf(team.members.map((m) => m.id))
      .then((r) => live && setRows(r))
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [link, team]);

  if (rows.length === 0) return null;

  const scan = async (studentId: string) => {
    setBusy(studentId);
    try {
      await link.requestScan(studentId);
      setAsked((a) => ({ ...a, [studentId]: "Asked. It scans within a minute or so while the student's Chrome is open." }));
    } catch (e) {
      const why = e instanceof TraceAccessError || (e instanceof Error && /linked/i.test(e.message)) ? e.message : "Couldn't ask for a scan. Try again.";
      setAsked((a) => ({ ...a, [studentId]: why }));
    }
    setBusy(null);
  };

  return (
    <section className="fp-capture" aria-labelledby="fp-capture-head" data-testid="staff-capture">
      <div id="fp-capture-head" className="fp-capturehead">
        Collage Capture
      </div>
      <ul className="fp-capturelist">
        {rows.map((r) => (
          <li key={r.studentId}>
            <span className="fp-capturename">{nameIn(team.members, r.studentId)}</span>
            <span className="fp-chatrowmeta">
              {r.linked
                ? r.lastScanAt
                  ? `Last scan ${when(r.lastScanAt)}${r.lastScan ? `: ${scanSummary(r.lastScan.counts)}` : ""}`
                  : "Linked, not scanned yet"
                : "Unlinked"}
              {r.linked && r.autoIncludeProject && r.claudeProjectName ? ` · records “${r.claudeProjectName}” on its own` : ""}
            </span>
            {r.linked && r.lastScan?.problem ? <span className="fp-chatrowmeta">{r.lastScan.problem}</span> : null}
            {r.linked ? (
              <button type="button" className="fv-btn outline sm" disabled={busy !== null} onClick={() => void scan(r.studentId)}>
                {busy === r.studentId ? "Asking…" : "Scan now"}
              </button>
            ) : null}
            {asked[r.studentId] ? (
              <span className="fp-chatrowmeta" role="status">
                {asked[r.studentId]}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="fp-chatrowmeta">A scan records only chats the student already agreed to. Anything new waits for them to decide.</p>
    </section>
  );
}
