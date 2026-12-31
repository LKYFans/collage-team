// Reads and writes for workspaces and their ledger (0074).
//
// Straight to the tables, under RLS: a student writes their own blocks, their
// team and the staff read them, and the ledger is read-only for everyone. What
// changes a block is logged by the database as it is written, so nothing here
// writes a ledger row for it. logEvent is for the few things that change no
// row: coming in, leaving, opening a block or a link.

import { selectAll, selectAllIn } from "@/checkins/data";
import { put, signedUrls } from "@/checkins/storage";
import { sendOnLeaving } from "@/lib/supabaseClient";
import type { Box } from "./canvas";
import { db, unwrap, unwrapWrite } from "./db";
import { readLedgerRow, type LedgerEvent, type LedgerRow } from "./ledger";
import { textsToRead, type Step } from "./replay";
import { loadSessionShots, type Seen } from "./tabShots";
import type { AiMessage, Block, BlockKind, BlockPatch, Classmate, Workspace } from "./types";

export { RefusedError, WorkspacesNotInstalledError } from "./db";

// --------------------------------------------------------- workspaces

/** One student's workspace on a project, or null when they haven't opened one. */
export async function loadWorkspace(projectId: string, studentId: string): Promise<Workspace | null> {
  return unwrap(
    await db().from("workspaces").select("*").eq("project_id", projectId).eq("student_id", studentId).maybeSingle(),
  ) as Workspace | null;
}

/** Accept that work here is recorded, which opens the signed-in student's workspace. */
export async function acceptRecording(projectId: string, session: string): Promise<Workspace> {
  return unwrap(await db().rpc("accept_recording", { pid: projectId, session })) as Workspace;
}

/** Everything on the row: naming copied_from_name would fail, and take the canvas with it, on a database without 0079. */
const BLOCK = "*";

/** The blocks on a canvas now, the removed ones left out. */
export function loadBlocks(workspaceId: string): Promise<Block[]> {
  return selectAll<Block>((from, to) =>
    db()
      .from("workspace_blocks")
      .select(BLOCK)
      .eq("workspace_id", workspaceId)
      .is("removed_at", null)
      .order("created_at")
      .order("id")
      .range(from, to),
  );
}

export interface NewBlock {
  kind: BlockKind;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

export async function addBlock(workspaceId: string, session: string, block: NewBlock): Promise<Block> {
  return unwrap(
    await db()
      .from("workspace_blocks")
      .insert({ ...block, workspace_id: workspaceId, session_id: session })
      .select(BLOCK)
      .single(),
  ) as Block;
}

export async function saveBlock(id: string, session: string, patch: BlockPatch): Promise<Block> {
  return unwrapWrite(
    await db().from("workspace_blocks").update({ ...patch, session_id: session }).eq("id", id).select(BLOCK).single(),
  ) as Block;
}

/** Off the canvas. The row stays, for the ledger; the database sets the time. */
export async function removeBlock(id: string, session: string): Promise<void> {
  const removed_at = new Date().toISOString();
  unwrap(await db().from("workspace_blocks").update({ removed_at, session_id: session }).eq("id", id).select("id").single());
}

/** Back onto the canvas, where and as it was: undoing a removal (0080). */
export async function restoreBlock(id: string, session: string): Promise<Block> {
  return unwrapWrite(
    await db().from("workspace_blocks").update({ removed_at: null, session_id: session }).eq("id", id).select(BLOCK).single(),
  ) as Block;
}

/** A stroke of the pen (0080): its box, and its line from the box's top left corner. */
export async function drawInk(workspaceId: string, session: string, box: Box, path: string): Promise<Block> {
  return unwrap(await db().rpc("draw_ink", { wid: workspaceId, session, x: box.x, y: box.y, w: box.w, h: box.h, path })) as Block;
}

/** Keep a picture for a doc (0080). Where it is in the bucket, which is what the doc holds. */
export async function addDocPicture(workspaceId: string, picture: Blob): Promise<string> {
  const path = `${workspaceId}/${crypto.randomUUID()}.${picture.type === "image/png" ? "png" : "jpg"}`;
  const failed = await put("doc-pictures", path, picture, picture.type);
  if (failed) throw new Error(failed.message);
  return path;
}

/** Links to show docs' pictures with, by where each is in the bucket. One that can't be read is left out. */
export async function signDocPictures(paths: string[]): Promise<Map<string, string>> {
  return (await signedUrls("doc-pictures", [...new Set(paths)])).urls;
}

/** Copy a block on somebody else's canvas onto the signed-in student's own for the same project. */
export async function copyBlock(id: string, session: string): Promise<Block> {
  return unwrap(await db().rpc("copy_block", { bid: id, session })) as Block;
}

/** A chat's messages, oldest first. `after` is the last one already in hand. */
export function loadMessages(blockId: string, after = 0): Promise<AiMessage[]> {
  return selectAll<AiMessage>((from, to) =>
    db().from("ai_messages").select("*").eq("block_id", blockId).gt("id", after).order("id").range(from, to),
  );
}

let watchers = 0;

/**
 * Calls back when the canvas changes, with the sitting that changed it, and
 * once each time it starts listening: anything that moved before that, or while
 * the connection was down, went unheard.
 */
export function watchBlocks(workspaceId: string, onChange: (session: string | null) => void): () => void {
  const channel = db().channel(`workspace:${workspaceId}:${++watchers}`);
  channel.on(
    "postgres_changes",
    { event: "*", schema: "public", table: "workspace_blocks", filter: `workspace_id=eq.${workspaceId}` },
    (change) => {
      const session = (change.new as { session_id?: unknown }).session_id;
      onChange(typeof session === "string" ? session : null);
    },
  );
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") onChange(null);
  });
  return () => {
    void db().removeChannel(channel);
  };
}

// ----------------------------------------------------------- sharing

/** Whom the student's own workspace is shared with, and who else in the class it could be. */
export async function loadClassmates(workspaceId: string): Promise<(Classmate & { shared: boolean })[]> {
  return unwrap(await db().rpc("workspace_classmates", { wid: workspaceId })) as (Classmate & { shared: boolean })[];
}

export async function shareWorkspace(workspaceId: string, studentId: string, session: string): Promise<void> {
  unwrap(await db().rpc("share_workspace", { wid: workspaceId, sid: studentId, session }));
}

export async function stopSharingWorkspace(workspaceId: string, studentId: string, session: string): Promise<void> {
  unwrap(await db().rpc("stop_sharing_workspace", { wid: workspaceId, sid: studentId, session }));
}

/** Whose workspaces on this project are shared with the signed-in student. Nobody's on a database without 0079. */
export async function loadSharedWithMe(projectId: string): Promise<Classmate[]> {
  const res = await db().rpc("shared_with_me", { pid: projectId });
  if (res.error?.code === "PGRST202") return [];
  return unwrap(res) as Classmate[];
}

/** Calls back when a workspace is shared with this student or taken back, and each time it starts listening. */
export function watchSharedWithMe(studentId: string, onChange: () => void): () => void {
  const channel = db().channel(`shared-with:${studentId}:${++watchers}`);
  channel.on(
    "postgres_changes",
    { event: "*", schema: "public", table: "workspace_shares", filter: `student_id=eq.${studentId}` },
    onChange,
  );
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") onChange();
  });
  return () => {
    void db().removeChannel(channel);
  };
}

// ----------------------------------------------------------- the ledger

type Reported = "session_started" | "session_ended" | "block_opened" | "block_closed" | "link_opened";

/** Report something that changed no row. The database takes only these. */
export async function logEvent(workspaceId: string, what: Reported, session: string, blockId?: string): Promise<void> {
  unwrap(await db().rpc("ledger_log", { wid: workspaceId, what, session, bid: blockId ?? null }));
}

/** The last things a closing page says: what isn't saved yet, and that they left. */
export function reportLeaving(
  token: string,
  workspaceId: string,
  session: string,
  unsaved: Iterable<[blockId: string, patch: BlockPatch]>,
): void {
  for (const [id, patch] of unsaved) {
    sendOnLeaving("PATCH", `workspace_blocks?id=eq.${id}`, { ...patch, session_id: session }, token);
  }
  sendOnLeaving("POST", "rpc/ledger_log", { wid: workspaceId, what: "session_ended", session }, token);
}

/** Log the typing nobody has logged yet, so a ledger about to be read is up to date. */
export async function settleLedger(projectId: string): Promise<void> {
  unwrap(await db().rpc("ledger_settle", { pid: projectId }));
}

/** Whose rows: one student's, or everything done as a member of one team. */
export type LedgerWho = { student: string } | { team: string };

/** Where a page ends: the row to go on from. */
export interface LedgerKey {
  at: string;
  id: number;
}

export interface LedgerPage {
  events: LedgerEvent[];
  /** Null when there is nothing older. */
  older: LedgerKey | null;
}

const PAGE = 50;
const EVENT = "id,occurred_at,student_id,team_id,team_name,block_id,block_title,session_id,kind,detail,message_id";

/** One page of the ledger, newest first. */
export async function loadLedger(projectId: string, who: LedgerWho, before: LedgerKey | null = null): Promise<LedgerPage> {
  let query = db().from("ledger_events").select(EVENT).eq("project_id", projectId);
  query = "student" in who ? query.eq("student_id", who.student) : query.eq("team_id", who.team);
  if (before) {
    // Several rows can share a time (a rename and an edit saved together), so
    // the id breaks the tie. The .lte is the same bound, for the index.
    query = query
      .lte("occurred_at", before.at)
      .or(`occurred_at.lt."${before.at}",and(occurred_at.eq."${before.at}",id.lt.${before.id})`);
  }
  const rows = unwrap(
    await query.order("occurred_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE + 1),
  ) as LedgerRow[];
  const events = rows.slice(0, PAGE).map(readLedgerRow);
  const last = events[events.length - 1];
  return { events, older: rows.length > PAGE ? { at: last.at, id: last.id } : null };
}

export interface LedgerTurn {
  prompt: AiMessage | null;
  reply: AiMessage | null;
}

/** The whole prompt and reply behind either one's row: they are written together, one after the other. */
export async function loadTurn(event: LedgerEvent): Promise<LedgerTurn> {
  const { blockId, messageId } = event;
  if (blockId === null || messageId === null) return { prompt: null, reply: null };
  const prompted = event.kind === "prompt_sent";
  const messages = db().from("ai_messages").select("*").eq("block_id", blockId);
  const rows = unwrap(
    await (prompted ? messages.gte("id", messageId) : messages.lte("id", messageId))
      .order("id", { ascending: prompted })
      .limit(2),
  ) as AiMessage[];
  return {
    prompt: rows.find((m) => m.role === "user") ?? null,
    reply: rows.find((m) => m.role === "assistant") ?? null,
  };
}

/** How much one student did on a project while on one team. */
export interface LedgerTally {
  student_id: string;
  /** As the ledger last had it. Absent on a database without 0077, where nobody with a ledger is off the roster. */
  student_name?: string;
  team_id: string | null;
  team_name: string | null;
  actions: number;
  prompts: number;
}

export async function loadLedgerTallies(projectId: string): Promise<LedgerTally[]> {
  return (unwrap(await db().rpc("ledger_overview", { pid: projectId })) ?? []) as LedgerTally[];
}

/** A project that was deleted and left a ledger. */
export interface PastLedger {
  project_id: string;
  title: string;
  last_at: string;
}

/** The course's deleted projects with a ledger, the one last worked on first. None on a database without 0077, which keeps none. */
export async function loadPastLedgers(courseId: string): Promise<PastLedger[]> {
  const res = await db().rpc("past_ledgers", { cid: courseId });
  if (res.error?.code === "PGRST202") return [];
  return unwrap(res) as PastLedger[];
}

// ------------------------------------------------------------- sessions

/** One visit to a workspace, from its first row in the ledger to its last. */
export interface LedgerSession {
  id: string;
  startedAt: string;
  endedAt: string;
  prompts: number;
}

/** A student's sessions on a project, newest first. */
export async function loadSessions(projectId: string, studentId: string): Promise<LedgerSession[]> {
  const rows = unwrap(await db().rpc("ledger_sessions", { pid: projectId, sid: studentId })) as {
    session_id: string;
    started_at: string;
    ended_at: string;
    prompts: number;
  }[];
  return rows.map((r) => ({ id: r.session_id, startedAt: r.started_at, endedAt: r.ended_at, prompts: r.prompts }));
}

export interface SessionRecord {
  /** Everything the student did on the project up to the session's end, oldest first. */
  steps: Step[];
  messages: Map<number, AiMessage>;
  /** The pictures of shared tabs taken in the session, oldest first, after the one each showed when it began. */
  shots: Seen[];
}

/** What it takes to replay one session, or null when the student has no such session. */
export async function loadSession(projectId: string, studentId: string, session: string): Promise<SessionRecord | null> {
  const found = (await loadSessions(projectId, studentId)).find((s) => s.id === session);
  if (!found) return null;
  const rows = await selectAll<LedgerRow>((from, to) =>
    db()
      .from("ledger_events")
      .select(EVENT)
      .eq("project_id", projectId)
      .eq("student_id", studentId)
      .lte("occurred_at", found.endedAt)
      .order("occurred_at")
      .order("id")
      .range(from, to),
  );
  const events = rows.map(readLedgerRow);
  const tabs = events.flatMap((e) => (e.kind === "block_added" && e.detail.block === "tab" && e.blockId ? [e.blockId] : []));
  const [texts, messages, shots] = await Promise.all([
    selectAllIn<{ event_id: number; body: string }>(textsToRead(events, session).map(String), (ids, from, to) =>
      db().from("ledger_texts").select("event_id,body").in("event_id", ids).order("event_id").range(from, to),
    ),
    selectAllIn<AiMessage>(
      events.flatMap((e) => (e.messageId === null ? [] : [String(e.messageId)])),
      (ids, from, to) => db().from("ai_messages").select("*").in("id", ids).order("id").range(from, to),
    ),
    loadSessionShots(session, found.startedAt, tabs),
  ]);
  const said = new Map(texts.map((t) => [t.event_id, t.body]));
  return {
    steps: events.map((event) => ({ event, text: said.get(event.id) ?? null })),
    messages: new Map(messages.map((m) => [m.id, m])),
    shots,
  };
}
