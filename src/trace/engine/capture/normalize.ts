// SYNCED from calebynhan/collage-trace@ac9c0aecaa06:web/lib/capture/normalize.ts
// Do not edit here. Change it in collage-trace, pass its evals, then run
// scripts/sync-trace-engine.mjs. manifest.test.ts fails on a hand edit.
// The shape every capture path (export upload, Compliance API) produces, and
// the hashes computed over it. Isomorphic: runs in the browser (import page)
// and on the server, using WebCrypto so both compute identical hashes.
import { canonical } from '../ledger/canonical';
import { sanitizeText } from '../ledger/sanitize';

export interface NormalizedMessage {
  claude_message_id: string;
  sender: 'human' | 'assistant';
  /** ISO 8601 (milliseconds, UTC) as Claude reported it. */
  created_at: string;
  text: string;
}

export interface NormalizedConversation {
  claude_conversation_id: string;
  title: string | null;
  claude_project_id: string | null;
  messages: NormalizedMessage[];
}

export async function sha256HexAsync(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** snapshot_sha256 = sha256(canonical(normalized conversation)). */
export function snapshotSha256(conversation: NormalizedConversation): Promise<string> {
  return sha256HexAsync(canonical(conversation));
}

/** Hash of one message's text, kept in conversations.recorded_messages. */
export function messageTextSha256(message: NormalizedMessage): Promise<string> {
  return sha256HexAsync(message.text);
}

export function normalizeTime(value: unknown): string {
  if (typeof value !== 'string' || !value) return new Date(0).toISOString();
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : new Date(ms).toISOString();
}

export function cleanText(value: string): string {
  return sanitizeText(value.replace(/\r\n?/g, '\n'));
}

export function sortMessages(messages: NormalizedMessage[]): NormalizedMessage[] {
  return messages
    .map((m, i) => ({ m, i }))
    .sort((a, b) => a.m.created_at.localeCompare(b.m.created_at) || a.i - b.i)
    .map(({ m }) => m);
}

export function firstAndLast(conversation: NormalizedConversation): { first: string | null; last: string | null } {
  return { first: conversation.messages[0]?.created_at ?? null, last: conversation.messages.at(-1)?.created_at ?? null };
}
