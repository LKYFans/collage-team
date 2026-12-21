"use client";

// A project's rubric on a page of its own, where it is uploaded or written and
// then checked before it is saved. Where there is a rubric, there is a page
// where people add it.
//
// Empty, the page offers two ways in: upload a PDF of the rubric (the
// assistant lays it out as categories, in the document's own words, as the
// editor's import does) or write it here. Either way it becomes a list of
// categories, one open at a time. Nothing is saved until "Save rubric", which
// says first what the change does to grades already given, as the editor does.
//
// While it is open the assistant can read and change these categories
// (formBridge.ts). That changes only what is on screen: Save is still what
// writes, exactly as if she had typed it.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AutoTextarea } from "@/teameval/AutoTextarea";
import { saveCategories } from "@/projects/data";
import { blankCategory, problemWith, type CategoryDraft } from "@/projects/defaults";
import { isMeasured, outOf } from "@/projects/model";
import { RUBRIC_LEVEL_MAX, RUBRIC_NAME_MAX, toCategoryDrafts } from "@/projects/rubricDraft";
import { UNIT_MAX, type CategoryKind, type ProjectSnapshot } from "@/projects/types";
import { useFormBridge, type RubricFormHandle } from "../assistant/formBridge";
import type { RubricForm } from "../assistant/rubricFill";
import type { FacultyData } from "../FacultyApp";
import { ConsequencesDialog, rubricConsequences } from "./rubricConsequences";
import { importRubricPdf } from "./rubricImportClient";

const SCORES = [5, 4, 3, 2, 1] as const;
const KINDS: [CategoryKind, string][] = [
  ["scale", "Score"],
  ["measured", "Score + number"],
];

/** The PDF the categories were last read from. */
interface Imported {
  file: string;
  /** How many categories it was read into. */
  count: number;
  /** What the import says to check. */
  notes: string[];
}

const categoriesWord = (n: number) => (n === 1 ? "category" : "categories");

export function RubricPage({
  data,
  snap,
  steps,
  onBack,
  onSaved,
  onError,
}: {
  data: FacultyData;
  snap: ProjectSnapshot;
  /** The strip across the top while this is a step of making something. Gone once the rubric is saved. */
  steps?: ReactNode;
  onBack: () => void;
  /** The rubric is saved: the project is read again and the page is left. */
  onSaved: () => void;
  onError: (e: unknown) => void;
}) {
  const project = snap.project;
  const [drafts, setDrafts] = useState<CategoryDraft[]>(() =>
    snap.categories.map((c) => ({ id: c.id, name: c.name, levels: [...c.levels], kind: c.kind, unit: c.unit })),
  );
  /** The one category open for editing. */
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  // Where focus goes after the next render, when what had it is gone.
  const page = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    page.current?.querySelector<HTMLElement>(target)?.focus();
  });
  const show = (id: string | null, focus: string) => {
    setOpen(id);
    focusNext.current = focus;
  };

  // ---------------------------------------------- the rubric, from a PDF
  const [importing, setImporting] = useState<string | null>(null);
  const [imported, setImported] = useState<Imported | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const importFrom = async (file: File) => {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setImporting(file.name);
    setImportError(null);
    try {
      const draft = await importRubricPdf({ courseId: data.course.id, file }, ctl.signal);
      // In place of what's here: the PDF is the rubric, not an addition to one.
      const read = toCategoryDrafts(draft, () => crypto.randomUUID());
      setDrafts(read);
      setOpen(read[0]?.id ?? null);
      setImported({ file: file.name, count: read.length, notes: draft.notes });
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      setImportError(e instanceof Error ? e.message : String(e));
    } finally {
      if (abort.current === ctl) setImporting(null);
    }
  };
  const pick = () => picker.current?.click();

  // ---------------------------------------------------- the categories
  const setCat = (id: string, change: Partial<CategoryDraft>) =>
    setDrafts((ds) => ds.map((c) => (c.id === id ? { ...c, ...change } : c)));
  const setLevel = (id: string, score: number, text: string) =>
    setDrafts((ds) =>
      ds.map((c) => (c.id === id ? { ...c, levels: c.levels.map((l, i) => (i === score - 1 ? text : l)) } : c)),
    );
  const add = () => {
    const c = blankCategory();
    setDrafts((ds) => [...ds, c]);
    show(c.id, ".rb-name");
  };
  const remove = (id: string) => {
    setDrafts((ds) => ds.filter((c) => c.id !== id));
    show(null, ".rb-add, .rb-upload");
  };

  // ------------------------------------------------------------- saving
  // The project's own title and graders are saved already: what's left to
  // stop a save is the editor's rule for categories.
  const problem = problemWith(project.title, project.graders_per_team, drafts);
  const consequences = rubricConsequences(snap, drafts);
  const save = async () => {
    if (problem || busy) return;
    setAsking(false);
    setBusy(true);
    try {
      await saveCategories(project.id, drafts, snap.categories);
      onSaved();
    } catch (e) {
      onError(e);
      setBusy(false);
    }
  };

  const empty = drafts.length === 0 && !imported;
  const given = snap.scores.some((s) => s.score !== null);

  // The assistant's way in: what the rubric says now, and how to change it.
  const bridge = useFormBridge();
  const [handleId] = useState(() => crypto.randomUUID());
  const latest = useRef<RubricForm>({ project: project.title, categories: drafts });
  latest.current = { project: project.title, categories: drafts };
  useEffect(() => {
    if (!bridge) return;
    const handle: RubricFormHandle = {
      kind: "rubric",
      id: handleId,
      read: () => latest.current,
      fill: (categories, { show }) => {
        setDrafts(categories);
        setOpen(show);
      },
      graded: given,
      saveLabel: "Save rubric",
    };
    bridge.open(handle);
    return () => bridge.close(handle);
  }, [bridge, handleId, given]);

  return (
    <div className="fv-panel te-fac pj rb" ref={page}>
      <input
        ref={picker}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        aria-label="Rubric PDF"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void importFrom(f);
        }}
      />

      {snap.categories.length === 0 ? steps : null}
      <div className="rb-head">
        <div className="rb-titles">
          <button type="button" className="rb-back" aria-label={`Back to ${project.title}`} onClick={onBack}>
            <span aria-hidden="true">&lsaquo;</span> {project.title}
          </button>
          <h1 className="rb-h1">Rubric</h1>
          {empty ? <p className="rb-lede">What each team is scored against.</p> : null}
        </div>
        {empty ? null : (
          <div className="rb-acts">
            {problem ? <span className="te-problem">{problem}</span> : null}
            <button
              type="button"
              className="fv-btn primary rb-save"
              disabled={!!problem || busy || importing !== null}
              onClick={() => (consequences ? setAsking(true) : void save())}
            >
              {busy ? "Saving…" : "Save rubric"}
            </button>
          </div>
        )}
      </div>

      <div className="fv-scroll">
        <div className="rb-body">
          {given ? <p className="rb-note">Teams have been graded. Removing a category deletes its scores.</p> : null}

          {empty ? (
            <div className="rb-empty">
              <button type="button" className="rb-upload" disabled={importing !== null} onClick={pick}>
                <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" className="rb-icon">
                  <path d="M12 16V5M7 10l5-5 5 5M5 19h14" />
                </svg>
                <span className="rb-uploadtitle">Upload your rubric</span>
                <span className="rb-uploadsub">A PDF, read into categories for you to check.</span>
              </button>
              <button type="button" className="rb-upload" disabled={importing !== null} onClick={add}>
                <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" className="rb-icon">
                  <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />
                </svg>
                <span className="rb-uploadtitle">Write it here</span>
                <span className="rb-uploadsub">Add categories one at a time.</span>
              </button>
            </div>
          ) : null}

          {imported ? (
            <div className="rb-file">
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="rb-icon">
                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                <path d="M14 3v5h5" />
              </svg>
              <div className="rb-filetext">
                <div className="rb-filename">{imported.file}</div>
                <div className="rb-fileread" role="status">
                  Read into {imported.count} {categoriesWord(imported.count)}. Check it before saving.
                </div>
                {imported.notes.length ? (
                  <ul className="rb-notes">
                    {imported.notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <button type="button" className="fv-btn outline rb-btn" disabled={importing !== null} onClick={pick}>
                Replace file
              </button>
            </div>
          ) : null}

          {importing !== null ? (
            <p className="rb-status" role="status">
              Reading {importing}…
            </p>
          ) : null}
          {importError ? (
            <p className="rb-error" role="alert">
              {importError}
            </p>
          ) : null}

          {empty ? null : (
            <div className="rb-cats">
              {drafts.map((c) => {
                const title = c.name.trim() || "New category";
                if (c.id !== open) {
                  const five = c.levels[4]?.trim();
                  const summary = five
                    ? `5: ${five}`
                    : c.levels.some((l) => l.trim())
                      ? "5: not written yet"
                      : "No levels written yet.";
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="rb-closed"
                      data-cat={c.id}
                      aria-label={`Edit ${title}`}
                      onClick={() => show(c.id, ".rb-name")}
                    >
                      <span className="rb-closedtext">
                        <span className="rb-closedname">{title}</span>
                        <span className="rb-closedsum">{summary}</span>
                      </span>
                      <span className="rb-edit">Edit</span>
                    </button>
                  );
                }
                return (
                  <section key={c.id} className="rb-open" aria-label={title}>
                    <label className="rb-field">
                      <span className="rb-eyebrow">Category</span>
                      <input
                        className="rb-in rb-name"
                        value={c.name}
                        maxLength={RUBRIC_NAME_MAX}
                        placeholder="For example, Robustness"
                        onChange={(e) => setCat(c.id, { name: e.target.value })}
                      />
                    </label>
                    <div className="rb-field">
                      <span className="rb-eyebrow">What each score means</span>
                      <div className="rb-levels">
                        {SCORES.map((score) => (
                          <label key={score} className="rb-level">
                            <span className="rb-chip" aria-hidden="true">
                              {score}
                            </span>
                            <AutoTextarea
                              className="rb-in rb-levelin"
                              rows={1}
                              max={RUBRIC_LEVEL_MAX}
                              value={c.levels[score - 1] ?? ""}
                              placeholder={`What earns a ${score}?`}
                              aria-label={`${title}, what earns a ${score}`}
                              onChange={(v) => setLevel(c.id, score, v)}
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="rb-field">
                      <span className="rb-eyebrow">What graders give</span>
                      <div className="fv-seg rb-kind" role="group" aria-label={`${title}: what graders give`}>
                        {KINDS.map(([kind, label]) => (
                          <button
                            key={kind}
                            type="button"
                            className={c.kind === kind ? "on" : ""}
                            aria-pressed={c.kind === kind}
                            onClick={() => setCat(c.id, { kind })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {isMeasured(c) ? (
                        <div className="rb-unitrow">
                          <label className="rb-unit">
                            <span className="rb-eyebrow">Unit</span>
                            <input
                              className="rb-in rb-unitin"
                              value={c.unit}
                              maxLength={UNIT_MAX}
                              placeholder="seconds"
                              aria-label={`${title}: unit`}
                              onChange={(e) => setCat(c.id, { unit: e.target.value })}
                            />
                          </label>
                        </div>
                      ) : null}
                    </div>
                    <div className="rb-openbtns">
                      <button type="button" className="fv-btn outline rb-btn" onClick={() => remove(c.id)}>
                        Remove category
                      </button>
                      <button
                        type="button"
                        className="fv-btn outline rb-btn rb-done"
                        onClick={() => show(null, `[data-cat="${c.id}"]`)}
                      >
                        Done
                      </button>
                    </div>
                  </section>
                );
              })}
              <button type="button" className="rb-add" onClick={add}>
                + Add a category
              </button>
              <p className="rb-total">
                {drafts.length} {categoriesWord(drafts.length)} · {outOf(drafts)} points in all
              </p>
              {imported ? null : (
                <div className="rb-pdfline">
                  <span>Uploading a PDF replaces these categories.</span>
                  <button type="button" className="fv-btn outline rb-btn" disabled={importing !== null} onClick={pick}>
                    Upload a PDF
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {asking && consequences ? (
        <ConsequencesDialog
          consequences={consequences}
          busy={busy}
          onConfirm={() => void save()}
          onCancel={() => setAsking(false)}
        />
      ) : null}
    </div>
  );
}
