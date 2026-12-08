"use client";

// The teaching team's Progress tab on demo data: the same screen the faculty
// app shows under Progress, without its sidebar, sign-in or database. The
// journeys F1–F4 in e2e/trace/staff.spec.ts run against this page.
//
// ?demo=empty, ?demo=loading and ?demo=error show the screen's other states
// (no teams or nothing recorded yet, still loading, a failed load), for the
// screenshots a PR carries.
import { useEffect, useState } from "react";
import { FIXTURE_COURSE_ID, FIXTURE_STAFF, getTraceData, type StaffTraceReads } from "@/trace";
import { ProgressScreen } from "@/faculty/trace/ProgressScreen";
import "@/faculty/faculty.css";

type Demo = "full" | "empty" | "loading" | "error";

/** The demo team's today (FIXTURE_NOW in src/trace/fixture.ts), so its past isn't shown as coming up. */
const DEMO_NOW = "2027-02-24T12:00:00Z";

function demoOf(search: string): Demo {
  const d = new URLSearchParams(search).get("demo");
  return d === "empty" || d === "loading" || d === "error" ? d : "full";
}

function readsFor(demo: Demo): StaffTraceReads {
  const base = getTraceData(FIXTURE_STAFF);
  switch (demo) {
    case "full":
      return base;
    case "empty":
      return {
        staffCourseProgress: async (courseId) => ({ ...(await base.staffCourseProgress(courseId)), teams: [] }),
        staffTeamProgress: async (teamId) => ({ ...(await base.staffTeamProgress(teamId)), entries: [], insights: [], lastScanAt: null }),
        staffTeamChats: async () => [],
        staffChat: async () => null,
      };
    case "loading": {
      const never = () => new Promise<never>(() => {});
      return { staffCourseProgress: never, staffTeamProgress: never, staffTeamChats: never, staffChat: never };
    }
    case "error": {
      const fail = () => Promise.reject(new Error("The demo load failed on purpose."));
      return { staffCourseProgress: fail, staffTeamProgress: fail, staffTeamChats: fail, staffChat: fail };
    }
  }
}

export default function StaffPreview() {
  const [reads, setReads] = useState<StaffTraceReads | null>(null);

  // Read after the first render: this page server-renders.
  useEffect(() => setReads(readsFor(demoOf(window.location.search))), []);

  return (
    <div className="fv">
      <main className="fv-main">{reads ? <ProgressScreen courseId={FIXTURE_COURSE_ID} home={0} reads={reads} now={DEMO_NOW} /> : null}</main>
    </div>
  );
}
