"use client";

// A course's sections (0069): made, renamed and removed here, on Roster and
// teams and beside the TF list.
//
// A section is only a name. Who is in it is each student's own row, set on the
// roster or carried in by a class list with a Section column; which TFs lead
// it is set on the TF list. So removing one deletes nothing but the name: its
// students stay on the roster and on their teams, in no section.

import { useEffect, useRef, useState } from "react";
import { addSection, removeSection, renameSection, setStudentsSection } from "@/checkins/data";
import { NO_SECTION, sectionKey, tfsOf } from "@/checkins/sections";
import type { CourseSection, CourseTF, Student } from "@/checkins/types";
import { FIcon } from "./icons";

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function SectionsPanel(props: {
  courseId: string;
  sections: CourseSection[];
  roster: Student[];
  tfs: CourseTF[];
  onChanged: () => void;
  onError: (e: unknown) => void;
  /** Changes each time the host's own Add section button is pressed: the name box takes the cursor. */
  focusKey?: number;
}): JSX.Element {
  const { courseId, sections, roster, tfs, onChanged, onError } = props;
  const [name, setName] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** Two presses to remove: window.confirm is suppressed in this app. */
  const [armed, setArmed] = useState<string | null>(null);
  const [fillWith, setFillWith] = useState("");
  const nameBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!props.focusKey) return;
    nameBox.current?.scrollIntoView?.({ block: "center" });
    nameBox.current?.focus();
  }, [props.focusKey]);

  const known = new Set(sections.map((s) => s.id));
  const countOf = (key: string) => roster.filter((s) => sectionKey(s, known) === key).length;
  const loose = roster.filter((s) => sectionKey(s, known) === NO_SECTION);
  const fillTarget = sections.find((s) => s.id === fillWith) ?? sections[0] ?? null;

  async function run(work: () => Promise<string | null>) {
    setBusy(true);
    setNote(null);
    try {
      const said = await work();
      if (said) setNote(said);
      onChanged();
    } catch (e) {
      setNote(String((e as Error)?.message ?? e));
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  const add = () => {
    const next = name.trim();
    if (!next) return;
    void run(async () => {
      await addSection(courseId, next, sections.reduce((n, s) => Math.max(n, s.position), -1) + 1);
      setName("");
      return null;
    });
  };

  const rename = (s: CourseSection) => {
    const next = (names[s.id] ?? s.name).trim();
    const drop = () =>
      setNames((prev) => {
        const rest = { ...prev };
        delete rest[s.id];
        return rest;
      });
    if (!next || next === s.name) return drop();
    void run(async () => {
      await renameSection(s.id, next);
      drop();
      return null;
    });
  };

  const remove = (s: CourseSection) => {
    setArmed(null);
    const n = countOf(s.id);
    void run(async () => {
      await removeSection(s.id);
      return `Removed ${s.name}.` + (n ? ` Its ${plural(n, "student is", "students are")} still on the roster and on their teams, in no section.` : "");
    });
  };

  return (
    <div className="fv-card fv-sections" style={{ padding: 16, marginBottom: 14 }}>
      <div className="fv-eyebrow">Sections</div>
      <div className="fv-sub" style={{ marginTop: 6, lineHeight: 1.5 }}>
        Teams are formed inside a section, never across two. Put each student in one with the
        Section pick on their row, or import a class list with a Section column.
      </div>

      {sections.length ? (
        <ul className="fv-sectionlist">
          {sections.map((s) => {
            const led = tfsOf(s.id, tfs);
            return (
              <li key={s.id}>
                <input
                  className="fv-in quiet"
                  aria-label={`Name of ${s.name}`}
                  value={names[s.id] ?? s.name}
                  disabled={busy}
                  onChange={(e) => setNames((prev) => ({ ...prev, [s.id]: e.target.value }))}
                  onBlur={() => rename(s)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setNames((prev) => ({ ...prev, [s.id]: s.name }));
                  }}
                />
                <span className="fv-sub fv-num">{plural(countOf(s.id), "student", "students")}</span>
                <span className="fv-sub fv-sectionlist-tfs">{led.length ? led.join(", ") : "No TF yet"}</span>
                {armed === s.id ? (
                  <button
                    type="button"
                    className="fv-btn sm"
                    style={{ height: 24, padding: "0 8px", color: "var(--fv-destructive)" }}
                    disabled={busy}
                    onClick={() => remove(s)}
                    onBlur={() => setArmed(null)}
                  >
                    Remove?
                  </button>
                ) : (
                  <button
                    type="button"
                    className="fv-iconbtn"
                    style={{ width: 24, height: 24 }}
                    aria-label={`Remove ${s.name}`}
                    disabled={busy}
                    onClick={() => setArmed(s.id)}
                  >
                    <FIcon name="close" size={15} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="fv-sectionadd">
        <input
          ref={nameBox}
          className="fv-in"
          placeholder={sections.length ? "Add another section" : "Name the first section, e.g. Section A"}
          aria-label="New section name"
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
        />
        <button type="button" className="fv-btn primary sm" disabled={busy || !name.trim()} onClick={add}>
          Add section
        </button>
      </div>

      {/* The quick way through a class that is mostly one section: everyone
          not placed yet, at once. */}
      {fillTarget && loose.length ? (
        <div className="fv-sectionadd">
          <span className="fv-sub" style={{ flex: 1, minWidth: 160 }}>
            {plural(loose.length, "student is", "students are")} in no section.
          </span>
          <select
            className="fv-select fv-rowselect"
            aria-label="Section for the students in none"
            value={fillTarget.id}
            disabled={busy}
            onChange={(e) => setFillWith(e.target.value)}
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="fv-btn outline sm"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await setStudentsSection(loose.map((s) => s.id), fillTarget.id);
                return `Put ${plural(loose.length, "student", "students")} in ${fillTarget.name}.`;
              })
            }
          >
            Put them all in it
          </button>
        </div>
      ) : null}

      {note ? (
        <div className="fv-sub fv-note" role="status">
          {note}
        </div>
      ) : null}
    </div>
  );
}
