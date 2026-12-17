"use client";

// On-platform work (docs/buckets.md): the student's own answer to an
// assignment, written here, with every draft kept and sticky notes beside it,
// so their instructor sees how they got to the answer and not only the
// answer. It is MyWork with the drafts and notes round it; handing in is
// MyWork's, unchanged.

import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import {
  addNote,
  loadDraftBody,
  loadDraftList,
  loadNotes,
  saveDraft,
} from "@/work/data";
import {
  dayLabel,
  deltaLabel,
  draftRange,
  saveLine,
  timeLabel,
  timeline,
  wordCount,
} from "@/work/model";
import {
  NOTE_COLORS,
  NOTE_FILL,
  type DraftStamp,
  type NoteColor,
  type WorkNote,
} from "@/work/types";
import { useDraftSaver } from "@/work/useDraftSaver";
import { MyWork } from "./MyWork";
import { Tutor } from "./Tutor";

const CSS = `
.sv-ws { margin-top: 0; }
.sv-ws-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 18px; margin-top: 12px; }
@media (max-width: 900px) { .sv-ws-cols { grid-template-columns: 1fr; } }
.sv-ws-notes { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin-top: 10px; }
.sv-ws-note { border-radius: var(--radius-md); padding: 9px 10px; font-size: var(--text-xs); line-height: 1.5;
  color: var(--navy); white-space: pre-wrap; overflow-wrap: anywhere; box-shadow: 0 1px 0 rgba(0,0,0,.06); }
.sv-ws-note small { display: block; margin-top: 6px; color: var(--muted-foreground); font-size: var(--text-2xs); }
.sv-ws-swatch { width: 22px; height: 22px; border-radius: 999px; border: 2px solid transparent; cursor: pointer; padding: 0; }
.sv-ws-swatch[aria-checked="true"] { border-color: var(--navy); }
.sv-ws-day { font-size: var(--text-2xs); font-weight: 600; color: var(--muted-foreground); text-transform: uppercase;
  letter-spacing: .04em; margin: 12px 0 6px; }
.sv-ws-row { display: flex; align-items: baseline; gap: 8px; padding: 6px 8px; border-radius: var(--radius-md);
  font-size: var(--text-xs); color: var(--navy); }
.sv-ws-row:hover { background: var(--cream-300); }
.sv-ws-dot { width: 8px; height: 8px; border-radius: 999px; flex: none; align-self: center; }
`;

function message(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

export function Workspace(props: {
  assignment: Assignment;
  enrolment: Enrolment;
  onBack: () => void;
  onSubmit: (text: string, expectedUpdatedAt: string | null) => Promise<void>;
  /** Show the AI tutor (AI for students, 0072) beside the drafts and notes. */
  tutor?: boolean;
}) {
  const { assignment, enrolment, onBack, onSubmit, tutor } = props;
  const aid = assignment.activity.id;
  const sid = enrolment.student.id;
  const graded = assignment.myResult?.status === "scored";

  const [drafts, setDrafts] = useState<DraftStamp[]>([]);
  const [notes, setNotes] = useState<WorkNote[]>([]);
  /** The last draft kept, once read: undefined until then, null for none. */
  const [start, setStart] = useState<
    { n: number; body: string } | null | undefined
  >(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [put, setPut] = useState<{ text: string; seq: number } | null>(null);
  /** What's in the answer box, as MyWork last said. */
  const boxRef = useRef("");
  /**
   * The last draft, when it is newer than the answer handed in and isn't
   * what the box opened with: on another device, the box has the handed-in
   * answer (or nothing) and the student's latest work is here.
   */
  const [newer, setNewer] = useState<{
    n: number;
    at: string;
    body: string;
  } | null>(null);
  const storedAt = assignment.myResult?.updated_at ?? null;

  useEffect(() => {
    let live = true;
    setStart(undefined);
    setLoadError(null);
    void (async () => {
      try {
        const [list, ns] = await Promise.all([
          loadDraftList(aid, sid),
          loadNotes(aid, sid),
        ]);
        const last = list[list.length - 1];
        const body = last ? await loadDraftBody(aid, sid, last.n) : null;
        if (!live) return;
        setDrafts(list);
        setNotes(ns);
        setStart(last && body !== null ? { n: last.n, body } : null);
        if (
          last &&
          body !== null &&
          body !== boxRef.current &&
          (!storedAt || Date.parse(last.created_at) > Date.parse(storedAt))
        ) {
          setNewer({ n: last.n, at: last.created_at, body });
        }
      } catch (e) {
        if (live) setLoadError(message(e, "Your drafts couldn't be read."));
      }
    })();
    return () => {
      live = false;
    };
    // storedAt is read once, as the box was: a hand-in later doesn't reopen this.
  }, [aid, sid]);

  const onSaved = useCallback((n: number, body: string) => {
    setDrafts((ds) =>
      ds.length && ds[ds.length - 1].n >= n
        ? ds
        : [
            ...ds,
            { n, created_at: new Date().toISOString(), words: wordCount(body) },
          ],
    );
  }, []);
  const save = useCallback((body: string) => saveDraft(aid, body), [aid]);
  const saver = useDraftSaver({
    start,
    // Nothing is saved before the drafts are read (a failed read included).
    enabled: !graded,
    save,
    onSaved,
  });
  const saverOnText = saver.onText;
  const onText = useCallback(
    (t: string) => {
      boxRef.current = t;
      saverOnText(t);
    },
    [saverOnText],
  );

  const saved = loadError
    ? `Drafts aren't being kept: ${loadError} Your typing is still kept on this device.`
    : graded
      ? "Graded · drafts are no longer kept"
      : start === undefined
        ? "Reading your drafts…"
        : saveLine(saver.state, saver.latest);

  const [opening, setOpening] = useState<number | null>(null);
  const [useError, setUseError] = useState<string | null>(null);
  const putBack = useCallback(
    async (n: number) => {
      setOpening(n);
      setUseError(null);
      try {
        // What's in the box now is kept first, so putting an old draft back
        // loses nothing.
        await saver.flush();
        const body = await loadDraftBody(aid, sid, n);
        setPut({ text: body, seq: Date.now() });
      } catch (e) {
        setUseError(message(e, `Draft ${n} couldn't be opened.`));
      } finally {
        setOpening(null);
      }
    },
    [aid, sid, saver],
  );

  const panel = (
    <div className="sv-card sv-ws">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <span className="sv-eyebrow" style={{ flex: 1 }}>
          How you got here
        </span>
        <span className="sv-sub">
          Your instructor and TFs can see your drafts and notes. They show how
          you worked; they aren&apos;t graded.
        </span>
      </div>
      {newer ? (
        <div
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            marginTop: 10,
            padding: "10px 12px",
            border: "1px solid var(--cream-500)",
            background: "var(--cream-300)",
            borderRadius: "var(--radius-md)",
            fontSize: "var(--text-xs)",
            color: "var(--navy)",
          }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            Your last draft (draft {newer.n}, {dayLabel(newer.at)}{" "}
            {timeLabel(newer.at)}) is newer than what&apos;s in the answer box.
          </span>
          <button
            type="button"
            className="sv-btn primary sm"
            onClick={() => {
              setPut({ text: newer.body, seq: Date.now() });
              setNewer(null);
            }}
          >
            Put it in the box
          </button>
          <button
            type="button"
            className="sv-btn ghost sm"
            onClick={() => setNewer(null)}
          >
            Keep the box as it is
          </button>
        </div>
      ) : null}
      <div className="sv-ws-cols">
        <NoteBoard
          notes={notes}
          disabled={graded || loadError !== null || start === undefined}
          onAdd={async (body, color) => {
            const n = await addNote(aid, body, color);
            setNotes((ns) => [...ns, n]);
          }}
        />
        <DraftTimeline
          drafts={drafts}
          notes={notes}
          canUse={!graded && start !== undefined}
          opening={opening}
          onUse={(n) => void putBack(n)}
          error={useError}
        />
      </div>
    </div>
  );

  return (
    <MyWork
      assignment={assignment}
      enrolment={enrolment}
      mode="indiv"
      onBack={onBack}
      onSubmit={onSubmit}
      workspace={{
        onText,
        put,
        saved,
        panel: tutor ? (
          <>
            {panel}
            <Tutor
              activityId={aid}
              studentId={sid}
              flush={saver.flush}
              closed={
                graded
                  ? "Graded · the tutor is closed for this assignment. Your conversation stays here."
                  : null
              }
            />
          </>
        ) : (
          panel
        ),
      }}
    />
  );
}

/* ------------------------------------------------------------- the board */

function NoteBoard(props: {
  notes: WorkNote[];
  disabled: boolean;
  onAdd: (body: string, color: NoteColor) => Promise<void>;
}) {
  const { notes, disabled, onAdd } = props;
  const [body, setBody] = useState("");
  const [color, setColor] = useState<NoteColor>("yellow");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onAdd(body, color);
      setBody("");
    } catch (err) {
      setError(message(err, "The note couldn't be added."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Thinking board">
      <div className="sv-eyebrow">Thinking board</div>
      <form onSubmit={(e) => void submit(e)} style={{ marginTop: 8 }}>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={500}
          disabled={disabled || busy}
          placeholder="A thought, a question, a step you tried…"
          aria-label="New sticky note"
          style={{
            width: "100%",
            minHeight: 60,
            padding: "8px 10px",
            border: "1px solid var(--neutral-200)",
            borderRadius: "var(--radius-md)",
            background: NOTE_FILL[color],
            color: "var(--navy)",
            font: "inherit",
            fontSize: "var(--text-xs)",
            resize: "vertical",
          }}
        />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginTop: 6,
          }}
        >
          <div
            role="radiogroup"
            aria-label="Note colour"
            style={{ display: "flex", gap: 6, flex: 1 }}
          >
            {NOTE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={c === color}
                aria-label={c}
                className="sv-ws-swatch"
                style={{ background: NOTE_FILL[c] }}
                onClick={() => setColor(c)}
                disabled={disabled}
              />
            ))}
          </div>
          <button
            type="submit"
            className="sv-btn outline sm"
            disabled={disabled || busy || !body.trim()}
          >
            {busy ? "Adding…" : "Add note"}
          </button>
        </div>
        {error ? (
          <div
            role="alert"
            style={{
              marginTop: 6,
              fontSize: "var(--text-xs)",
              color: "var(--amber-700)",
            }}
          >
            {error}
          </div>
        ) : null}
      </form>
      {notes.length ? (
        <div className="sv-ws-notes">
          {[...notes].reverse().map((n) => (
            <div
              key={n.id}
              className="sv-ws-note"
              style={{ background: NOTE_FILL[n.color] }}
            >
              {n.body}
              <small>
                {n.draft_n ? `Draft ${n.draft_n} · ` : ""}
                {dayLabel(n.created_at)} {timeLabel(n.created_at)}
              </small>
            </div>
          ))}
        </div>
      ) : (
        <p className="sv-sub" style={{ marginTop: 10, lineHeight: 1.5 }}>
          Notes are for your thinking: what you tried, what confused you, what
          to check. Each is kept with the draft you were on.
        </p>
      )}
    </section>
  );
}

/* ---------------------------------------------------------- the timeline */

function DraftTimeline(props: {
  drafts: DraftStamp[];
  notes: WorkNote[];
  canUse: boolean;
  opening: number | null;
  onUse: (n: number) => void;
  error: string | null;
}) {
  const { drafts, notes, canUse, opening, onUse, error } = props;
  const days = useMemo(() => timeline(drafts, notes), [drafts, notes]);
  const [open, setOpen] = useState<number | null>(null);

  return (
    <section aria-label="Drafts">
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <span className="sv-eyebrow" style={{ flex: 1 }}>
          Drafts
        </span>
        <span className="sv-sub">
          {drafts.length === 1 ? "1 kept" : `${drafts.length} kept`}
        </span>
      </div>
      {error ? (
        <div
          role="alert"
          style={{
            marginTop: 6,
            fontSize: "var(--text-xs)",
            color: "var(--amber-700)",
          }}
        >
          {error}
        </div>
      ) : null}
      {!days.length ? (
        <p className="sv-sub" style={{ marginTop: 10, lineHeight: 1.5 }}>
          Start writing: each version of your answer is kept here as you go, and
          you can put any of them back.
        </p>
      ) : (
        <div style={{ maxHeight: 360, overflow: "auto", marginTop: 4 }}>
          {days.map((d) => (
            <div key={d.day}>
              <div className="sv-ws-day">{d.day}</div>
              {d.items.map((it) =>
                it.kind === "note" ? (
                  <div key={`n${it.note.id}`} className="sv-ws-row">
                    <span
                      className="sv-ws-dot"
                      style={{
                        background: NOTE_FILL[it.note.color],
                        outline: "1px solid var(--neutral-200)",
                      }}
                    />
                    <span className="sv-ellip" style={{ flex: 1, minWidth: 0 }}>
                      Note: {it.note.body}
                    </span>
                    <span className="sv-sub">{timeLabel(it.at)}</span>
                  </div>
                ) : (
                  <div key={`s${it.session.from}`}>
                    <div className="sv-ws-row">
                      <span
                        className="sv-ws-dot"
                        style={{ background: "var(--navy)" }}
                      />
                      <span style={{ fontWeight: 600 }}>
                        {draftRange(it.session)}
                      </span>
                      <span className="sv-sub" style={{ flex: 1 }}>
                        {timeLabel(it.session.start)}
                        {it.session.end !== it.session.start
                          ? `–${timeLabel(it.session.end)}`
                          : ""}{" "}
                        · {it.session.words} words (
                        {deltaLabel(it.session.delta)})
                      </span>
                      <button
                        type="button"
                        className="sv-btn link sm"
                        aria-expanded={open === it.session.from}
                        onClick={() =>
                          setOpen((o) =>
                            o === it.session.from ? null : it.session.from,
                          )
                        }
                      >
                        {open === it.session.from ? "Hide" : "Show"}
                      </button>
                    </div>
                    {open === it.session.from
                      ? drafts
                          .filter(
                            (x) =>
                              x.n >= it.session.from && x.n <= it.session.to,
                          )
                          .map((x) => (
                            <div
                              key={x.n}
                              className="sv-ws-row"
                              style={{ paddingLeft: 24 }}
                            >
                              <span style={{ flex: 1 }}>
                                Draft {x.n} · {timeLabel(x.created_at)} ·{" "}
                                {x.words} words
                              </span>
                              <button
                                type="button"
                                className="sv-btn outline sm"
                                disabled={!canUse || opening !== null}
                                onClick={() => onUse(x.n)}
                                title={`Put draft ${x.n} back in the answer box. What's there now is kept first.`}
                              >
                                {opening === x.n
                                  ? "Opening…"
                                  : "Use this draft"}
                              </button>
                            </div>
                          ))
                      : null}
                  </div>
                ),
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
