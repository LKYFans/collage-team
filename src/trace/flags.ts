// Trace switches. Both are build-time (NEXT_PUBLIC_*), so a deploy decides.
//
// NEXT_PUBLIC_TRACE_ENABLED=1   shows the Progress / Chats entries in the
//                               student and faculty sidebars. Off by default, so
//                               merging trace code can never change what a
//                               production user sees until someone turns it on.
// NEXT_PUBLIC_TRACE_DATA        "fixture" (default): the design's demo team, no
//                               database. "supabase": the signed-in user's real
//                               data (needs migrations 0064 and 0065).

export function isTraceEnabled(): boolean {
  return process.env.NEXT_PUBLIC_TRACE_ENABLED === "1";
}

export type TraceDataMode = "fixture" | "supabase";

export function traceDataMode(): TraceDataMode {
  return process.env.NEXT_PUBLIC_TRACE_DATA === "supabase" ? "supabase" : "fixture";
}
