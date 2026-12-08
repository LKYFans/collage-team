// The Trace module's front door. Screens import from here.
//
//   import { getTraceData, isTraceEnabled, type TimelineEntry } from "@/trace";
//
// getTraceData() picks the adapter from NEXT_PUBLIC_TRACE_DATA. In "supabase"
// mode it is composed from two halves, each owned by one session (see
// docs/trace/ORCHESTRATION.md). Until a half exists, that half serves the
// fixture, so the other side's screens keep working.

import { composeTraceData, type TraceData } from "./data";
import { createFixtureTraceData, type TraceIdentity } from "./fixtureAdapter";
import { traceDataMode } from "./flags";
import { createSupabaseStaffReads } from "./supabase/staff";

export * from "./types";
export * from "./registry";
export * from "./model";
export { composeTraceData, TraceAccessError, type StaffTraceReads, type StudentTraceReads, type TraceAssistant, type TraceData } from "./data";
export { isTraceEnabled, traceDataMode, type TraceDataMode } from "./flags";
export { traceBibliography, sourceShortName, sourceTitle, type Bibliography, type BibEntry, type Style } from "./bibliography";
export type { TraceIdentity } from "./fixtureAdapter";

/** Demo identities and course for fixture mode (the design's Bilal A., the teaching team, MG486). */
export const FIXTURE_STUDENT: TraceIdentity = { role: "student", personId: "ba" };
export const FIXTURE_STAFF: TraceIdentity = { role: "staff", personId: "staff1" };
export const FIXTURE_COURSE_ID = "mg486";

export function getTraceData(as: TraceIdentity): TraceData {
  switch (traceDataMode()) {
    case "supabase": {
      // Student session: replace with createSupabaseStudentReads(...) from ./supabase/student.
      const student = createFixtureTraceData(as);

      // Faculty session: the teaching team's reads of the dev database (0064).
      const staff = createSupabaseStaffReads();

      return composeTraceData(student, staff);
    }
    case "fixture":
      return createFixtureTraceData(as);
  }
}
