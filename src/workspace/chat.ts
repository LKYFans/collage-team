// What the browser and /api/workspace-chat say to each other about one turn of
// a Claude chat on a workspace.

import type { AiMessage } from "./types";

/** The longest prompt a chat takes. */
export const MAX_PROMPT = 20_000;

export interface ChatRequest {
  blockId: string;
  /** The visit it was sent on, for the ledger. */
  session: string;
  prompt: string;
}

export type ChatResponse =
  /** The turn as it was recorded: the prompt, then the reply. */
  | { ok: true; messages: AiMessage[] }
  | { ok: false; error: string };
