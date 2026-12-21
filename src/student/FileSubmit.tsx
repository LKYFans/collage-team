"use client";

// Handing in an Assignment: one file, of whatever kind the work is (0070).
//
// PdfSubmit's sibling, for the hand-in that is not a scan. There is no second
// step — nothing to file pages under — so the screen is the file itself: what
// it is called, how big it is, a look at it without leaving the app, and the
// way to save it, swap it or take it back.
//
// A web page and anything over 50 MB are refused here, before a byte moves;
// the database refuses both as well (0070), but only after the whole file has
// crossed a room's wifi.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearSubmission,
  getSubmissionFile,
  refusedAsSubmission,
  submissionDownloadUrl,
  uploadSubmissionFile,
  type SubmissionFile,
} from "@/checkins/submissions";
import { RESIGN_MS } from "@/checkins/storage";
import { FileViewer, viewableAs } from "./FileViewer";
import { SIcon } from "./icons";

const message = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;

/** The name to show: the student's own, or for a row without one, the stored file's. */
export function fileName(file: Pick<SubmissionFile, "name" | "path">): string {
  return file.name || file.path.split("/").pop() || "Your file";
}

/** "2.4 MB", "18 KB"; empty when the size was never recorded. */
export function sizeLabel(bytes: number | null | undefined): string {
  if (bytes == null) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const ALERT = {
  marginTop: 8,
  padding: "8px 10px",
  border: "1px solid var(--cream-500)",
  borderRadius: 8,
  fontSize: "var(--text-xs)",
  color: "var(--amber-700)",
  lineHeight: 1.5,
} as const;

export function FileSubmit({
  resultId,
  courseId,
  activityId,
  locked,
  lockedWhy,
  onChanged,
}: {
  /** The result row this hands in against. Null until one exists. */
  resultId: string | null;
  courseId: string;
  activityId: string;
  /** Graded or past its deadline: the database refuses the write either way. */
  locked: boolean;
  /** Why, when it is not because it was graded. Said in place of the controls. */
  lockedWhy?: string;
  onChanged: () => void;
}): JSX.Element {
  const [file, setFile] = useState<SubmissionFile | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "loading" | "uploading" | "removing">(null);
  const [error, setError] = useState<string | null>(null);
  const [armedRemove, setArmedRemove] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [dragging, setDragging] = useState(false);
  /** Which result the first look for a file has finished on; see the closed card. */
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!resultId) return;
    setBusy("loading");
    setError(null);
    try {
      const existing = await getSubmissionFile(resultId);
      if (!live.current) return;
      setFile(existing);
    } catch (e) {
      if (live.current) setError(message(e, "Could not open your submission."));
    } finally {
      if (live.current) {
        setBusy(null);
        setCheckedFor(resultId);
      }
    }
  }, [resultId]);

  useEffect(() => {
    void load();
  }, [load]);

  // The link the Download button and the preview both use, signed afresh
  // before the last one dies: this screen can sit open for longer than an hour.
  const path = file?.path ?? null;
  const name = file?.name ?? null;
  useEffect(() => {
    setUrl(null);
    if (!path) return;
    let alive = true;
    const sign = () =>
      submissionDownloadUrl({ path, name })
        .then((u) => alive && setUrl(u))
        .catch((e) => alive && setError(message(e, "Could not open your file.")));
    void sign();
    const t = setInterval(sign, RESIGN_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [path, name]);

  async function take(chosen: File | undefined) {
    if (!chosen || !resultId || locked) return;
    const refused = refusedAsSubmission(chosen);
    if (refused) {
      setError(refused);
      return;
    }
    setBusy("uploading");
    setError(null);
    try {
      // Replaces whatever was there, and only once the new one is stored: a
      // failed upload leaves the old file handed in, not nothing.
      const row = await uploadSubmissionFile({ courseId, activityId, resultId }, chosen);
      if (!live.current) return;
      setFile(row);
      setArmedRemove(false);
      onChanged();
    } catch (e) {
      if (live.current) setError(message(e, "That file didn't upload. Try again."));
    } finally {
      if (live.current) setBusy(null);
    }
  }

  async function removeIt() {
    if (!resultId) return;
    setBusy("removing");
    setError(null);
    try {
      await clearSubmission(resultId);
      if (!live.current) return;
      setFile(null);
      setArmedRemove(false);
      setViewing(false);
      onChanged();
    } catch (e) {
      if (live.current) setError(message(e, "Could not remove your file."));
    } finally {
      if (live.current) setBusy(null);
    }
  }

  const input = (
    <input
      ref={picker}
      type="file"
      aria-label="Choose a file to hand in"
      style={{ display: "none" }}
      onChange={(e) => {
        void take(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );

  if (!resultId) {
    return (
      <div className="sv-card" style={{ marginTop: 12 }}>
        <div className="sv-sub" style={{ lineHeight: 1.6 }}>
          {locked && lockedWhy ? lockedWhy : "This activity isn\u2019t open for submissions yet."}
        </div>
      </div>
    );
  }

  // Closed with nothing up: a dropzone would be an instruction nobody can
  // follow. Only once the look for a file has come back, so work that is about
  // to appear never reads as lost.
  if (!file && locked && lockedWhy) {
    return (
      <div className="sv-card" style={{ marginTop: 12 }}>
        <div className="sv-eyebrow">Your file</div>
        <div className="sv-sub" style={{ marginTop: 8, lineHeight: 1.6 }}>
          {checkedFor === resultId && busy !== "loading" ? lockedWhy : "Checking for a submission\u2026"}
        </div>
      </div>
    );
  }

  if (!file) {
    return (
      <div className="sv-card" style={{ marginTop: 12 }}>
        <div className="sv-eyebrow">Upload</div>
        {error ? (
          <div role="alert" style={ALERT}>
            {error}
          </div>
        ) : null}
        {input}
        <button
          type="button"
          className="sv-dz"
          disabled={busy != null || locked}
          onClick={() => picker.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void take(e.dataTransfer.files?.[0]);
          }}
          style={{
            width: "100%",
            marginTop: 10,
            font: "inherit",
            color: "inherit",
            borderColor: dragging ? "var(--navy-700)" : undefined,
          }}
        >
          <SIcon name="attachFile" size={28} />
          <span
            style={{ fontFamily: "var(--font-serif)", fontSize: "var(--text-lg)", fontWeight: 700 }}
          >
            {busy === "uploading"
              ? "Uploading\u2026"
              : busy === "loading"
                ? "Checking for a submission\u2026"
                : "Upload your work"}
          </span>
          <span className="sv-sub" style={{ fontSize: "var(--text-xs)" }}>
            Choose a file or drop it here. Any kind, up to 50 MB.
          </span>
        </button>
      </div>
    );
  }

  const shown = fileName(file);
  const size = sizeLabel(file.size_bytes);
  const canView = viewableAs({ mime: file.mime ?? null, path: file.path }) !== "none";

  return (
    <div className="sv-card" style={{ marginTop: 12 }}>
      <div className="sv-eyebrow">Your file</div>
      {error ? (
        <div role="alert" style={ALERT}>
          {error}
        </div>
      ) : null}
      {input}

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10, minWidth: 0 }}>
        <span
          aria-hidden="true"
          style={{
            flex: "none",
            width: 40,
            height: 40,
            borderRadius: "var(--radius-md)",
            background: "var(--cream-300)",
            color: "var(--muted-foreground)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <SIcon name="attachFile" size={20} />
        </span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <span
            className="sv-ellip"
            style={{ display: "block", fontWeight: "var(--weight-semibold)" }}
            title={shown}
          >
            {shown}
          </span>
          {size || file.page_count ? (
            <span className="sv-sub" style={{ fontSize: "var(--text-xs)" }}>
              {[size, file.page_count ? `${file.page_count} ${file.page_count === 1 ? "page" : "pages"}` : ""]
                .filter(Boolean)
                .join(" · ")}
            </span>
          ) : null}
        </span>
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
        {canView ? (
          <button
            type="button"
            className="sv-btn outline"
            disabled={!url}
            onClick={() => setViewing(true)}
          >
            Preview
          </button>
        ) : null}
        {url ? (
          <a className="sv-btn outline" href={url} download={shown}>
            Download
          </a>
        ) : null}
        {locked ? (
          <span className="sv-sub">{lockedWhy ?? "Graded \u2014 it can no longer be changed."}</span>
        ) : armedRemove ? (
          <button
            type="button"
            className="sv-btn"
            style={{ color: "var(--amber-700)" }}
            disabled={busy != null}
            onBlur={() => setArmedRemove(false)}
            onClick={() => void removeIt()}
          >
            {busy === "removing" ? "Removing\u2026" : "Remove it?"}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="sv-btn outline"
              disabled={busy != null}
              onClick={() => picker.current?.click()}
            >
              {busy === "uploading" ? "Uploading\u2026" : "Replace"}
            </button>
            <button
              type="button"
              className="sv-btn ghost"
              disabled={busy != null}
              onClick={() => setArmedRemove(true)}
            >
              Remove
            </button>
          </>
        )}
      </div>

      {viewing && url ? (
        <FileViewer
          file={{ mime: file.mime ?? null, path: file.path }}
          name={shown}
          url={url}
          onClose={() => setViewing(false)}
        />
      ) : null}
    </div>
  );
}
