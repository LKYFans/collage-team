// POST /api/capture/commit (Collage Capture, device token): one chat the extension read from claude.ai, recorded only if the student's choices allow it.
// See src/trace/supabase/captureDevice.ts and supabase/migrations/0068_collage_capture.sql.

import { anonRpc, handleCommit } from "@/trace/supabase/captureDevice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A long chat, gzipped, can take a moment to check and record.
export const maxDuration = 60;

export function POST(request: Request): Promise<Response> {
  return handleCommit(request, anonRpc());
}
