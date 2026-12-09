// GET /api/capture/state (Collage Capture, device token): who the extension records for, the standing choices, and earlier decisions (ids and counts only).
// See src/trace/supabase/captureDevice.ts and supabase/migrations/0068_collage_capture.sql.

import { anonRpc, handleState } from "@/trace/supabase/captureDevice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


export function GET(request: Request): Promise<Response> {
  return handleState(request, anonRpc());
}
