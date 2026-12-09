"use client";

// "Add chats from claude.ai": the student picks the export claude.ai emailed
// them, Collage reads it in this browser, suggests which chats belong to the
// group project, and the student ticks what goes on their record.
//
// Nothing in the file leaves the browser until the student saves. Then only
// the ticked chats are sent; for a new chat left unticked, only its claude.ai
// id, so it stays unticked on the next upload. The record is append-only: a
// chat already on it gets only its new messages, and text that reads
// differently on claude.ai now never overwrites what was saved first.
//
// Collage Capture (a Chrome extension) is the other way in: it finds the chats
// for the student, and they review them here in the same way. Saving tells the
// extension which chats are decided, so they leave its waiting list. It also
// says which chats look like they're about the team's project (it compares
// them with what the professor wrote, in this browser): those come first, the
// rest wait behind "Show other chats".

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  CaptureError,
  ExportError,
  MAX_EXPORT_BYTES,
  TraceAccessError,
  callExtension,
  formatDay,
  parseClaudeExport,
  takeArrivedFromCapture,
  type CaptureLink,
  type CaptureSource,
  type CaptureState,
  type ExtensionStatus,
  type ExportProject,
  type NormalizedConversation,
  type ProjectMatch,
  type StudentCapture,
  type WaitingChats,
} from "@/trace";
import { SIcon } from "../icons";
import { CaptureCard, useCaptureExtension } from "./CaptureCard";
import { plural } from "./format";
import {
  decidedIds,
  grouped,
  isOther,
  resuggest,
  refusedText,
  resultSummary,
  reviewExport,
  reviewSummary,
  savePlan,
  type ReviewRow,
} from "./importModel";
import "./trace.css";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; record: CaptureState };
type Phase = "pick" | "reading" | "review" | "saving" | "done";

interface Parsed {
  /** Where the chats came from: an export file, or Collage Capture's waiting list. */
  via: Extract<CaptureSource, "export_upload" | "capture_extension">;
  fileName: string;
  byId: Map<string, NormalizedConversation>;
  projects: ExportProject[];
  warnings: string[];
  /** Collage Capture's guess, per chat, whether it is about the team's project. Empty for an export. */
  about: Map<string, ProjectMatch | null>;
}

const MB = 1024 * 1024;

/** A message a student can act on, for anything that went wrong. */
function sayError(e: unknown, fallback: string): string {
  return e instanceof TraceAccessError || e instanceof CaptureError || e instanceof ExportError ? e.message : fallback;
}

/** The file's bytes. FileReader where Blob.arrayBuffer is missing (older Safari). */
function bytesOf(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error ?? new Error("The file couldn't be read."));
    r.readAsArrayBuffer(file);
  });
}

/** Let React paint a status line before work that holds the main thread. */
const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

export function TraceImport({
  capture,
  link,
  studentId,
  sample,
  onOpenChats,
  onBack,
}: {
  capture: StudentCapture;
  /** Collage Capture's Collage side. Without it the screen offers the export file only. */
  link?: CaptureLink;
  /** The enrolment (roster id) the extension is linked to. */
  studentId?: string;
  /** A demo export to try the screen with (preview routes only). */
  sample?: { fileName: string; bytes: () => Uint8Array };
  /** After saving: open the student's chats. */
  onOpenChats: () => void;
  onBack: () => void;
}) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [phase, setPhase] = useState<Phase>("pick");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [teamProject, setTeamProject] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [capLoading, setCapLoading] = useState(false);
  const [capError, setCapError] = useState<string | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const fileId = useId();
  const cap = useCaptureExtension(link, studentId);

  const readRecord = useCallback(async (): Promise<CaptureState | null> => {
    try {
      const record = await capture.captureState();
      setLoad({ state: "ready", record });
      return record;
    } catch (e) {
      setLoad({ state: "error", message: sayError(e, "Your record didn't load. Check your connection and try again.") });
      return null;
    }
  }, [capture]);

  useEffect(() => {
    void readRecord();
  }, [readRecord]);

  const onFile = async (file: File | undefined) => {
    if (!file || load.state !== "ready") return;
    setFileError(null);
    setCapError(null);
    setSaveError(null);
    setResult(null);
    if (file.size > MAX_EXPORT_BYTES) {
      setFileError(`That file is ${Math.round(file.size / MB)} MB. Collage reads exports up to ${Math.round(MAX_EXPORT_BYTES / MB)} MB.`);
      return;
    }
    setPhase("reading");
    await nextFrame();
    try {
      const bytes = await bytesOf(file);
      const exp = parseClaudeExport(bytes, file.name);
      const byId = new Map(exp.conversations.map((c) => [c.claude_conversation_id, c]));
      const next: Parsed = { via: "export_upload", fileName: file.name, byId, projects: exp.projects, warnings: exp.warnings, about: new Map() };
      setParsed(next);
      setTouched(new Set());
      setShowOthers(false);
      setTeamProject(null);
      setRows(await reviewExport(exp.conversations, load.record, null));
      setPhase("review");
    } catch (e) {
      setParsed(null);
      setRows([]);
      setPhase("pick");
      setFileError(
        sayError(e, "Collage couldn't read that file. Choose the .zip file claude.ai emailed you a link to, or the conversations.json inside it."),
      );
    }
  };

  /** The chats Collage Capture found, reviewed like an export's. */
  const fromCapture = useCallback(async () => {
    if (load.state !== "ready" || !cap.accountId) return;
    setFileError(null);
    setCapError(null);
    setSaveError(null);
    setResult(null);
    setPhase("reading");
    setCapLoading(true);
    try {
      const waiting = await callExtension<WaitingChats>({ type: "waiting", payload: { user_id: cap.accountId } }, 15_000);
      const conversations = waiting.conversations.map((w) => w.conversation);
      if (conversations.length === 0) {
        setParsed(null);
        setRows([]);
        setPhase("pick");
        setCapError("Collage Capture has no chats waiting for you. Press “Scan now” to look for new ones.");
      } else {
        const byId = new Map(conversations.map((c) => [c.claude_conversation_id, c]));
        const about = new Map(waiting.conversations.map((w) => [w.conversation.claude_conversation_id, w.about_project ?? null]));
        setParsed({ via: "capture_extension", fileName: "Collage Capture", byId, projects: waiting.projects, warnings: [], about });
        setTouched(new Set());
        setShowOthers(false);
        setTeamProject(waiting.claude_project_id);
        setRows(await reviewExport(conversations, load.record, waiting.claude_project_id, about));
        setPhase("review");
      }
    } catch (e) {
      setParsed(null);
      setRows([]);
      setPhase("pick");
      setCapError(sayError(e, "Collage Capture did not answer. Reload this page and try again."));
    }
    setCapLoading(false);
  }, [load, cap.accountId]);

  // Collage Capture scans by itself and the student decides here, so chats it has
  // waiting open straight away, whether or not the student came from its link. Once
  // per visit (cap.ext refreshes on every check, and after Save or Clear the list
  // shouldn't come back), and never over an export the student has open.
  const openedWaiting = useRef(false);
  useEffect(() => {
    if (load.state !== "ready" || !cap.checked) return;
    takeArrivedFromCapture(); // drops ?from=capture, so a reload doesn't count as arriving again
    if (openedWaiting.current || parsed !== null) return;
    if (cap.mine && (cap.ext?.waitingCount ?? 0) > 0) {
      openedWaiting.current = true;
      void fromCapture();
    }
  }, [load.state, cap.checked, cap.mine, cap.ext, parsed, fromCapture]);

  /** Tell the extension these chats are decided, so they leave its waiting list. */
  const decided = async (ids: string[]) => {
    if (!ids.length) return;
    await callExtension<ExtensionStatus>({ type: "decided", payload: { ids } }, 5000)
      .then((s) => cap.setExt(s))
      .catch(() => undefined);
  };

  const changeProject = (id: string | null) => {
    if (!parsed) return;
    setTeamProject(id);
    setRows((rs) => resuggest(rs, parsed.byId, id, touched));
  };

  const toggle = (id: string, ticked: boolean) => {
    setTouched((t) => new Set(t).add(id));
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ticked } : r)));
  };

  const save = async () => {
    if (!parsed) return;
    const plan = savePlan(rows);
    const leftOff = rows.filter((r) => !r.ticked && !r.onRecord && r.outcome === "new" && !isOther(r)).length;
    setPhase("saving");
    setSaveError(null);
    setResult(null);
    try {
      const results = plan.include.length ? await capture.includeChats(parsed.via, plan.include) : [];
      if (plan.exclude.length) await capture.excludeChats(plan.exclude);
      // Every chat the student saw is decided (ticked, left off, unchanged, or empty), except one
      // that needs a look (nothing was saved for it) and an unticked "other" chat: both stay
      // waiting in the extension.
      if (parsed.via === "capture_extension") await decided(decidedIds(rows));
      setResult(resultSummary(results, leftOff));
      // Done with this file: the next one is compared with the record as it is now.
      await readRecord();
      setPhase("done");
      return;
    } catch (e) {
      setSaveError(sayError(e, "Your choices weren't all saved. Check your connection and try again; chats already saved stay saved."));
    }
    // Some may have been saved: show the export against the record as it is now.
    const record = await readRecord();
    if (record) {
      const fresh = await reviewExport([...parsed.byId.values()], record, teamProject, parsed.about);
      const ticks = new Map(rows.map((r) => [r.id, r.ticked]));
      setRows(fresh.map((r) => (touched.has(r.id) && ticks.has(r.id) && r.outcome === "new" ? { ...r, ticked: ticks.get(r.id)! } : r)));
    }
    setPhase("review");
  };

  const review = useMemo(() => grouped(rows), [rows]);
  const plan = useMemo(() => savePlan(rows), [rows]);
  const toAdd = rows.filter((r) => r.ticked && (r.outcome === "new" || r.newCount > 0)).length;
  const toNote = rows.filter((r) => r.ticked && r.outcome === "changed" && r.newCount === 0).length;

  const back = (
    <button type="button" className="sv-btn link sv-ch-back" onClick={onBack}>
      <SIcon name="chevronLeft" size={16} />
      Progress
    </button>
  );
  const head = (
    <div className="sv-head sv-pg-head">
      <div className="sv-pg-headtext">
        {back}
        <h1 className="sv-h1">Add chats from claude.ai</h1>
      </div>
      <span className="sv-pg-scan">Only you and your teaching team can read the chats you add.</span>
    </div>
  );

  if (load.state !== "ready") {
    return (
      <section className="sv-screen" aria-label="Add chats from claude.ai" aria-busy={load.state === "loading"}>
        {head}
        {load.state === "loading" ? (
          <p className="sv-pg-empty" role="status">
            Loading your record…
          </p>
        ) : (
          <>
            <p className="sv-pg-error" role="alert">
              {load.message}
            </p>
            <div>
              <button type="button" className="sv-btn outline sm" onClick={() => void readRecord()}>
                Try again
              </button>
            </div>
          </>
        )}
      </section>
    );
  }

  const busy = phase === "reading" || phase === "saving";
  const othersTicked = review.others.filter((r) => r.ticked).length;
  const toDecide = review.fresh.length + review.updates.length + othersTicked;
  const fromExtension = parsed?.via === "capture_extension";

  return (
    <section className="sv-screen sv-im-screen" aria-label="Add chats from claude.ai" aria-busy={busy}>
      {head}

      <div className="sv-im-body">
        {link && studentId && (
          <CaptureCard
            link={link}
            studentId={studentId}
            cap={cap}
            busy={busy}
            loading={capLoading}
            error={capError}
            onReview={() => void fromCapture()}
          />
        )}

        <section className="sv-im-card" aria-labelledby="tr-im-file">
          <h2 id="tr-im-file">{link && studentId ? "Or: your claude.ai export" : "Your claude.ai export"}</h2>
          <ol className="sv-im-steps">
            <li>In claude.ai, open Settings, then Privacy, and choose Export data.</li>
            <li>claude.ai emails you a link. Download the .zip file.</li>
            <li>Choose that file here.</li>
          </ol>
          <div className="sv-im-pick">
            {/* The input stays in the tab order (visually hidden); its label is the button you see. */}
            <input
              id={fileId}
              className="sv-im-file"
              type="file"
              accept=".zip,.json,application/zip,application/json"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void onFile(f);
              }}
            />
            <label htmlFor={fileId} className={"sv-btn primary" + (busy ? " disabled" : "")}>
              <SIcon name="upload" size={16} />
              {parsed?.via === "export_upload" ? "Choose another file" : "Choose the export file"}
            </label>
            {parsed?.via === "export_upload" && phase !== "reading" && <span className="sv-pg-scan">{parsed.fileName}</span>}
            {sample && !parsed && (
              <button
                type="button"
                className="sv-btn link sm"
                disabled={busy}
                onClick={() => void onFile(new File([sample.bytes().slice()], sample.fileName, { type: "application/zip" }))}
              >
                No export to hand? Use the demo export
              </button>
            )}
          </div>
          <p className="sv-pg-scan">
            The file is opened in this browser. Nothing leaves your computer until you save, and then only the chats you tick.
          </p>
          {phase === "reading" && !capLoading && (
            <p className="sv-im-status" role="status">
              Reading the export…
            </p>
          )}
          {fileError && (
            <p className="sv-pg-error" role="alert">
              {fileError}
            </p>
          )}
        </section>

        {parsed && phase === "done" && result && (
          <div className="sv-im-result" role="status" data-testid="import-result">
            <p>{result}</p>
            <button type="button" className="sv-btn outline sm" onClick={onOpenChats}>
              See your chats
            </button>
          </div>
        )}

        {parsed && phase !== "reading" && phase !== "done" && (
          <>
            <p className="sv-im-summary" data-testid="import-summary">
              {reviewSummary(review, parsed.byId.size, fromExtension ? "waiting from Collage Capture" : "in this export")}
            </p>

            {parsed.projects.length > 0 && review.fresh.length > 0 && (
              <label className="sv-im-project">
                <span className="sv-eyebrow">Your team&rsquo;s Claude Project</span>
                <select value={teamProject ?? ""} disabled={busy} onChange={(e) => changeProject(e.target.value || null)}>
                  <option value="">None of these</option>
                  {parsed.projects.map((p) => (
                    <option key={p.claude_project_id} value={p.claude_project_id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <span className="sv-pg-scan">Chats in it are more likely to be group work. Changing it redoes the suggestions you haven&rsquo;t changed.</span>
              </label>
            )}

            {parsed.warnings.length > 0 && (
              <details className="sv-im-notes">
                <summary>{plural(parsed.warnings.length, "note")} about this export</summary>
                <ul>
                  {parsed.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </details>
            )}

            {review.fresh.length > 0 && (
              <section className="sv-im-group" aria-labelledby="tr-im-fresh">
                <h2 id="tr-im-fresh">New chats</h2>
                <p className="sv-im-note">
                  Ticked chats go on your record: your teaching team can read them, and your team sees their titles on the
                  trail. Unticked chats stay off it; Collage keeps only a note that you said no, so they stay unticked next
                  time.
                </p>
                <ul className="sv-im-list">
                  {review.fresh.map((r) => (
                    <Row key={r.id} row={r} disabled={busy} onToggle={toggle} />
                  ))}
                </ul>
              </section>
            )}

            {review.others.length > 0 && (
              <section className="sv-im-group" aria-labelledby="tr-im-others" data-testid="import-others">
                <h2 id="tr-im-others">Other chats</h2>
                <p className="sv-im-note">
                  {plural(review.others.length, "chat")} {review.others.length === 1 ? "doesn’t" : "don’t"} look like{" "}
                  {review.others.length === 1 ? "it’s" : "they’re"} about your project, going by what your instructor wrote
                  about it. Tick any you want to add. The rest stay in Collage Capture, off your record, until you decide.
                </p>
                {showOthers ? (
                  <ul className="sv-im-list">
                    {review.others.map((r) => (
                      <Row key={r.id} row={r} disabled={busy} onToggle={toggle} />
                    ))}
                  </ul>
                ) : (
                  <div>
                    <button type="button" className="sv-btn outline sm" disabled={busy} onClick={() => setShowOthers(true)}>
                      Show other chats ({review.others.length})
                    </button>
                  </div>
                )}
              </section>
            )}

            {review.updates.length > 0 && (
              <section className="sv-im-group" aria-labelledby="tr-im-updates">
                <h2 id="tr-im-updates">Chats on your record with something new</h2>
                <p className="sv-im-note">
                  Ticked, the new messages are added as a new upload. What&rsquo;s on your record already stays exactly as it
                  is, even where claude.ai&rsquo;s copy reads differently now.
                </p>
                <ul className="sv-im-list">
                  {review.updates.map((r) => (
                    <Row key={r.id} row={r} disabled={busy} onToggle={toggle} />
                  ))}
                </ul>
              </section>
            )}

            {review.needsLook.length > 0 && (
              <section className="sv-im-group" aria-labelledby="tr-im-look">
                <h2 id="tr-im-look">Needs a look</h2>
                <ul className="sv-im-list">
                  {review.needsLook.map((r) => (
                    <li key={r.id} className="sv-im-row refused">
                      <span className="ico" aria-hidden="true">
                        <SIcon name="flag" size={16} />
                      </span>
                      <span className="txt">
                        <span className="t">{r.chat.title}</span>
                        <span className="why">{refusedText(r)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {toDecide > 0 ? (
              <div className="sv-im-save">
                <button type="button" className="sv-btn primary" disabled={busy} onClick={() => void save()}>
                  {phase === "saving" ? "Saving…" : "Save my choices"}
                </button>
                <span className="sv-pg-scan" role={phase === "saving" ? "status" : undefined}>
                  {phase === "saving"
                    ? "Saving your choices…"
                    : [
                        `${plural(toAdd, "chat")} to add`,
                        toNote ? `${toNote} to note as reading differently` : null,
                        plan.exclude.length ? `${plural(plan.exclude.length, "chat")} to leave off` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </span>
              </div>
            ) : fromExtension && decidedIds(rows).length > 0 ? (
              <div className="sv-im-save">
                <button
                  type="button"
                  className="sv-btn outline"
                  disabled={busy}
                  onClick={() =>
                    void decided(decidedIds(rows)).then(() => {
                      setResult(
                        review.others.length
                          ? "Cleared what was already on your record. The other chats stay in Collage Capture until you add them."
                          : "Cleared Collage Capture’s list. Nothing was new to your record.",
                      );
                      setPhase("done");
                    })
                  }
                >
                  Clear the list
                </button>
                <span className="sv-pg-scan">
                  {review.others.length ? "Nothing about your project is new to your record." : "Nothing waiting is new to your record."}
                </span>
              </div>
            ) : (
              !fromExtension && <p className="sv-pg-empty">Nothing in this export is new to your record.</p>
            )}

            {saveError && (
              <p className="sv-pg-error" role="alert">
                {saveError}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Row({ row: r, disabled, onToggle }: { row: ReviewRow; disabled: boolean; onToggle: (id: string, ticked: boolean) => void }) {
  const id = useId();
  const about = `${id}-about`;
  const status =
    r.outcome === "grew"
      ? `${plural(r.newCount, "new message")}`
      : r.outcome === "changed"
        ? [
            r.newCount ? plural(r.newCount, "new message") : "No new messages",
            `${plural(r.changedCount, "message")} ${r.changedCount === 1 ? "reads" : "read"} differently on claude.ai`,
          ]
            .filter(Boolean)
            .join(" · ")
        : plural(r.chat.messages.length, "message");
  const hint = r.saidNoBefore
    ? { cls: "", text: "You said no to this chat on an earlier upload." }
    : r.aboutProject?.about && r.suggestion?.label !== "personal"
      ? { cls: " on", text: r.aboutProject.terms.length ? `About your project: mentions ${r.aboutProject.terms.join(", ")}` : "About your project" }
      : r.suggestion
      ? { cls: r.suggestion.label === "on_task" ? " on" : "", text: r.suggestion.reason }
      : null;
  return (
    <li className={"sv-im-row" + (r.ticked ? " ticked" : "")}>
      <input
        id={id}
        type="checkbox"
        checked={r.ticked}
        disabled={disabled}
        aria-label={`Include “${r.chat.title}”`}
        aria-describedby={about}
        onChange={(e) => onToggle(r.id, e.target.checked)}
      />
      <label htmlFor={id} className="txt">
        <span className="t">{r.chat.title}</span>
        <span className="m" id={about}>{[`Started ${formatDay(r.chat.startedAt)}`, status].join(" · ")}</span>
        {hint && (
          <span className={"hint" + hint.cls}>
            <SIcon name="sparkle" size={13} />
            {hint.text}
          </span>
        )}
      </label>
    </li>
  );
}
