// StudentCapture over the in-memory fixture store: the reference the Supabase
// adapter is checked against (runStudentCaptureContract). Pass the same `store`
// to createFixtureTraceData to see what an upload did to the Progress and
// Chats screens, as with one database.

import {
  CaptureError,
  compareToRecord,
  type CaptureState,
  type ImportResult,
  type ImportedChat,
  type RecordedChat,
  type StudentCapture,
} from "./capture";
import { TraceAccessError } from "./data";
import { FIXTURE_NOW, fixtureStore, type RawChat, type RawStore } from "./fixture";
import type { TraceIdentity } from "./fixtureAdapter";
import type { CaptureSource } from "./registry";

export interface FixtureCaptureOptions {
  now?: string;
  store?: RawStore;
}

export function createFixtureCapture(as: TraceIdentity, opts: FixtureCaptureOptions = {}): StudentCapture {
  const now = opts.now ?? FIXTURE_NOW;
  const store: RawStore = opts.store ?? fixtureStore();
  const excluded = (store.excludedConversations ??= []);

  const myTeam = () => {
    if (as.role !== "student") throw new TraceAccessError("Only students add chats to their record.");
    const t = store.teams.find((x) => x.members.some((p) => p.id === as.personId));
    if (!t) throw new TraceAccessError("You're not on a team yet.");
    return t;
  };
  /** The student's own chats from claude.ai that are on the record. */
  const recordedChats = (): RawChat[] =>
    store.chats.filter((c) => c.authorId === as.personId && c.decision === "include" && c.claudeConversationId);
  const recordedOf = (c: RawChat): RecordedChat => ({
    claudeConversationId: c.claudeConversationId!,
    chatId: c.id,
    messages: c.parts.flatMap((p) => p.messages).flatMap((m) => (m.claudeMessageId && m.contentHash ? [{ claudeMessageId: m.claudeMessageId, contentHash: m.contentHash }] : [])),
  });
  const myExcluded = () => excluded.filter((x) => x.studentId === as.personId).map((x) => x.claudeConversationId);
  const unexclude = (id: string) => {
    for (let i = excluded.length - 1; i >= 0; i--) if (excluded[i].studentId === as.personId && excluded[i].claudeConversationId === id) excluded.splice(i, 1);
  };

  return {
    async captureState(): Promise<CaptureState> {
      myTeam();
      return { recorded: recordedChats().map(recordedOf), excluded: myExcluded() };
    },

    async includeChats(via: CaptureSource, chats: ImportedChat[]): Promise<ImportResult[]> {
      const team = myTeam();
      const ids = chats.map((c) => c.claudeConversationId);
      if (new Set(ids).size !== ids.length) throw new CaptureError("The same chat was sent twice in one upload.");
      const results: ImportResult[] = [];
      for (const chat of chats) {
        const existing = recordedChats().find((c) => c.claudeConversationId === chat.claudeConversationId);
        const cmp = await compareToRecord(chat, existing && recordedOf(existing));
        const base = { claudeConversationId: chat.claudeConversationId, added: 0, changed: cmp.changedIds.length + cmp.missingIds.length };
        if (cmp.outcome === "refused") {
          results.push({ ...base, chatId: existing?.id ?? null, outcome: "refused", changed: 0, refusedFor: cmp.refusedFor ?? undefined });
          continue;
        }
        const byId = new Map(chat.messages.map((m) => [m.claudeMessageId, m]));
        const target: RawChat = existing ?? {
          id: `x-${as.personId}-${chat.claudeConversationId}`,
          teamId: team.id,
          authorId: as.personId,
          title: chat.title,
          decision: "include",
          sourceIds: [],
          parts: [],
          verifies: true,
          claudeConversationId: chat.claudeConversationId,
        };
        if (!existing) store.chats.push(target);
        if (cmp.newIds.length) {
          target.parts.push({
            capturedAt: now,
            via,
            messages: cmp.newIds.map((id) => {
              const m = byId.get(id)!;
              return { id: `${target.id}:${id}`, role: m.role, at: m.sentAt, text: m.text, redactedAt: null, claudeMessageId: id, contentHash: cmp.textHashes[id] };
            }),
          });
        }
        // The record is never overwritten; the chat shows that claude.ai's copy differs.
        if (cmp.outcome === "changed") target.verifies = false;
        unexclude(chat.claudeConversationId);
        results.push({ ...base, chatId: target.id, outcome: cmp.outcome, added: cmp.newIds.length });
      }
      return results;
    },

    async excludeChats(claudeConversationIds: string[]): Promise<void> {
      myTeam();
      const onRecord = new Set(recordedChats().map((c) => c.claudeConversationId));
      const clash = claudeConversationIds.find((id) => onRecord.has(id));
      if (clash) throw new CaptureError("That chat is already on your record. Redact messages in it instead.");
      const have = new Set(myExcluded());
      for (const id of claudeConversationIds) {
        if (have.has(id)) continue;
        have.add(id);
        excluded.push({ studentId: as.personId, claudeConversationId: id });
      }
    },
  };
}
