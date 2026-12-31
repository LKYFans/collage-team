// Reads and writes for shared tabs and the pictures kept of them (0078).
//
// The database writes the ledger and the rows. The page only says it started,
// is still going, or stopped, and sends each picture's file before asking for
// it to be kept.

import { selectAll } from "@/checkins/data";
import { put, signedUrls } from "@/checkins/storage";
import type { Size } from "./canvas";
import { db, unwrap } from "./db";
import type { Shot } from "./types";

const BUCKET = "tab-shots";
const SHOT = "id,block_id,taken_at,path,width,height";

/** One sharing of a tab, from start to stop. */
export interface Share {
  id: string;
  course_id: string;
  workspace_id: string;
}

export async function startShare(blockId: string, session: string): Promise<Share> {
  return unwrap(await db().rpc("start_tab_share", { bid: blockId, session })) as Share;
}

/** Something that isn't a tab was picked. */
export async function refuseShare(blockId: string, session: string, picked: string): Promise<void> {
  unwrap(await db().rpc("refuse_tab_share", { bid: blockId, session, picked }));
}

/** Say the tab is still shared. "ended": it went unheard too long. "replaced": it is shared from somewhere else now. */
export async function touchShare(share: Share): Promise<"open" | "ended" | "replaced"> {
  return unwrap(await db().rpc("touch_tab_share", { sid: share.id })) as "open" | "ended" | "replaced";
}

export async function stopShare(share: Share): Promise<void> {
  unwrap(await db().rpc("stop_tab_share", { sid: share.id }));
}

export async function keepShot(share: Share, picture: Blob, size: Size): Promise<void> {
  const shot = crypto.randomUUID();
  const path = `${share.course_id}/${share.workspace_id}/${share.id}/${shot}.webp`;
  const failed = await put(BUCKET, path, picture, "image/webp");
  if (failed) throw new Error(failed.message);
  unwrap(await db().rpc("keep_tab_shot", { sid: share.id, shot, width: size.w, height: size.h }));
}

/** A picture with a link to its file, or null for one that can't be read. */
export type Seen = Shot & { url: string | null };

async function withUrls(shots: Shot[]): Promise<Seen[]> {
  const { urls, error } = await signedUrls(BUCKET, shots.map((s) => s.path));
  if (error) throw new Error(error.message);
  return shots.map((s) => ({ ...s, url: urls.get(s.path) ?? null }));
}

/** A block's last picture, or its last before a moment. */
async function lastShot(blockId: string, before?: string): Promise<Shot | null> {
  let query = db().from("tab_shots").select(SHOT).eq("block_id", blockId);
  if (before) query = query.lt("taken_at", before);
  return unwrap(await query.order("taken_at", { ascending: false }).limit(1).maybeSingle()) as Shot | null;
}

export async function loadLatestShot(blockId: string): Promise<Seen | null> {
  const shot = await lastShot(blockId);
  return shot && (await withUrls([shot]))[0];
}

/** Every picture of one share, in order. */
export async function loadShareShots(share: string): Promise<Seen[]> {
  return withUrls(
    await selectAll<Shot>((from, to) =>
      db().from("tab_shots").select(SHOT).eq("share_id", share).order("taken_at").order("id").range(from, to),
    ),
  );
}

/** Every picture taken in a session, in order, after the one each of these blocks already showed when it began. */
export async function loadSessionShots(session: string, startedAt: string, blockIds: string[]): Promise<Seen[]> {
  if (!blockIds.length) return [];
  const [before, during] = await Promise.all([
    Promise.all(blockIds.map((id) => lastShot(id, startedAt))),
    selectAll<Shot>((from, to) =>
      db().from("tab_shots").select(SHOT).eq("session_id", session).order("taken_at").order("id").range(from, to),
    ),
  ]);
  return withUrls([...before.filter((s) => s !== null), ...during]);
}

let watchers = 0;

/** Calls back when a picture of this block is kept, and each time it starts listening. */
export function watchShots(blockId: string, onChange: () => void): () => void {
  const channel = db().channel(`tab:${blockId}:${++watchers}`);
  channel.on(
    "postgres_changes",
    { event: "INSERT", schema: "public", table: "tab_shots", filter: `block_id=eq.${blockId}` },
    onChange,
  );
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") onChange();
  });
  return () => {
    void db().removeChannel(channel);
  };
}
