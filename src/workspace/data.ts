// What the Workspace screens read and write, wherever the board is kept. The
// screens see this interface and @/workspace's model, never a table.

import type { BoardEvent, BoardStep } from "./board";

export interface BoardPerson {
  id: string;
  name: string;
  initials: string;
  tint?: string;
}

/** One team's board as its steps, with the people who took them. */
export interface BoardView {
  team: { id: string; name: string; course: string };
  /** The team, in roster order. */
  people: BoardPerson[];
  /** The student looking at it (a roster id), or null for the teaching team. */
  me: string | null;
  /** Every step, oldest first. */
  steps: BoardStep[];
}

export interface IdeaBoardData {
  /** The signed-in student's own team's board. */
  myBoard(): Promise<BoardView>;
  /** A team's board, for its course's teaching team. Read only. */
  teamBoard(teamId: string): Promise<BoardView>;
  /** Steps after `afterSeq`, oldest first: what changed since the screen last looked. */
  stepsAfter(teamId: string, afterSeq: number): Promise<BoardStep[]>;
  /** Records one step on the student's own team's board, as them. */
  add(teamId: string, event: BoardEvent): Promise<BoardStep>;
  /**
   * Calls `onChange` when anyone adds a step to this board. Returns the
   * unsubscribe. `onLive` is called once changes are being heard: a step
   * recorded before then gets no `onChange`, so read `stepsAfter` again there.
   */
  watch(teamId: string, onChange: () => void, onLive?: () => void): () => void;
}

/** Someone who may not see or add to this board. */
export class BoardAccessError extends Error {
  constructor(message = "You don't have access to this team's board.") {
    super(message);
    this.name = "BoardAccessError";
  }
}

/** A database without the board's table (migration 0075). */
export class BoardNotInstalledError extends Error {
  constructor() {
    super("This database doesn't have the idea board yet. It needs migration 0075.");
    this.name = "BoardNotInstalledError";
  }
}

/** A fresh id for a note or a column, made in the browser. */
export function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return "x" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}
