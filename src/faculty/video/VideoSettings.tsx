"use client";

// A video activity's settings: what its activity row holds — the title, week,
// due date, whether students can see it, and the description they read. The
// rubric has its own page and the grading its own list; nothing here writes
// the project behind them, whose title follows the activity's (0066), or what
// the activity is out of, which follows the rubric.
//
// Visibility is a switch written the moment it's flipped, as on every other
// activity page; Save writes the rest.

import { useMemo, useState } from "react";
import { updateActivity } from "@/checkins/data";
import { isOpenToStudents } from "@/checkins/studentData";
import { HIDDEN_INSTANT, type Activity } from "@/checkins/types";
import { Ic } from "@/live/ui";
import { fromLocalInput, toLocalInput } from "../ActivityDetail";
import { DescriptionEditor } from "../DescriptionEditor";
import type { FacultyData } from "../FacultyApp";
import { nextPositionIn } from "../model";
import { setVideoIndividual } from "@/projects/data";
import { NEW_VIDEO_STEPS, Steps } from "../Steps";
import "@/live/live.css";

export function VideoSettings({
  data,
  activity,
  individual,
  onLeave,
  onSaved,
  onChanged,
  onError,
}: {
  data: FacultyData;
  activity: Activity;
  /** Each student hands in their own video (0072), as the project has it now. */
  individual: boolean;
  onLeave: () => void;
  /** Saved and read again. `named` when this save gave it its first title. */
  onSaved: (named: boolean) => void;
  /** The activity changed. Done once the app has read it again. */
  onChanged: () => void | Promise<void>;
  onError: (e: unknown) => void;
}) {
  // "Untitled" is the stand-in "+ Activity" wrote, not something anyone typed.
  const [unnamed] = useState(activity.title === "Untitled");
  const [title, setTitle] = useState(unnamed ? "" : activity.title);
  const [week, setWeek] = useState<number | null>(activity.week);
  const dueWas = toLocalInput(activity.due_at ?? activity.individual_due_at);
  const [due, setDue] = useState(dueWas);
  const [desc, setDesc] = useState(activity.source_text ?? "");
  const [solo, setSolo] = useState(individual);
  const [busy, setBusy] = useState(false);

  const weeks = useMemo(() => [...data.weeks].sort((a, b) => a.week - b.week), [data.weeks]);
  const visible = isOpenToStudents(activity);

  const save = async () => {
    setBusy(true);
    try {
      await updateActivity(activity.id, {
        title: title.trim(),
        source_text: desc.trim() ? desc.trim() : null,
        // Only when it changed: a date read from individual_due_at must not be
        // copied into due_at by a Save.
        ...(due !== dueWas ? { due_at: fromLocalInput(due) } : {}),
        // A row arriving from another week goes at the end of it.
        ...(week !== activity.week ? { week, position: nextPositionIn(data.activities, week) } : {}),
      });
      // After the rest, so a refusal (videos already handed in) loses nothing
      // else that was typed.
      if (solo !== individual) await setVideoIndividual(activity.id, solo);
      await onChanged();
      onSaved(unnamed);
    } catch (e) {
      onError(e);
      setBusy(false);
    }
  };

  const [switching, setSwitching] = useState(false);
  const setVisible = async (on: boolean) => {
    setSwitching(true);
    try {
      await updateActivity(activity.id, { opens_at: on ? null : HIDDEN_INSTANT });
      await onChanged();
    } catch (e) {
      onError(e);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className="lq-fac lq-host">
      <div className="fv-panel lq-panel te-fac">
        <div className="fv-topbar">
          <button type="button" className="fv-back" aria-label="Back" onClick={onLeave}>
            <Ic name="chevronLeft" size={16} />
          </button>
          <span className="fv-sub">
            {unnamed ? "New video submission" : "Video"}
            {activity.week === null ? "" : ` · Week ${activity.week}`}
          </span>
        </div>
        {unnamed ? <Steps steps={NEW_VIDEO_STEPS} current={0} /> : null}

        <div className="fv-scroll lq-scroll">
          <div className="lq-builder">
            <section className="lq-bmain">
              <input
                className="fv-display fv-titlein lq-titlein"
                value={title}
                placeholder={unnamed ? "What are they handing in?" : "Title"}
                aria-label="Activity title"
                autoFocus
                onChange={(e) => setTitle(e.target.value)}
              />
              <div className="lq-vis" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className={`fv-switch${visible ? " on" : ""}`}
                  role="switch"
                  aria-checked={visible}
                  aria-label="Open to students"
                  disabled={switching}
                  onClick={() => void setVisible(!visible)}
                />
                <span className="fv-sub" style={visible ? undefined : { color: "var(--fv-amber)" }}>
                  {visible ? "Open to students" : "Hidden from students"}
                </span>
              </div>
              <DescriptionEditor initial={desc} files={[]} onChange={setDesc} placeholder="Add a description" />
            </section>
            <aside className="lq-bside" aria-label="Settings">
              <div className="fv-card lq-bcard">
                <label className="fv-field">
                  <span className="fv-eyebrow">Week</span>
                  <select
                    className="fv-in quiet"
                    value={week ?? ""}
                    onChange={(e) => setWeek(e.target.value === "" ? null : Number(e.target.value))}
                  >
                    {week === null ? <option value="">No week</option> : null}
                    {weeks.map((w) => (
                      <option key={w.id} value={w.week}>
                        {w.title || `Week ${w.week}`}
                      </option>
                    ))}
                  </select>
                </label>
                {data.can.author ? (
                  <label className="fv-field">
                    <span className="fv-eyebrow">Handed in by</span>
                    <select
                      className="fv-in quiet"
                      value={solo ? "student" : "team"}
                      onChange={(e) => setSolo(e.target.value === "student")}
                    >
                      <option value="team">Each team</option>
                      <option value="student">Each student</option>
                    </select>
                  </label>
                ) : null}
                <label className="fv-field">
                  <span className="fv-eyebrow">Due</span>
                  <input className="fv-in quiet" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
                </label>
              </div>
              <div className="fv-sideactions">
                <button
                  type="button"
                  className="fv-btn primary sm"
                  disabled={!title.trim() || busy}
                  onClick={() => void save()}
                >
                  {busy ? "Saving…" : unnamed ? "Save and continue" : "Save"}
                </button>
                <button type="button" className="fv-btn ghost sm" onClick={onLeave}>
                  Cancel
                </button>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
