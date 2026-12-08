"use client";

import { useEffect, useState } from "react";
import { FIXTURE_STAFF, FIXTURE_STUDENT, getTraceData } from "@/trace";

/** The index of preview screens, plus a check that the demo data loads. */
export default function TracePreviewIndex() {
  const [status, setStatus] = useState("Loading the demo team…");

  useEffect(() => {
    let live = true;
    Promise.all([getTraceData(FIXTURE_STUDENT).studentProgress(), getTraceData(FIXTURE_STAFF).staffCourseProgress("mg486")])
      .then(([student, staff]) => {
        if (live) setStatus(`${student.team.name}: ${student.entries.length} timeline entries. ${staff.course.code}: ${staff.teams.length} teams.`);
      })
      .catch((e: unknown) => live && setStatus(`The demo team didn't load: ${e instanceof Error ? e.message : "unknown problem"}`));
    return () => {
      live = false;
    };
  }, []);

  return (
    <main style={{ maxWidth: 640, margin: "48px auto", padding: "0 16px", fontFamily: "system-ui, sans-serif", lineHeight: 1.5 }}>
      <h1 style={{ fontSize: 24 }}>Progress and Chats: preview</h1>
      <p>Demo data only. Nobody needs to sign in, and nothing here is saved.</p>
      <p role="status" data-testid="demo-status">
        {status}
      </p>
      <h2 style={{ fontSize: 18 }}>Student</h2>
      <ul>
        <li>
          <a href="/trace-preview/student">Progress and chats, as Bilal A.</a>
        </li>
      </ul>
      <h2 style={{ fontSize: 18 }}>Teaching team</h2>
      <ul>
        <li>
          <a href="/trace-preview/staff">Course overview, team progress and team chats</a>
        </li>
      </ul>
    </main>
  );
}
