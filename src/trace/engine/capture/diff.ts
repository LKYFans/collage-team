// SYNCED from calebynhan/collage-trace@ac9c0aecaa06:web/lib/capture/diff.ts
// Do not edit here. Change it in collage-trace, pass its evals, then run
// scripts/sync-trace-engine.mjs. manifest.test.ts fails on a hand edit.
// What changed in a conversation since it was last recorded. Isomorphic: the
// import page uses `reviewStatus` to show new / grew / unchanged / excluded,
// and the server uses `diffConversation` to decide exactly what to append.
import { messageTextSha256, type NormalizedConversation, snapshotSha256 } from './normalize';

export type ReviewStatus = 'new' | 'grew' | 'changed' | 'unchanged' | 'excluded';

/** What the server keeps about a conversation (conversations row). */
export interface StoredConversation {
  claude_conversation_id: string;
  student_decision: 'include' | 'exclude' | null;
  latest_snapshot_hash: string | null;
  message_count: number;
  relevance: 'on_task' | 'off_task' | 'personal' | null;
}

/** Status shown on the review screen, from the light row the page loads. */
export function reviewStatus(conversation: NormalizedConversation, snapshot: string, stored: StoredConversation | undefined): ReviewStatus {
  if (!stored || stored.student_decision === null) return 'new';
  if (stored.student_decision === 'exclude') return 'excluded';
  if (!stored.latest_snapshot_hash) return 'new';
  if (stored.latest_snapshot_hash === snapshot) return 'unchanged';
  return conversation.messages.length > stored.message_count ? 'grew' : 'changed';
}

export interface ConversationDiff {
  snapshotSha256: string;
  /** message id -> sha256 of its text, for every message in this upload. */
  textHashes: Record<string, string>;
  newIds: string[];
  changedIds: string[];
  missingIds: string[];
  /** False when the conversation is exactly as last recorded. */
  hasChanges: boolean;
}

/** Exact diff against the recorded message ids and text hashes (EVENT_CONTRACT.md, re-upload rules). */
export async function diffConversation(
  conversation: NormalizedConversation,
  recorded: Record<string, string>,
  latestSnapshotHash: string | null,
): Promise<ConversationDiff> {
  const snapshot = await snapshotSha256(conversation);
  const textHashes: Record<string, string> = {};
  const newIds: string[] = [];
  const changedIds: string[] = [];
  for (const m of conversation.messages) {
    const h = await messageTextSha256(m);
    textHashes[m.claude_message_id] = h;
    const before = recorded[m.claude_message_id];
    if (before === undefined) newIds.push(m.claude_message_id);
    else if (before !== h) changedIds.push(m.claude_message_id);
  }
  const missingIds = Object.keys(recorded).filter((id) => !(id in textHashes)).sort();
  return { snapshotSha256: snapshot, textHashes, newIds, changedIds, missingIds, hasChanges: snapshot !== latestSnapshotHash };
}
