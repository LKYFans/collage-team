"use client";

// Collage Capture for one team, on the teaching team's Chats view: whose
// extension is linked and what its last scan found (counts only). Read only.
// The teaching team can't scan on a student's behalf (0070): a scan runs in
// the student's own browser, on its own or when they ask from Add chats.
//
// Shows nothing for a team where no one has linked Collage Capture.

import { useEffect, useState } from "react";
import { formatDay, scanSummary, type CaptureLink, type CaptureLinkStatus, type Team } from "@/trace";
import { nameIn } from "./view";

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const when = (at: string) => `${formatDay(at)} at ${TIME.format(Date.parse(at))}`;

export function CaptureStatus({ link, team }: { link: CaptureLink; team: Team }) {
  const [rows, setRows] = useState<CaptureLinkStatus[]>([]);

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
          </li>
        ))}
      </ul>
      <p className="fp-chatrowmeta">Scans run in each student's own browser, and only they can start one. Collage adds only chats about the group project.</p>
    </section>
  );
}
