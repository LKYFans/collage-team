// Reads for the Progress tab and the chat reader (0064), and the one write a
// student makes: redacting a message in a chat of their own.
//
// Straight to the tables, under RLS: a team's members and its course's staff
// read its trail, and nobody else gets a row back. Message TEXT is read only
// for the one chat open in the reader; the timeline needs counts and dates, and
// a page that never asks for a body can't leak one.

import { requireSupabase } from "@/lib/supabaseClient";
import { dbError, selectAll, selectAllIn } from "@/checkins/data";
import type {
  Chat,
  ChatSourceLink,
  ChatTranscript,
  Message,
  MessageStub,
  Milestone,
  MilestoneMark,
  ProgressProject,
  ProgressTerm,
  Source,
  SourceAuthor,
  Trail,
  Upload,
} from "./types";

const db = () => requireSupabase();

/** A database without 0064: the tables aren't there. */
export class ProgressNotInstalledError extends Error {
  constructor() {
    super(
      "This database has no Progress tables yet. Progress is in testing: run " +
        "supabase/migrations/0064_progress_and_chats.sql on a dev copy, not the live project.",
    );
    this.name = "ProgressNotInstalledError";
  }
}

const TABLES = /\bprogress_[a-z_]+\b/;
const MISSING = /does not exist|schema cache|could not find/i;

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    if (TABLES.test(m) && MISSING.test(m)) throw new ProgressNotInstalledError();
    throw e;
  }
}

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw dbError(res.error);
  return res.data as T;
}

const STUB = "id,chat_id,upload_id,position,role,sent_at,redacted_at";

function asAuthors(v: unknown): SourceAuthor[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((a) => {
      const o = (a ?? {}) as Record<string, unknown>;
      const family = typeof o.family === "string" ? o.family.trim() : "";
      const initials = typeof o.initials === "string" && o.initials.trim() ? o.initials.trim() : null;
      return { family, initials };
    })
    .filter((a) => a.family);
}

const asSource = (row: Record<string, unknown>): Source => ({
  ...(row as unknown as Source),
  authors: asAuthors(row.authors),
  year: typeof row.year === "number" ? row.year : null,
});

/** Everything the Progress tab needs for one team, without a single message's text. */
export async function loadTrail(courseId: string, teamId: string): Promise<Trail> {
  return guarded(async () => {
    const [term, project, milestones, marks, sources, chats] = await Promise.all([
      db().from("progress_terms").select("*").eq("course_id", courseId).limit(1)
        .then((r) => (unwrap(r) as ProgressTerm[] | null)?.[0] ?? null),
      db().from("progress_projects").select("*").eq("team_id", teamId).limit(1)
        .then((r) => (unwrap(r) as ProgressProject[] | null)?.[0] ?? null),
      selectAll<Milestone>((from, to) =>
        db().from("progress_milestones").select("*").eq("course_id", courseId)
          .order("due_at").order("position").order("id").range(from, to)),
      selectAll<MilestoneMark>((from, to) =>
        db().from("progress_marks").select("*").eq("team_id", teamId)
          .order("milestone_id").range(from, to)),
      selectAll<Record<string, unknown>>((from, to) =>
        db().from("progress_sources").select("*").eq("team_id", teamId)
          .order("added_at").order("id").range(from, to)),
      selectAll<Chat>((from, to) =>
        db().from("progress_chats").select("*").eq("team_id", teamId)
          .order("started_at").order("id").range(from, to)),
    ]);
    const chatIds = chats.map((c) => c.id);
    const [uploads, messages, links] = await Promise.all([
      selectAllIn<Upload>(chatIds, (ids, from, to) =>
        db().from("progress_uploads").select("*").in("chat_id", ids)
          .order("captured_at").order("id").range(from, to)),
      selectAllIn<MessageStub>(chatIds, (ids, from, to) =>
        db().from("progress_messages").select(STUB).in("chat_id", ids)
          .order("chat_id").order("position").range(from, to)),
      selectAllIn<ChatSourceLink>(chatIds, (ids, from, to) =>
        db().from("progress_chat_sources").select("chat_id,source_id").in("chat_id", ids)
          .order("chat_id").order("source_id").range(from, to)),
    ]);
    return {
      term,
      project,
      milestones,
      marks,
      sources: sources.map(asSource),
      chats,
      uploads,
      messages,
      links,
    };
  });
}

/** One chat in full, for the reader: every upload in order, every message in each. */
export async function loadTranscript(chatId: string): Promise<ChatTranscript | null> {
  return guarded(async () => {
    const chat = (unwrap(
      await db().from("progress_chats").select("*").eq("id", chatId).limit(1),
    ) as Chat[] | null)?.[0];
    if (!chat) return null;
    const [uploads, messages] = await Promise.all([
      selectAll<Upload>((from, to) =>
        db().from("progress_uploads").select("*").eq("chat_id", chatId)
          .order("captured_at").order("id").range(from, to)),
      selectAll<Message>((from, to) =>
        db().from("progress_messages").select(`${STUB},body`).eq("chat_id", chatId)
          .order("position").range(from, to)),
    ]);
    return { chat, uploads, messages };
  });
}

/**
 * Redact one message in a chat of your own. Final: the text is erased in the
 * same statement that marks it. Returns when it was redacted.
 */
export async function redactMessage(messageId: string): Promise<string> {
  return guarded(async () => {
    const { data, error } = await db().rpc("redact_progress_message", { mid: messageId });
    if (error) throw dbError(error);
    return String(data);
  });
}
