import { notFound } from "next/navigation";
import type { ReactNode } from "react";

// Trace screens on demo data, with no sign-in and no database: for design
// review and for the Playwright journeys in e2e/trace. Only exists when
// NEXT_PUBLIC_TRACE_DEV=1; everywhere else it's a 404.
//
// Each screen gets its own route, owned by the session that builds it:
//   /trace-preview/student/...  student session
//   /trace-preview/staff/...    faculty session
// A route renders the real screen component with getTraceData(FIXTURE_*).
export default function TracePreviewLayout({ children }: { children: ReactNode }) {
  if (process.env.NEXT_PUBLIC_TRACE_DEV !== "1") notFound();
  return children;
}
