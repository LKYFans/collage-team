"use client";

// A handed-in file that is not a PDF, where a marker reads it: an Assignment's
// essay, spreadsheet or notebook (0070).
//
// SubmissionPages draws a PDF's pages; a .docx has none. This pane is the file
// itself, in the same place: its name and size in the bar, the app's own
// preview under it when the file is one the app can draw, and a download for
// the rest — and for anyone who would rather read it in its own program.
//
// The link is signed to be SAVED (submissionDownloadUrl). The preview fetches
// the bytes from it and draws them itself, so nothing a student uploaded is
// ever handed to the browser as a page.

import { useEffect, useState } from "react";
import { submissionDownloadUrl, type SubmissionFile } from "@/checkins/submissions";
import { FilePreview } from "@/student/FileViewer";
import { fileName, sizeLabel } from "@/student/FileSubmit";

export function HandedInFile({ file }: { file: SubmissionFile }): JSX.Element {
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const name = fileName(file);
  const size = sizeLabel(file.size_bytes);

  useEffect(() => {
    let alive = true;
    setUrl(null);
    setProblem(null);
    submissionDownloadUrl(file)
      .then((u) => alive && setUrl(u))
      .catch((e) => alive && setProblem(e instanceof Error ? e.message : "That file could not be opened."));
    return () => {
      alive = false;
    };
  }, [file]);

  return (
    <div className="fv-viewer fv-viewerdoc">
      <div className="fv-pagebar">
        <span
          className="fv-eyebrow"
          style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          title={name}
        >
          {name}
        </span>
        {size ? (
          <span className="fv-num" style={{ fontSize: "var(--fv-2xs)", color: "var(--fv-muted)" }}>
            {size}
          </span>
        ) : null}
        {url ? (
          <a className="fv-btn outline sm" href={url} download={name}>
            Download
          </a>
        ) : null}
      </div>
      {problem ? (
        <div className="fv-sub" style={{ padding: 26 }}>
          {problem}
        </div>
      ) : (
        // The student view's tokens, which the preview is drawn in.
        <div className="sv-tokens" style={{ flex: 1, minHeight: 0, overflow: "auto", background: "var(--cream-200)" }}>
          <FilePreview
            key={file.id}
            file={{ mime: file.mime ?? null, path: file.path }}
            name={name}
            url={url ?? undefined}
          />
        </div>
      )}
    </div>
  );
}
