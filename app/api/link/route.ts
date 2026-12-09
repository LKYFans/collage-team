// POST /api/link — Collage Capture trades a one-time code (made on "Add chats
// from claude.ai", 10 minutes, single use) for its device token. The same API
// as collage-trace's, so one extension links to either. See
// src/trace/supabase/captureDevice.ts and supabase/migrations/0068_collage_capture.sql.

import { anonRpc, handleLink } from "@/trace/supabase/captureDevice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleLink(request, anonRpc());
}
