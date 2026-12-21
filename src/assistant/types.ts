// What the faculty assistant sends and gets back.
//
// The assistant is a drafter, not an actor. The server reads the instructor's
// request and answers with either a sentence or a PROPOSAL — a description of
// a change — and never touches the database: it holds the model key and no
// Supabase rights at all. Every write happens in the browser, under the
// instructor's own session and row-level security, after she has looked at the
// proposal and pressed the button that applies it. So the worst a confused
// model can do is draft something wrong, and the preview is where that shows.
//
// Students and teams travel as short refs ("s12", "t3") rather than row ids.
// A ref is shorter for the model to copy, and a ref it invents is a ref the
// browser cannot find — refused by name in the preview, not written somewhere
// unexpected. The browser is the only side that knows which row a ref means.

/** One student as the model sees them. */
export interface SnapshotStudent {
  ref: string;
  name: string;
  email: string | null;
  /** The section they are in, by ref ("c2"); null for none. */
  section: string | null;
}

/** One section of the course (0069) as the model sees it. Refs are "c1", "c2": s is taken. */
export interface SnapshotSection {
  ref: string;
  name: string;
}

/** One team as the model sees it, with its members by ref. */
export interface SnapshotTeam {
  ref: string;
  name: string;
  members: string[];
}

/** The course as it stands, sent with every request so the answer is about now. */
export interface Snapshot {
  course: { name: string; code: string | null; term: string | null };
  students: SnapshotStudent[];
  teams: SnapshotTeam[];
  /**
   * The course's sections, in order. Null when its database has none to keep
   * (before 0069): nobody is in one then, and set_sections is not offered,
   * because the browser would have nowhere to write the draft.
   */
  sections: SnapshotSection[] | null;
}

/**
 * One column of a file the instructor attached — a SUMMARY, never its cells.
 * Categories carry their values and counts; numbers their range; names and
 * addresses nothing but that they are names and addresses. The rows stay in
 * the browser, where code forms the teams (src/faculty/assistant/formTeams.ts).
 */
export interface AttachmentColumn {
  name: string;
  kind: "number" | "category" | "text";
  filled: number;
  distinct: number;
  values?: { value: string; count: number }[];
  min?: number;
  max?: number;
  mean?: number;
  looksLike?: "email" | "name";
}

export interface AttachmentSummary {
  name: string;
  rows: number;
  columns: AttachmentColumn[];
}

/** An earlier turn of the conversation, as plain text. */
export interface Turn {
  role: "user" | "assistant";
  text: string;
}

/** One rating category of a team evaluation: levels[0] describes a 1, levels[4] a 5. */
export interface FormCategory {
  name: string;
  levels: string[];
}

/**
 * A change to one category where it stands: a new name, new words for some of
 * its scores, or a new category one past the last.
 */
export interface CategoryEdit {
  /** The category's number on the form, from 1. One past the last adds a category. */
  position: number;
  /** Null leaves the name as it is. */
  name: string | null;
  /** Five entries, levels[0] for a 1; null leaves that score's words as they are. */
  levels: (string | null)[];
}

/** peer: about each teammate. self: about themselves. instructor: an optional, anonymous note to the instructor. */
export type FormAudience = "peer" | "self" | "instructor";

export const FORM_AUDIENCES: readonly FormAudience[] = ["peer", "self", "instructor"];

export interface FormQuestion {
  audience: FormAudience;
  prompt: string;
}

/**
 * The team evaluation builder on her screen, as it stands — unsaved edits
 * included. Sent only while the builder is open; it is what fill_team_eval
 * changes, and the model can only change it by drafting a fill the browser
 * puts into the form. Saving is still her press of Save.
 */
export interface TeamEvalFormContext {
  kind: "teameval";
  title: string;
  instructions: string;
  /** "YYYY-MM-DDTHH:mm" in her local time, or "" for no due date. */
  due: string;
  /** Her local time when she asked, the same format, for "due Friday at 5". */
  now: string;
  categories: FormCategory[];
  questions: FormQuestion[];
  peerComments: boolean;
  releaseComments: boolean;
  anonymize: boolean;
  /** "Late penalty" switch: take points off a late grade at all. Late is still late when off. */
  lateOn: boolean;
  /** Points off a late grade, as typed in the box, so a half-typed "1" reads as what it is. */
  latePoints: string;
  /** Someone has submitted: wording only — no categories or questions added or removed. */
  fixed: boolean;
  /** Students wrote under anonymity: it cannot be turned off. */
  anonLocked: boolean;
}

/** One question of the activity rubric on screen. Refs are "q1", "q2" in the builder's order. */
export interface CriteriaQuestionContext {
  ref: string;
  label: string;
  /** What it is out of, or null: its criteria are read against the activity total. */
  points: number | null;
}

/**
 * One criterion of the activity rubric on screen, as the instructor writes
 * it: the points it AWARDS on its question. The database keeps a deduction;
 * the model never sees one, so it cannot hand one back.
 */
export interface CriteriaItemContext {
  ref: string;
  /** Its question's ref, or null for the ladder that applies to every question. */
  question: string | null;
  description: string;
  award: number;
}

/**
 * An activity's rubric — its questions and criteria — open on her screen.
 * Unlike the team evaluation it is not a draft: every edit on that screen
 * writes at once, so edit_criteria's draft waits on the card for her Apply,
 * and Apply goes through the builder's own edits.
 */
export interface CriteriaContext {
  kind: "criteria";
  activity: {
    title: string;
    type: string;
    total: number;
    /** Marked Complete / Not complete: criteria and points are not used. */
    completion: boolean;
  };
  questions: CriteriaQuestionContext[];
  items: CriteriaItemContext[];
  /** She owns the course, so may change what the activity is out of. */
  canAuthor: boolean;
}

/** One category of a project's rubric, as the model sees it. */
export interface RubricCategory {
  name: string;
  /** levels[0] describes a 1, levels[4] a 5. */
  levels: string[];
  /** Graders also type in a number for it, in `unit` (a run's time in seconds). */
  measured: boolean;
  /** "" unless measured. */
  unit: string;
}

/**
 * A project's rubric as it stands on her screen — unsaved edits included.
 * Sent only while the Rubric page or the project editor is open; it is what
 * fill_rubric changes. Saving is still her press of Save.
 */
export interface RubricFormContext {
  kind: "rubric";
  /** The project's title, to talk about it by — the assistant does not change it. */
  project: string;
  categories: RubricCategory[];
  /** Teams have been graded: taking a category out deletes its scores. */
  graded: boolean;
}

/** The builder on her screen that the assistant can change. One member per kind. */
export type FormContext = TeamEvalFormContext | RubricFormContext | CriteriaContext;
export type FormKind = FormContext["kind"];

export interface AssistantRequest {
  courseId: string;
  message: string;
  history: Turn[];
  snapshot: Snapshot;
  /** The file attached to this message, summarised. */
  attachment?: AttachmentSummary;
  /** The builder she has open, when one is the screen she is on. */
  form?: FormContext;
}

/** One student moved onto a team: an existing one by ref, or a new one by name. */
export interface SeatMove {
  student: string;
  toTeam: string | null;
  toNewTeam: string | null;
}

/** Targeted changes: moves, new teams, renames. */
export interface SeatProposal {
  kind: "seat";
  summary: string;
  moves: SeatMove[];
  renames: { team: string; name: string }[];
  /** Things the request named that the model could not pin to one student. */
  unresolved: { entry: string; reason: string }[];
}

/** Where a sections draft puts one student: an existing section by ref, a new one by name, or none. */
export type SectionTarget =
  | { kind: "section"; section: string }
  | { kind: "new"; name: string }
  | { kind: "none" };

export interface SectionMove {
  student: string;
  to: SectionTarget;
}

/**
 * Changes to the course's sections: new ones, renames, and who is in which.
 * Nothing here deletes a section — Roster and teams does that, with its own
 * confirmation — and nothing here touches a team.
 */
export interface SectionsProposal {
  kind: "sections";
  summary: string;
  /** Sections to make, by name, whether or not a move below names them too. */
  newSections: string[];
  renames: { section: string; name: string }[];
  moves: SectionMove[];
  /** Things the request named that the model could not pin to one student. */
  unresolved: { entry: string; reason: string }[];
}

/** A class list rewritten as rows for the Teams screen's own importer. */
export interface ImportRow {
  name: string;
  email: string | null;
  team: number | null;
  /** The section the list puts them in, by name as the list writes it; the importer finds or makes it. */
  section: string | null;
}

export interface ImportProposal {
  kind: "import";
  summary: string;
  rows: ImportRow[];
}

/**
 * A whole new set of teams, formed by code from rules. The model only says
 * which columns matter and how; formTeams.ts decides who goes where.
 */
export interface FormProposal {
  kind: "form";
  summary: string;
  teamSize: number;
  /**
   * When the class does not divide by teamSize: make the odd teams one SMALLER
   * (teams of 4 and a few of 3), one LARGER (a few of 5), or EITHER — whichever
   * mixes the rules better. Kelly asked for 4s with the leftovers in 3s, and
   * "either" kept choosing 5s because a team of 3 is harder to mix; it is her
   * call, not the optimiser's.
   */
  leftovers: Leftovers;
  /** "Make 20 teams": the class split as evenly as it goes. Overrides teamSize. */
  teamCount: number | null;
  /** An exact layout — 16 of 4 and 2 of 3. Overrides both. Empty when not given. */
  layout: { size: number; count: number }[];
  /** Keep apart anyone on the same team now. */
  avoidCurrent: boolean;
  avoidPast: boolean;
  /** Keep apart anyone sharing a value in these columns (earlier teams in the file). */
  avoidColumns: string[];
  /** The column(s) holding each student's name — two for First and Last. */
  nameColumns: string[];
  emailColumn: string | null;
  balance: { column: string; kind: "category" | "number"; values: string[] }[];
  /** Columns where nobody may be the only one of their value on a team (gender). */
  noIsolation: string[];
  /** No team holds more than `max` whose column is one of `values` (one first-year). */
  atMost: { column: string; values: string[]; max: number }[];
  /** Rules she gave that these settings cannot express, said out loud. */
  notApplied: string[];
}

export type Leftovers = "smaller" | "larger" | "either";

/** The attached file is a class list: open it in the Teams importer as it is. */
export interface FileImportProposal {
  kind: "import-file";
  summary: string;
}

/**
 * Changes to the team evaluation form on screen. Every field is "leave as it
 * is" when null; categories and questions, when given, are the whole new list,
 * and categoryEdits changes single categories in place.
 * The browser fills them into the form, and the form's own Save is what writes.
 */
export interface TeamEvalProposal {
  kind: "teameval";
  summary: string;
  title: string | null;
  instructions: string | null;
  /** "YYYY-MM-DDTHH:mm" local. */
  due: string | null;
  categories: FormCategory[] | null;
  /** Changes to single categories, every other one left exactly as it is. Never sent with `categories`. */
  categoryEdits: CategoryEdit[] | null;
  questions: FormQuestion[] | null;
  peerComments: boolean | null;
  releaseComments: boolean | null;
  anonymize: boolean | null;
  lateOn: boolean | null;
  /** Points off a late grade. */
  latePoints: number | null;
  /** What she asked for, or the document said, that the form has no place for. */
  notApplied: string[];
}

/** A change to one rubric category where it stands; null leaves that part as it is. */
export interface RubricCategoryEdit {
  /** The category's number on the rubric, from 1. One past the last adds a category. */
  position: number;
  name: string | null;
  /** Five entries, levels[0] for a 1; null leaves that score's words as they are. */
  levels: (string | null)[];
  measured: boolean | null;
  unit: string | null;
}

/**
 * Changes to the project rubric on screen. `categories`, when given, is the
 * whole new list; otherwise categoryEdits changes single categories in place
 * and removes takes some out, both by the numbers the rubric showed.
 * The browser puts them into the page, and the page's own Save is what writes.
 */
export interface RubricProposal {
  kind: "rubric";
  summary: string;
  categories: RubricCategory[] | null;
  /** Never sent with `categories`. */
  categoryEdits: RubricCategoryEdit[] | null;
  /** Category numbers to take out. Never sent with `categories`. */
  removes: number[];
  /** What she asked for, or the document said, that a rubric has no place for. */
  notApplied: string[];
}

/** Where a new criterion goes: a question on the rubric, one this draft adds, or every question. */
export type CriteriaAddTarget = { kind: "existing"; ref: string } | { kind: "new"; label: string } | { kind: "none" };

/**
 * Changes to the activity rubric on screen: its questions and criteria, and
 * what the activity is out of. Null is "leave it as it is" throughout.
 * Awards are what the instructor writes, never deductions — the browser
 * converts. Nothing here removes a criterion or a question: the rubric's own
 * delete counts the marks that would go with it, and asks.
 */
export interface CriteriaProposal {
  kind: "criteria";
  summary: string;
  edits: { item: string; description: string | null; award: number | null }[];
  adds: { question: CriteriaAddTarget; description: string; award: number }[];
  questions: { question: string; label: string | null; points: number | null }[];
  newQuestions: { label: string; points: number | null }[];
  /** What the activity is out of. Owner only. */
  total: number | null;
  /** What she asked for that this draft cannot do — a removal, say. */
  notApplied: string[];
}

export type Proposal =
  | SeatProposal
  | SectionsProposal
  | ImportProposal
  | FormProposal
  | FileImportProposal
  | TeamEvalProposal
  | RubricProposal
  | CriteriaProposal;

/**
 * The most drafts one answer may carry. "Here is my list with sections, make
 * teams of 4 in each" is two steps — the list in, then the teams — and the
 * instructor sees each as its own card with its own button.
 */
export const MAX_DRAFTS = 3;

export type AssistantReply =
  | { kind: "message"; text: string }
  | { kind: "proposal"; text: string; proposals: [Proposal, ...Proposal[]] };

/** The envelope every response from the route comes in. */
export type AssistantResponse =
  | { ok: true; reply: AssistantReply }
  | { ok: false; error: string };
