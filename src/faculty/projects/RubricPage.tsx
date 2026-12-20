"use client";

// A project's rubric on a page of its own, where it is uploaded or written and
// then checked before it is saved.

import type { ProjectSnapshot } from "@/projects/types";
import type { FacultyData } from "../FacultyApp";
import { TopBar } from "./TopBar";

export function RubricPage({
  snap,
  onBack,
}: {
  data: FacultyData;
  snap: ProjectSnapshot;
  onBack: () => void;
  /** The rubric is saved: the project is read again and the page is left. */
  onSaved: () => void;
  onError: (e: unknown) => void;
}) {
  return (
    <div className="fv-panel te-fac pj">
      <TopBar onBack={onBack} label={`Back to ${snap.project.title}`} title="Rubric" />
    </div>
  );
}
