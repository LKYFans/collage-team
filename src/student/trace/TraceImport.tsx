"use client";

// "Add chats from claude.ai": Collage adds the chats that are about the group
// project, on its own. There is nothing to tick.
//
// Chats come from Collage Capture (a Chrome extension that scans claude.ai for
// the student) or from the export claude.ai emails them. Either way Collage
// reads them in this browser and checks each one against the project: the
// course brief and the team's Claude Project. Chats about the project go on the
// record; a chat that looks personal, or is about something else, is left out,
// and only its claude.ai id is kept so it isn't offered again. Its words never
// leave the browser. A student who doesn't want a chat that was added deletes
// it from Your chats.
//
// Collage Capture also compares each chat with what the instructor wrote about
// the project (0073), in this browser; where it did, its match decides. The
// chats left out are listed behind "Show the chats left out", each with an Add
// button, so the student can still put one on the record.
//
// The record is append-only: a chat already on it gets only its new messages,
// and text that reads differently on claude.ai now never overwrites what was
// saved first.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  CaptureError,
  ExportError,
  MAX_EXPORT_BYTES,
  TraceAccessError,
  callExtension,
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
  addedSummary,
  addedTitles,
  guessTeamProject,
  leftOut,
  leftOutWhy,
  needsLook,
  refusedText,
  reviewExport,
  savePlan,
  type ReviewRow,
} from "./importModel";
import "./trace.css";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; record: CaptureState };
type Phase = "pick" | "reading" | "saving" | "done";
type Via = Extract<CaptureSource, "export_upload" | "capture_extension">;

/** What Collage added from one export or one Collage Capture hand-over. */
interface Added {
  via: Via;
  /** The export's file name, or "Collage Capture". */
  from: string;
  summary: string;
  /** Titles of the chats put on the record, newest first. */
  titles: string[];
  needsLook: ReviewRow[];
  /** New chats left out: shown only when the student asks, each with a way to add it. */
  leftOut: ReviewRow[];
  warnings: string[];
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
  /** After adding: open the student's chats. */
  onOpenChats: () => void;
  onBack: () => void;
}) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [phase, setPhase] = useState<Phase>("pick");
  const [added, setAdded] = useState<Added | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [capLoading, setCapLoading] = useState(false);
  const [capError, setCapError] = useState<string | null>(null);
  const [showLeftOut, setShowLeftOut] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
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

  /** Tell the extension these chats are decided, so they leave its list. */
  const decided = useCallback(
    async (ids: string[]) => {
      if (!ids.length) return;
      await callExtension<ExtensionStatus>({ type: "decided", payload: { ids } }, 5000)
        .then((s) => cap.setExt(s))
        .catch(() => undefined);
    },
    [cap],
  );

  /**
   * Checks each chat against the project and saves straight away: the chats about the project go on the record,
   * the rest are left out (their ids only, so they aren't offered again). Nothing to tick.
   */
  const addAutomatically = useCallback(
    async (
      via: Via,
      from: string,
      conversations: NormalizedConversation[],
      projects: ExportProject[],
      teamProjectId: string | null,
      warnings: string[],
      about?: ReadonlyMap<string, ProjectMatch | null>,
    ) => {
      if (load.state !== "ready") return;
      setPhase("saving");
      setSaveError(null);
      setShowLeftOut(false);
      const rows = await reviewExport(conversations, load.record, teamProjectId ?? guessTeamProject(projects), about);
      const plan = savePlan(rows);
      try {
        const results = plan.include.length ? await capture.includeChats(via, plan.include) : [];
        if (plan.exclude.length) await capture.excludeChats(plan.exclude);
        // Every chat is decided except one that needs a look: nothing was saved for it, so it stays with the extension.
        if (via === "capture_extension") await decided(rows.filter((r) => !needsLook(r)).map((r) => r.id));
        setAdded({
          via,
          from,
          summary: addedSummary(results, rows, via),
          titles: addedTitles(results, rows),
          needsLook: rows.filter(needsLook),
          leftOut: leftOut(rows),
          warnings,
        });
        await readRecord();
        setPhase("done");
      } catch (e) {
        setSaveError(sayError(e, "Not every chat was added. Check your connection and try again; chats already added stay added."));
        await readRecord();
        setPhase("pick");
      }
    },
    [load, capture, decided, readRecord],
  );

  /** A chat Collage left out, put on the record after all. */
  const addBack = async (r: ReviewRow) => {
    if (!added || adding) return;
    setAdding(r.id);
    setSaveError(null);
    try {
      await capture.includeChats(added.via, [r.chat]);
      setAdded({
        ...added,
        summary: `${added.summary} You added “${r.chat.title || "Untitled chat"}” after all.`,
        titles: [r.chat.title, ...added.titles],
        leftOut: added.leftOut.filter((x) => x.id !== r.id),
      });
      await readRecord();
    } catch (e) {
      setSaveError(sayError(e, "That chat wasn't added. Check your connection and try again."));
    } finally {
      setAdding(null);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file || load.state !== "ready") return;
    setFileError(null);
    setCapError(null);
    setSaveError(null);
    setAdded(null);
    if (file.size > MAX_EXPORT_BYTES) {
      setFileError(`That file is ${Math.round(file.size / MB)} MB. Collage reads exports up to ${Math.round(MAX_EXPORT_BYTES / MB)} MB.`);
      return;
    }
    setFileName(file.name);
    setPhase("reading");
    await nextFrame();
    let exp: ReturnType<typeof parseClaudeExport>;
    try {
      exp = parseClaudeExport(await bytesOf(file), file.name);
    } catch (e) {
      setPhase("pick");
      setFileError(
        sayError(e, "Collage couldn't read that file. Choose the .zip file claude.ai emailed you a link to, or the conversations.json inside it."),
      );
      return;
    }
    await addAutomatically("export_upload", file.name, exp.conversations, exp.projects, null, exp.warnings);
  };

  /** The chats Collage Capture found, added the same way as an export's. */
  const fromCapture = useCallback(async () => {
    if (load.state !== "ready" || !cap.accountId) return;
    setFileError(null);
    setCapError(null);
    setSaveError(null);
    setAdded(null);
    setPhase("reading");
    setCapLoading(true);
    try {
      const waiting = await callExtension<WaitingChats>({ type: "waiting", payload: { user_id: cap.accountId } }, 15_000);
      const conversations = waiting.conversations.map((w) => w.conversation);
      setCapLoading(false);
      if (conversations.length === 0) {
        setPhase("pick");
        setCapError("Collage Capture has no new chats for you. Press “Scan now” to look for some.");
        return;
      }
      const about = new Map(waiting.conversations.map((w) => [w.conversation.claude_conversation_id, w.about_project ?? null]));
      await addAutomatically("capture_extension", "Collage Capture", conversations, waiting.projects, waiting.claude_project_id, [], about);
    } catch (e) {
      setCapLoading(false);
      setPhase("pick");
      setCapError(sayError(e, "Collage Capture did not answer. Reload this page and try again."));
    }
  }, [load, cap.accountId, addAutomatically]);

  // Collage Capture scans by itself, so the chats it found are added as soon as this screen opens, whether or not
  // the student came from its link. Once per visit (cap.ext refreshes on every check), and never while an export is
  // being added.
  const openedWaiting = useRef(false);
  useEffect(() => {
    if (load.state !== "ready" || !cap.checked) return;
    takeArrivedFromCapture(); // drops ?from=capture, so a reload doesn't count as arriving again
    if (openedWaiting.current || phase !== "pick") return;
    if (cap.mine && (cap.ext?.waitingCount ?? 0) > 0) {
      openedWaiting.current = true;
      void fromCapture();
    }
  }, [load.state, cap.checked, cap.mine, cap.ext, phase, fromCapture]);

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
      <span className="sv-pg-scan">Only you and your teaching team can read the chats Collage adds.</span>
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

  return (
    <section className="sv-screen sv-im-screen" aria-label="Add chats from claude.ai" aria-busy={busy}>
      {head}

      <div className="sv-im-body">
        <p className="sv-im-note" data-testid="import-how">
          Collage knows your course brief, what your instructor wrote about the project and your team&rsquo;s Claude
          Project, so it adds only the chats about your group project. Chats that look personal, or are about something
          else, stay off your record unless you add them. Don&rsquo;t want a chat it added? Delete it from Your chats.
        </p>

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
              {added?.via === "export_upload" ? "Choose another file" : "Choose the export file"}
            </label>
            {fileName && added?.via === "export_upload" && <span className="sv-pg-scan">{fileName}</span>}
            {sample && !added && (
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
            The file is opened in this browser. Collage sends only the chats about your group project; the rest never leave
            your computer.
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

        {phase === "saving" && (
          <p className="sv-im-status" role="status">
            Adding the chats about your project…
          </p>
        )}

        {saveError && (
          <p className="sv-pg-error" role="alert">
            {saveError}
          </p>
        )}

        {added && phase === "done" && (
          <>
            <div className="sv-im-result" role="status" data-testid="import-result">
              <p>{added.summary}</p>
              {added.titles.length > 0 && (
                <ul className="sv-im-added" aria-label="Added to your record">
                  {added.titles.map((t, i) => (
                    <li key={`${i}-${t}`}>
                      <SIcon name="check" size={14} />
                      {t}
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" className="sv-btn outline sm" onClick={onOpenChats}>
                See your chats
              </button>
            </div>

            {added.needsLook.length > 0 && (
              <section className="sv-im-group" aria-labelledby="tr-im-look">
                <h2 id="tr-im-look">Needs a look</h2>
                <ul className="sv-im-list">
                  {added.needsLook.map((r) => (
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

            {added.leftOut.length > 0 && (
              <section className="sv-im-group" aria-labelledby="tr-im-left" data-testid="import-left-out">
                <h2 id="tr-im-left">Left out</h2>
                {showLeftOut ? (
                  <ul className="sv-im-list">
                    {added.leftOut.map((r) => (
                      <li key={r.id} className="sv-im-row">
                        <span className="txt">
                          <span className="t">{r.chat.title || "Untitled chat"}</span>
                          <span className="why">{leftOutWhy(r)}</span>
                        </span>
                        <button
                          type="button"
                          className="sv-btn outline sm"
                          disabled={adding !== null}
                          aria-label={`Add “${r.chat.title || "Untitled chat"}” to your record`}
                          onClick={() => void addBack(r)}
                        >
                          {adding === r.id ? "Adding…" : "Add"}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div>
                    <button type="button" className="sv-btn outline sm" onClick={() => setShowLeftOut(true)}>
                      Show the chats left out ({added.leftOut.length})
                    </button>
                  </div>
                )}
              </section>
            )}

            {added.warnings.length > 0 && (
              <details className="sv-im-notes">
                <summary>{plural(added.warnings.length, "note")} about this export</summary>
                <ul>
                  {added.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    </section>
  );
}
