// fill_rubric: changing the project rubric she has open — writing a category
// she asks for, rewording one, taking one out, or laying a rubric out from a
// document pasted in or a linked Google Doc.
//
// Like fill_team_eval it is a draft. The browser puts it into the Rubric page
// (or the project editor), where she reads it and can undo it, and nothing
// reaches the database until she presses that page's own Save — which says
// first what the change does to grades already given.
//
// Categories are named by their number and changed in place, because a
// project's scores hang off its category rows: an edit that retyped the whole
// list could hand one category's scores to another. The whole list is still
// there for a rubric from a document, and the browser then keeps a row only
// for a category whose name is unchanged.

import { refuse } from "./refusal";
import { capped, MAX_SUMMARY, notesOf, oneLine, optBool, optList, scoredLevels, text } from "./teamEvalTool";
import type { ToolSpec } from "./tools";
import type { RubricCategory, RubricCategoryEdit, RubricProposal } from "./types";

/** What the editor keeps (src/projects/rubricDraft.ts, and 0059 and 0062). */
const NAME_MAX = 120;
const UNIT_MAX = 40;
const MAX_CATEGORIES = 20;

const LEVELS = (what: string) => ({
  type: "array",
  description: what,
  items: {
    type: "object",
    properties: {
      score: { type: "integer", description: "1, 2, 3, 4 or 5 — 5 is the best." },
      text: { type: "string", description: "What work at that score looks like: a sentence or two." },
    },
    required: ["score", "text"],
  },
});

const MEASURED = {
  type: "boolean",
  description:
    "True when graders also record a number for this category (a run's time, a mass) beside its 1–5 " +
    "score. False for a score alone.",
};
const UNIT = { type: "string", description: "What that number is in, e.g. \"seconds\". Only when measured." };

export const FILL_RUBRIC: ToolSpec = {
  name: "fill_rubric",
  description:
    "Change the project rubric the instructor has open: its categories, each scored 1–5 with a " +
    "description of every score. Use category_edits to add a category, rename one, write or reword " +
    "its descriptions, or make it take a measured number; remove_categories to take categories out; " +
    "and categories to lay the whole rubric out from a document or put it in a new order. Send ONLY " +
    "what changes. The rubric on her screen changes at once and she presses Save to keep it.",
  schema: {
    type: "object",
    properties: {
      summary: {
        type: "string",
        description:
          "One or two plain sentences saying what this changes, e.g. \"Adds a Teamwork category and " +
          "makes Design's top two scores stricter.\"",
      },
      category_edits: {
        type: "array",
        description:
          "Changes to particular categories, each named by its number on the rubric; every category " +
          "and every score not listed stays exactly as it is. The count plus 1 adds a new category.",
        items: {
          type: "object",
          properties: {
            category: {
              type: "integer",
              description: "The category's number as the rubric lists it (1 is the first). The count plus 1 adds a new one.",
            },
            name: { type: "string", description: "Its new name. Leave out to keep the name it has." },
            levels: LEVELS("Only the scores whose words change. A new category sends all five."),
            measured: MEASURED,
            unit: UNIT,
          },
          required: ["category"],
        },
      },
      remove_categories: {
        type: "array",
        description: "The numbers of categories to take out of the rubric, as the rubric lists them.",
        items: { type: "integer" },
      },
      categories: {
        type: "array",
        description:
          "The WHOLE rubric, in order — only for laying it out from a document, or reordering. A " +
          "category keeps the grades already given only if its name is exactly as the rubric has it " +
          "now. Never send it with category_edits or remove_categories.",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "The category's name." },
            levels: LEVELS("What each score means — one entry per score from 1 to 5 the source describes."),
            measured: MEASURED,
            unit: UNIT,
          },
          required: ["name", "levels"],
        },
      },
      not_applied: {
        type: "array",
        description:
          "Anything she asked for, or the document sets out, that a rubric here has no place for — " +
          "one short phrase each. Never drop something silently.",
        items: { type: "string" },
      },
    },
    required: ["summary"],
  },
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const unitOf = (v: unknown, what: string): string | null => {
  const unit = capped(v, `${what}'s unit`, UNIT_MAX);
  return unit === null ? null : oneLine(unit);
};

function categoriesOf(v: unknown): RubricCategory[] | null {
  const list = optList(v, "categories", MAX_CATEGORIES);
  if (list === null) return null;
  if (!list.length) refuse("a rubric needs at least one category");
  return list.map((c, i) => {
    if (!isObj(c)) refuse(`category ${i + 1} is not an object`);
    const named = capped(c.name, `category ${i + 1}'s name`, NAME_MAX);
    if (!named) refuse(`category ${i + 1} has no name`);
    const name = oneLine(named);
    const unit = unitOf(c.unit, name);
    // A unit is only ever given for a number: naming one asks for the number.
    const measured = optBool(c.measured, `whether ${name} is measured`) ?? unit !== null;
    return {
      name,
      levels: scoredLevels(c.levels, name).map((l) => l ?? ""),
      measured,
      unit: measured ? (unit ?? "") : "",
    };
  });
}

/** Edits in the rubric's order. One that changes nothing is dropped, not refused — models pad. */
function categoryEditsOf(v: unknown): RubricCategoryEdit[] | null {
  const list = optList(v, "category_edits", MAX_CATEGORIES);
  if (list === null) return null;
  const seen = new Set<number>();
  const edits = list.flatMap((e, i): RubricCategoryEdit[] => {
    if (!isObj(e)) refuse(`category edit ${i + 1} is not an object`);
    const position = e.category;
    if (typeof position !== "number" || !Number.isInteger(position) || position < 1 || position > MAX_CATEGORIES) {
      refuse(`category edit ${i + 1} does not say which category, by its number`);
    }
    if (seen.has(position)) refuse(`category ${position} is edited twice`);
    seen.add(position);
    const what = `category ${position}`;
    const name = capped(e.name, `${what}'s name`, NAME_MAX);
    const levels = scoredLevels(e.levels, what);
    const unit = unitOf(e.unit, what);
    const measured = optBool(e.measured, `whether ${what} is measured`) ?? (unit !== null ? true : null);
    if (name === null && measured === null && unit === null && levels.every((l) => l === null)) return [];
    return [{ position, name: name === null ? null : oneLine(name), levels, measured, unit }];
  });
  return edits.length ? edits.sort((a, b) => a.position - b.position) : null;
}

function removesOf(v: unknown): number[] {
  const list = optList(v, "remove_categories", MAX_CATEGORIES) ?? [];
  const out = list.map((n) => {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_CATEGORIES) {
      refuse("it did not say which category to remove, by its number");
    }
    return n;
  });
  return [...new Set(out)].sort((a, b) => a - b);
}

/** The model's draft as something the browser can put into the rubric — or a Refusal, worded for her. */
export function parseFillRubric(input: Obj): RubricProposal {
  const summary = text(input.summary);
  if (!summary) refuse("the draft has no summary");
  const proposal: RubricProposal = {
    kind: "rubric",
    summary: summary.slice(0, MAX_SUMMARY),
    categories: categoriesOf(input.categories),
    categoryEdits: categoryEditsOf(input.category_edits),
    removes: removesOf(input.remove_categories),
    notApplied: notesOf(input.not_applied),
  };
  if (proposal.categories && (proposal.categoryEdits || proposal.removes.length)) {
    refuse("the draft both replaces the whole rubric and changes single categories");
  }
  if (!proposal.categories && !proposal.categoryEdits && !proposal.removes.length && !proposal.notApplied.length) {
    refuse("the draft changes nothing");
  }
  return proposal;
}
