// The Trace module's front door. Screens import from here.
//
//   import { getTraceData, isTraceEnabled, type TimelineEntry } from "@/trace";
//
// getTraceData() picks the adapter from NEXT_PUBLIC_TRACE_DATA. The Supabase
// adapter is wired in here by the session that writes it (see
// docs/trace/ORCHESTRATION.md); until then every mode serves the fixture.

import type { TraceData } from "./data";
import { createFixtureTraceData, type TraceIdentity } from "./fixtureAdapter";
import { traceDataMode } from "./flags";
import { createSupabaseStaffReads } from "./supabase/staff";

export * from "./types";
export * from "./registry";
export * from "./model";
export { TraceAccessError, type TraceAssistant, type TraceData } from "./data";
export { isTraceEnabled, traceDataMode, type TraceDataMode } from "./flags";
export type { TraceIdentity } from "./fixtureAdapter";

/** Demo identities for fixture mode (the design's Bilal A. and the teaching team). */
export const FIXTURE_STUDENT: TraceIdentity = { role: "student", personId: "ba" };
export const FIXTURE_STAFF: TraceIdentity = { role: "staff", personId: "staff1" };
/** The course FIXTURE_STAFF teaches, for staff screens in fixture mode. */
export const FIXTURE_COURSE_ID = "mg486";

export function getTraceData(as: TraceIdentity): TraceData {
  switch (traceDataMode()) {
    case "supabase":
      // Staff methods read the dev database (faculty session, src/trace/supabase/staff.ts).
      // TODO(student session): student methods from the Supabase adapter once it lands;
      // until then they still serve the fixture.
      return { ...createFixtureTraceData(as), ...createSupabaseStaffReads() };
    case "fixture":
      return createFixtureTraceData(as);
  }
}
