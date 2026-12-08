// The student's capture path on the dev database: the chats they ticked in a
// claude.ai export go on their record, and the ones they said no to are
// remembered by id only.
//
// The browser does the reading: the export is parsed, suggested and compared
// with the record before anything is sent (compareToRecord, collage-trace's
// guard). Only ticked chats that pass the guard reach the database, through
// two functions that act as the signed-in student (0066):
//   record_progress_export(team, via, chats)    append-only; never overwrites
//   exclude_progress_conversations(team, ids)   refuses a chat already recorded
// Neither lets a student write to another team or another student's record.
//
//   createSupabaseCapture()                      the app's signed-in client
//   createSupabaseCapture({ client })            tests: a signed-in client

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabase } from "@/lib/supabaseClient";
import { dbError, selectAll, selectAllIn } from "@/checkins/data";
import {
  CaptureError,
  compareToRecord,
  type CaptureState,
  type ImportOutcome,
  type ImportResult,
  type ImportedChat,
  type RecordedChat,
  type StudentCapture,
} from "../capture";
import { TraceAccessError } from "../data";
import type { CaptureSource } from "../registry";
import { guarded } from "./rows";
import { signedInStudent, type Me } from "./student";

export interface SupabaseCaptureOptions {
  /** The signed-in client. Default: the app's. */
  client?: () => SupabaseClient;
  /**
   * Which enrolment (a students.id), for someone on more than one course.
   * null: the identity isn't a student (staff), and every method refuses.
   */
  studentId?: string | null;
}

/** What record_progress_export says it did with one chat. */
interface RecordedRow {
  claude_conversation_id: string;
  chat_id: string;
  outcome: Exclude<ImportOutcome, "refused">;
  added: number;
  changed: number;
  missing: number;
}

/** One chat as record_progress_export reads it. */
interface ExportChatArg {
  claude_conversation_id: string;
  title: string;
  started_at: string;
  messages: { claude_message_id: string; role: "student" | "claude"; sent_at: string; text: string }[];
}

/** Keep each call well under the API's request size and the function's 500-chat cap. */
// One export can be split over several calls. Each call is one transaction,
// but the calls together are not: if a later one fails, the earlier ones stay
// recorded. That is safe: re-uploading adds only what is missing, and the
// upload screen re-reads the record after a failure, so the saved chats show
// as on the record and the rest can be saved again.
const MAX_CHATS_PER_CALL = 50;
const MAX_CHARS_PER_CALL = 2_000_000;
const MAX_EXCLUDES_PER_CALL = 1000;

/** The database's refusals, in the words a student should read. */
function refusalOf(error: { message: string }): Error {
  const m = error.message;
  if (/only add chats to your own team/i.test(m)) return new TraceAccessError("You can only add chats to your own team.");
  if (/already on your record|on your record for another team|needs at least one message|needs its claude\.ai id|needs its messages/i.test(m)) {
    return new CaptureError(m.endsWith(".") ? m : `${m}.`);
  }
  return dbError(error);
}

function argOf(chat: ImportedChat): ExportChatArg {
  return {
    claude_conversation_id: chat.claudeConversationId,
    title: chat.title,
    started_at: chat.startedAt,
    messages: chat.messages.map((m) => ({ claude_message_id: m.claudeMessageId, role: m.role, sent_at: m.sentAt, text: m.text })),
  };
}

/** Consecutive batches under both limits; a chat larger than the size limit goes alone. */
function batches(chats: ImportedChat[]): ImportedChat[][] {
  const out: ImportedChat[][] = [];
  let cur: ImportedChat[] = [];
  let size = 0;
  for (const c of chats) {
    const n = c.messages.reduce((t, m) => t + m.text.length, c.title.length);
    if (cur.length && (cur.length >= MAX_CHATS_PER_CALL || size + n > MAX_CHARS_PER_CALL)) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(c);
    size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

export function createSupabaseCapture(opts: SupabaseCaptureOptions = {}): StudentCapture {
  const db = opts.client ?? requireSupabase;
  let me: Promise<Me> | null = null;

  const NOT_STUDENT = "Only students add chats to their record.";

  function whoAmI(): Promise<Me> {
    if (opts.studentId === null) return Promise.reject(new TraceAccessError(NOT_STUDENT));
    me ??= signedInStudent(db(), opts.studentId, NOT_STUDENT).catch((e: unknown) => {
      me = null;
      throw e;
    });
    return me;
  }

  /** My chats from claude.ai that are on the record, with each message's id and hash. */
  async function recorded(m: Me): Promise<RecordedChat[]> {
    const chats = await selectAll<{ id: string; claude_conversation_id: string }>((from, to) =>
      db()
        .from("progress_chats")
        .select("id,claude_conversation_id")
        .eq("student_id", m.student.id)
        .eq("decision", "include")
        .not("claude_conversation_id", "is", null)
        .order("started_at")
        .order("id")
        .range(from, to),
    );
    if (chats.length === 0) return [];
    const messages = await selectAllIn<{ chat_id: string; claude_message_id: string; content_hash: string }>(
      chats.map((c) => c.id),
      (ids, from, to) =>
        db()
          .from("progress_messages")
          .select("chat_id,claude_message_id,content_hash")
          .in("chat_id", ids)
          .not("claude_message_id", "is", null)
          .order("chat_id")
          .order("position")
          .range(from, to),
    );
    const byChat = new Map<string, RecordedChat["messages"]>();
    for (const x of messages) {
      const list = byChat.get(x.chat_id) ?? [];
      list.push({ claudeMessageId: x.claude_message_id, contentHash: x.content_hash });
      byChat.set(x.chat_id, list);
    }
    return chats.map((c) => ({ claudeConversationId: c.claude_conversation_id, chatId: c.id, messages: byChat.get(c.id) ?? [] }));
  }

  async function excluded(m: Me): Promise<string[]> {
    const rows = await selectAll<{ claude_conversation_id: string }>((from, to) =>
      db()
        .from("progress_excluded_conversations")
        .select("claude_conversation_id")
        .eq("student_id", m.student.id)
        .order("excluded_at")
        .order("claude_conversation_id")
        .range(from, to),
    );
    return rows.map((r) => r.claude_conversation_id);
  }

  return {
    captureState: () =>
      guarded(async (): Promise<CaptureState> => {
        const m = await whoAmI();
        const [rec, ex] = await Promise.all([recorded(m), excluded(m)]);
        return { recorded: rec, excluded: ex };
      }),

    includeChats: (via: CaptureSource, chats: ImportedChat[]) =>
      guarded(async (): Promise<ImportResult[]> => {
        const m = await whoAmI();
        const ids = chats.map((c) => c.claudeConversationId);
        if (new Set(ids).size !== ids.length) throw new CaptureError("The same chat was sent twice in one upload.");
        if (chats.length === 0) return [];

        // Decide in the browser what the guard refuses; those are never sent.
        const onRecord = new Map((await recorded(m)).map((r) => [r.claudeConversationId, r]));
        const results = new Map<string, ImportResult>();
        const send: ImportedChat[] = [];
        for (const chat of chats) {
          const rec = onRecord.get(chat.claudeConversationId);
          const cmp = await compareToRecord(chat, rec);
          if (cmp.outcome === "refused") {
            results.set(chat.claudeConversationId, {
              claudeConversationId: chat.claudeConversationId,
              chatId: rec?.chatId ?? null,
              outcome: "refused",
              added: 0,
              changed: 0,
              ...(cmp.refusedFor ? { refusedFor: cmp.refusedFor } : {}),
            });
          } else {
            send.push(chat);
          }
        }

        for (const batch of batches(send)) {
          const { data, error } = await db().rpc("record_progress_export", { team: m.team.id, via, chats: batch.map(argOf) });
          if (error) throw refusalOf(error);
          for (const r of (data ?? []) as RecordedRow[]) {
            results.set(r.claude_conversation_id, {
              claudeConversationId: r.claude_conversation_id,
              chatId: r.chat_id,
              outcome: r.outcome,
              added: r.added,
              changed: r.changed + r.missing,
            });
          }
        }
        return chats.map((c) => {
          const r = results.get(c.claudeConversationId);
          if (!r) throw new Error(`The database did not report on chat ${c.claudeConversationId}.`);
          return r;
        });
      }),

    excludeChats: (claudeConversationIds: string[]) =>
      guarded(async (): Promise<void> => {
        const m = await whoAmI();
        const ids = [...new Set(claudeConversationIds)];
        if (ids.length === 0) return;
        // The database refuses these too; checking first means a long list is
        // all-or-nothing even when it takes more than one call.
        const onRecord = new Set((await recorded(m)).map((r) => r.claudeConversationId));
        if (ids.some((id) => onRecord.has(id))) throw new CaptureError("That chat is already on your record. Redact messages in it instead.");
        for (let i = 0; i < ids.length; i += MAX_EXCLUDES_PER_CALL) {
          const { error } = await db().rpc("exclude_progress_conversations", { team: m.team.id, ids: ids.slice(i, i + MAX_EXCLUDES_PER_CALL) });
          if (error) throw refusalOf(error);
        }
      }),
  };
}
