// What can be undone on a canvas: where blocks are and how big, and blocks
// added, removed or drawn. Not what was typed: a doc undoes its own typing.
//
// A change is kept as how to take it back and how to make it again. Both are
// real changes to the canvas, so the ledger says what happened: a block undone
// is a block removed.

import type { Box } from "./canvas";

export type Step =
  | { do: "patch"; id: string; to: Partial<Box> }
  | { do: "remove"; id: string }
  | { do: "restore"; id: string };

export interface Change {
  undo: Step[];
  redo: Step[];
}

const MOST = 50;

export class History {
  private done: Change[] = [];
  private undone: Change[] = [];

  /** Something new was done: what was undone before it can't be done again. */
  push(change: Change): void {
    this.done.push(change);
    if (this.done.length > MOST) this.done.shift();
    this.undone = [];
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }
  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  /** The steps that take the last change back, or null when there is none. */
  undo(): Step[] | null {
    const change = this.done.pop();
    if (!change) return null;
    this.undone.push(change);
    return change.undo;
  }

  /** The steps that make the last undone change again. */
  redo(): Step[] | null {
    const change = this.undone.pop();
    if (!change) return null;
    this.done.push(change);
    return change.redo;
  }

  /** A block is gone for good, or was changed elsewhere: forget what touches it. */
  forget(id: string): void {
    const keep = (c: Change) => ![...c.undo, ...c.redo].some((s) => s.id === id);
    this.done = this.done.filter(keep);
    this.undone = this.undone.filter(keep);
  }
}
