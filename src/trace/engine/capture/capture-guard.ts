// SYNCED from calebynhan/collage-trace@ac9c0aecaa06:web/lib/capture/capture-guard.ts
// Do not edit here. Change it in collage-trace, pass its evals, then run
// scripts/sync-trace-engine.mjs. manifest.test.ts fails on a hand edit.
// Guards against recording a chat wrongly because claude.ai changed how it
// sends chats. Collage Capture reads claude.ai's internal endpoints, which are
// undocumented and can change without notice (docs/DECISIONS.md). A change in
// their shape must never turn into a misleading entry on the trail, such as
// "every message of this chat went missing" or a second copy of every message
// under new ids. Pure and isomorphic: the extension uses `noReadableText`
// before keeping a chat, and the server runs `suspiciousChange` on every
// automatic recording (POST /api/capture/commit).
//
// When a check fails nothing is recorded. The extension keeps the chat in the
// browser, marked "needs a look", and it shows on Import: if the student
// looks at it and ticks it, it is recorded as they saw it (the Import path is
// the student's own decision, so the guard does not run there).
import type { ConversationDiff } from './diff';
import type { NormalizedConversation } from './normalize';

export const GUARD_REASONS = ['no_messages', 'ids_changed', 'mass_change', 'no_text'] as const;
export type GuardReason = (typeof GUARD_REASONS)[number];

/** A message that is only placeholders, e.g. "[Image]" or "[some_new_block]", has no readable text. */
const PLACEHOLDERS_ONLY = /^\s*(?:\[[^\]\n]{1,120}\]\s*)*$/;

export function hasReadableText(text: string): boolean {
  return !PLACEHOLDERS_ONLY.test(text);
}

/** True when the chat has messages but not one of them has readable text. */
export function noReadableText(conversation: NormalizedConversation): boolean {
  return conversation.messages.length > 0 && !conversation.messages.some((m) => hasReadableText(m.text));
}

/**
 * Whether a change to an already recorded chat looks like a format change on
 * claude.ai's side rather than something the student did:
 * - no_messages: it had messages and now has none;
 * - ids_changed: none of the messages recorded before is there any more
 *   (at least two were recorded), which is what new message ids look like;
 * - mass_change: more than half of the recorded messages still there now have
 *   different text (at least two still there); editing on claude.ai makes new
 *   messages with new ids, so the same id with new text is rare;
 * - no_text: not one message has readable text.
 */
export function suspiciousChange(
  conversation: NormalizedConversation,
  recorded: Record<string, string>,
  diff: Pick<ConversationDiff, 'changedIds' | 'textHashes'>,
): GuardReason | null {
  const recordedIds = Object.keys(recorded);
  if (recordedIds.length > 0 && conversation.messages.length === 0) return 'no_messages';
  const stillThere = recordedIds.filter((id) => id in diff.textHashes).length;
  if (recordedIds.length >= 2 && stillThere === 0) return 'ids_changed';
  if (stillThere >= 2 && diff.changedIds.length * 2 > stillThere) return 'mass_change';
  if (noReadableText(conversation)) return 'no_text';
  return null;
}

/** Plain words for the student. Names the chat, so it stays in the browser; the scan report Collage stores uses a version without titles. */
export function guardMessage(reason: GuardReason, title: string | null): string {
  const chat = title ? `“${title}”` : 'A chat';
  const what = {
    no_messages: 'came back from claude.ai with no messages',
    ids_changed: 'came back from claude.ai with none of the messages recorded before',
    mass_change: 'came back from claude.ai with most of its recorded messages changed',
    no_text: 'came back from claude.ai without any readable text',
  }[reason];
  return `${chat} ${what}, so nothing was recorded.`;
}
