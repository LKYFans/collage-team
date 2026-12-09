// What the student app hands the Trace screens: the signed-in student's
// TraceData, the assistant, and where chats they tick in a claude.ai export go
// (StudentCapture), and Collage Capture's link (CaptureLink). Behind isTraceEnabled() (NEXT_PUBLIC_TRACE_DEV=1).
//
// In fixture mode (NEXT_PUBLIC_TRACE_DATA unset) every student sees the demo
// team as Bilal A.: a dev copy with no database tables to read.

import {
  FIXTURE_STUDENT,
  getCaptureLink,
  getTraceCapture,
  getTraceData,
  getTraceRecord,
  traceDataMode,
  type CaptureLink,
  type StudentCapture,
  type StudentRecord,
  type TraceAssistant,
  type TraceData,
} from "@/trace";
import { createOfflineAssistant } from "./assistant";

interface StudentTrace {
  data: TraceData;
  assistant: TraceAssistant;
  capture: StudentCapture;
  /** Collage Capture: link codes, status, Scan now, unlink. */
  link: CaptureLink;
  /** Sources, own evidence, which chat used which, the project's name, hand-ins. */
  record: StudentRecord;
}

const cache = new Map<string, StudentTrace>();

/** One adapter per enrolment (roster id), kept for the session so it resolves who you are once. */
export function studentTrace(studentId: string): StudentTrace {
  const key = `${traceDataMode()}:${studentId}`;
  let t = cache.get(key);
  if (!t) {
    const as = traceDataMode() === "fixture" ? FIXTURE_STUDENT : { role: "student" as const, personId: studentId };
    t = { data: getTraceData(as), assistant: createOfflineAssistant(), capture: getTraceCapture(as), link: getCaptureLink(as), record: getTraceRecord(as) };
    cache.set(key, t);
  }
  return t;
}
