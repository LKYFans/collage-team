"use client";

// What a student adds to their team's record from the Progress tab, besides
// chats: a source or the team's own evidence (with the chats of theirs that
// used it), which sources a chat of theirs used, the project's name, and work
// handed in for a milestone. Each control says what it will do before it does
// it, and shows the record's own refusal when there is one.
//
// Writes go through StudentRecord (from @/trace), never tables.

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  RecordError,
  TraceAccessError,
  chipLabel,
  type ChatEntry,
  type MilestoneEntry,
  type NewSource,
  type TimelineEntry,
} from "@/trace";

/** The record's own words for a refusal, or a plain line when something else went wrong. */
export function recordFailure(e: unknown, fallback: string): string {
  return e instanceof RecordError || e instanceof TraceAccessError ? e.message : fallback;
}

/** A file's fingerprint (sha256, hex), worked out on this computer. The file itself isn't sent. */
export async function fileFingerprint(file: Blob): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", await bytesOf(file));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A file's bytes. Blob.arrayBuffer where the browser has it (older Safari doesn't), else FileReader. */
function bytesOf(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

const FOCUSABLE = "button:not(:disabled), [href], input:not(:disabled), select, textarea, [tabindex]:not([tabindex='-1'])";

/** A dialog holding a form: focus starts in it, Tab stays in it, Escape closes it. */
function FormDialog({ title, children, onClose, labelId }: { title: string; children: ReactNode; onClose: () => void; labelId: string }) {
  const panel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>("textarea, input, select, button")?.focus();
    return () => back?.focus?.();
  }, []);
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const items = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );
  return (
    <div className="sv-overlay" role="presentation" onKeyDown={onKeyDown} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sv-dialog sv-rec-dialog" role="dialog" aria-modal="true" aria-labelledby={labelId} ref={panel}>
        <h2 className="sv-dialogtitle" id={labelId}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

/** The student's own chats on the record, as checkboxes. */
function ChatPicks({ chats, picked, onChange, legend }: { chats: ChatEntry[]; picked: Set<string>; onChange: (next: Set<string>) => void; legend: string }) {
  if (chats.length === 0) return null;
  return (
    <fieldset className="sv-rec-picks">
      <legend>{legend}</legend>
      {chats.map((c) => (
        <label key={c.id} className="sv-rec-pick">
          <input
            type="checkbox"
            checked={picked.has(c.id)}
            onChange={(ev) => {
              const next = new Set(picked);
              if (ev.target.checked) next.add(c.id);
              else next.delete(c.id);
              onChange(next);
            }}
          />
          <span>{c.title}</span>
        </label>
      ))}
    </fieldset>
  );
}

// ------------------------------------------------------------------ sources

export function AddSourceDialog({
  myChats,
  onSave,
  onClose,
}: {
  myChats: ChatEntry[];
  /** Resolves with the new entry's id. */
  onSave: (s: NewSource) => Promise<string>;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<NewSource["kind"]>("source");
  const [recorded, setRecorded] = useState("");
  const [doi, setDoi] = useState("");
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [short, setShort] = useState("");
  const [summary, setSummary] = useState("");
  const [file, setFile] = useState<{ name: string; sha256: string } | null>(null);
  const [reading, setReading] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pickFile = async (f: File | undefined) => {
    setError("");
    if (!f) return setFile(null);
    setReading(true);
    try {
      setFile({ name: f.name, sha256: await fileFingerprint(f) });
    } catch {
      setFile(null);
      setError("That file couldn't be read. Try another, or leave it out.");
    } finally {
      setReading(false);
    }
  };

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy || reading) return;
    setBusy(true);
    setError("");
    try {
      await onSave({
        kind,
        recorded,
        chatIds: [...picked],
        ...(kind === "source" ? { doi, url, note } : { short, summary, ...(file ? { file } : {}) }),
      });
      onClose();
    } catch (e) {
      setError(recordFailure(e, "It wasn't added. Nothing changed. Try again in a moment."));
      setBusy(false);
    }
  };

  return (
    <FormDialog title={kind === "source" ? "Add a source" : "Add your own evidence"} onClose={onClose} labelId="sv-rec-source-title">
      <form className="sv-rec-form" onSubmit={(e) => void save(e)}>
        <div className="sv-pg-seg" role="group" aria-label="What are you adding?">
          <button type="button" aria-pressed={kind === "source"} onClick={() => setKind("source")}>
            A source
          </button>
          <button type="button" aria-pressed={kind === "evidence"} onClick={() => setKind("evidence")}>
            Our own evidence
          </button>
        </div>
        <p className="sv-dialogbody">
          {kind === "source"
            ? "Something you read or used: a paper, a report, an article. It goes in your team's reference list."
            : "Something your team found out itself: an interview, a survey, your own data. The assistant counts it as your own evidence."}
        </p>

        {kind === "source" ? (
          <Fragment key="source">
            <label className="sv-pwfld">
              The source, as you would cite it
              <textarea
                className="sv-in sv-rec-area"
                rows={3}
                value={recorded}
                onChange={(e) => setRecorded(e.target.value)}
                placeholder="Authors (year). Title. Where it was published."
                required
              />
            </label>
            <div className="sv-rec-row">
              <label className="sv-pwfld">
                DOI, if it has one
                <input className="sv-in" value={doi} onChange={(e) => setDoi(e.target.value)} placeholder="10.1257/jel.20171452" />
              </label>
              <label className="sv-pwfld">
                Or a link
                <input className="sv-in" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
              </label>
            </div>
            <label className="sv-pwfld">
              A note for your team (optional)
              <input className="sv-in" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </Fragment>
        ) : (
          <Fragment key="evidence">
            <label className="sv-pwfld">
              What it is
              <input
                className="sv-in"
                value={recorded}
                onChange={(e) => setRecorded(e.target.value)}
                placeholder="Interview: support lead, UK fintech"
                required
              />
            </label>
            <div className="sv-rec-row">
              <label className="sv-pwfld">
                Short label (optional)
                <input className="sv-in" value={short} onChange={(e) => setShort(e.target.value)} placeholder="Interview" />
              </label>
              <label className="sv-pwfld">
                What it showed (optional)
                <input className="sv-in" value={summary} onChange={(e) => setSummary(e.target.value)} />
              </label>
            </div>
            <label className="sv-pwfld">
              The file (optional)
              <input className="sv-rec-file" type="file" onChange={(e) => void pickFile(e.target.files?.[0])} />
              <span className="sv-rec-hint">
                {reading
                  ? "Reading the file…"
                  : file
                    ? `${file.name}: Collage keeps its name and a fingerprint, so anyone can check later that it's the same file. The file itself stays on your computer.`
                    : "Collage keeps only the file's name and a fingerprint of it. The file itself stays on your computer."}
              </span>
            </label>
          </Fragment>
        )}

        <ChatPicks chats={myChats} picked={picked} onChange={setPicked} legend="Which of your chats used it?" />

        <p className="sv-rec-hint">Your team and teaching team will see it. A source can be redacted later, not edited.</p>
        <p className="sv-pwerr" role="alert">
          {error}
        </p>
        <div className="sv-dialogbtns">
          <button type="button" className="sv-btn outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="sv-btn primary" disabled={busy || reading}>
            {busy ? "Adding…" : kind === "source" ? "Add source" : "Add evidence"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}

/** Which of the team's sources a chat of the student's own used. */
export function LinkSourcesDialog({
  chat,
  sources,
  onSave,
  onClose,
}: {
  chat: ChatEntry;
  /** The team's sources and own evidence, not redacted. */
  sources: TimelineEntry[];
  onSave: (add: string[], remove: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const was = new Set(chat.related.filter((id) => sources.some((s) => s.id === id)));
  const [picked, setPicked] = useState<Set<string>>(new Set(was));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = [...picked].filter((id) => !was.has(id));
  const remove = [...was].filter((id) => !picked.has(id));

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave(add, remove);
      onClose();
    } catch (e) {
      setError(recordFailure(e, "The links weren't saved. Try again in a moment."));
      setBusy(false);
    }
  };

  return (
    <FormDialog title="Sources this chat used" onClose={onClose} labelId="sv-rec-link-title">
      <form className="sv-rec-form" onSubmit={(e) => void save(e)}>
        <p className="sv-dialogbody">“{chat.title}”. Tick every source or piece of your own evidence it drew on.</p>
        {sources.length === 0 ? (
          <p className="sv-rec-hint">Your team hasn&rsquo;t added any sources yet. Add one first.</p>
        ) : (
          <fieldset className="sv-rec-picks">
            <legend>Your team&rsquo;s sources</legend>
            {sources.map((s) => (
              <label key={s.id} className="sv-rec-pick">
                <input
                  type="checkbox"
                  checked={picked.has(s.id)}
                  onChange={(ev) => {
                    const next = new Set(picked);
                    if (ev.target.checked) next.add(s.id);
                    else next.delete(s.id);
                    setPicked(next);
                  }}
                />
                <span>
                  {chipLabel(s)}
                  <span className="sv-rec-sub">{s.kind === "evidence" ? "Own evidence" : s.title}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <p className="sv-pwerr" role="alert">
          {error}
        </p>
        <div className="sv-dialogbtns">
          <button type="button" className="sv-btn outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="sv-btn primary" disabled={busy || (add.length === 0 && remove.length === 0)}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}

// ------------------------------------------------------------------ project

export function ProjectNameDialog({ current, onSave, onClose }: { current: string; onSave: (title: string) => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave(title);
      onClose();
    } catch (e) {
      setError(recordFailure(e, "The name wasn't saved. Try again in a moment."));
      setBusy(false);
    }
  };
  return (
    <FormDialog title={current ? "Rename your project" : "Name your project"} onClose={onClose} labelId="sv-rec-project-title">
      <form className="sv-rec-form" onSubmit={(e) => void save(e)}>
        <p className="sv-dialogbody">The question or case your team is working on. Everyone on your team and your teaching team see it.</p>
        <label className="sv-pwfld">
          Project
          <input className="sv-in" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Zendesk: seats or resolutions?" maxLength={200} required />
        </label>
        <p className="sv-pwerr" role="alert">
          {error}
        </p>
        <div className="sv-dialogbtns">
          <button type="button" className="sv-btn outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="sv-btn primary" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}

// ------------------------------------------------------------------ hand in

export function HandInDialog({ milestone, onSave, onClose }: { milestone: MilestoneEntry; onSave: (body: string) => Promise<void>; onClose: () => void }) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const again = !!milestone.claim;
  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave(body);
      onClose();
    } catch (e) {
      setError(recordFailure(e, "It wasn't handed in. Nothing changed. Try again in a moment."));
      setBusy(false);
    }
  };
  return (
    <FormDialog title={again ? `Hand in a new version: ${milestone.title}` : `Hand in: ${milestone.title}`} onClose={onClose} labelId="sv-rec-handin-title">
      <form className="sv-rec-form" onSubmit={(e) => void save(e)}>
        {milestone.summary && <p className="sv-dialogbody">{milestone.summary}</p>}
        <label className="sv-pwfld">
          {milestone.deliverable === "claim" ? "Your team's claim" : "What you're handing in"}
          <textarea
            className="sv-in sv-rec-area"
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={milestone.deliverable === "claim" ? "One sentence your team will defend." : "In your own words, or a link to it."}
            maxLength={5000}
            required
          />
        </label>
        <p className="sv-rec-hint">
          For your whole team. Once handed in it can&rsquo;t be changed or taken back
          {again ? "; this becomes the current version and the earlier one stays on the record." : ", but you can hand in a new version later."}
        </p>
        <p className="sv-pwerr" role="alert">
          {error}
        </p>
        <div className="sv-dialogbtns">
          <button type="button" className="sv-btn outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="sv-btn primary" disabled={busy}>
            {busy ? "Handing in…" : "Hand in"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
