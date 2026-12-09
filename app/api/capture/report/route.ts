// POST /api/capture/report (Collage Capture, device token): a scan's outcome, as counts only.
// See src/trace/supabase/captureDevice.ts and supabase/migrations/0068_collage_capture.sql.

import { anonRpc, handleReport } from "@/trace/supabase/captureDevice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


export function POST(request: Request): Promise<Response> {
  return handleReport(request, anonRpc());
}
