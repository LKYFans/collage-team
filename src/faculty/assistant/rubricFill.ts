// A fill_rubric draft, put into the project rubric on screen.
//
// Pure: the page's categories in, the next categories out, with what changed
// said in a few words for the card. The rubric is only ever filled — never
// saved — here; the page's own Save is what writes, and it says first what the
// change does to grades already given (rubricConsequences).
//
// A category's row id is what its scores hang off, so ids are kept with care:
// an edit by number keeps the row it names, and a whole new list keeps a row
// only for a category whose name is unchanged. Everything else is a new row,
// which Save treats — and warns about — as one category removed and one added.

import type { RubricCategory, RubricCategoryEdit, RubricFormContext, RubricProposal } from "@/assistant/types";
import type { CategoryDraft } from "@/projects/defaults";

/** The rubric on screen, unsaved edits and all — what the assistant reads and fills. */
export interface RubricForm {
  /** The project's title, as the page has it. */
  project: string;
  categories: CategoryDraft[];
}

export interface RubricFillResult {
  next: CategoryDraft[];
  /** What changed, a few words each. */
  changes: string[];
  /** What the draft asked for that the rubric could not take. */
  skipped: string[];
  /** The first category added or changed, for the page to open. */
  show: string | null;
}

const SCORES = [0, 1, 2, 3, 4];

/** The rubric as the model is shown it: the words, none of the row ids. */
export function rubricContext(form: RubricForm, graded: boolean): RubricFormContext {
  return {
    kind: "rubric",
    project: form.project,
    categories: form.categories.map((c) => ({
      name: c.name,
      levels: SCORES.map((s) => c.levels[s] ?? ""),
      measured: c.kind === "measured",
      unit: c.kind === "measured" ? c.unit : "",
    })),
    graded,
  };
}

const key = (name: string) => name.trim().toLowerCase();

/** A whole new list: each category on the row that has its name now, or on a new one. */
function placeCategories(before: CategoryDraft[], wanted: RubricCategory[], newId: () => string): CategoryDraft[] {
  const free = [...before];
  return wanted.map((c) => {
    const at = free.findIndex((b) => key(b.name) === key(c.name));
    const row = at >= 0 ? free.splice(at, 1)[0] : null;
    return {
      id: row?.id ?? newId(),
      name: c.name,
      levels: [...c.levels],
      kind: c.measured ? "measured" : "scale",
      // Kept while it's a scale, for if it's measured again — as the editor does.
      unit: c.measured ? c.unit : (row?.unit ?? ""),
    };
  });
}

function editCategories(
  before: CategoryDraft[],
  edits: RubricCategoryEdit[],
  newId: () => string,
): { categories: CategoryDraft[]; skipped: string[] } {
  const categories = [...before];
  const skipped: string[] = [];
  for (const e of edits) {
    const at = before[e.position - 1];
    const kind = e.measured === null ? (at?.kind ?? "scale") : e.measured ? "measured" : "scale";
    if (at) {
      categories[e.position - 1] = {
        id: at.id,
        name: e.name ?? at.name,
        levels: SCORES.map((s) => e.levels[s] ?? at.levels[s] ?? ""),
        kind,
        unit: e.unit ?? at.unit,
      };
    } else if (!e.name) {
      skipped.push(`Category ${e.position}: the rubric has no category ${e.position} to change`);
    } else {
      categories.push({ id: newId(), name: e.name, levels: SCORES.map((s) => e.levels[s] ?? ""), kind, unit: e.unit ?? "" });
    }
  }
  return { categories, skipped };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const called = (c: CategoryDraft, i: number) => c.name.trim() || `Category ${i + 1}`;

/** What one category's change was, in words; "" when it is as it was. */
function changed(was: CategoryDraft, wasAt: number, now: CategoryDraft): string[] {
  const out: string[] = [];
  if (was.name !== now.name) out.push(was.name.trim() ? `${was.name} → ${now.name}` : `Category ${wasAt + 1} named ${now.name}`);
  const reworded = SCORES.filter((s) => (was.levels[s] ?? "") !== (now.levels[s] ?? "")).length;
  if (reworded) out.push(`${now.name}: ${plural(reworded, "description")} ${was.levels.some((l) => l.trim()) ? "reworded" : "written"}`);
  const unit = now.unit.trim();
  if (was.kind !== now.kind) {
    out.push(now.kind === "measured" ? `${now.name}: also takes a number${unit ? ` in ${unit}` : ""}` : `${now.name}: a score only`);
  } else if (now.kind === "measured" && was.unit !== now.unit) {
    out.push(`${now.name}: measured in ${unit || "no unit"}`);
  }
  return out;
}

function describe(before: CategoryDraft[], next: CategoryDraft[]): string[] {
  const was = new Map(before.map((c, i) => [c.id, { c, i }]));
  const kept = next.filter((c) => was.has(c.id));
  const added = next.filter((c) => !was.has(c.id));
  const still = new Set(next.map((c) => c.id));
  const removed = before.filter((c) => !still.has(c.id));
  // Nothing of the old rubric is left: it was replaced, or there was none.
  if (!kept.length && added.length) {
    return [`${plural(next.length, "category", "categories")}: ${next.map((c) => c.name).join(", ")}`];
  }
  const order = before.filter((c) => still.has(c.id)).map((c) => c.id);
  return [
    ...removed.map((c) => `Removed ${called(c, before.indexOf(c))}`),
    ...kept.flatMap((c) => {
      const old = was.get(c.id) as { c: CategoryDraft; i: number };
      return changed(old.c, old.i, c);
    }),
    ...added.map((c) => `Added ${c.name}`),
    kept.some((c, i) => c.id !== order[i]) ? "Categories put in a new order" : "",
  ].filter(Boolean);
}

/** The rubric with the draft put in. Nothing the draft left out is touched. */
export function fillRubric(
  before: CategoryDraft[],
  draft: RubricProposal,
  newId: () => string = () => crypto.randomUUID(),
): RubricFillResult {
  let next = before;
  const skipped: string[] = [];
  if (draft.categories) {
    next = placeCategories(before, draft.categories, newId);
  } else {
    if (draft.categoryEdits) {
      const edited = editCategories(before, draft.categoryEdits, newId);
      next = edited.categories;
      skipped.push(...edited.skipped);
    }
    const gone = new Set<string>();
    for (const n of draft.removes) {
      const at = before[n - 1];
      if (at) gone.add(at.id);
      else skipped.push(`Category ${n}: the rubric has no category ${n} to remove`);
    }
    if (gone.size) next = next.filter((c) => !gone.has(c.id));
  }
  const was = new Map(before.map((c) => [c.id, JSON.stringify(c)]));
  const show = next.find((c) => was.get(c.id) !== JSON.stringify(c))?.id ?? null;
  return { next, changes: describe(before, next), skipped, show };
}
