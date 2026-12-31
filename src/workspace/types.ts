// A student's workspace on a project (0074): a canvas of blocks, and the
// messages of the Claude chats on it. A shared tab (0078) keeps pictures. A
// canvas can be shared with classmates, and a block copied from one (0079). A
// stroke of the pen is a block too (0080).

export const BLOCK_KINDS = ["chat", "tab", "doc", "note", "link", "ink"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export interface Workspace {
  id: string;
  project_id: string;
  student_id: string;
  /** When the student accepted that their work here is recorded. */
  acknowledged_at: string;
}

export interface Block {
  id: string;
  workspace_id: string;
  kind: BlockKind;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  title: string;
  /**
   * A doc's document (doc.ts), a note's text, a link's address, or a stroke's
   * line from its box's top left corner. Always "" on a chat or a shared tab.
   */
  body: string;
  /** Whose canvas it was copied from (0079), as they were called then. Null or absent when it wasn't. */
  copied_from_name?: string | null;
  created_at: string;
  /** Moves on every change but bringing to the front, and on every turn of a chat. */
  updated_at: string;
}

/** As much of a block as it takes to draw one. A replayed block (replay.ts) is only this. */
export type Drawn = Omit<Block, "workspace_id" | "created_at" | "updated_at">;

/** What a student can change about a block that is on their canvas. */
export type BlockPatch = Partial<Pick<Block, "x" | "y" | "w" | "h" | "z" | "title" | "body">>;

/** The kinds that can be copied onto another canvas: 0079 says why the others can't. */
export const isCopyable = (kind: BlockKind) => kind === "doc" || kind === "note" || kind === "link";

/** Somebody a canvas is shared with, or whose canvas is: as much of them as a student may know. */
export interface Classmate {
  id: string;
  name: string;
}

/** A picture kept of a shared tab. */
export interface Shot {
  id: string;
  block_id: string;
  taken_at: string;
  /** Where its file is in the bucket. */
  path: string;
  width: number;
  height: number;
}

export interface AiMessage {
  id: number;
  block_id: string;
  role: "user" | "assistant";
  content: string;
  /** Which model answered; null on a prompt. */
  model: string | null;
  created_at: string;
}
