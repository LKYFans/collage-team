// POST /api/capture/unlink (Collage Capture, device token): the student pressed Unlink in the extension; its token stops working.
// See src/trace/supabase/captureDevice.ts and supabase/migrations/0068_collage_capture.sql.

import { anonRpc, handleUnlink } from "@/trace/supabase/captureDevice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


export function POST(request: Request): Promise<Response> {
  return handleUnlink(request, anonRpc());
}
