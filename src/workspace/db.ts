// The database as the workspace's reads and writes use it: its answers unwrapped,
// and its errors in words.

import { dbError } from "@/checkins/data";
import { requireSupabase } from "@/lib/supabaseClient";

export const db = () => requireSupabase();

/** A database without 0074. */
export class WorkspacesNotInstalledError extends Error {
  constructor() {
    super(
      "This database has no workspaces yet — run supabase/migrations/0074_workspaces_ledger.sql " +
        "in the Supabase SQL editor.",
    );
    this.name = "WorkspacesNotInstalledError";
  }
}

/** The database read a write and said no. Sending the same one again won't help. */
export class RefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefusedError";
  }
}

const THINGS =
  /\b(workspaces|workspace_blocks|ai_messages|ledger_events|accept_recording|ledger_log|ledger_settle|ledger_overview)\b/;
const REPLAY_THINGS = /\b(ledger_texts|ledger_sessions)\b/;
const TAB_THINGS = /\b(tab_shots|start_tab_share|keep_tab_shot|refuse_tab_share)\b/;
const SHARING_THINGS = /\b(workspace_classmates|share_workspace|stop_sharing_workspace|copy_block)\b/;
const MISSING = /does not exist|schema cache|could not find/i;

function problem(error: { message: string }): Error {
  if (REPLAY_THINGS.test(error.message) && MISSING.test(error.message)) {
    return new Error(
      "This database can't replay a session yet — run supabase/migrations/0076_ledger_replay.sql in the Supabase SQL editor.",
    );
  }
  // Without 0078 a block can't be of that kind.
  if ((TAB_THINGS.test(error.message) && MISSING.test(error.message)) || /workspace_blocks_kind_check/.test(error.message)) {
    return new Error(
      "This database has no shared tabs yet — run supabase/migrations/0078_shared_tab.sql in the Supabase SQL editor.",
    );
  }
  if (SHARING_THINGS.test(error.message) && MISSING.test(error.message)) {
    return new Error(
      "This database can't share a canvas yet — run supabase/migrations/0079_workspace_sharing.sql in the Supabase SQL editor.",
    );
  }
  return THINGS.test(error.message) && MISSING.test(error.message) ? new WorkspacesNotInstalledError() : dbError(error);
}

export function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw problem(res.error);
  return res.data as T;
}

/** As unwrap, telling a refusal from a request that never got through. */
export function unwrapWrite<T>(res: { data: T | null; error: { message: string } | null; status: number }): T {
  if (!res.error) return res.data as T;
  const e = problem(res.error);
  // 401 is a token about to be refreshed, 408 and 429 pass by themselves.
  const refused = res.status >= 400 && res.status < 500 && ![401, 408, 429].includes(res.status);
  throw refused ? new RefusedError(e.message) : e;
}
