// A student's workspace on a project (0074): a canvas of blocks, and the
// messages of the Claude chats on it. A shared tab (0078) keeps pictures.

export const BLOCK_KINDS = ["chat", "tab", "doc", "note", "link"] as const;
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
  /** A doc's or note's text, or a link's address. Always "" on a chat or a shared tab. */
  body: string;
  created_at: string;
  /** Moves on every change but bringing to the front, and on every turn of a chat. */
  updated_at: string;
}

/** As much of a block as it takes to draw one. A replayed block (replay.ts) is only this. */
export type Drawn = Omit<Block, "workspace_id" | "created_at" | "updated_at">;

/** What a student can change about a block that is on their canvas. */
export type BlockPatch = Partial<Pick<Block, "x" | "y" | "w" | "h" | "z" | "title" | "body">>;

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
