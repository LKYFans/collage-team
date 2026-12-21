// Checking a request body before any of it reaches the model.
//
// The body is whatever a browser sent, so nothing in it is trusted: not its
// shape, not its size, and not its snapshot. The snapshot only has to be
// well-formed here — the server never acts on it, it only describes the class
// to the model — but a malformed one would make a prompt the model misreads.

import {
  FORM_AUDIENCES,
  type AssistantRequest,
  type AttachmentColumn,
  type AttachmentSummary,
  type FormCategory,
  type FormContext,
  type FormQuestion,
  type CriteriaContext,
  type CriteriaItemContext,
  type CriteriaQuestionContext,
  type RubricCategory,
  type RubricFormContext,
  type Snapshot,
  type SnapshotSection,
  type SnapshotStudent,
  type SnapshotTeam,
  type TeamEvalFormContext,
  type Turn,
} from "./types";

/** Room for a 500-student class list pasted whole, with a header and notes. */
export const MAX_MESSAGE = 60_000;
const MAX_TURNS = 24;
const MAX_HISTORY_CHARS = 80_000;
const MAX_STUDENTS = 2_000;
const MAX_TEAMS = 500;
const MAX_SECTIONS = 200;
const MAX_NAME = 200;
const MAX_EMAIL = 320;

/** Course ids are uuids; anything else would only make Postgres throw. */
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STUDENT_REF = /^s\d{1,5}$/;
const TEAM_REF = /^t\d{1,5}$/;
const SECTION_REF = /^c\d{1,5}$/;

export type ParsedRequest = { ok: true; request: AssistantRequest } | { ok: false; error: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

class Bad extends Error {}
function bad(why: string): never {
  throw new Bad(why);
}

function str(v: unknown, what: string, max: number): string {
  if (typeof v !== "string") bad(`${what} is missing`);
  if (v.length > max) bad(`${what} is too long`);
  return v;
}

function optStr(v: unknown, what: string, max: number): string | null {
  if (v === null || v === undefined || v === "") return null;
  return str(v, what, max);
}

function arr(v: unknown, what: string, max: number): unknown[] {
  if (!Array.isArray(v)) bad(`${what} is not a list`);
  if (v.length > max) bad(`${what} has too many entries`);
  return v;
}

function turn(v: unknown): Turn {
  if (!isObj(v)) bad("a history turn is not an object");
  if (v.role !== "user" && v.role !== "assistant") bad("a history turn has an unknown role");
  return { role: v.role, text: str(v.text, "a history turn", MAX_MESSAGE) };
}

function student(v: unknown, sections: Set<string>): SnapshotStudent {
  if (!isObj(v)) bad("a student is not an object");
  const ref = str(v.ref, "a student's ref", 8);
  if (!STUDENT_REF.test(ref)) bad(`"${ref}" is not a student ref`);
  const section = v.section === undefined || v.section === null ? null : str(v.section, "a student's section", 8);
  if (section !== null && !sections.has(section)) bad(`student ${ref} is in ${section}, which is not in the snapshot`);
  return {
    ref,
    name: str(v.name, "a student's name", MAX_NAME),
    email: optStr(v.email, "a student's email", MAX_EMAIL),
    section,
  };
}

function section(v: unknown): SnapshotSection {
  if (!isObj(v)) bad("a section is not an object");
  const ref = str(v.ref, "a section's ref", 8);
  if (!SECTION_REF.test(ref)) bad(`"${ref}" is not a section ref`);
  return { ref, name: str(v.name, "a section's name", MAX_NAME) };
}

/**
 * Absent reads as null — a database with no sections — rather than as a bad
 * request: a page loaded before sections reached the assistant sends none,
 * and that page could not draw a sections draft, so it is right not to be
 * offered one.
 */
function sectionsOf(v: unknown): SnapshotSection[] | null {
  if (v === undefined || v === null) return null;
  const sections = arr(v, "the snapshot's sections", MAX_SECTIONS).map(section);
  if (new Set(sections.map((s) => s.ref)).size !== sections.length) bad("the snapshot repeats a section ref");
  return sections;
}

function team(v: unknown, known: Set<string>): SnapshotTeam {
  if (!isObj(v)) bad("a team is not an object");
  const ref = str(v.ref, "a team's ref", 8);
  if (!TEAM_REF.test(ref)) bad(`"${ref}" is not a team ref`);
  const members = arr(v.members, "a team's members", MAX_STUDENTS).map((m) => {
    const r = str(m, "a team member", 8);
    if (!known.has(r)) bad(`team ${ref} lists ${r}, who is not in the snapshot`);
    return r;
  });
  return { ref, name: str(v.name, "a team's name", MAX_NAME), members };
}

function snapshot(v: unknown): Snapshot {
  if (!isObj(v)) bad("the snapshot is missing");
  if (!isObj(v.course)) bad("the snapshot has no course");
  const sections = sectionsOf(v.sections);
  const sectionRefs = new Set((sections ?? []).map((s) => s.ref));
  const students = arr(v.students, "the snapshot's students", MAX_STUDENTS).map((s) => student(s, sectionRefs));
  const known = new Set(students.map((s) => s.ref));
  if (known.size !== students.length) bad("the snapshot repeats a student ref");
  const teams = arr(v.teams, "the snapshot's teams", MAX_TEAMS).map((t) => team(t, known));
  if (new Set(teams.map((t) => t.ref)).size !== teams.length) bad("the snapshot repeats a team ref");
  return {
    course: {
      name: str(v.course.name, "the course name", MAX_NAME),
      code: optStr(v.course.code, "the course code", MAX_NAME),
      term: optStr(v.course.term, "the course term", MAX_NAME),
    },
    students,
    teams,
    sections,
  };
}

/** A registrar export can be wide. Matches MAX_SUMMARY_COLUMNS in the browser. */
const MAX_COLUMNS = 200;
const MAX_VALUES = 15;
const KINDS = new Set(["number", "category", "text"]);

const count = (v: unknown, what: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 100_000) bad(`${what} is not a count`);
  return v;
};
const optNumber = (v: unknown, what: string): number | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v)) bad(`${what} is not a number`);
  return v;
};

function column(v: unknown): AttachmentColumn {
  if (!isObj(v)) bad("a file column is not an object");
  if (typeof v.kind !== "string" || !KINDS.has(v.kind)) bad("a file column has an unknown kind");
  const values =
    v.values === undefined
      ? undefined
      : arr(v.values, "a column's values", MAX_VALUES).map((x) => {
          if (!isObj(x)) bad("a column value is not an object");
          return { value: str(x.value, "a column value", 80), count: count(x.count, "a value count") };
        });
  if (v.looksLike !== undefined && v.looksLike !== "email" && v.looksLike !== "name") bad("a column has an unknown look");
  return {
    name: str(v.name, "a column name", 100),
    kind: v.kind as AttachmentColumn["kind"],
    filled: count(v.filled, "a column's filled count"),
    distinct: count(v.distinct, "a column's distinct count"),
    ...(values ? { values } : {}),
    ...(v.min !== undefined ? { min: optNumber(v.min, "a column's minimum") } : {}),
    ...(v.max !== undefined ? { max: optNumber(v.max, "a column's maximum") } : {}),
    ...(v.mean !== undefined ? { mean: optNumber(v.mean, "a column's average") } : {}),
    ...(v.looksLike ? { looksLike: v.looksLike as "email" | "name" } : {}),
  };
}

/** A SUMMARY of an attached file — never its rows; see AttachmentColumn. */
function attachment(v: unknown): AttachmentSummary | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isObj(v)) bad("the attachment is not an object");
  return {
    name: str(v.name, "the attachment's name", 200),
    rows: count(v.rows, "the attachment's row count"),
    columns: arr(v.columns, "the attachment's columns", MAX_COLUMNS).map(column),
  };
}

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
/** Generous over what the builder keeps (teamEvalTool.ts) — this only bounds the prompt. */
const FORM_TEXT = 4_000;
const FORM_ITEMS = 40;
/** Twenty categories with every description at the builder's 2,000-character limit, and room to spare. */
const MAX_FORM_CHARS = 300_000;

function bool(v: unknown, what: string): boolean {
  if (typeof v !== "boolean") bad(`${what} is not on or off`);
  return v;
}

function formCategory(v: unknown): FormCategory {
  if (!isObj(v)) bad("a form category is not an object");
  const levels = arr(v.levels, "a category's levels", 5).map((l) => str(l, "a category level", FORM_TEXT));
  return { name: str(v.name, "a category name", FORM_TEXT), levels };
}

function formQuestion(v: unknown): FormQuestion {
  if (!isObj(v)) bad("a form question is not an object");
  const audience = FORM_AUDIENCES.find((a) => a === v.audience);
  if (!audience) bad("a form question has no audience");
  return { audience, prompt: str(v.prompt, "a form question", FORM_TEXT) };
}

function rubricCategory(v: unknown): RubricCategory {
  if (!isObj(v)) bad("a rubric category is not an object");
  const levels = arr(v.levels, "a category's levels", 5).map((l) => str(l, "a category level", FORM_TEXT));
  return {
    name: str(v.name, "a category name", FORM_TEXT),
    levels,
    measured: bool(v.measured, "whether a category is measured"),
    unit: str(v.unit, "a category's unit", MAX_NAME),
  };
}

/** The project rubric she has open. */
function rubric(v: Obj): RubricFormContext {
  const out: RubricFormContext = {
    kind: "rubric",
    project: str(v.project, "the project's title", MAX_NAME),
    categories: arr(v.categories, "the rubric's categories", FORM_ITEMS).map(rubricCategory),
    graded: bool(v.graded, "whether teams have been graded"),
  };
  if (JSON.stringify(out).length > MAX_FORM_CHARS) bad("the open rubric is too long to send");
  return out;
}

/** The team evaluation builder she has open — described to the model, never acted on here. */
function teamEvalForm(v: Obj): TeamEvalFormContext {
  const due = str(v.due, "the form's due date", 16);
  if (due && !LOCAL_TIME.test(due)) bad("the form's due date is not a date and time");
  const now = str(v.now, "the time", 16);
  if (!LOCAL_TIME.test(now)) bad("the time is not a date and time");
  const out: TeamEvalFormContext = {
    kind: "teameval",
    title: str(v.title, "the form's title", MAX_NAME),
    instructions: str(v.instructions, "the form's instructions", 40_000),
    due,
    now,
    categories: arr(v.categories, "the form's categories", FORM_ITEMS).map(formCategory),
    questions: arr(v.questions, "the form's questions", FORM_ITEMS).map(formQuestion),
    peerComments: bool(v.peerComments, "Evaluate peer to peer"),
    releaseComments: bool(v.releaseComments, "Release to students"),
    anonymize: bool(v.anonymize, "Anonymize"),
    lateOn: bool(v.lateOn, "the late penalty switch"),
    latePoints: str(v.latePoints, "the late penalty", 20),
    fixed: bool(v.fixed, "the form's lock"),
    anonLocked: bool(v.anonLocked, "the anonymity lock"),
  };
  if (JSON.stringify(out).length > MAX_FORM_CHARS) bad("the open form is too long to send");
  return out;
}

/** Over any rubric written by hand: the combo, the longest, has six questions and twenty-eight rungs. */
const CRITERIA_QUESTIONS = 200;
const CRITERIA_ITEMS = 500;
/** Her longest rung runs to about 180 characters. */
const CRITERIA_TEXT = 2_000;
const CRITERIA_POINTS = 100_000;
const QUESTION_REF = /^q\d{1,4}$/;
const ITEM_REF = /^r\d{1,4}$/;

function points(v: unknown, what: string, min: number): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > CRITERIA_POINTS) bad(`${what} is not a number of points`);
  return v;
}

function criteriaQuestion(v: unknown): CriteriaQuestionContext {
  if (!isObj(v)) bad("a rubric question is not an object");
  const ref = str(v.ref, "a question's ref", 8);
  if (!QUESTION_REF.test(ref)) bad(`"${ref}" is not a question ref`);
  return {
    ref,
    label: str(v.label, "a question's name", MAX_NAME),
    points: v.points === null ? null : points(v.points, "a question's points", 0),
  };
}

function criteriaItem(v: unknown, questions: Set<string>): CriteriaItemContext {
  if (!isObj(v)) bad("a criterion is not an object");
  const ref = str(v.ref, "a criterion's ref", 8);
  if (!ITEM_REF.test(ref)) bad(`"${ref}" is not a criterion ref`);
  const question = v.question === null ? null : str(v.question, "a criterion's question", 8);
  if (question !== null && !questions.has(question)) bad(`criterion ${ref} is under ${question}, which is not on the rubric`);
  return {
    ref,
    question,
    description: str(v.description, "a criterion", CRITERIA_TEXT),
    // Negative is real: a rung written before its question was re-pointed down.
    award: points(v.award, "a criterion's points", -CRITERIA_POINTS),
  };
}

/** The activity rubric she has open — described to the model, never acted on here. */
function criteriaForm(v: Obj): CriteriaContext {
  if (!isObj(v.activity)) bad("the rubric has no activity");
  const questions = arr(v.questions, "the rubric's questions", CRITERIA_QUESTIONS).map(criteriaQuestion);
  const refs = new Set(questions.map((q) => q.ref));
  if (refs.size !== questions.length) bad("the rubric repeats a question ref");
  const items = arr(v.items, "the rubric's criteria", CRITERIA_ITEMS).map((i) => criteriaItem(i, refs));
  if (new Set(items.map((i) => i.ref)).size !== items.length) bad("the rubric repeats a criterion ref");
  const out: CriteriaContext = {
    kind: "criteria",
    activity: {
      title: str(v.activity.title, "the activity's title", MAX_NAME),
      type: str(v.activity.type, "the activity's type", 20),
      total: points(v.activity.total, "the activity's total", 0),
      completion: bool(v.activity.completion, "the activity's marking"),
    },
    questions,
    items,
    canAuthor: bool(v.canAuthor, "whether she owns the activity"),
  };
  if (JSON.stringify(out).length > MAX_FORM_CHARS) bad("the open rubric is too long to send");
  return out;
}

/** The builder she has open, by its kind. */
function form(v: unknown): FormContext | undefined {
  if (v === undefined || v === null) return undefined;
  if (isObj(v) && v.kind === "teameval") return teamEvalForm(v);
  if (isObj(v) && v.kind === "rubric") return rubric(v);
  if (isObj(v) && v.kind === "criteria") return criteriaForm(v);
  bad("the open form is not one the assistant knows");
}

export function parseRequest(body: unknown): ParsedRequest {
  try {
    if (!isObj(body)) bad("the request is not an object");
    const courseId = str(body.courseId, "the course id", 64);
    if (!ID_RE.test(courseId)) bad("the course id is not an id");
    const message = str(body.message, "the message", MAX_MESSAGE).trim();
    if (!message) bad("the message is empty");
    const history = body.history === undefined ? [] : arr(body.history, "the history", MAX_TURNS).map(turn);
    if (history.reduce((n, t) => n + t.text.length, 0) > MAX_HISTORY_CHARS) {
      bad("the conversation is too long — start a new one");
    }
    const file = attachment(body.attachment);
    const open = form(body.form);
    return {
      ok: true,
      request: {
        courseId,
        message,
        history,
        snapshot: snapshot(body.snapshot),
        ...(file ? { attachment: file } : {}),
        ...(open ? { form: open } : {}),
      },
    };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, error: e.message };
    throw e;
  }
}
