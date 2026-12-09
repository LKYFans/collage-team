// Capture: how a student puts chats with Claude on their record. A separate,
// write-side interface, so TraceData stays read-only (like TraceAssistant).
//
// Every capture path (a claude.ai export upload today; Collage Capture and
// Claude for Education's Compliance API later) ends in StudentCapture with its
// own `via`. The rules, held by runStudentCaptureContract for every adapter:
//   - only what the student ticked is sent; nothing is recorded without that;
//   - an excluded conversation is remembered by its id only, never its content;
//   - the record is append-only: a re-upload adds only messages with new ids,
//     a message whose text differs on claude.ai is never overwritten (the chat
//     shows as changed), and a redacted message stays redacted;
//   - a change that looks like claude.ai's format changing, not the student,
//     is refused and writes nothing (the engine's capture guard), as is a
//     chat with no readable text.
// One difference from collage-trace's ledger: there a changed message is
// appended again with "changed": true; here it is only counted and the chat
// shows as changed (ChatThread has no place for a second version yet).
// Parsing, hashing, the diff and the guard live in ./engine. They began as
// collage-trace's, so a re-upload is recorded the way collage-trace records it.

import { diffConversation } from "./engine/capture/diff";
import { suspiciousChange, type GuardReason } from "./engine/capture/capture-guard";
import type { NormalizedConversation } from "./engine/capture/normalize";
import type { CaptureSource } from "./registry";
import type { IsoTime } from "./types";

export { parseClaudeExport, ExportError, MAX_EXPORT_BYTES, type ParsedExport, type ExportProject } from "./engine/capture/claude-export";
export { guardMessage, GUARD_REASONS, type GuardReason } from "./engine/capture/capture-guard";
export { messageTextSha256 } from "./engine/capture/normalize";
export type { NormalizedConversation } from "./engine/capture/normalize";
export { classifyByRules, personalHits } from "./engine/classify/rules";
export type { Classification, Label as ChatLabel } from "./engine/classify/types";

export interface ImportedMessage {
  /** claude.ai's own message id: what makes a re-upload append-only. */
  claudeMessageId: string;
  role: "student" | "claude";
  sentAt: IsoTime;
  /** Exactly as it will be stored and hashed (normalized by the parser). */
  text: string;
}

export interface ImportedChat {
  claudeConversationId: string;
  title: string;
  startedAt: IsoTime;
  messages: ImportedMessage[];
}

/** A chat already on the student's record, as captureState reports it. */
export interface RecordedChat {
  claudeConversationId: string;
  chatId: string;
  /** contentHash = sha256 hex of the text as recorded (messageTextSha256); kept through redaction. */
  messages: { claudeMessageId: string; contentHash: string }[];
}

export interface CaptureState {
  /** The signed-in student's own recorded chats that came from claude.ai. */
  recorded: RecordedChat[];
  /** Conversation ids the student said no to before: unticked on every later upload. Ids only. */
  excluded: string[];
}

/**
 * new: not on the record yet. grew: new messages only. unchanged: nothing to add.
 * changed: claude.ai's copy differs from the record (edited or missing messages);
 * new messages are still added, the record is never overwritten.
 * refused: looks like a format change on claude.ai's side; nothing written.
 */
export type ImportOutcome = "new" | "grew" | "unchanged" | "changed" | "refused";

export interface ImportResult {
  claudeConversationId: string;
  /** The chat on the record; null when refused before it was ever recorded. */
  chatId: string | null;
  outcome: ImportOutcome;
  /** Messages appended by this call. */
  added: number;
  /** Recorded messages whose text differs on claude.ai or that claude.ai no longer has. */
  changed: number;
  refusedFor?: GuardReason;
}

export interface StudentCapture {
  captureState(): Promise<CaptureState>;
  /** Only the chats the student ticked. Recorded as included, append-only, as one captured part per chat per call. */
  includeChats(via: CaptureSource, chats: ImportedChat[]): Promise<ImportResult[]>;
  /** Remembers the ids only. Refused (CaptureError) for a chat already on the record: redact instead. */
  excludeChats(claudeConversationIds: string[]): Promise<void>;
}

/** A capture write the rules don't allow (not an access problem). */
export class CaptureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CaptureError";
  }
}

/** The longest message the record keeps (progress_messages.body allows 200,000 characters). */
export const MAX_MESSAGE_CHARS = 200_000;

/**
 * A message as the record keeps it: whole, or, if longer than the record allows, its start and a note saying it
 * was cut. Always the same for the same text, so a cut message reads as unchanged the next time it is captured.
 */
export function keptText(text: string): string {
  if (text.length <= MAX_MESSAGE_CHARS) return text;
  const count = String(text.length).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const note = `\n\n[Cut here: this message had ${count} characters, more than Collage keeps. The start of it is above.]`;
  let end = MAX_MESSAGE_CHARS - note.length;
  // Don't split a character that takes two UTF-16 units (an emoji, say).
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end) + note;
}

/** The engine parser's conversation as Trace's ImportedChat. */
export function importedChatOf(c: NormalizedConversation): ImportedChat {
  return {
    claudeConversationId: c.claude_conversation_id,
    title: c.title?.trim() || "Untitled chat",
    startedAt: c.messages[0]?.created_at ?? new Date(0).toISOString(),
    messages: c.messages.map((m) => ({
      claudeMessageId: m.claude_message_id,
      role: m.sender === "human" ? "student" : "claude",
      sentAt: m.created_at,
      text: keptText(m.text),
    })),
  };
}

function normalizedOf(chat: ImportedChat): NormalizedConversation {
  return {
    claude_conversation_id: chat.claudeConversationId,
    title: chat.title,
    claude_project_id: null,
    messages: chat.messages.map((m) => ({
      claude_message_id: m.claudeMessageId,
      sender: m.role === "student" ? "human" : "assistant",
      created_at: m.sentAt,
      text: m.text,
    })),
  };
}

export interface RecordComparison {
  outcome: ImportOutcome;
  /** Messages to append, in upload order. */
  newIds: string[];
  /** Recorded messages whose text differs now. Never overwritten. */
  changedIds: string[];
  /** Recorded messages claude.ai no longer has. Kept. */
  missingIds: string[];
  refusedFor: GuardReason | null;
  /** sha256 of each uploaded message's text, by claude message id. */
  textHashes: Record<string, string>;
}

/** What including `chat` would do to the record. Pure apart from hashing; adapters write exactly newIds. */
export async function compareToRecord(chat: ImportedChat, recorded: RecordedChat | undefined): Promise<RecordComparison> {
  const conv = normalizedOf(chat);
  const before = Object.fromEntries((recorded?.messages ?? []).map((m) => [m.claudeMessageId, m.contentHash]));
  const diff = await diffConversation(conv, before, null);
  const base = { newIds: diff.newIds, changedIds: diff.changedIds, missingIds: diff.missingIds, textHashes: diff.textHashes };
  // Unlike collage-trace's Import screen, Trace runs the guard on every path:
  // a part per upload is what faculty read, so a re-keyed or unreadable chat
  // must not land there as if the student had written it.
  const guard = !recorded && conv.messages.length === 0 ? "no_messages" : suspiciousChange(conv, before, diff);
  if (guard) return { ...base, newIds: [], outcome: "refused", refusedFor: guard };
  if (!recorded) return { ...base, outcome: "new", refusedFor: null };
  const outcome: ImportOutcome = diff.changedIds.length || diff.missingIds.length ? "changed" : diff.newIds.length ? "grew" : "unchanged";
  return { ...base, outcome, refusedFor: null };
}
