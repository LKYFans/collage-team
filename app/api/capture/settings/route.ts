// POST /api/capture/settings (Collage Capture, device token): the standing "record new chats in this Claude Project" choice made in the extension.
// See src/trace/supabase/captureDevice.ts and supabase/migrations/0068_collage_capture.sql.

import { anonRpc, handleSettings } from "@/trace/supabase/captureDevice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


export function POST(request: Request): Promise<Response> {
  return handleSettings(request, anonRpc());
}
