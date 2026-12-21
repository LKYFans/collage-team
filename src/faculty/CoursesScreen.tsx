"use client";

// The faculty home: every course this account runs or helps teach, and the
// place a new one is made. Opening a card enters that class — the Activities,
// Projects, Check-in, Teams and TFs screens all belong to the course chosen
// here.
//
// Nothing is made for an account any more. The app used to hand every new
// instructor the same two sections of one physics course whether they taught
// it or not; a course is now whatever its owner names it, and an account starts
// with none.

import { useEffect, useMemo, useRef, useState } from "react";
import { countStudents, createCourse, tintFor } from "@/checkins/data";
import type { Course } from "@/checkins/types";
import { FIcon } from "./icons";

/** By name, then section, so two sections of one course sit side by side. */
function byName(a: Course, b: Course): number {
  return (
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) ||
    (a.code ?? "").localeCompare(b.code ?? "", undefined, { numeric: true }) ||
    a.created_at.localeCompare(b.created_at)
  );
}

function students(n: number | undefined): string {
  if (n === undefined) return "";
  if (n === 0) return "No students yet";
  return n === 1 ? "1 student" : `${n} students`;
}

export function CoursesScreen({
  courses,
  uid,
  failed,
  onOpen,
  onCreated,
}: {
  courses: Course[];
  /** Decides which cards are this account's own and which it helps teach. */
  uid?: string;
  /** The list could not be read — say so rather than offer to make a first course. */
  failed?: boolean;
  onOpen: (id: string) => void;
  /** A course was made. The list belongs to the parent, which re-reads it. */
  onCreated: (course: Course) => Promise<void>;
}) {
  const [creating, setCreating] = useState(courses.length === 0);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [term, setTerm] = useState("");
  /** "AP 50 course": off unless the instructor ticks it (0071). */
  const [ap50, setAp50] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** The course just made, so its card can be pointed at and focused. */
  const [fresh, setFresh] = useState<Course | null>(null);
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const cards = useRef(new Map<string, HTMLButtonElement>());

  const sorted = useMemo(() => [...courses].sort(byName), [courses]);
  const mine = sorted.filter((c) => !uid || c.owner_id === uid);
  const helping = sorted.filter((c) => uid && c.owner_id !== uid);

  const ids = sorted.map((c) => c.id).join(",");
  useEffect(() => {
    if (!ids) return;
    let alive = true;
    countStudents(ids.split(","))
      .then((m) => alive && setCounts(m))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [ids]);

  // Land keyboard focus on the new card once the parent's list has it, so the
  // next Enter opens the course that was just made.
  useEffect(() => {
    if (fresh) cards.current.get(fresh.id)?.focus();
  }, [fresh, courses]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      // The flag only when ticked, so an ordinary course is made exactly as
      // one always was.
      const made = await createCourse({ name, code, term, ...(ap50 ? { legacyTypes: true } : {}) });
      await onCreated(made);
      setName("");
      setCode("");
      setTerm("");
      setAp50(false);
      setCreating(false);
      setFresh(made);
    } catch (e2) {
      setErr(String((e2 as Error)?.message ?? e2));
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (busy) return;
    setCreating(false);
    setErr(null);
  };
  const dialog = useRef<HTMLFormElement | null>(null);
  const onDialogKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab") return;
    // Tab stays in the popup: what is behind it is not answering this.
    const items = Array.from(dialog.current?.querySelectorAll<HTMLElement>("input, button:not(:disabled)") ?? []);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const card = (c: Course, theirs: boolean) => (
    <button
      key={c.id}
      type="button"
      ref={(el) => {
        if (el) cards.current.set(c.id, el);
        else cards.current.delete(c.id);
      }}
      className={`fv-coursecard${fresh?.id === c.id ? " fresh" : ""}`}
      onClick={() => onOpen(c.id)}
    >
      <span className="fv-coursecard-band" style={{ background: tintFor(c.name) }} aria-hidden="true" />
      <span className="fv-coursecard-body">
        <span className="fv-coursecard-name">{c.name}</span>
        <span className="fv-coursecard-meta">
          {[c.code, c.term].filter(Boolean).join(" · ") || "\u00a0"}
        </span>
        <span className="fv-coursecard-foot">
          <span className="fv-num">{students(counts.get(c.id))}</span>
          {theirs ? null : <span className="fv-badge secondary">Teaching fellow</span>}
        </span>
      </span>
    </button>
  );

  const newCourse = (
          <form
            ref={dialog}
            className="fv-dialog fv-newcourse-pop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fv-newcourse-title"
            onSubmit={(e) => void submit(e)}
          >
            <div className="fv-newcourse-title" id="fv-newcourse-title">
              {courses.length ? "New course" : "Create your first course"}
            </div>
            <label className="fv-newcourse-field">
              <span className="fv-newcourse-lbl">Course name</span>
              <input
                className="fv-in"
                value={name}
                autoFocus
                maxLength={120}
                placeholder="e.g. Introduction to Chemistry"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="fv-newcourse-row">
              <label className="fv-newcourse-field">
                <span className="fv-newcourse-lbl">
                  Section or code <span className="fv-newcourse-opt">optional</span>
                </span>
                <input
                  className="fv-in"
                  value={code}
                  maxLength={40}
                  placeholder="e.g. CHEM 101-A"
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <label className="fv-newcourse-field">
                <span className="fv-newcourse-lbl">
                  Term <span className="fv-newcourse-opt">optional</span>
                </span>
                <input
                  className="fv-in"
                  value={term}
                  maxLength={40}
                  placeholder="e.g. Spring 2027"
                  onChange={(e) => setTerm(e.target.value)}
                />
              </label>
            </div>
            {/* Which types the course offers. Off by default: Combo, Challenge,
                Skills and Amplify are AP 50's own, and any other course hands
                work in as an Assignment. Changed later from "+ Activity". */}
            <label className="fv-newcourse-check">
              <input type="checkbox" checked={ap50} onChange={(e) => setAp50(e.target.checked)} />
              <span>
                <span className="fv-newcourse-lbl">AP 50 course</span>
                <span className="fv-newcourse-hint">
                  Adds the Combo, Challenge, Skills and Amplify activity types.
                </span>
              </span>
            </label>
            {err ? (
              <div role="alert" className="fv-newcourse-err">
                {err}
              </div>
            ) : null}
            <div className="fv-newcourse-btns">
              <button type="submit" className="fv-btn primary" disabled={!name.trim() || busy}>
                {busy ? "Creating…" : "Create course"}
              </button>
              <button type="button" className="fv-btn ghost" disabled={busy} onClick={close}>
                Cancel
              </button>
            </div>
          </form>
  );

  return (
    <div className="fv-panel">
      {creating && !failed ? (
        <div
          className="fv-overlay"
          role="presentation"
          onKeyDown={onDialogKey}
          // Only a press that starts on the backdrop closes it, so a drag out of a field can't.
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          {newCourse}
        </div>
      ) : null}
      <div className="fv-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="fv-h1">Courses</h1>
        </div>
        {failed ? null : (
          <div className="fv-headbtns">
            <button
              type="button"
              className="fv-btn primary"
              onClick={() => {
                setCreating(true);
                setErr(null);
              }}
            >
              <FIcon name="add" size={16} />
              New course
            </button>
          </div>
        )}
      </div>

      <div className="fv-scroll">
        {failed ? (
          <div className="fv-card fv-newcourse">
            <div className="fv-newcourse-title">Couldn&rsquo;t load your courses</div>
            <p className="fv-sub" style={{ margin: "6px 0 14px", maxWidth: "60ch" }}>
              Reload to try again.
            </p>
            <button type="button" className="fv-btn outline" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
        ) : null}

        {!courses.length && !failed && !creating ? <div className="fv-sub">No courses yet.</div> : null}

        {fresh && courses.some((c) => c.id === fresh.id) ? (
          <div role="status" className="fv-sub fv-coursemade">
            Created &ldquo;{fresh.name}&rdquo;.
          </div>
        ) : null}

        {mine.length ? (
          <section className="fv-coursegroup" aria-label="Your courses">
            {helping.length ? <div className="fv-eyebrow fv-coursegroup-h">Your courses</div> : null}
            <div className="fv-coursegrid">{mine.map((c) => card(c, true))}</div>
          </section>
        ) : null}

        {helping.length ? (
          <section className="fv-coursegroup" aria-label="Courses you help teach">
            <div className="fv-eyebrow fv-coursegroup-h">Courses you help teach</div>
            <div className="fv-coursegrid">{helping.map((c) => card(c, false))}</div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
