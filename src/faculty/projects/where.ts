// Where you are inside the Projects tab, on the URL beside FacultyApp's own
// ?s=projects: which project, which team, which grader, or the editor. A
// reload halfway through grading a team lands back on that grading, and a
// link to one team's sheet can be sent to the TF standing at it.
//
// A video activity (0066) is one project's pages on the activity's own URL
// (?s=detail&a=…): the same keys below a project, without `proj`, since the
// activity says which project it is.

import type { LedgerWho } from "@/workspace/data";

/** Whose ledger is open: a student's, a team's, one session of a student's being replayed, or whoever is first when nobody has been picked. */
export type LedgerPick = LedgerWho | { student: string; session: string } | "first";

export interface ProjectWhere {
  /** The open project. */
  project: string | null;
  /** The open team, on that project. */
  team: string | null;
  /** The open grader slot, on that team. */
  slot: number | null;
  /** The editor for a new project or the open one, or the open one's Rubric page. */
  edit: "new" | "edit" | "rubric" | null;
  /** The open project's leaderboard, in place of its teams. */
  board: boolean;
  /** The open project's ledger (0074), and whose. */
  ledger: LedgerPick | null;
  /** The open project was deleted, and its ledger is all there is of it (0077). */
  deleted: boolean;
}

/** Where you are on one project's own pages: its teams, a team, a grader's sheet, its editor or its Rubric page. */
export interface ProjectPlace {
  team: string | null;
  slot: number | null;
  edit: "edit" | "rubric" | null;
  board: boolean;
  ledger: LedgerPick | null;
}

/** The query keys these pages own. FacultyApp drops them on every other page. */
export const PROJECT_PARAMS = ["proj", "team", "slot", "edit", "board", "ledger", "deleted"] as const;

export const AT_LIST: ProjectWhere = {
  project: null,
  team: null,
  slot: null,
  edit: null,
  board: false,
  ledger: null,
  deleted: false,
};

/** A project's team list. */
export const ON_TEAMS: ProjectPlace = { team: null, slot: null, edit: null, board: false, ledger: null };

/** "1", "team:<id>", "student:<id>" or "student:<id>:<session>". */
function readPick(v: string | null): LedgerPick | null {
  if (!v) return null;
  const [kind, id, session] = v.split(":");
  if (id && kind === "team") return { team: id };
  if (id && kind === "student") return session ? { student: id, session } : { student: id };
  return "first";
}

function pickParam(p: LedgerPick): string {
  if (p === "first") return "1";
  if ("team" in p) return `team:${p.team}`;
  return "session" in p ? `student:${p.student}:${p.session}` : `student:${p.student}`;
}

function readPlace(q: URLSearchParams): ProjectPlace {
  const ledger = readPick(q.get("ledger"));
  // The ledger is a page of its own, off the project's: nothing deeper goes with it.
  if (ledger) return { ...ON_TEAMS, ledger };
  const team = q.get("team") || null;
  const n = Number(q.get("slot"));
  const slot = team && Number.isInteger(n) && n >= 1 ? n : null;
  const e = q.get("edit");
  const edit = e === "edit" || e === "rubric" ? e : null;
  // The board is the project's own page with its other tab open, so it's only
  // there when nothing deeper is.
  const board = !team && !edit && q.get("board") === "1";
  return { team: edit ? null : team, slot: edit ? null : slot, edit, board, ledger: null };
}

function writePlace(q: URLSearchParams, p: ProjectPlace): void {
  if (p.ledger) {
    q.set("ledger", pickParam(p.ledger));
    return;
  }
  if (p.team) q.set("team", p.team);
  if (p.team && p.slot) q.set("slot", String(p.slot));
  if (p.edit) q.set("edit", p.edit);
  if (p.board && !p.team && !p.edit) q.set("board", "1");
}

export function readProjectWhere(search: string): ProjectWhere {
  const q = new URLSearchParams(search);
  if (q.get("edit") === "new") return { ...AT_LIST, edit: "new" };
  const project = q.get("proj") || null;
  if (!project) return AT_LIST;
  const place = readPlace(q);
  return q.get("deleted") === "1"
    ? { ...AT_LIST, project, ledger: place.ledger ?? "first", deleted: true }
    : { project, ...place, deleted: false };
}

/** The query string for `w`, keeping every key this tab doesn't own. */
export function projectSearch(search: string, w: ProjectWhere): string {
  const q = new URLSearchParams(search);
  for (const k of PROJECT_PARAMS) q.delete(k);
  if (w.project) {
    q.set("proj", w.project);
    if (w.deleted) q.set("deleted", "1");
    writePlace(q, { ...w, edit: w.edit === "new" ? null : w.edit });
  } else if (w.edit) {
    q.set("edit", w.edit);
  }
  const qs = q.toString();
  return qs ? `?${qs}` : "";
}

/** One project's place, as a video activity's page reads it. */
export function readProjectPlace(search: string): ProjectPlace {
  return readPlace(new URLSearchParams(search));
}

/** The query string for one project's place, keeping every key it doesn't own. */
export function placeSearch(search: string, p: ProjectPlace): string {
  const q = new URLSearchParams(search);
  for (const k of PROJECT_PARAMS) q.delete(k);
  writePlace(q, p);
  const qs = q.toString();
  return qs ? `?${qs}` : "";
}

function writeSearch(search: string, mode: "push" | "replace"): void {
  const url = window.location.pathname + search + window.location.hash;
  const state: unknown = window.history.state;
  if (mode === "push") window.history.pushState(state, "", url);
  else window.history.replaceState(state, "", url);
}

export function writeProjectWhere(w: ProjectWhere, mode: "push" | "replace"): void {
  writeSearch(projectSearch(window.location.search, w), mode);
}

export function writeProjectPlace(p: ProjectPlace, mode: "push" | "replace"): void {
  writeSearch(placeSearch(window.location.search, p), mode);
}
