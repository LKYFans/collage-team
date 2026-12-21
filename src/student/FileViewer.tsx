"use client";

// Looking at a file without leaving the app: a team's, or a student's hand-in.
//
// Everything a browser can be made to show, this shows: a photo, a PDF, a
// spreadsheet's worth of comma-separated text, a recording, a clip, the text of
// a .docx. What it cannot show — a .zip — it says so about, and hands over.
//
// WHY IT FETCHES RATHER THAN LINKS. The file is signed as an attachment, which
// is what stops a browser rendering an uploaded page on the Supabase project's
// own origin (see resources.ts). Nothing here undoes that: the bytes are
// fetched and drawn BY THIS APP — a PDF onto a canvas by pdf.js, text into a
// <pre> React escapes, media into an element that only ever decodes media — so
// no untrusted markup is ever handed to the browser as a document. A file that
// cannot be shown that way is not shown at all.

import { useEffect, useRef, useState } from "react";
import { SIcon } from "./icons";
import { previewable } from "@/checkins/resources";
import {
  readDocx,
  readPptx,
  readXlsx,
  type OfficeDoc,
} from "./officePreview";

/**
 * What it takes to show a file: where its bytes are and what it says it is.
 * A team's file and a handed-in one both carry these, under the same names.
 */
export interface Viewed {
  mime: string | null;
  path: string;
}

/**
 * The viewer's own styles, carried with it rather than by the drive that first
 * used it: a hand-in opens it from the assignment screen and from grading, and
 * neither draws the drive. Written in the student view's tokens; a pane outside
 * the student view puts `sv-tokens` on an ancestor (student.css).
 */
const CSS = `
.sv-tr-lightbox { position:fixed; inset:0; z-index:60; display:flex;
  align-items:center; justify-content:center; padding:28px; border:0;
  background:rgba(0,35,65,.72); cursor:zoom-out; }
.sv-tr-lightbox img { max-width:100%; max-height:100%; border-radius:var(--radius-lg); }
/* The viewer: a bar that names the file and lets you out, and a body that
   scrolls — a PDF is several pages and a CSV is longer than the screen. */
.sv-fv-frame { display:flex; flex-direction:column; width:min(1000px, 94vw);
  max-height:92vh; background:var(--cream-100); border-radius:var(--radius-lg);
  box-shadow:0 24px 60px rgba(0,0,0,.35); overflow:hidden; }
.sv-fv-bar { display:flex; align-items:center; gap:8px; padding:10px 12px;
  border-bottom:1px solid var(--neutral-200); background:var(--cream-200);
  font-size:var(--text-sm); color:var(--navy); flex:none; }
.sv-fv-body { overflow:auto; padding:14px; display:flex; flex-direction:column;
  align-items:center; gap:12px; }
.sv-fv-body img { max-width:100%; height:auto; border-radius:var(--radius-md);
  box-shadow:var(--shadow); }
.sv-fv-text { width:100%; margin:0; white-space:pre-wrap; word-break:break-word;
  font-family:var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size:var(--text-xs); line-height:1.55; color:var(--navy);
  background:var(--cream-200); border:1px solid var(--neutral-200);
  border-radius:var(--radius-md); padding:12px; }
.sv-fv-note { margin:0; font-size:var(--text-xs); color:var(--muted-foreground); }
/* A deck, slide by slide. Each one is a card so the eye can tell where a
   slide ends, which a run of paragraphs cannot say on its own. */
.sv-fv-slide { width:100%; border:1px solid var(--neutral-200); border-radius:var(--radius-md);
  background:var(--cream-200); padding:14px 16px; }
.sv-fv-slideno { font-size:var(--text-2xs); letter-spacing:var(--tracking-wide);
  text-transform:uppercase; font-weight:var(--weight-semibold);
  color:var(--muted-foreground); margin-bottom:6px; }
.sv-fv-slidetitle { margin:0 0 4px; font-family:var(--font-serif); font-size:var(--text-base);
  font-weight:var(--weight-bold); color:var(--navy); }
.sv-fv-slideline { margin:0 0 3px; font-size:var(--text-sm); line-height:1.5; color:var(--navy); }
.sv-fv-slideimg { margin-top:10px; max-height:320px; }
.sv-fv-doc { width:100%; display:flex; flex-direction:column; gap:8px; }
.sv-fv-h { margin:10px 0 2px; font-family:var(--font-serif); font-size:var(--text-lg);
  font-weight:var(--weight-bold); color:var(--navy); }
.sv-fv-p { margin:0; font-size:var(--text-sm); line-height:1.6; color:var(--navy); }
.sv-fv-bullet { margin:0 0 0 18px; font-size:var(--text-sm); line-height:1.6;
  color:var(--navy); list-style:disc; position:relative; }
.sv-fv-bullet::before { content:"•"; position:absolute; left:-14px;
  color:var(--muted-foreground); }
.sv-fv-table { border-collapse:collapse; font-size:var(--text-xs); background:var(--cream-100); }
.sv-fv-table td { border:1px solid var(--neutral-200); padding:5px 8px; vertical-align:top;
  color:var(--navy); white-space:pre-wrap; max-width:340px; }
`;

/** How a file can be shown, decided once. */
export type Viewable =
  | "image"
  | "pdf"
  | "text"
  | "audio"
  | "video"
  | "pptx"
  | "docx"
  | "xlsx"
  | "none";

const TEXTUAL =
  /\.(txt|csv|tsv|md|markdown|json|log|ya?ml|ini|conf|tex|bib|r|py|m|jl|c|h|cpp|java|js|ts|sql)$/i;

/**
 * What this file can be shown as.
 *
 * Extension first for the textual ones, because a .csv arrives as
 * application/vnd.ms-excel, text/csv or nothing at all depending on the machine
 * that made it, and all three are the same file to a reader.
 */
export function viewableAs(r: Viewed): Viewable {
  if (previewable(r.mime, r.path)) return "image";
  const mime = r.mime ?? "";
  if (/^application\/pdf$/i.test(mime) || /\.pdf$/i.test(r.path)) return "pdf";
  if (/^audio\//i.test(mime) || /\.(mp3|m4a|wav|ogg|oga|webm)$/i.test(r.path)) return "audio";
  if (/^video\//i.test(mime) || /\.(mp4|mov|m4v|webm)$/i.test(r.path)) return "video";
  if (/^text\//i.test(mime) || TEXTUAL.test(r.path)) return "text";
  // Office files, by extension: the mime a browser reports for one depends on
  // what is installed on the machine that uploaded it, and is often blank.
  if (/\.pptx$/i.test(r.path)) return "pptx";
  if (/\.docx$/i.test(r.path)) return "docx";
  if (/\.xlsx$/i.test(r.path)) return "xlsx";
  return "none";
}

/** Text is read into the page, so it is read up to a point. */
const TEXT_LIMIT = 400_000;

/** Beyond this many pages, the rest render as you scroll to them. */
const FIRST_PAGES = 3;

async function renderPdf(bytes: ArrayBuffer, into: (urls: string[]) => void): Promise<() => void> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  // From the BYTES, not from the URL: they are already here, and pdf.js
  // fetching the signed URL again would double the download of a big scan.
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const made: string[] = [];

  for (let n = 1; n <= Math.min(doc.numPages, FIRST_PAGES); n++) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1000 / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser would not give the page a canvas to draw on.");
    await page.render({ canvasContext: ctx, viewport }).promise;
    const url = await new Promise<string>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error("Not rendered."))),
        "image/jpeg",
        0.82,
      );
    });
    made.push(url);
    into([...made]);
  }
  return () => made.forEach((u) => URL.revokeObjectURL(u));
}

export function FileViewer({
  file,
  name,
  url,
  onClose,
}: {
  file: Viewed;
  /** What the person calls it: the bar's title, and what the dialog is named. */
  name: string;
  /** The signed URL. Fetched here; never navigated to. */
  url: string | undefined;
  onClose: () => void;
}): JSX.Element {
  // Escape closes it. A full-screen overlay whose only exit is a click strands
  // anyone not using a mouse.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="sv-tr-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={name}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sv-fv-frame" onClick={(e) => e.stopPropagation()}>
        <div className="sv-fv-bar">
          <span className="sv-ellip" style={{ flex: 1, minWidth: 0, fontWeight: 600 }}>
            {name}
          </span>
          {/* The way out for a file nobody can render, and a second way out for
              everything else — some things are easier read in their own app. */}
          {url ? (
            <a className="sv-btn ghost sm" href={url} target="_blank" rel="noreferrer">
              Download
            </a>
          ) : null}
          <button type="button" className="sv-btn ghost sm" onClick={onClose} aria-label="Close">
            <SIcon name="close" size={16} />
          </button>
        </div>
        <FilePreview file={file} name={name} url={url} />
      </div>
    </div>
  );
}

/**
 * The file itself, drawn in the page: the viewer's body, and on its own the
 * grading pane's, where a marker reads the work beside the rubric rather than
 * over it.
 */
export function FilePreview({
  file,
  name,
  url,
}: {
  file: Viewed;
  name: string;
  /** The signed URL. Fetched here; never navigated to. */
  url: string | undefined;
}): JSX.Element {
  const kind = viewableAs(file);
  const [pages, setPages] = useState<string[]>([]);
  const [text, setText] = useState<string | null>(null);
  const [media, setMedia] = useState<string | null>(null);
  const [office, setOffice] = useState<OfficeDoc | null>(null);
  const [loading, setLoading] = useState(kind !== "image" && kind !== "none");
  const [problem, setProblem] = useState<string | null>(null);
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => {
    // Nothing to fetch for these, but a file of another kind may have been
    // loading a moment ago, and its cleanup stops it reporting that it finished.
    if (kind === "image" || kind === "none") {
      setLoading(false);
      setProblem(null);
      return;
    }
    if (!url) return;
    let live = true;
    setLoading(true);
    setProblem(null);
    setPages([]);
    setText(null);
    setMedia(null);
    setOffice(null);

    (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`The file came back ${res.status}.`);

      if (kind === "text") {
        const whole = await res.text();
        if (!live) return;
        setText(whole.length > TEXT_LIMIT ? whole.slice(0, TEXT_LIMIT) : whole);
        return;
      }
      if (kind === "pdf") {
        const bytes = await res.arrayBuffer();
        if (!live) return;
        cleanup.current = await renderPdf(bytes, (urls) => live && setPages(urls));
        return;
      }
      if (kind === "pptx" || kind === "docx" || kind === "xlsx") {
        const bytes = await res.arrayBuffer();
        if (!live) return;
        const read = kind === "pptx" ? readPptx : kind === "docx" ? readDocx : readXlsx;
        const doc = await read(bytes);
        if (!live) {
          doc.revoke();
          return;
        }
        cleanup.current = doc.revoke;
        setOffice(doc);
        return;
      }
      // Audio and video: an object URL of the bytes, so the element decodes
      // what is already here rather than re-requesting an attachment.
      const blob = await res.blob();
      if (!live) return;
      const objectUrl = URL.createObjectURL(blob);
      cleanup.current = () => URL.revokeObjectURL(objectUrl);
      setMedia(objectUrl);
    })()
      .catch((e) => live && setProblem(String((e as Error)?.message ?? e)))
      .finally(() => live && setLoading(false));

    return () => {
      live = false;
      cleanup.current?.();
      cleanup.current = null;
    };
  }, [url, kind]);

  return (
    <div className="sv-fv-body">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {problem ? (
        <p className="sv-fv-note">{problem}</p>
      ) : loading ? (
        <p className="sv-fv-note">Opening…</p>
      ) : kind === "image" && url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} />
      ) : kind === "pdf" ? (
        <>
          {pages.map((p, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p} src={p} alt={`Page ${i + 1}`} />
          ))}
          <p className="sv-fv-note">
            {pages.length === FIRST_PAGES
              ? `First ${FIRST_PAGES} pages. Download it for the rest.`
              : `${pages.length} ${pages.length === 1 ? "page" : "pages"}.`}
          </p>
        </>
      ) : kind === "text" ? (
        <pre className="sv-fv-text">{text}</pre>
      ) : office?.slides ? (
        <>
          {/* A deck, slide by slide: what is written on each one and the
              pictures placed on it. Not a rendering — see officePreview —
              so it says so rather than letting a marker believe they have
              seen the file. */}
          {office.slides.map((slide, i) => (
            <div key={i} className="sv-fv-slide">
              <div className="sv-fv-slideno">Slide {i + 1}</div>
              {slide.lines.map((line, j) => (
                <p key={j} className={j === 0 ? "sv-fv-slidetitle" : "sv-fv-slideline"}>
                  {line}
                </p>
              ))}
              {slide.images.map((src) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={src} src={src} alt="" className="sv-fv-slideimg" />
              ))}
              {!slide.lines.length && !slide.images.length ? (
                <p className="sv-fv-note">Nothing on this slide but its layout.</p>
              ) : null}
            </div>
          ))}
          <p className="sv-fv-note">
            {office.slides.length} {office.slides.length === 1 ? "slide" : "slides"}. Text and
            pictures only.
          </p>
        </>
      ) : office?.blocks ? (
        <div className="sv-fv-doc">
          {office.blocks.map((b, i) =>
            b.kind === "table" ? (
              <table key={i} className="sv-fv-table">
                <tbody>
                  {b.rows?.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, c) => (
                        <td key={c}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : b.kind === "heading" ? (
              <h3 key={i} className="sv-fv-h">
                {b.text}
              </h3>
            ) : (
              <p key={i} className={b.kind === "bullet" ? "sv-fv-bullet" : "sv-fv-p"}>
                {b.text}
              </p>
            ),
          )}
          <p className="sv-fv-note">Text only.</p>
        </div>
      ) : office?.sheets ? (
        <div className="sv-fv-doc">
          {office.sheets.map((sheet) => (
            <div key={sheet.name} style={{ width: "100%" }}>
              <div className="sv-fv-slideno">{sheet.name}</div>
              <div style={{ overflowX: "auto" }}>
                <table className="sv-fv-table">
                  <tbody>
                    {sheet.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (
                          <td key={c}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!sheet.rows.length ? <p className="sv-fv-note">This sheet is empty.</p> : null}
            </div>
          ))}
        </div>
      ) : kind === "audio" && media ? (
        <audio controls src={media} style={{ width: "100%" }} />
      ) : kind === "video" && media ? (
        <video controls src={media} style={{ maxWidth: "100%", maxHeight: "70vh" }} />
      ) : (
        <p className="sv-fv-note">
          This kind of file can&rsquo;t be shown here. Download it to open it.
        </p>
      )}
    </div>
  );
}
