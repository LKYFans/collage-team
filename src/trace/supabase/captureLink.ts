// Collage Capture's Collage side on the dev database (0067), as the signed-in
// user. Each call is one security-definer function that checks the session
// again: a student links, scans and unlinks only their own extension; the
// course's teaching team may ask a student's extension to scan and read its
// status (counts only, never chats).
//
//   createSupabaseCaptureLink({ studentId })            the app's signed-in client
//   createSupabaseCaptureLink({ studentId, client })    tests: a signed-in client

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabase } from "@/lib/supabaseClient";
import { dbError } from "@/checkins/data";
import { CaptureError } from "../capture";
import type { CaptureLink, CaptureLinkCode, CaptureLinkStatus } from "../captureLink";
import { TraceAccessError } from "../data";
import { guarded } from "./rows";

export interface SupabaseCaptureLinkOptions {
  client?: () => SupabaseClient;
  /** The signed-in student's enrolment (a roster id). null: a staff session, which can't link. */
  studentId?: string | null;
}

interface StatusRow {
  student_id: string;
  linked: boolean;
  linked_at: string | null;
  extension_version: string | null;
  auto_include_project: boolean;
  claude_project_name: string | null;
  scan_requested_at: string | null;
  last_scan_at: string | null;
  last_scan: Record<string, unknown> | null;
}

/** The database's refusals, in the words the screen shows. */
function refusalOf(error: { message: string; code?: string }): Error {
  const m = error.message;
  if (error.code === "42501" || /sign in first|only students link|can't ask for this scan|can''t ask/i.test(m)) {
    return new TraceAccessError(m.endsWith(".") ? m : `${m}.`);
  }
  if (error.code === "P0002" || /isn't linked|not on a team/i.test(m)) return new CaptureError(m.endsWith(".") ? m : `${m}.`);
  return dbError(error);
}

function lastScanOf(raw: Record<string, unknown> | null): CaptureLinkStatus["lastScan"] {
  if (!raw || Object.keys(raw).length === 0) return null;
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) if (typeof v === "number" && Number.isFinite(v)) counts[k] = v;
  return { counts, problem: typeof raw.problem === "string" && raw.problem ? raw.problem : null };
}

export function statusOfRow(r: StatusRow): CaptureLinkStatus {
  return {
    studentId: r.student_id,
    linked: r.linked,
    linkedAt: r.linked_at,
    extensionVersion: r.extension_version,
    autoIncludeProject: r.auto_include_project,
    claudeProjectName: r.claude_project_name,
    scanRequestedAt: r.scan_requested_at,
    lastScanAt: r.last_scan_at,
    lastScan: lastScanOf(r.last_scan),
  };
}

export function createSupabaseCaptureLink(opts: SupabaseCaptureLinkOptions = {}): CaptureLink {
  const db = opts.client ?? requireSupabase;
  const mine = () => {
    if (!opts.studentId) throw new TraceAccessError("Only students link Collage Capture.");
    return opts.studentId;
  };

  return {
    accountId: () =>
      guarded(async () => {
        const { data, error } = await db().auth.getSession();
        const uid = data?.session?.user?.id;
        if (error || !uid) throw new TraceAccessError("Sign in first.");
        return uid;
      }),

    statusOf: (studentIds: string[]) =>
      guarded(async () => {
        const ids = [...new Set(studentIds)];
        if (ids.length === 0) return [];
        const { data, error } = await db().rpc("capture_status_of", { sids: ids });
        if (error) throw refusalOf(error);
        return ((data ?? []) as StatusRow[]).map(statusOfRow);
      }),

    newLinkCode: () =>
      guarded(async (): Promise<CaptureLinkCode> => {
        const { data, error } = await db().rpc("capture_new_link_code", { sid: mine() });
        if (error) throw refusalOf(error);
        const out = data as { code: string; expires_at: string };
        return { code: out.code, expiresAt: out.expires_at };
      }),

    requestScan: (studentId: string) =>
      guarded(async () => {
        const { data, error } = await db().rpc("capture_request_scan", { sid: studentId });
        if (error) throw refusalOf(error);
        return data as string;
      }),

    unlink: () =>
      guarded(async () => {
        mine();
        const { error } = await db().rpc("capture_unlink");
        if (error) throw refusalOf(error);
      }),
  };
}
