"use client";

// A video activity (0066): each team hands in one video, and one grader scores
// it against the rubric. Its grading is the project the database linked to it,
// on the pages the Projects tab grades a project fair on (ProjectView), with
// the activity's own settings behind "Edit". Where you are on those pages —
// which team, which sheet, the Rubric page — is on the activity's URL.

import { useCallback, useEffect, useState } from "react";
import { updateActivity } from "@/checkins/data";
import { isOpenToStudents } from "@/checkins/studentData";
import type { Activity } from "@/checkins/types";
import type { FacultyData } from "../FacultyApp";
import { FIcon } from "../icons";
import { ProjectView } from "../projects/ProjectView";
import { ON_TEAMS, readProjectPlace, writeProjectPlace, type ProjectPlace } from "../projects/where";
import { NEW_VIDEO_STEPS, Steps } from "../Steps";
import { VideoSettings } from "./VideoSettings";

export function VideoActivity({
  data,
  activity,
  me,
  fresh,
  onBack,
  onChanged,
  onError,
}: {
  data: FacultyData;
  activity: Activity;
  /** The signed-in person's name, to put on a grading they start. "" when unknown. */
  me: string;
  /** Just made: it starts on its settings, to be named, and then its Rubric page. */
  fresh: boolean;
  onBack: () => void;
  /** Something the activity list shows changed. Done once the app has read it again. */
  onChanged: () => void | Promise<void>;
  onError: (e: unknown) => void;
}) {
  const [place, setPlace] = useState<ProjectPlace>(ON_TEAMS);
  const [ready, setReady] = useState(false);

  // The URL is read after the first render, never during it: this component
  // server-renders, and the server has no window.
  useEffect(() => {
    setPlace(readProjectPlace(window.location.search));
    setReady(true);
    const onPop = () => setPlace(readProjectPlace(window.location.search));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((p: ProjectPlace, mode: "push" | "replace" = "push") => {
    setPlace(p);
    writeProjectPlace(p, mode);
  }, []);

  // Hidden, students can neither see it nor hand a video in (0066): the team
  // list says so, with the way to open it.
  const hidden = !isOpenToStudents(activity);
  const [opening, setOpening] = useState(false);
  const open = async () => {
    setOpening(true);
    try {
      await updateActivity(activity.id, { opens_at: null });
      await onChanged();
    } catch (e) {
      onError(e);
    } finally {
      setOpening(false);
    }
  };
  const notice = hidden ? (
    <div className="pj-note pj-clash" role="note">
      <span>
        <strong>Hidden from students.</strong>
      </span>
      {data.can.author ? (
        <button type="button" className="fv-btn primary sm" disabled={opening} onClick={() => void open()}>
          <FIcon name="eye" size={14} /> {opening ? "Opening…" : "Open to students"}
        </button>
      ) : null}
    </div>
  ) : null;

  if (!ready) return <div className="fv-panel te-fac pj" />;

  return (
    <ProjectView
      data={data}
      me={me}
      of={{ activity: activity.id }}
      place={place}
      go={go}
      back={{ label: "Back to Activities", go: onBack }}
      landOnEditor={fresh}
      rubricSteps={fresh ? <Steps steps={NEW_VIDEO_STEPS} current={1} /> : undefined}
      notice={notice}
      editor={(_snap, exits) => (
        <VideoSettings
          data={data}
          activity={activity}
          onLeave={exits.leave}
          onSaved={(named) => {
            exits.reread();
            if (named) exits.rubric();
            else exits.leave();
          }}
          onChanged={onChanged}
          onError={onError}
        />
      )}
      onChanged={() => void onChanged()}
      onError={onError}
    />
  );
}
