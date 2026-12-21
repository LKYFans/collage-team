// One conversation with the assistant, as the panel keeps it.

import type { Proposal, Turn } from "@/assistant/types";
import type { ParsedStudent } from "@/checkins/rosterImport";
import type { CriteriaRecord, CriteriaRefs, CriteriaState } from "./criteriaEdit";
import type { SeatRecord } from "./seating";
import type { SectionsRecord } from "./sectioning";
import type { Table } from "./table";
import type { Refs } from "./snapshot";
import type { CategoryDraft } from "@/projects/defaults";
import type { FormField, TeamEvalForm } from "./teamEvalFill";

interface Filled {
  /** The builder or page it filled — see TeamEvalFormHandle.id and RubricFormHandle.id. */
  handleId: string;
  changes: string[];
  skipped: string[];
  saveLabel: string;
}

/** A team evaluation draft once it is in the form: what it replaced, so Undo can put it back. */
export interface TeamEvalFill extends Filled {
  kind: "teameval";
  before: TeamEvalForm;
  /** The fields the fill changed — all its Undo puts back. */
  fields: FormField[];
}

/** A project rubric draft once it is in the rubric on screen: the categories it replaced. */
export interface RubricFill extends Filled {
  kind: "rubric";
  before: CategoryDraft[];
}

/** Undo puts a fill back only into a builder of its own kind. */
export type FormFill = TeamEvalFill | RubricFill;

/** A draft of an activity's criteria: the rubric it was written against, and the way back from its refs. */
export interface CriteriaAsked {
  /** The activity — see CriteriaHandle.id. Apply and Undo wait for this rubric to be open. */
  id: string;
  refs: CriteriaRefs;
  /** The rubric as it was when she asked: what the draft is shown against while it is not open. */
  state: CriteriaState;
  canAuthor: boolean;
}

/** What became of a draft. Only the instructor moves it on from "open". */
export type DraftStatus = "open" | "applied" | "undone" | "dismissed" | "handed-off";

export interface Entry {
  id: number;
  role: "user" | "assistant";
  text: string;
  proposal?: Proposal;
  /** The refs the draft was written against — see snapshot.ts. */
  refs?: Refs;
  status?: DraftStatus;
  /** What Apply (or Undo) did, in words, once it has. */
  outcome?: string;
  /** What Apply wrote, kept so Undo can put it back. */
  record?: SeatRecord;
  /** The same, for a sections draft. */
  sectionsRecord?: SectionsRecord;
  /** The same, for a draft of an activity's criteria. */
  criteriaRecord?: CriteriaRecord;
  /** On a criteria draft: the rubric it was written against. */
  criteria?: CriteriaAsked;
  /** For a class list: addresses in it that she never wrote. See emailsNotIn. */
  unseen?: string[];
  /** The file attached when this was asked — what a form or file-import draft works from. */
  table?: Table;
  /**
   * On a form draft that came in the same answer as a class list: everyone
   * the list names, read as the importer reads them. The draft waits until
   * they are all on the roster.
   */
  waitsFor?: ParsedStudent[];
  /** On her message: the file she attached to it. */
  fileName?: string;
  /** The request failed; shown in place of an answer, never sent back. */
  error?: string;
  /** For a team evaluation or project rubric draft, once filled in on screen. */
  fill?: FormFill;
}

/** Enough to follow "and Alan too" without re-sending a whole term of chat. */
export const MAX_HISTORY = 12;

const NOTE: Record<DraftStatus, string> = {
  open: "Shown to the instructor; not applied yet.",
  applied: "The instructor applied this draft. It has an Undo button.",
  undone: "The instructor undid this draft; what it changed was put back.",
  dismissed: "The instructor discarded this draft.",
  "handed-off":
    "Opened in the Teams importer for the instructor to review. Once imported, it is undone with " +
    '"Undo this import" at the top of Roster and teams.',
};

/** A project rubric draft goes into the rubric on screen, likewise. */
const RUBRIC_NOTE: Record<DraftStatus, string> = {
  open: "Shown to the instructor; not put into the rubric yet.",
  applied:
    "Put into the project rubric on screen. Nothing is saved until she presses the page's own Save; the card has Undo.",
  undone: "The instructor undid this change; the rubric on screen was put back.",
  dismissed: "The instructor discarded this draft.",
  "handed-off": "Shown to the instructor.",
};

/** A team evaluation draft goes into the form, not the database — so its outcome reads differently. */
const FORM_NOTE: Record<DraftStatus, string> = {
  open: "Shown to the instructor; not filled into the form yet.",
  applied:
    "Filled into the team evaluation form on screen. Nothing is saved until she presses the form's own Save; " +
    "the card has Undo.",
  undone: "The instructor undid this fill; what it changed in the form was put back.",
  dismissed: "The instructor discarded this draft.",
  "handed-off": "Shown to the instructor.",
};

const noteFor = (e: Entry): string => {
  const status = e.status ?? "open";
  if (e.proposal?.kind === "teameval") return FORM_NOTE[status];
  if (e.proposal?.kind === "rubric") return RUBRIC_NOTE[status];
  return NOTE[status];
};

/**
 * The turns to send with the next message.
 *
 * Each draft carries what became of it, because "now do the same for team 4"
 * means something different after an Apply than after a Discard, and the model
 * cannot see the buttons. A later draft of one answer has no words of its own
 * on screen, so its summary says which draft the note is about.
 */
export function historyFor(entries: Entry[]): Turn[] {
  return entries
    .filter((e) => !e.error)
    .map((e) => ({
      role: e.role,
      text: e.proposal && e.status ? `${e.text || e.proposal.summary}\n[${noteFor(e)}]` : e.text,
    }))
    .slice(-MAX_HISTORY);
}
