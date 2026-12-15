"use client";

// The idea board itself: columns of sticky notes. One component for both
// sides. Given `onStep` it is the team's board to work on (add, reword, drag,
// vote, park and say why); without it, it is read only, as the teaching team
// sees it in the replay.
//
// Every change is a step (src/workspace/board.ts) handed to `onStep`; this
// component never changes the board itself, so what it shows is always the
// steps played back.

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  cleanName,
  cleanNote,
  cleanWhy,
  IDEAS,
  NAME_MAX,
  newId,
  NOTE_MAX,
  PARKED,
  ranks,
  votesLeft,
  WHY_MAX,
  type Board,
  type BoardEvent,
  type BoardPerson,
  type Note,
} from "@/workspace";
import "./board.css";

/** Sticky colours, one per teammate in roster order. Light enough for navy text. */
const STICKY = ["#dcecfa", "#d9f2e3", "#ffe9b3", "#d4f1f4", "#fbe0ec", "#e4e3fb", "#e8f0d4", "#f6e3d3"];

export function stickyOf(people: BoardPerson[], by: string | null): string {
  const i = people.findIndex((p) => p.id === by);
  return i < 0 ? "#eceef1" : STICKY[i % STICKY.length];
}

export function Avatar({ person, size = 22 }: { person: BoardPerson | undefined; size?: number }) {
  return (
    <span
      className="ib-av"
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.42)), background: person?.tint ?? "#5d7288" }}
      title={person?.name ?? "Someone who has left"}
    >
      {person?.initials ?? "?"}
    </span>
  );
}

interface Drag {
  id: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  w: number;
  col: string;
  index: number;
}

interface Press {
  id: string;
  x: number;
  y: number;
  touch: boolean;
  el: HTMLElement;
  timer: number | undefined;
}

export function IdeaBoard({
  board,
  people,
  me,
  onStep,
  onOutOfVotes,
  focusNote = null,
  dim,
  label = "Idea board",
}: {
  board: Board;
  people: BoardPerson[];
  /** The student looking (a roster id); null for the teaching team. */
  me: string | null;
  /** Present: the board can be worked on, and each change is handed here. */
  onStep?: (e: BoardEvent) => void;
  /** A vote was tried with none left. */
  onOutOfVotes?: () => void;
  /** A note to ring: the one the replay's current step is about. */
  focusNote?: string | null;
  /** Notes to fade: the replay's "only this person". */
  dim?: (note: Note) => boolean;
  label?: string;
}) {
  const live = !!onStep && !!me;
  const rank = useMemo(() => ranks(board), [board]);
  const left = votesLeft(board, me);
  const who = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const [adding, setAdding] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newCol, setNewCol] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const cols = useRef(new Map<string, HTMLDivElement>());
  const press = useRef<Press | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const refocus = useRef<string | null>(null);
  dragRef.current = drag;

  const step = (e: BoardEvent) => onStep?.(e);

  // A card that moved to another column is a new element: give it focus back.
  useEffect(() => {
    if (!refocus.current) return;
    const el = scroller.current?.querySelector<HTMLElement>(`[data-note="${refocus.current}"]`);
    refocus.current = null;
    el?.focus();
  });

  // ------------------------------------------------------------ dragging

  /** Where a card dropped at (x, y) would go: the column under it, and its place there. */
  const target = (x: number, y: number, id: string): { col: string; index: number } => {
    let best: { col: string; d: number } | null = null;
    for (const [col, el] of cols.current) {
      const r = el.getBoundingClientRect();
      const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      if (!best || d < best.d) best = { col, d };
    }
    const col = best?.col ?? IDEAS;
    const cards = [...(cols.current.get(col)?.querySelectorAll<HTMLElement>("[data-note]") ?? [])].filter((c) => c.dataset.note !== id);
    let index = 0;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (y > r.top + r.height / 2) index++;
    }
    return { col, index };
  };

  const begin = (p: Press) => {
    const r = p.el.getBoundingClientRect();
    const d: Drag = { id: p.id, x: p.x, y: p.y, dx: p.x - r.left, dy: p.y - r.top, w: r.width, ...target(p.x, p.y, p.id) };
    setDrag(d);
    navigator.vibrate?.(8);
  };

  useEffect(() => {
    if (!live) return;
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      const d = dragRef.current;
      if (!d) {
        const far = Math.hypot(e.clientX - p.x, e.clientY - p.y);
        if (p.touch) {
          // Moving before the long press is a scroll, not a drag.
          if (far > 8) {
            window.clearTimeout(p.timer);
            press.current = null;
          }
        } else if (far > 5) {
          begin(p);
        }
        return;
      }
      const sc = scroller.current;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (e.clientX < r.left + 48) sc.scrollLeft -= 14;
        else if (e.clientX > r.right - 48) sc.scrollLeft += 14;
      }
      setDrag({ ...d, x: e.clientX, y: e.clientY, ...target(e.clientX, e.clientY, d.id) });
    };
    const up = () => {
      const p = press.current;
      if (p) window.clearTimeout(p.timer);
      press.current = null;
      const d = dragRef.current;
      if (!d) return;
      setDrag(null);
      const from = board.columns.find((c) => c.notes.includes(d.id));
      if (from && from.id === d.col && from.notes.indexOf(d.id) === d.index) return;
      refocus.current = d.id;
      step({ kind: "move", note: d.id, col: d.col, index: d.index });
    };
    // While a finger drags a card, the page must not scroll under it.
    const hold = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("touchmove", hold, { passive: false });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("touchmove", hold);
    };
    // board is read when a drop lands; the listeners are re-added when it changes.
  }, [live, board]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerDown = (e: React.PointerEvent<HTMLElement>, id: string) => {
    if (!live || e.button !== 0 || editing === id) return;
    if ((e.target as HTMLElement).closest("button,textarea,input")) return;
    const p: Press = { id, x: e.clientX, y: e.clientY, touch: e.pointerType === "touch", el: e.currentTarget, timer: undefined };
    if (p.touch) p.timer = window.setTimeout(() => press.current === p && begin(p), 260);
    press.current = p;
  };

  // A card moves with the arrow keys too: left and right between columns, up and down in one.
  const onCardKey = (e: React.KeyboardEvent, n: Note) => {
    if (!live || e.target !== e.currentTarget) return;
    const ci = board.columns.findIndex((c) => c.notes.includes(n.id));
    const col = board.columns[ci];
    if (!col) return;
    const at = col.notes.indexOf(n.id);
    let to: { col: string; index: number } | null = null;
    if (e.key === "ArrowUp" && at > 0) to = { col: col.id, index: at - 1 };
    else if (e.key === "ArrowDown" && at < col.notes.length - 1) to = { col: col.id, index: at + 1 };
    else if (e.key === "ArrowLeft" && ci > 0) to = { col: board.columns[ci - 1].id, index: Math.min(at, board.columns[ci - 1].notes.length) };
    else if (e.key === "ArrowRight" && ci < board.columns.length - 1) to = { col: board.columns[ci + 1].id, index: Math.min(at, board.columns[ci + 1].notes.length) };
    else if (e.key === "Enter" && n.by === me) {
      e.preventDefault();
      setEditing(n.id);
      return;
    } else return;
    e.preventDefault();
    if (!to) return;
    refocus.current = n.id;
    step({ kind: "move", note: n.id, col: to.col, index: to.index });
  };

  // ------------------------------------------------------------ writing

  const saveAdd = (col: string, keepOpen: boolean) => {
    const text = cleanNote(draft);
    if (text) step({ kind: "add", note: newId(), col, text });
    setDraft("");
    if (!keepOpen) setAdding(null);
  };

  const saveEdit = (n: Note, value: string) => {
    setEditing(null);
    const text = cleanNote(value);
    if (!text) step({ kind: "remove", note: n.id });
    else if (text !== n.text) step({ kind: "edit", note: n.id, text });
    refocus.current = text ? n.id : null;
  };

  const vote = (n: Note) => {
    if (!me) return;
    const mine = n.votes.includes(me);
    if (!mine && left === 0) {
      onOutOfVotes?.();
      return;
    }
    step({ kind: "vote", note: n.id, on: !mine });
  };

  // ------------------------------------------------------------ drawing

  const card = (n: Note, parked: boolean) => {
    const person = n.by ? who.get(n.by) : undefined;
    const mineVote = !!me && n.votes.includes(me);
    const r = rank.get(n.id);
    const cls = [
      "ib-note",
      parked ? "parked" : "",
      drag?.id === n.id ? "lifted" : "",
      focusNote === n.id ? "ring" : "",
      dim?.(n) ? "dim" : "",
      live ? "live" : "",
    ]
      .filter(Boolean)
      .join(" ");
    return (
      <div
        key={n.id}
        data-note={n.id}
        className={cls}
        style={{ background: stickyOf(people, n.by) }}
        tabIndex={live ? 0 : -1}
        aria-label={`${n.text}. ${person?.name ?? "Someone who has left"}${n.votes.length ? `, ${n.votes.length} vote${n.votes.length === 1 ? "" : "s"}` : ""}${r ? `, ranked ${r}` : ""}`}
        onPointerDown={(e) => onPointerDown(e, n.id)}
        onDoubleClick={() => live && n.by === me && setEditing(n.id)}
        onKeyDown={(e) => onCardKey(e, n)}
      >
        {r ? <span className={`ib-rank r${r}`} aria-hidden="true">{r}</span> : null}
        {editing === n.id ? (
          <NoteEditor initial={n.text} onDone={(v) => saveEdit(n, v)} onCancel={() => setEditing(null)} />
        ) : (
          <p className="ib-text">{n.text}</p>
        )}
        {parked ? (
          live ? (
            <WhyField note={n} onSave={(text) => step({ kind: "why", note: n.id, text })} />
          ) : n.why ? (
            <p className="ib-why">{n.why}</p>
          ) : null
        ) : null}
        <div className="ib-foot">
          <Avatar person={person} size={20} />
          {!parked && live ? (
            <button
              type="button"
              className={`ib-vote${mineVote ? " on" : ""}`}
              aria-pressed={mineVote}
              aria-label={mineVote ? "Take back your vote" : "Vote for this"}
              onClick={() => vote(n)}
            >
              <span aria-hidden="true">👍</span>
              {n.votes.length ? <span className="ib-count">{n.votes.length}</span> : null}
            </button>
          ) : !parked && n.votes.length ? (
            <span className="ib-vote ro" aria-hidden="true">
              <span>👍</span>
              <span className="ib-count">{n.votes.length}</span>
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  const placeholder = <div key="ph" className="ib-ph" aria-hidden="true" />;

  return (
    <div className={`ib${drag ? " dragging" : ""}`} aria-label={label} role="region">
      <div className="ib-scroll" ref={scroller}>
        <div className="ib-cols">
          {board.columns.map((c) => {
            const parked = c.id === PARKED;
            // The card being dragged stays where it was, hidden, so the finger
            // or mouse holding it keeps its events; a gap shows where it will land.
            const items: JSX.Element[] = [];
            let seen = 0;
            const gapHere = drag?.col === c.id;
            for (const id of c.notes) {
              const n = board.notes[id];
              if (!n) continue;
              if (id !== drag?.id) {
                if (gapHere && seen === drag.index) items.push(placeholder);
                seen++;
              }
              items.push(card(n, parked));
            }
            if (gapHere && !items.includes(placeholder)) items.push(placeholder);
            return (
              <Fragment key={c.id}>
                {parked && live ? (
                  newCol ? (
                    <div className="ib-col new">
                      <NameField
                        initial=""
                        placeholder="Column name"
                        onDone={(v) => {
                          setNewCol(false);
                          const name = cleanName(v);
                          if (name) step({ kind: "column", col: newId(), name });
                        }}
                        onCancel={() => setNewCol(false)}
                      />
                    </div>
                  ) : (
                    <button type="button" className="ib-addcol" aria-label="Add a column" title="Add a column" onClick={() => setNewCol(true)}>
                      +
                    </button>
                  )
                ) : null}
                <div
                  className={`ib-col${parked ? " parked" : ""}`}
                  ref={(el) => {
                    if (el) cols.current.set(c.id, el);
                    else cols.current.delete(c.id);
                  }}
                >
                  <div className="ib-colhead">
                    {renaming === c.id ? (
                      <NameField
                        initial={c.name}
                        placeholder="Column name"
                        onDone={(v) => {
                          setRenaming(null);
                          const name = cleanName(v);
                          if (name && name !== c.name) step({ kind: "rename", col: c.id, name });
                        }}
                        onCancel={() => setRenaming(null)}
                      />
                    ) : (
                      <h3
                        className="ib-colname"
                        onDoubleClick={() => live && !parked && setRenaming(c.id)}
                        title={live && !parked ? "Double-click to rename" : undefined}
                      >
                        {c.name}
                      </h3>
                    )}
                    <span className="ib-n">{c.notes.length}</span>
                  </div>
                  <div className="ib-list">{items}</div>
                  {live && !parked ? (
                    adding === c.id ? (
                      <textarea
                        className="ib-compose"
                        autoFocus
                        rows={2}
                        maxLength={NOTE_MAX}
                        value={draft}
                        placeholder="Write an idea"
                        aria-label={`New note in ${c.name}`}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            saveAdd(c.id, true);
                          } else if (e.key === "Escape") {
                            setDraft("");
                            setAdding(null);
                          }
                        }}
                        onBlur={() => saveAdd(c.id, false)}
                      />
                    ) : (
                      <button
                        type="button"
                        className="ib-add"
                        onClick={() => {
                          setDraft("");
                          setAdding(c.id);
                        }}
                      >
                        + Add a note
                      </button>
                    )
                  ) : null}
                </div>
              </Fragment>
            );
          })}
        </div>
      </div>
      {drag && board.notes[drag.id] ? (
        <div className="ib-ghost" style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w }} aria-hidden="true">
          <div className="ib-note" style={{ background: stickyOf(people, board.notes[drag.id].by) }}>
            <p className="ib-text">{board.notes[drag.id].text}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function NoteEditor({ initial, onDone, onCancel }: { initial: string; onDone: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  const done = useRef(false);
  const finish = (fn: () => void) => {
    if (done.current) return;
    done.current = true;
    fn();
  };
  return (
    <textarea
      className="ib-edit"
      autoFocus
      rows={3}
      maxLength={NOTE_MAX}
      value={v}
      aria-label="Note"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          finish(() => onDone(v));
        } else if (e.key === "Escape") finish(onCancel);
      }}
      onBlur={() => finish(() => onDone(v))}
    />
  );
}

function NameField({ initial, placeholder, onDone, onCancel }: { initial: string; placeholder: string; onDone: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  const done = useRef(false);
  const finish = (fn: () => void) => {
    if (done.current) return;
    done.current = true;
    fn();
  };
  return (
    <input
      className="ib-name"
      autoFocus
      maxLength={NAME_MAX}
      value={v}
      placeholder={placeholder}
      aria-label={placeholder}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(() => onDone(v));
        else if (e.key === "Escape") finish(onCancel);
      }}
      onBlur={() => finish(() => onDone(v))}
    />
  );
}

function WhyField({ note, onSave }: { note: Note; onSave: (text: string) => void }) {
  const [v, setV] = useState(note.why);
  // Someone else said why meanwhile: show theirs unless this one is being typed in.
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setV(note.why);
  }, [note.why]);
  const save = () => {
    typing.current = false;
    if (cleanWhy(v) !== note.why) onSave(v);
  };
  return (
    <textarea
      className="ib-whyin"
      rows={1}
      maxLength={WHY_MAX}
      value={v}
      placeholder="Why?"
      aria-label={`Why “${note.text}” was parked`}
      onFocus={() => (typing.current = true)}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={save}
    />
  );
}
