"use client";

// Collage Capture on the Add chats screen: link the Chrome extension with a
// one-time code, see what its last scan found, ask it to scan, review the chats
// it found, or unlink it. The review itself is the same as for an export file
// (TraceImport): nothing goes on the record until the student ticks it.

import { useCallback, useEffect, useState } from "react";
import {
  CaptureError,
  ExtensionError,
  TraceAccessError,
  callExtension,
  detectExtension,
  formatDay,
  scanSummary,
  type CaptureLink,
  type CaptureLinkCode,
  type CaptureLinkStatus,
  type ExtensionStatus,
} from "@/trace";
import { formatTime, plural } from "./format";

/** How long "Scan now" waits for the extension in this browser: a scan reads every chat changed since the last one. */
const SCAN_WAIT_MS = 5 * 60_000;
/** After Unlink, how often and for how long the card looks again for the extension here: it checks in with Collage about once a minute. */
const UNLINK_RECHECK_MS = 5_000;
const UNLINK_RECHECK_TRIES = 24;

export interface CaptureExtension {
  /** The signed-in Collage account; the extension hands its waiting chats only to the account that linked it. */
  accountId: string | null;
  /** The extension in this browser, if it is installed and linked to this site. */
  ext: ExtensionStatus | null;
  /** What Collage knows about the student's extension (it may be in another browser). */
  status: CaptureLinkStatus | null;
  checked: boolean;
  /** The extension here is linked to this account. */
  mine: boolean;
  setExt: (s: ExtensionStatus | null) => void;
  refresh: () => Promise<void>;
}

/** Looks for the extension in this browser and reads what Collage knows about it. */
export function useCaptureExtension(link: CaptureLink | undefined, studentId: string | undefined): CaptureExtension {
  const [accountId, setAccountId] = useState<string | null>(null);
  const [ext, setExt] = useState<ExtensionStatus | null>(null);
  const [status, setStatus] = useState<CaptureLinkStatus | null>(null);
  const [checked, setChecked] = useState(false);

  const refresh = useCallback(async () => {
    // No Collage Capture on this screen (a preview, or a test): nothing to look for.
    if (!link || !studentId) {
      setChecked(true);
      return;
    }
    const [id, here, rows] = await Promise.all([
      link.accountId().catch(() => null),
      detectExtension(),
      link.statusOf([studentId]).catch(() => [] as CaptureLinkStatus[]),
    ]);
    setAccountId(id);
    setExt(here);
    setStatus(rows.find((r) => r.studentId === studentId) ?? null);
    setChecked(true);
  }, [link, studentId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { accountId, ext, status, checked, mine: !!ext && !!accountId && ext.userId === accountId, setExt, refresh };
}

function sayError(e: unknown, fallback: string): string {
  return e instanceof TraceAccessError || e instanceof CaptureError || e instanceof ExtensionError ? e.message : fallback;
}

function when(at: string): string {
  return `${formatDay(at)} at ${formatTime(at)}`;
}

/** Where students install Collage Capture (its Chrome Web Store page), if this deployment has one. */
export function captureInstallUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_CAPTURE_INSTALL_URL;
  return url && /^https:\/\//.test(url) ? url : null;
}

export function CaptureCard({
  link,
  studentId,
  cap,
  busy,
  loading,
  error,
  onReview,
}: {
  link: CaptureLink;
  studentId: string;
  cap: CaptureExtension;
  /** The screen is reading or saving: buttons wait. */
  busy: boolean;
  /** The screen is loading the extension's waiting chats. */
  loading: boolean;
  /** Why loading the waiting chats failed, if it did. */
  error: string | null;
  onReview: () => void;
}) {
  const [code, setCode] = useState<CaptureLinkCode | null>(null);
  const [working, setWorking] = useState<"code" | "scan" | "unlink" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  // Unlinked from this screen: the extension here keeps its link until it next checks in with Collage (about a
  // minute), so the card shows it unlinked at once and looks again until the extension agrees.
  const [unlinkedHere, setUnlinkedHere] = useState(false);
  // Linked in another browser, and the student wants it here instead (a new laptop, say): linking here replaces it.
  const [linkHere, setLinkHere] = useState(false);
  const { refresh } = cap;
  const installUrl = captureInstallUrl();

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!unlinkedHere) return;
    if (!cap.mine) {
      // The extension here has let go; once Collage agrees too, the card shows what both say.
      if (!cap.status?.linked) setUnlinkedHere(false);
      return;
    }
    let tries = 0;
    const timer = window.setInterval(() => {
      if (++tries > UNLINK_RECHECK_TRIES) window.clearInterval(timer);
      else void refresh();
    }, UNLINK_RECHECK_MS);
    return () => window.clearInterval(timer);
  }, [unlinkedHere, cap.mine, cap.status, refresh]);

  const disabled = busy || working !== null;

  const getCode = async () => {
    setWorking("code");
    setProblem(null);
    setNote(null);
    try {
      setCode(await link.newLinkCode());
    } catch (e) {
      setProblem(sayError(e, "Collage couldn't make a link code. Check your connection and try again."));
    }
    setWorking(null);
  };

  const scanHere = async () => {
    setWorking("scan");
    setProblem(null);
    setNote(null);
    try {
      const s = await callExtension<ExtensionStatus>({ type: "scan" }, SCAN_WAIT_MS);
      cap.setExt(s);
      setWorking(null);
      if (s.waitingCount > 0) onReview();
      else setNote(s.lastScan?.problem ?? "Scan finished. Nothing new to add.");
      return;
    } catch (e) {
      setProblem(sayError(e, "Collage Capture did not answer."));
    }
    setWorking(null);
  };

  const scanThere = async () => {
    setWorking("scan");
    setProblem(null);
    setNote(null);
    try {
      await link.requestScan(studentId);
      setNote("Asked Collage Capture to scan. It checks about once a minute while Chrome is open; its chats then wait on this screen in that browser.");
      void cap.refresh();
    } catch (e) {
      setProblem(sayError(e, "Collage couldn't ask for a scan. Check your connection and try again."));
    }
    setWorking(null);
  };

  const unlink = async () => {
    if (!window.confirm("Unlink Collage Capture? It stops finding chats for you. Everything already on your record stays.")) return;
    setWorking("unlink");
    setProblem(null);
    setNote(null);
    try {
      await link.unlink();
      setCode(null);
      setUnlinkedHere(true);
      setNote("Unlinked. Collage Capture stops the next time it checks in, within a minute or so.");
      void cap.refresh();
    } catch (e) {
      setProblem(sayError(e, "Collage couldn't unlink it. Check your connection and try again."));
    }
    setWorking(null);
  };

  const mine = cap.mine && !unlinkedHere;
  const linkedElsewhere = !cap.mine && !unlinkedHere && !linkHere && cap.status?.linked;
  const otherAccount = cap.ext && !cap.mine ? cap.ext : null;
  const lastScan = mine ? cap.ext?.lastScan ?? null : null;
  const autoProject = mine ? (cap.ext?.settings.auto_include_project ? cap.ext.settings.claude_project_name : null) : cap.status?.autoIncludeProject ? cap.status.claudeProjectName : null;

  return (
    <section className="sv-im-card" aria-labelledby="tr-im-capture" data-testid="capture-card">
      <h2 id="tr-im-capture">Collage Capture</h2>

      {!cap.checked ? (
        <p className="sv-pg-scan" role="status">
          Looking for Collage Capture in this browser…
        </p>
      ) : mine && cap.ext ? (
        <>
          <p className="sv-im-status" data-testid="capture-linked">
            Linked in this browser.{" "}
            {cap.ext.scanning
              ? "Scanning claude.ai now…"
              : lastScan
                ? `Last scan ${when(lastScan.at)}${lastScan.counts ? `: ${scanSummary(lastScan.counts)}.` : "."}`
                : "It hasn't scanned yet."}
          </p>
          {lastScan?.problem && <p className="sv-pg-error">{lastScan.problem}</p>}
          {autoProject ? (
            <p className="sv-pg-scan">
              Chats in &ldquo;{autoProject}&rdquo; are recorded on their own, unless they look personal. Change this in the extension.
            </p>
          ) : !cap.ext.settings.claude_project_id ? (
            <p className="sv-pg-scan" data-testid="capture-no-project">
              No team Claude Project is chosen, so new chats wait for this screen. Choose it in Collage Capture&rsquo;s settings to
              record its chats on their own.
            </p>
          ) : null}
          <div className="sv-im-pick">
            {cap.ext.waitingCount > 0 && (
              <button type="button" className="sv-btn primary" disabled={disabled} onClick={onReview} data-testid="capture-review">
                Add the {plural(cap.ext.waitingCount, "chat")} it found
              </button>
            )}
            {/* While the screen adds the chats, the extension has already let go of them: "nothing new" would read as if nothing was found. */}
            {cap.ext.waitingCount === 0 && !busy && (
              <span className="sv-pg-scan" data-testid="capture-none-waiting">
                Nothing new to add.
              </span>
            )}
            <button type="button" className="sv-btn outline sm" disabled={disabled} onClick={() => void scanHere()}>
              {working === "scan" ? "Scanning…" : "Scan now"}
            </button>
            <button type="button" className="sv-btn link sm" disabled={disabled} onClick={() => void unlink()}>
              Unlink
            </button>
          </div>
        </>
      ) : linkedElsewhere && cap.status ? (
        <>
          <p className="sv-im-status" data-testid="capture-linked-elsewhere">
            Linked in another browser.{" "}
            {cap.status.lastScanAt
              ? `Last scan ${when(cap.status.lastScanAt)}${cap.status.lastScan ? `: ${scanSummary(cap.status.lastScan.counts)}.` : "."}`
              : "It hasn't scanned yet."}
          </p>
          {cap.status.lastScan?.problem && <p className="sv-pg-error">{cap.status.lastScan.problem}</p>}
          {autoProject && <p className="sv-pg-scan">Chats in &ldquo;{autoProject}&rdquo; are recorded on their own, unless they look personal.</p>}
          <p className="sv-pg-scan">The chats it finds are added when you open this screen in that browser.</p>
          <div className="sv-im-pick">
            <button type="button" className="sv-btn outline sm" disabled={disabled} onClick={() => void scanThere()}>
              {working === "scan" ? "Asking…" : "Scan now"}
            </button>
            <button
              type="button"
              className="sv-btn link sm"
              disabled={disabled}
              onClick={() => {
                setLinkHere(true);
                void getCode();
              }}
            >
              Use this browser instead
            </button>
            <button type="button" className="sv-btn link sm" disabled={disabled} onClick={() => void unlink()}>
              Unlink
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="sv-pg-scan">
            A Chrome extension that finds your claude.ai chats for you, so you don&rsquo;t have to download an export. Chats in your
            team&rsquo;s Claude Project go on your record on their own, unless they look personal. Other chats wait in your browser
            until you open this screen.
          </p>
          {linkHere && cap.status?.linked && (
            <p className="sv-pg-scan" data-testid="capture-link-here">
              Linking Collage Capture in this browser unlinks it in the other one. Everything already on your record stays.
            </p>
          )}
          {otherAccount && (
            <p className="sv-pg-error" data-testid="capture-other-account">
              Collage Capture in this browser is linked to {otherAccount.email || "another Collage account"}, not this one. Link it
              again with a code from here.
            </p>
          )}
          <ol className="sv-im-steps">
            <li>
              {installUrl ? (
                <>
                  <a href={installUrl} target="_blank" rel="noreferrer" data-testid="capture-install">
                    Add Collage Capture to your browser
                  </a>{" "}
                  (Chrome, Edge or Brave), and sign in to claude.ai in the same browser.
                </>
              ) : (
                "Add Collage Capture to Chrome (your teaching team has it), and sign in to claude.ai in the same browser."
              )}
            </li>
            <li>
              Open Collage Capture and check that its Server is this Collage address: <b data-testid="capture-origin">{origin}</b>
            </li>
            <li>Enter the link code below. It works once, for 10 minutes.</li>
          </ol>
          <div className="sv-im-pick">
            {code ? (
              <span className="sv-im-code" data-testid="capture-code" aria-label={`Link code ${code.code.split("").join(" ")}`}>
                {code.code}
              </span>
            ) : null}
            <button type="button" className={"sv-btn " + (code ? "link sm" : "primary")} disabled={disabled} onClick={() => void getCode()}>
              {working === "code" ? "Getting a code…" : code ? "Get a new code" : "Get a link code"}
            </button>
          </div>
          {code && <p className="sv-pg-scan">Linked already? Reload this page.</p>}
        </>
      )}

      {loading && (
        <p className="sv-im-status" role="status">
          Loading the chats Collage Capture found…
        </p>
      )}
      {note && (
        <p className="sv-pg-scan" role="status">
          {note}
        </p>
      )}
      {(problem || error) && (
        <p className="sv-pg-error" role="alert">
          {problem ?? error}
        </p>
      )}
    </section>
  );
}
