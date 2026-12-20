// The Trace module's front door. Screens import from here.
//
//   import { getTraceData, isTraceEnabled, type TimelineEntry } from "@/trace";
//
// getTraceData() picks the adapter from NEXT_PUBLIC_TRACE_DATA. In "supabase"
// mode it is composed from two halves, each owned by one session (see
// docs/trace/ORCHESTRATION.md). Until a half exists, that half serves the
// fixture, so the other side's screens keep working.

import type { StudentCapture } from "./capture";
import { createFixtureCaptureLink, type CaptureLink } from "./captureLink";
import { composeTraceData, type TraceData } from "./data";
import { createFixtureTraceData, type TraceIdentity } from "./fixtureAdapter";
import { createFixtureCapture } from "./fixtureCapture";
import { createFixtureCoursePlanning, createFixtureRecord } from "./fixtureRecord";
import type { CoursePlanning, StudentRecord } from "./record";
import { fixtureStore, type RawStore } from "./fixture";
import { traceDataMode } from "./flags";
import { createSupabaseCapture } from "./supabase/capture";
import { createSupabaseCaptureLink } from "./supabase/captureLink";
import { createSupabaseCoursePlanning, createSupabaseRecord } from "./supabase/record";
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
export * from "./record";
export * from "./captureLink";
export { callExtension, detectExtension, takeArrivedFromCapture, ExtensionError, type ExtensionStatus, type ProjectMatch, type WaitingChats } from "./captureBridge";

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
      // The signed-in student's own record (0066). A staff identity has no
      // enrolment to add to, so every method refuses.
      return createSupabaseCapture({ studentId: as.role === "student" ? as.personId : null });
    case "fixture":
      return createFixtureCapture(as, { store: demo() });
  }
}

/**
 * Collage Capture's Collage side: link codes, status, "Scan now", unlinking.
 * The chats the extension finds still go through getTraceCapture.
 */
export function getCaptureLink(as: TraceIdentity): CaptureLink {
  switch (traceDataMode()) {
    case "supabase":
      return createSupabaseCaptureLink({ studentId: as.role === "student" ? as.personId : null });
    case "fixture":
      return createFixtureCaptureLink(as);
  }
}

/**
 * What a student adds to their team's record besides chats: sources, own
 * evidence, which chat used which, the project's name, work handed in.
 */
export function getTraceRecord(as: TraceIdentity): StudentRecord {
  switch (traceDataMode()) {
    case "supabase":
      return createSupabaseRecord({ studentId: as.role === "student" ? as.personId : null });
    case "fixture":
      return createFixtureRecord(as, { store: demo() });
  }
}

/** The course plan a course's instructor sets for every team (a TF reads it). */
export function getCoursePlanning(as: TraceIdentity): CoursePlanning {
  switch (traceDataMode()) {
    case "supabase":
      return createSupabaseCoursePlanning();
    case "fixture":
      return createFixtureCoursePlanning(as, { store: demo() });
  }
}
