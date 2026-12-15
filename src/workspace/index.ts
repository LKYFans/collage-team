// The Workspace's front door. Screens import from here, never from an adapter.
//
//   import { getIdeaBoard, fold, type BoardView } from "@/workspace";
//
// Same switches as Trace (src/trace/flags.ts): the Workspace tab is shown only
// with NEXT_PUBLIC_TRACE_DEV=1, and NEXT_PUBLIC_TRACE_DATA picks the demo team
// in memory ("fixture", the default) or the signed-in user's own (supabase,
// migration 0075).

import { traceDataMode } from "../trace/flags";
import type { IdeaBoardData } from "./data";
import { createFixtureBoards, type BoardIdentity } from "./fixture";
import { createSupabaseBoards } from "./supabase";

export * from "./board";
export * from "./data";
export { isTraceEnabled as isWorkspaceEnabled } from "../trace/flags";
export type { BoardIdentity } from "./fixture";

/** Fixture mode's demo people: the Trace demo's Bilal A., and its teaching team. */
export const DEMO_STUDENT: BoardIdentity = { role: "student", personId: "ba" };
export const DEMO_STAFF: BoardIdentity = { role: "staff", personId: "staff1" };

let demo: ReturnType<typeof createFixtureBoards> | undefined;
const cache = new Map<string, IdeaBoardData>();

/**
 * The board for a student (their roster id) or the teaching team. In fixture
 * mode everyone is the demo's Bilal A. or its teaching team, on one shared
 * in-memory board, so a step a student takes shows on the staff replay.
 */
export function getIdeaBoard(as: BoardIdentity): IdeaBoardData {
  const mode = traceDataMode();
  const key = `${mode}:${as.role}:${mode === "fixture" ? "" : as.personId}`;
  let d = cache.get(key);
  if (!d) {
    if (mode === "supabase") d = createSupabaseBoards({ studentId: as.role === "student" ? as.personId : null });
    else d = (demo ??= createFixtureBoards()).for(as.role === "student" ? DEMO_STUDENT : DEMO_STAFF);
    cache.set(key, d);
  }
  return d;
}
