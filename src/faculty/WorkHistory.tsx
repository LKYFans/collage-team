"use client";

// On-platform work (docs/buckets.md), the staff side: how each student got
// to their answer. Every draft they kept, on a slider, and the sticky notes
// they wrote beside them. Read-only: nobody changes a draft or a note (0071).

import { useEffect, useMemo, useRef, useState } from "react";
import type { Student } from "@/checkins/types";
import {
  loadDraftBody,
  loadDraftList,
  loadNotes,
  loadWorkSummary,
} from "@/work/data";
import {
  dayLabel,
  deltaLabel,
  notesAt,
  sessions,
  summaryRows,
  timeLabel,
} from "@/work/model";
import {
  NOTE_FILL,
  type DraftStamp,
  type StudentWorkSummary,
  type WorkNote,
} from "@/work/types";

function message(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

const when = (iso: string) => `${dayLabel(iso)} ${timeLabel(iso)}`;

/** The card on an assignment's page: each student, how much they kept, and a way in. */
export function WorkHistoryCard(props: {
  activityId: string;
  roster: readonly Student[];
}) {
  const { activityId, roster } = props;
  const [summary, setSummary] = useState<StudentWorkSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Student | null>(null);

  useEffect(() => {
    let live = true;
    setSummary(null);
    setError(null);
    setOpen(null);
    loadWorkSummary(activityId).then(
      (s) => live && setSummary(s),
      (e) => live && setError(message(e, "Couldn't read how students worked.")),
    );
    return () => {
      live = false;
    };
  }, [activityId]);

  const rows = useMemo(
    () => summaryRows(roster, summary ?? []),
    [roster, summary],
  );
  const withWork = rows.filter((r) => r.drafts || r.notes).length;

  return (
    <section
      className="fv-card"
      style={{ marginTop: 16, padding: 16 }}
      aria-label="How students worked"
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <span className="fv-eyebrow" style={{ flex: 1 }}>
          How students worked
        </span>
        {summary ? (
          <span className="fv-sub fv-num">
            {withWork} of {rows.length} have drafts or notes
          </span>
        ) : null}
      </div>

      {open ? (
        <WorkReplay
          activityId={activityId}
          student={open}
          onBack={() => setOpen(null)}
        />
      ) : error ? (
        <p
          role="alert"
          className="fv-sub"
          style={{ marginTop: 8, color: "var(--fv-amber)" }}
        >
          {error}
        </p>
      ) : !summary ? (
        <p className="fv-sub" style={{ marginTop: 8 }}>
          Reading…
        </p>
      ) : (
        <>
          <p className="fv-sub" style={{ marginTop: 6, lineHeight: 1.5 }}>
            Every draft a student kept while writing here, and the notes they
            wrote beside them. Students know you can see these; they aren&apos;t
            graded.
          </p>
          <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
            {rows.map((r) => (
              <li
                key={r.student.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "6px 4px",
                  borderTop: "1px solid var(--fv-neutral-200)",
                  fontSize: "var(--fv-xs)",
                  color:
                    r.drafts || r.notes ? "var(--fv-navy)" : "var(--fv-muted)",
                }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>{r.student.name}</span>
                <span className="fv-num fv-sub">
                  {r.drafts || r.notes
                    ? `${r.drafts} ${r.drafts === 1 ? "draft" : "drafts"} · ${r.notes} ${r.notes === 1 ? "note" : "notes"}` +
                      (r.last_at ? ` · last ${when(r.last_at)}` : "")
                    : "Nothing yet"}
                </span>
                <button
                  type="button"
                  className="fv-btn outline sm"
                  style={{ height: 26, padding: "0 9px" }}
                  disabled={!r.drafts && !r.notes}
                  onClick={() => setOpen(r.student)}
                  title={`How ${r.student.name} worked`}
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** One student's drafts on a slider, with their notes. */
export function WorkReplay(props: {
  activityId: string;
  student: Student;
  onBack: () => void;
}) {
  const { activityId, student, onBack } = props;
  const [drafts, setDrafts] = useState<DraftStamp[] | null>(null);
  const [notes, setNotes] = useState<WorkNote[]>([]);
  const [at, setAt] = useState(0);
  const [body, setBody] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map<number, string>());

  useEffect(() => {
    let live = true;
    cache.current = new Map();
    setDrafts(null);
    setError(null);
    Promise.all([
      loadDraftList(activityId, student.id),
      loadNotes(activityId, student.id),
    ]).then(
      ([d, n]) => {
        if (!live) return;
        setDrafts(d);
        setNotes(n);
        setAt(d.length ? d[d.length - 1].n : 0);
      },
      (e) => live && setError(message(e, "Couldn't read their drafts.")),
    );
    return () => {
      live = false;
    };
  }, [activityId, student.id]);

  // The text of the draft the slider is on. Dragging fires for every step,
  // so it waits for the slider to rest before asking.
  useEffect(() => {
    if (!at) return;
    const hit = cache.current.get(at);
    if (hit !== undefined) {
      setBody(hit);
      return;
    }
    setBody(null);
    let live = true;
    const t = setTimeout(() => {
      loadDraftBody(activityId, student.id, at).then(
        (b) => {
          cache.current.set(at, b);
          if (live) setBody(b);
        },
        (e) => live && setError(message(e, `Couldn't read draft ${at}.`)),
      );
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [activityId, student.id, at]);

  const list = drafts ?? [];
  const index = list.findIndex((d) => d.n === at);
  const cur = index >= 0 ? list[index] : null;
  const prevWords = index > 0 ? list[index - 1].words : 0;
  const sittings = useMemo(() => sessions(list), [list]);
  const beside = notesAt(notes, at);

  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button type="button" className="fv-btn ghost sm" onClick={onBack}>
          ← Everyone
        </button>
        <strong style={{ fontSize: "var(--fv-sm)", color: "var(--fv-navy)" }}>
          {student.name}
        </strong>
        <span style={{ flex: 1 }} />
        {drafts ? (
          <span className="fv-sub fv-num">
            {list.length} {list.length === 1 ? "draft" : "drafts"} in{" "}
            {sittings.length} {sittings.length === 1 ? "sitting" : "sittings"} ·{" "}
            {notes.length} {notes.length === 1 ? "note" : "notes"}
          </span>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="fv-sub"
          style={{ marginTop: 8, color: "var(--fv-amber)" }}
        >
          {error}
        </p>
      ) : null}

      {!drafts ? (
        <p className="fv-sub" style={{ marginTop: 8 }}>
          Reading…
        </p>
      ) : list.length ? (
        <>
          <input
            type="range"
            min={list[0].n}
            max={list[list.length - 1].n}
            step={1}
            value={at}
            onChange={(e) => setAt(Number(e.target.value))}
            aria-label={`Draft, of ${list.length}`}
            aria-valuetext={
              cur ? `Draft ${cur.n}, ${when(cur.created_at)}` : undefined
            }
            style={{ width: "100%", marginTop: 12, accentColor: "var(--fv-navy)" }}
          />
          <div
            className="fv-sub fv-num"
            style={{ display: "flex", gap: 8, marginTop: 4 }}
          >
            <span style={{ flex: 1 }}>
              {cur
                ? `Draft ${cur.n} of ${list.length} · ${when(cur.created_at)}`
                : ""}
            </span>
            {cur ? (
              <span>
                {cur.words} words ({deltaLabel(cur.words - prevWords)})
              </span>
            ) : null}
          </div>
          <div
            aria-live="polite"
            style={{
              marginTop: 8,
              padding: "10px 12px",
              border: "1px solid var(--fv-neutral-200)",
              borderRadius: "var(--fv-r-md)",
              background: "var(--fv-cream-100)",
              fontSize: "var(--fv-xs)",
              lineHeight: 1.6,
              color: "var(--fv-navy)",
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              maxHeight: 320,
              overflow: "auto",
              minHeight: 80,
            }}
          >
            {body === null ? (
              <span className="fv-sub">Reading…</span>
            ) : (
              body || <span className="fv-sub">(empty)</span>
            )}
          </div>
        </>
      ) : (
        <p className="fv-sub" style={{ marginTop: 8 }}>
          No drafts, only notes.
        </p>
      )}

      {notes.length ? (
        <div style={{ marginTop: 12 }}>
          <div className="fv-eyebrow">Notes</div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
              gap: 8,
              marginTop: 6,
            }}
          >
            {notes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => n.draft_n && setAt(n.draft_n)}
                disabled={!n.draft_n}
                title={
                  n.draft_n
                    ? `Show draft ${n.draft_n}, which this was written beside`
                    : undefined
                }
                aria-pressed={beside.includes(n)}
                style={{
                  textAlign: "left",
                  font: "inherit",
                  fontSize: "var(--fv-xs)",
                  lineHeight: 1.5,
                  color: "var(--fv-navy)",
                  background: NOTE_FILL[n.color],
                  border: beside.includes(n)
                    ? "2px solid var(--fv-navy)"
                    : "2px solid transparent",
                  borderRadius: "var(--fv-r-md)",
                  padding: "8px 10px",
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                  cursor: n.draft_n ? "pointer" : "default",
                }}
              >
                {n.body}
                <span
                  style={{
                    display: "block",
                    marginTop: 4,
                    fontSize: "var(--fv-2xs)",
                    color: "var(--fv-muted)",
                  }}
                >
                  {n.draft_n
                    ? `Draft ${n.draft_n} · `
                    : "Before the first draft · "}
                  {when(n.created_at)}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
