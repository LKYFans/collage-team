// Began as calebynhan/collage-trace@2f2e4fe2dce8:web/lib/capture/capture-rules.ts (9 Dec).
// Since 9 Dec this copy is the original: change it here, in a PR that keeps
// the engine's golden tests green (engine/README.md).
// What Collage Capture may do with a chat it found on claude.ai. Pure, shared
// by the extension (to decide what to fetch and send) and the server (which
// enforces the same rule again before anything reaches the ledger).
//
// The rule (CLAUDE.md rule 4: nothing reaches the ledger without the student's decision):
// - a chat the student left out is never fetched;
// - a chat the student included has its new messages recorded (the same as re-uploading an export);
// - a new chat is recorded only if the student switched on "record new chats in
//   my team's Claude Project" in the extension, it is in that project, and
//   nothing in what the student wrote looks personal;
// - everything else waits, in the student's own browser, for the student to tick or untick it in Collage.
import { personalHits } from '../classify/rules';
import type { NormalizedConversation } from './normalize';

export type Decision = 'include' | 'exclude' | null;

/** conversations.student_decision as stored (text column). */
export function asDecision(value: string | null): Decision {
  return value === 'include' || value === 'exclude' ? value : null;
}

export interface StoredDecision {
  claude_conversation_id: string;
  decision: Decision;
  message_count: number;
}

export interface AutoSettings {
  auto_include_project: boolean;
  claude_project_id: string | null;
}

export type FetchPlan = 'skip_excluded' | 'skip_unchanged' | 'fetch';

/** Before fetching a chat's messages. `seenUpdatedAt` is what the extension saw last time. */
export function planFetch(updatedAt: string | null, stored: StoredDecision | undefined, seenUpdatedAt: string | undefined): FetchPlan {
  if (stored?.decision === 'exclude') return 'skip_excluded';
  if (seenUpdatedAt && updatedAt && seenUpdatedAt === updatedAt) return 'skip_unchanged';
  return 'fetch';
}

export type AfterFetch = 'record' | 'auto_record' | 'hold_personal' | 'wait' | 'skip_excluded';

export function decideAfterFetch(conv: NormalizedConversation, stored: StoredDecision | undefined, settings: AutoSettings): AfterFetch {
  if (stored?.decision === 'exclude') return 'skip_excluded';
  if (stored?.decision === 'include') return 'record';
  const inProject = settings.auto_include_project && settings.claude_project_id !== null && conv.claude_project_id === settings.claude_project_id;
  if (!inProject) return 'wait';
  return personalHits({ title: conv.title, messages: conv.messages }).length > 0 ? 'hold_personal' : 'auto_record';
}

export interface ScanCounts {
  /** Chats listed on claude.ai (since the start date). */
  chats_seen: number;
  /** Chats whose messages were fetched because they were new or changed. */
  fetched: number;
  /** Chats with something recorded in this scan, and the events appended. */
  recorded_chats: number;
  new_events: number;
  /** New chats recorded by the standing "team Claude Project" choice. */
  auto_recorded: number;
  /** Chats waiting in the browser for the student to decide (after this scan). */
  waiting: number;
  /** Of those, chats in the team's project held back because they look personal. */
  held_personal: number;
  /** Of those, chats held back because what claude.ai sent looked wrong (capture-guard.ts). */
  needs_check: number;
  errors: number;
}

export const EMPTY_COUNTS: ScanCounts = {
  chats_seen: 0,
  fetched: 0,
  recorded_chats: 0,
  new_events: 0,
  auto_recorded: 0,
  waiting: 0,
  held_personal: 0,
  needs_check: 0,
  errors: 0,
};
