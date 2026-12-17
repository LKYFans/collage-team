"use client";

// Graded work from something the class no longer uses (its bucket is off,
// 0067). The student keeps the grade and sees it here; there's nothing left
// to hand in or change. Students aren't told about buckets: it is just closed.

import type { Assignment } from "@/checkins/studentData";
import { SCOPE_OF, TYPE_LABEL } from "@/checkins/types";
import { SIcon } from "./icons";

export function ClosedActivity({ assignment, onBack }: { assignment: Assignment; onBack: () => void }) {
  const a = assignment.activity;
  const both = SCOPE_OF[a.type] === "both" && assignment.teamGrade && assignment.teamGrade !== assignment.grade;
  return (
    <section className="sv-screen">
      <div className="sv-head">
        <button type="button" className="sv-btn link" onClick={onBack} style={{ gap: 4 }}>
          <SIcon name="chevronLeft" size={15} />
          Assignments
        </button>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginTop: 8 }}>
          <h1 className="sv-h1">{a.title}</h1>
          <span className="sv-sub">{TYPE_LABEL[a.type]}</span>
          <span className="sv-badge success" style={{ flex: "none" }}>
            Graded
          </span>
        </div>
      </div>
      <div className="sv-scroll">
        <div className="sv-card" style={{ padding: "14px 16px", maxWidth: "60ch" }} role="status">
          <p style={{ margin: 0, lineHeight: 1.6 }}>
            This activity is closed. Your grade is kept and still counts.
          </p>
          <p className="sv-num" style={{ margin: "10px 0 0", fontWeight: 600 }}>
            {both ? `Your grade: ${assignment.grade} · Team: ${assignment.teamGrade}` : `Your grade: ${assignment.grade}`}
          </p>
        </div>
      </div>
    </section>
  );
}
