// What the rubric import hands the project editor, and how it asks.
//
// Shared by the route (src/assistant/server/rubricImport*.ts) and the browser
// (src/faculty/projects/rubricImportClient.ts). An instructor's rubric usually
// already exists — a PDF handed to students, a page of the syllabus — so
// rather than retype it they upload it and the model lays it out as this
// app's rubric: categories, each a 1–5 scale with a sentence per point.
//
// Nothing here is written anywhere. A draft fills the editor; the instructor
// reads it, changes what the model got wrong, and saves it herself.

import type { CategoryDraft } from "./defaults";
import { UNIT_MAX, type CategoryKind } from "./types";

/** What 0059 keeps, and the editor's own limits: a title to 200, a name to 120, a level to 2000. */
export const RUBRIC_TITLE_MAX = 200;
export const RUBRIC_NAME_MAX = 120;
export const RUBRIC_LEVEL_MAX = 2000;
export { UNIT_MAX as RUBRIC_UNIT_MAX };
/** More categories than this is a document that isn't a rubric. */
export const MAX_RUBRIC_CATEGORIES = 20;
export const MAX_RUBRIC_NOTES = 8;
export const RUBRIC_NOTE_MAX = 300;

export interface RubricDraftCategory {
  name: string;
  /** levels[0] describes a 1, levels[4] a 5. "" where the document gave none. */
  levels: string[];
  kind: CategoryKind;
  unit: string;
}

export interface RubricDraft {
  /** A name for the project, when the document has one. */
  title?: string;
  categories: RubricDraftCategory[];
  /** What the instructor should check: where the document's scale had to be fitted to 1–5, what was left out. */
  notes: string[];
}

/** POST /api/project-rubric-import. `path` is the PDF's object in the private "imports" bucket. */
export interface RubricImportRequest {
  courseId: string;
  /** The folder this upload went in: "<courseId>/<uploadId>/<file>.pdf". A fresh id per upload. */
  uploadId: string;
  path: string;
}

export type RubricImportResponse = { ok: true; draft: RubricDraft } | { ok: false; error: string };

/** A draft's categories as the editor holds them, each with an id of its own. */
export function toCategoryDrafts(draft: RubricDraft, newId: () => string): CategoryDraft[] {
  return draft.categories.map((c) => ({
    id: newId(),
    name: c.name,
    levels: [...c.levels],
    kind: c.kind,
    unit: c.unit,
  }));
}
