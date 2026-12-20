"use client";

// A video activity, from the student's side (0066): the team hands in one
// video, and once the instructor releases the results, each member sees the
// team's scores and the grader's reasons. It is the Projects tab's page
// (ProjectDetail, with TeamVideo) on the project the database links to the
// activity, with the activity's due date and instructions.

import { useCallback, useEffect, useState } from "react";
import { indivDueAt } from "@/checkins/handIn";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import { loadVideoProject, myProjectResults } from "@/projects/data";
import type { ProjectResults, StudentProject } from "@/projects/types";
import { fmtWhen } from "../Assignments";
import { SIcon } from "../icons";
import { Note, ProjectDetail, useOnFocus } from "./StudentProjects";

type Load =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  /** No project to read: the activity was hidden again, or deleted, since the list loaded. */
  | { kind: "missing" }
  | { kind: "ready"; p: StudentProject; results: ProjectResults | undefined; failed: string | null };

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

export function VideoAssignment({
  assignment,
  enrolment,
  onBack,
}: {
  assignment: Assignment;
  enrolment: Enrolment;
  onBack: () => void;
}) {
  const { activity } = assignment;
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  const read = useCallback(async () => {
    try {
      const snap = await loadVideoProject(activity.id);
      if (!snap) {
        setLoad({ kind: "missing" });
        return;
      }
      const p = { project: snap.project, categories: snap.categories };
      // Results only once released: before that there are none to ask for.
      const got = snap.project.released_at
        ? await myProjectResults(snap.project.id).then(
            (results) => ({ results, failed: null }),
            (e: unknown) => ({ results: undefined, failed: messageOf(e) }),
          )
        : { results: undefined, failed: null };
      setLoad({ kind: "ready", p, ...got });
    } catch (e) {
      // A re-read that fails keeps the page it has.
      setLoad((l) => (l.kind === "ready" ? l : { kind: "failed", message: messageOf(e) }));
    }
  }, [activity.id]);

  useEffect(() => {
    void read();
  }, [read]);
  useOnFocus(useCallback(() => void read(), [read]));

  return (
    <section className="sv-screen">
      <div className="sv-head">
        <button type="button" className="sv-btn link" onClick={onBack} style={{ gap: 4 }}>
          <SIcon name="chevronLeft" size={15} />
          All assignments
        </button>
      </div>
      <div className="sv-scroll" style={{ paddingTop: 10 }}>
        {load.kind === "loading" ? <p className="sv-sub">Loading…</p> : null}
        {load.kind === "failed" ? <Note>{load.message}</Note> : null}
        {load.kind === "missing" ? (
          <Note>This assignment isn&rsquo;t open right now. Your instructor may have hidden or removed it.</Note>
        ) : null}
        {load.kind === "ready" ? (
          <ProjectDetail
            p={load.p}
            enrolment={enrolment}
            results={load.results}
            failed={load.failed}
            due={fmtWhen(indivDueAt(activity))}
            brief={activity.source_text}
          />
        ) : null}
      </div>
    </section>
  );
}
