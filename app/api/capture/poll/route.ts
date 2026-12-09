// GET /api/capture/poll (Collage Capture, device token): asked every minute: has anyone pressed "Scan now" since the last scan?.
// See src/trace/supabase/captureDevice.ts and supabase/migrations/0068_collage_capture.sql.

import { anonRpc, handlePoll } from "@/trace/supabase/captureDevice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


export function GET(request: Request): Promise<Response> {
  return handlePoll(request, anonRpc());
}
