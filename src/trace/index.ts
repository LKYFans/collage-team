// The Trace module's front door. Screens import from here.
//
//   import { getTraceData, isTraceEnabled, type TimelineEntry } from "@/trace";
//
// getTraceData() picks the adapter from NEXT_PUBLIC_TRACE_DATA. In "supabase"
// mode it is composed from two halves, each owned by one session (see
// docs/trace/ORCHESTRATION.md). Until a half exists, that half serves the
// fixture, so the other side's screens keep working.

import { CaptureError, type StudentCapture } from "./capture";
import { composeTraceData, type TraceData } from "./data";
import { createFixtureTraceData, type TraceIdentity } from "./fixtureAdapter";
import { createFixtureCapture } from "./fixtureCapture";
import { fixtureStore, type RawStore } from "./fixture";
import { traceDataMode } from "./flags";
import { createSupabaseStaffReads } from "./supabase/staff";
import { createSupabaseStudentReads } from "./supabase/student";

export * from "./types";
export * from "./registry";
export * from "./model";
export { composeTraceData, TraceAccessError, type StaffTraceReads, type StudentTraceReads, type TraceAssistant, type TraceData } from "./data";
export { isTraceEnabled, traceDataMode, type TraceDataMode } from "./flags";
export { traceBibliography, sourceShortName, sourceTitle, type Bibliography, type BibEntry, type Style } from "./bibliography";
export type { TraceIdentity } from "./fixtureAdapter";
export * from "./capture";

/** Demo identities and course for fixture mode (the design's Bilal A., the teaching team, MG486). */
export const FIXTURE_STUDENT: TraceIdentity = { role: "student", personId: "ba" };
export const FIXTURE_STAFF: TraceIdentity = { role: "staff", personId: "staff1" };
export const FIXTURE_COURSE_ID = "mg486";

/**
 * Fixture mode's one in-memory store, shared by getTraceData and
 * getTraceCapture as a database would be: a chat ticked on the upload screen
 * shows on Progress and Chats. The screens run in the browser, so it lasts
 * until the page reloads.
 */
let demoStore: RawStore | undefined;
const demo = (): RawStore => (demoStore ??= fixtureStore());

export function getTraceData(as: TraceIdentity): TraceData {
  switch (traceDataMode()) {
    case "supabase": {
      // The signed-in student's own data. `as.personId` picks the enrolment (a
      // roster id) for someone on more than one course; a staff identity has
      // none, so its student methods refuse.
      const student = createSupabaseStudentReads(as.role === "student" ? { studentId: as.personId } : {});

      // Faculty session: the teaching team's reads of the dev database (0064).
      const staff = createSupabaseStaffReads();

      return composeTraceData(student, staff);
    }
    case "fixture":
      return createFixtureTraceData(as, { store: demo() });
  }
}

/**
 * Where a student's ticked chats go (the claude.ai export upload today).
 * Write-side, so it is separate from TraceData.
 */
export function getTraceCapture(as: TraceIdentity): StudentCapture {
  switch (traceDataMode()) {
    case "supabase":
      // Student session: replace with createSupabaseCapture(...) from ./supabase/capture.
      // Until then it refuses rather than pretend to record.
      return {
        captureState: () => Promise.reject(new CaptureError("Adding chats isn't available yet.")),
        includeChats: () => Promise.reject(new CaptureError("Adding chats isn't available yet.")),
        excludeChats: () => Promise.reject(new CaptureError("Adding chats isn't available yet.")),
      };
    case "fixture":
      return createFixtureCapture(as, { store: demo() });
  }
}
