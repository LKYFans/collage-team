"use client";

// A student's classes, for a student taking more than one here. Opening a card
// enters that class: its assignments, team files and projects. With a single
// class there is nothing to choose and this page is never shown. A class not
// on the list yet is joined from the sidebar's "Join another class".

import { tintFor } from "@/checkins/data";
import type { Course } from "@/checkins/types";

export function MyCourses({
  courses,
  onOpen,
}: {
  courses: Course[];
  onOpen: (id: string) => void;
}) {
  return (
    <div className="sv-screen">
      <div className="sv-head" style={{ marginBottom: 16 }}>
        <h1 className="sv-h1">Your courses</h1>
        <div className="sv-sub" style={{ marginTop: 4 }}>
          Open a course to see its assignments, team files and projects.
        </div>
      </div>
      <div className="sv-scroll">
        <div className="sv-coursegrid">
          {courses.map((c) => (
            <button key={c.id} type="button" className="sv-coursecard" onClick={() => onOpen(c.id)}>
              <span className="sv-coursecard-band" style={{ background: tintFor(c.name) }} aria-hidden="true" />
              <span className="sv-coursecard-body">
                <span className="sv-coursecard-name">{c.name}</span>
                <span className="sv-sub">{[c.code, c.term].filter(Boolean).join(" · ") || "\u00a0"}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
