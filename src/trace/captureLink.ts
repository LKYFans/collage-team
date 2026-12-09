// Collage Capture: the Chrome extension that finds a student's claude.ai chats
// for them (collage-trace's extension/, unchanged). This is the Collage side
// a screen talks to: link codes, the extension's status, "Scan now" (the
// student's own; the teaching team can't scan for them, 0070) and unlinking.
// The chats it finds still go through StudentCapture: when the student opens
// Add chats, Collage adds the ones about the group project on its own (it knows
// the course brief and the team's Claude Project) and leaves the rest out,
// remembered by id only. The student deletes any they don't want from Your chats.
//
// Write-side and separate from TraceData, like StudentCapture. The extension
// itself talks to /api/link and /api/capture/* with its own token (0068).

import type { IsoTime } from "./types";

/** Collage Capture on one enrolment, as its student and their teaching team see it. Counts only, never chat content. */
export interface CaptureLinkStatus {
  /** The enrolment (a roster id). */
  studentId: string;
  /** An extension is linked now. */
  linked: boolean;
  linkedAt: IsoTime | null;
  extensionVersion: string | null;
  /** The student chose to record chats in their team's Claude Project without asking (never ones that look personal). */
  autoIncludeProject: boolean;
  /** The Claude Project the student picked in the extension, if any. */
  claudeProjectName: string | null;
  /** The latest "Scan now" request not yet picked up, or picked up since. */
  scanRequestedAt: IsoTime | null;
  lastScanAt: IsoTime | null;
  /** What the last scan found, as counts by kind (e.g. waiting, auto_recorded), and the problem it hit, if any. */
  lastScan: { counts: Record<string, number>; problem: string | null } | null;
}

export interface CaptureLinkCode {
  /** Eight letters and digits, XXXX-XXXX. Works once. */
  code: string;
  expiresAt: IsoTime;
}

export interface CaptureLink {
  /**
   * The signed-in Collage account's id. The extension hands its waiting chats
   * only to the account it was linked to, so a screen asks with this.
   */
  accountId(): Promise<string>;
  /** Status for these enrolments: your own, or (teaching team) your course's students. Never-linked ones are left out. */
  statusOf(studentIds: string[]): Promise<CaptureLinkStatus[]>;
  /** A one-time code to link the extension to your enrolment. Earlier unused codes stop working. */
  newLinkCode(): Promise<CaptureLinkCode>;
  /**
   * Ask your own extension to scan on its next check (within a minute or so).
   * Only the student can ask, for their own enrolment: the teaching team can't
   * scan on a student's behalf (0070). Refused too if it isn't linked.
   */
  requestScan(studentId: string): Promise<IsoTime>;
  /** Unlink your extension: its token stops working at once. What it recorded stays on your record. */
  unlink(): Promise<void>;
}

/** "XXXX-XXXX", the shape every link code has. */
export const LINK_CODE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

/**
 * Fixture mode: no database and no extension to link, so the screens show
 * Collage Capture as not linked. A link code is handed out (so the screen can
 * be tried) but nothing can claim it.
 */
export function createFixtureCaptureLink(as: { role: "student" | "staff"; personId: string }): CaptureLink {
  const refuse = (m: string) => Promise.reject(new Error(m));
  return {
    accountId: () => Promise.resolve(`fixture-${as.personId}`),
    statusOf: () => Promise.resolve([]),
    newLinkCode: () =>
      as.role === "student"
        ? Promise.resolve({ code: "DEMO-2345", expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() })
        : refuse("Only students link Collage Capture."),
    requestScan: () =>
      refuse(as.role === "student" ? "Collage Capture isn't linked for this student." : "Only the student can ask for their own scan."),
    unlink: () => Promise.resolve(),
  };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a scan found, in a line: "12 chats checked, 2 waiting to be added". Counts only. */
export function scanSummary(counts: Record<string, number> | null | undefined): string {
  if (!counts) return "";
  const n = (k: string) => counts[k] ?? 0;
  return [
    count(n("chats_seen"), "chat") + " checked",
    n("auto_recorded") ? `${n("auto_recorded")} recorded on their own` : null,
    n("waiting") ? `${n("waiting")} waiting to be added` : null,
    n("held_personal") ? `${n("held_personal")} held back as possibly personal` : null,
    n("needs_check") ? `${n("needs_check")} ${n("needs_check") === 1 ? "needs" : "need"} a look` : null,
    n("errors") ? `${n("errors")} couldn’t be read` : null,
  ]
    .filter(Boolean)
    .join(", ");
}
