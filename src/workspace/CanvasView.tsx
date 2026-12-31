"use client";

// The canvas on screen: a layer of blocks moved and scaled with one CSS
// transform, over a stage that hears the pointer.
//
// Drag the background, or scroll, to pan. Pinch, or scroll with Ctrl or
// Command, to zoom about the pointer. Drag a block by its strip and resize it
// by its corner; the arrow keys do both from the same two handles. A move is
// one change however far it went: nothing is said until the block is dropped.
//
// With `edit` it is the student's own: a rail of tools down the left adds
// blocks, picks the pen and undoes, and each has a key. Without it the canvas
// is somebody else's, or a replay: it pans, zooms and opens blocks full
// screen, and changes nothing. With `onCopy` its docs, notes and links can be
// copied onto the looker's own.
//
// Full screen is the same element with other CSS, not a second copy: a chat
// waiting on its reply, or a cursor in the middle of a doc, isn't disturbed.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { LinkDialog, isGoogleDoc } from "./BlockBody";
import { NO_PAD, SIZES, fit, place, reveal, stroke, tidy, zoomAt, type Box, type Pad, type Point, type Size, type View } from "./canvas";
import { KIND_ICON, WIcon, type IconName } from "./icons";
import { isCopyable, type Block, type BlockKind, type BlockPatch, type Drawn } from "./types";

export interface CanvasEdit<B extends Drawn = Block> {
  /** `url`: the address of a new link. */
  add: (kind: BlockKind, box: Box, z: number, url?: string) => Promise<B | null>;
  change: (id: string, patch: BlockPatch, wait: number) => void;
  remove: (block: B) => void;
  /** A block was opened full screen, or closed again. */
  opened: (id: string, open: boolean) => void;
  /** A stroke of the pen: its box, and its line from the box's corner. */
  draw: (box: Box, path: string) => void;
  /** Every block moved into rows at once. */
  tidy: (to: { id: string; x: number; y: number }[]) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/** Arrow keys held down are one move, once they have been still this long. */
const KEYS_SETTLE_MS = 700;
/** How far one arrow key moves or resizes a block. */
const KEY_STEP = 20;
/** A press that moves less than this is a press, not a drag. */
const DRAG_FROM = 3;

/** What the panels around the student's own canvas cover; on a phone the rail is along the bottom. */
const PAD_MINE: Pad = { l: 108, r: 24, t: 80, b: 80 };
const PAD_MINE_PHONE: Pad = { l: 16, r: 16, t: 76, b: 148 };
const PAD_SEEN: Pad = { l: 24, r: 24, t: 80, b: 80 };
const PAD_PLAIN: Pad = { ...NO_PAD, b: 72 };

type Tool = "move" | "pen";

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function CanvasView<B extends Drawn>({
  blocks,
  edit,
  body,
  frame,
  mark,
  bring,
  pointer = false,
  onCopy,
  chrome,
  empty,
}: {
  blocks: B[];
  edit?: CanvasEdit<B>;
  /** What is inside a block. `fresh`: it was just added here, so it can take the cursor. A stroke has nothing inside. */
  body: (block: B, at: { fresh: boolean; full: boolean }) => ReactNode;
  /** What to fit on screen, when that isn't the blocks as they are now. */
  frame?: Box[];
  /** The block to pick out from the rest. */
  mark?: string | null;
  /** A block to bring on screen, each time this changes. */
  bring?: B | null;
  /** Draw a cursor at the marked block: a replay's. */
  pointer?: boolean;
  /** On somebody else's canvas: copy a block onto the looker's own. Settles once it is done or has failed. */
  onCopy?: (block: B) => Promise<void>;
  /** The panels along the top, over the canvas. Hidden while a block is full screen. */
  chrome?: ReactNode;
  /** What to say on a canvas with nothing on it. */
  empty?: string;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [full, setFull] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [tool, setTool] = useState<Tool>("move");
  const [linking, setLinking] = useState(false);
  /** The stroke being drawn, in canvas points. */
  const [line, setLine] = useState<Point[] | null>(null);
  const boxes: Box[] = frame ?? blocks;
  const boxesRef = useRef(boxes);
  boxesRef.current = boxes;
  const editing = !!edit;
  const hasChrome = !!chrome;
  const padFor = useCallback(
    (s: Size): Pad => (editing ? (s.w < 600 ? PAD_MINE_PHONE : PAD_MINE) : hasChrome ? PAD_SEEN : PAD_PLAIN),
    [editing, hasChrome],
  );

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      // Hidden behind another tab: keep the last real size.
      if (!next.w || !next.h) return;
      setSize(next);
      setView((v) => v ?? fit(boxesRef.current, next, padFor(next)));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [padFor]);

  // -------------------------------------------------- pan and zoom
  const fullRef = useRef(full);
  fullRef.current = full;
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    // By hand: React listens passively for the wheel, and this has to stop the
    // page scrolling or the browser zooming instead.
    const onWheel = (e: WheelEvent) => {
      if (fullRef.current) return;
      const zooming = e.ctrlKey || e.metaKey;
      // Over a block's own scrolling text, a scroll is that text's.
      if (!zooming && (e.target as Element).closest("[data-scrolls]")) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      setView((v) =>
        !v
          ? v
          : zooming
            ? zoomAt(v, { x: e.clientX - box.left, y: e.clientY - box.top }, Math.exp((-e.deltaY * unit) / 300))
            : { ...v, x: v.x - e.deltaX * unit, y: v.y - e.deltaY * unit },
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const fingers = useRef(new Map<number, Point>());
  const onStageDown = (e: React.PointerEvent) => {
    if (full || !(e.target as Element).hasAttribute("data-ground") || (e.pointerType === "mouse" && e.button > 1)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onStageMove = (e: React.PointerEvent) => {
    const from = fingers.current.get(e.pointerId);
    if (!from) return;
    const to = { x: e.clientX, y: e.clientY };
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    fingers.current.set(e.pointerId, to);
    const box = e.currentTarget.getBoundingClientRect();
    setView((v) => {
      if (!v) return v;
      if (!other) return { ...v, x: v.x + to.x - from.x, y: v.y + to.y - from.y };
      // Two fingers: what was between them stays between them.
      const mid = (p: Point) => ({ x: (p.x + other.x) / 2 - box.left, y: (p.y + other.y) / 2 - box.top });
      const was = mid(from);
      const is = mid(to);
      const spread = (p: Point) => Math.hypot(p.x - other.x, p.y - other.y);
      const z = zoomAt(v, was, spread(to) / Math.max(1, spread(from)));
      return { ...z, x: z.x + is.x - was.x, y: z.y + is.y - was.y };
    });
  };
  const onStageUp = (e: React.PointerEvent) => void fingers.current.delete(e.pointerId);

  const zoomBy = (factor: number) =>
    setView((v) => (v && size ? zoomAt(v, { x: size.w / 2, y: size.h / 2 }, factor) : v));

  // A block reached with the keyboard may be off screen. One reached with the
  // pointer isn't, and mustn't move under it.
  const keys = useRef(false);
  const onBlockFocus = useCallback(
    (block: Box) => {
      if (keys.current && size && !fullRef.current) setView((v) => (v ? reveal(v, block, size, padFor(size)) : v));
    },
    [size, padFor],
  );

  useEffect(() => {
    if (bring && size) setView((v) => (v ? reveal(v, bring, size, padFor(size)) : v));
    // Not when only the size changes: the student may have moved on since.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bring]);

  // ------------------------------------------------------- blocks
  const top = blocks.reduce((n, b) => Math.max(n, b.z), 0);
  const toFront = (b: B) => {
    if (edit && b.z < top) edit.change(b.id, { z: top + 1 }, 1000);
  };

  const open = useCallback(
    (id: string | null) => {
      const was = fullRef.current;
      setFull(id);
      if (was) edit?.opened(was, false);
      if (id) edit?.opened(id, true);
    },
    [edit],
  );
  // Removed from under a full screen, here or in another tab.
  const shown = full && blocks.some((b) => b.id === full) ? full : null;
  useEffect(() => {
    if (full && !shown) setFull(null);
  }, [full, shown]);

  const add = async (kind: BlockKind, url?: string) => {
    if (!edit || !view || !size || adding) return;
    setAdding(true);
    setTool("move");
    const box = place(SIZES[kind].start, blocks, view, size, padFor(size));
    const made = await edit.add(kind, box, top + 1, url);
    setAdding(false);
    if (!made) return;
    setFresh(made.id);
    setView((v) => (v ? reveal(v, box, size, padFor(size)) : v));
  };

  const fitAll = (to: Box[] = boxes) => size && setView(fit(to, size, padFor(size)));
  const tidyUp = () => {
    if (!edit || !size) return;
    const pad = padFor(size);
    const solid = blocks.filter((b) => b.kind !== "ink");
    const at = tidy(solid, { w: size.w - pad.l - pad.r, h: size.h - pad.t - pad.b });
    const moved = solid.map((b) => ({ ...b, ...at.get(b.id)! }));
    edit.tidy(moved.map(({ id, x, y }) => ({ id, x, y })));
    fitAll(moved);
  };

  // --------------------------------------------------------- keys
  const act = useRef({ add, open, edit, shown, tool });
  act.current = { add, open, edit, shown, tool };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const now = act.current;
      const el = stage.current;
      // Behind another pane, or under a popup: not this canvas's key.
      if (!el || el.closest("[hidden]") || e.defaultPrevented || document.querySelector("dialog[open], [role='menu']")) return;
      if (e.key === "Escape") {
        if (now.shown) now.open(null);
        else if (now.tool === "pen") setTool("move");
        return;
      }
      if (!now.edit || now.shown || typing(e.target)) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key === "z") {
          e.preventDefault();
          if (e.shiftKey) now.edit.redo();
          else now.edit.undo();
        } else if (key === "y") {
          e.preventDefault();
          now.edit.redo();
        }
        return;
      }
      if (e.altKey) return;
      const kind = ({ c: "chat", d: "doc", n: "note" } as const)[key as "c" | "d" | "n"];
      if (kind) void now.add(kind);
      else if (key === "l") setLinking(true);
      else if (key === "v") setTool("move");
      else if (key === "p") setTool("pen");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------------------------------------------------------- pen
  const drawing = useRef<{ id: number; points: Point[] } | null>(null);
  const at = (e: React.PointerEvent): Point => {
    const box = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - box.left - view!.x) / view!.zoom, y: (e.clientY - box.top - view!.y) / view!.zoom };
  };
  const penDown = (e: React.PointerEvent) => {
    if (!view || drawing.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = { id: e.pointerId, points: [at(e)] };
    setLine(drawing.current.points);
  };
  const penMove = (e: React.PointerEvent) => {
    const d = drawing.current;
    if (!d || d.id !== e.pointerId) return;
    d.points = [...d.points, at(e)];
    setLine(d.points);
  };
  const penUp = (e: React.PointerEvent) => {
    const d = drawing.current;
    if (!d || d.id !== e.pointerId) return;
    drawing.current = null;
    setLine(null);
    const made = e.type === "pointerup" ? stroke(d.points) : null;
    if (made) edit?.draw(made.box, made.path);
  };

  const solid = blocks.filter((b) => b.kind !== "ink");
  const inks = blocks.filter((b) => b.kind === "ink");
  const marked = mark ? blocks.find((b) => b.id === mark) : undefined;

  const railTool = (name: string, key: string, icon: IconName, run: () => void, more?: { on?: boolean; off?: boolean; label?: string }) => (
    <button
      type="button"
      aria-label={more?.label ?? name}
      aria-pressed={more?.on}
      aria-keyshortcuts={key.replace("Ctrl ", "Control+").replace("Shift ", "Shift+")}
      data-tip={`${more?.label ?? name}   ${key}`}
      data-at="end"
      disabled={more?.off}
      onClick={run}
    >
      <WIcon name={icon} />
      <span>{name}</span>
    </button>
  );

  return (
    <div
      className={`wk-stage${tool === "pen" && edit ? " pen" : ""}`}
      ref={stage}
      onKeyDownCapture={() => void (keys.current = true)}
      onPointerDownCapture={() => void (keys.current = false)}
      onPointerDown={onStageDown}
      onPointerMove={onStageMove}
      onPointerUp={onStageUp}
      onPointerCancel={onStageUp}
      data-ground
      style={view ? ({ "--wk-x": `${view.x}px`, "--wk-y": `${view.y}px`, "--wk-zoom": view.zoom } as React.CSSProperties) : undefined}
    >
      {view ? (
        <div
          className="wk-layer"
          data-ground
          style={shown ? undefined : { transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
        >
          {solid.map((b) => (
            <BlockFrame
              key={b.id}
              block={b}
              zoom={view.zoom}
              marked={mark === b.id}
              full={shown === b.id}
              hidden={shown !== null && shown !== b.id}
              edit={edit}
              onFront={() => toFront(b)}
              onFull={(on) => open(on ? b.id : null)}
              onFocus={() => onBlockFocus(b)}
              onCopy={onCopy && isCopyable(b.kind) ? () => onCopy(b) : undefined}
            >
              {body(b, { fresh: fresh === b.id, full: shown === b.id })}
            </BlockFrame>
          ))}
          {shown ? null : (
            <svg className="wk-ink" aria-hidden={inks.length === 0 && !line} role="img" aria-label={inks.length ? `${inks.length} drawn ${inks.length === 1 ? "line" : "lines"}` : undefined}>
              {inks.map((b) => (
                <path key={b.id} d={b.body} transform={`translate(${b.x} ${b.y})`} className={mark === b.id ? "marked" : undefined} />
              ))}
              {line && line.length > 1 ? <path d={line.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ")} /> : null}
            </svg>
          )}
          {pointer && marked && !shown ? (
            <svg
              className="wk-cursor"
              viewBox="0 0 24 24"
              aria-hidden
              style={{ transform: `translate(${marked.x + Math.min(marked.w, 240) / 2}px, ${marked.y + Math.min(marked.h, 80) / 2}px) scale(${1 / view.zoom})` }}
            >
              <path d="M5 3l14 8-6 1.5L10 19z" />
            </svg>
          ) : null}
        </div>
      ) : null}
      {view && !shown && empty && solid.length === 0 && inks.length === 0 ? <p className="wk-empty">{empty}</p> : null}
      {view && !shown && edit && tool === "pen" ? (
        <div className="wk-pen" onPointerDown={penDown} onPointerMove={penMove} onPointerUp={penUp} onPointerCancel={penUp} />
      ) : null}
      {view && !shown ? (
        <>
          {chrome}
          {edit ? (
            <div className="wk-rail" role="toolbar" aria-label="Canvas tools" aria-orientation="vertical">
              <div>{railTool("Claude", "C", "AutoAwesome", () => void add("chat"), { off: adding, label: "Add a Claude chat" })}</div>
              <div>
                {railTool("Move", "V", "PanTool", () => setTool("move"), { on: tool === "move" })}
                {railTool("Doc", "D", "Description", () => void add("doc"), { off: adding, label: "Add a doc" })}
                {railTool("Note", "N", "StickyNote2", () => void add("note"), { off: adding, label: "Add a note" })}
                {railTool("Link", "L", "Language", () => setLinking(true), { off: adding, label: "Add a link" })}
                {railTool("Draw", "P", "Draw", () => setTool(tool === "pen" ? "move" : "pen"), { on: tool === "pen" })}
                <button type="button" className="wk-wide" aria-label="Show my Claude tab" data-tip="Show my Claude tab" data-at="end" disabled={adding} onClick={() => void add("tab")}>
                  <WIcon name="ScreenShare" />
                  <span>Show tab</span>
                </button>
              </div>
              <div>
                {railTool("Undo", "Ctrl Z", "Undo", edit.undo, { off: !edit.canUndo })}
                {railTool("Redo", "Ctrl Shift Z", "Redo", edit.redo, { off: !edit.canRedo })}
              </div>
            </div>
          ) : null}
          <div className="wk-zoom" role="toolbar" aria-label="Zoom">
            {edit ? (
              <button type="button" className="wk-b mini" disabled={solid.length === 0} onClick={tidyUp}>
                <WIcon name="GridView" /> Tidy up
              </button>
            ) : null}
            <button type="button" className="wk-b mini" onClick={() => fitAll()}>
              <WIcon name="FitScreen" /> Fit
            </button>
            <i />
            <button type="button" className="wk-ib" aria-label="Zoom out" data-tip="Zoom out" data-at="above" onClick={() => zoomBy(1 / 1.25)}>
              <WIcon name="Remove" />
            </button>
            <output aria-label="Zoom level">{Math.round(view.zoom * 100)}%</output>
            <button type="button" className="wk-ib" aria-label="Zoom in" data-tip="Zoom in" data-at="above" onClick={() => zoomBy(1.25)}>
              <WIcon name="Add" />
            </button>
          </div>
        </>
      ) : null}
      {linking && edit ? (
        <LinkDialog
          onClose={() => setLinking(false)}
          onLink={(url) => {
            setLinking(false);
            void add("link", url);
          }}
        />
      ) : null}
    </div>
  );
}

function BlockFrame<B extends Drawn>({
  block,
  zoom,
  marked,
  full,
  hidden,
  edit,
  onFront,
  onFull,
  onFocus,
  onCopy,
  children,
}: {
  block: B;
  zoom: number;
  marked: boolean;
  full: boolean;
  hidden: boolean;
  edit?: CanvasEdit<B>;
  onFront: () => void;
  onFull: (on: boolean) => void;
  onFocus: () => void;
  onCopy?: () => Promise<void>;
  children: ReactNode;
}) {
  /** Where it is being dragged or sized to, before it is dropped. */
  const [held, setHeld] = useState<Partial<Box> | null>(null);
  const [copying, setCopying] = useState(false);
  const box: Box = { x: block.x, y: block.y, w: block.w, h: block.h, ...held };
  const least = SIZES[block.kind].least;
  const note = block.kind === "note";
  // A site is a card with a button: there is nothing more of it to see full screen.
  const opens = !note && (block.kind !== "link" || isGoogleDoc(block.body));

  const moved = (dx: number, dy: number): Partial<Box> => ({ x: Math.round(block.x + dx), y: Math.round(block.y + dy) });
  const sized = (dx: number, dy: number): Partial<Box> => ({
    w: Math.min(4000, Math.max(least.w, Math.round(block.w + dx))),
    h: Math.min(4000, Math.max(least.h, Math.round(block.h + dy))),
  });

  const drag = (e: React.PointerEvent, to: (dx: number, dy: number) => Partial<Box>) => {
    if (!edit || full || e.button !== 0) return;
    const from = { x: e.clientX, y: e.clientY };
    const id = e.pointerId;
    let now: Partial<Box> | null = null;
    const move = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      const dx = m.clientX - from.x;
      const dy = m.clientY - from.y;
      if (!now && Math.hypot(dx, dy) < DRAG_FROM) return;
      now = to(dx / zoom, dy / zoom);
      setHeld(now);
    };
    const stop = (up: PointerEvent) => {
      if (up.pointerId !== id) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      setHeld(null);
      if (now && up.type === "pointerup") edit.change(block.id, now, 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  const settle = useRef<{ timer: ReturnType<typeof setTimeout>; dx: number; dy: number } | null>(null);
  const nudge = (e: React.KeyboardEvent, to: (dx: number, dy: number) => Partial<Box>) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!edit || !step) return;
    e.preventDefault();
    if (settle.current) clearTimeout(settle.current.timer);
    const dx = (settle.current?.dx ?? 0) + step[0] * KEY_STEP;
    const dy = (settle.current?.dy ?? 0) + step[1] * KEY_STEP;
    const now = to(dx, dy);
    setHeld(now);
    const timer = setTimeout(() => {
      settle.current = null;
      setHeld(null);
      edit.change(block.id, now, 0);
    }, KEYS_SETTLE_MS);
    settle.current = { timer, dx, dy };
  };

  const rename = (to: string) => {
    const title = to.trim().slice(0, 120);
    if (title && title !== block.title) edit?.change(block.id, { title }, 0);
  };

  const icon = <WIcon name={KIND_ICON[block.kind]} />;
  return (
    <section
      className={`wk-block ${block.kind}${full ? " full" : ""}${held ? " held" : ""}${marked ? " marked" : ""}`}
      aria-label={block.title}
      aria-current={marked || undefined}
      hidden={hidden}
      style={full ? undefined : { left: box.x, top: box.y, width: box.w, height: box.h, zIndex: held ? 2147483647 : block.z }}
      onPointerDown={onFront}
      onFocus={onFocus}
    >
      <header
        className={`wk-bar${edit && !full ? " moves" : ""}`}
        onPointerDown={(e) => {
          if (!(e.target as Element).closest("button:not(.wk-move), input")) drag(e, moved);
        }}
        onDoubleClick={(e) => {
          if (opens && !(e.target as Element).closest("button:not(.wk-move), input")) onFull(!full);
        }}
      >
        {edit && !full ? (
          <button type="button" className="wk-move" aria-label={`Move ${block.title} with the arrow keys`} onKeyDown={(e) => nudge(e, moved)}>
            {icon}
          </button>
        ) : (
          <span className="wk-move">{icon}</span>
        )}
        {full && edit ? (
          <input
            key={block.title}
            className="wk-name"
            aria-label="Name"
            defaultValue={block.title}
            maxLength={120}
            onBlur={(e) => rename(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        ) : (
          <h2>{block.title}</h2>
        )}
        {onCopy ? (
          <button
            type="button"
            className="wk-ib"
            aria-label={`Copy ${block.title} to my canvas`}
            data-tip="Copy to my canvas"
            data-at="below"
            disabled={copying}
            onClick={() => {
              setCopying(true);
              void onCopy().finally(() => setCopying(false));
            }}
          >
            <WIcon name="ContentCopy" />
          </button>
        ) : null}
        {full ? (
          <button type="button" className="wk-b p" onClick={() => onFull(false)}>
            <WIcon name="FullscreenExit" /> Back to canvas
          </button>
        ) : (
          <>
            {opens ? (
              <button type="button" className="wk-ib" aria-label={`Open ${block.title} full screen`} data-tip="Full screen" data-at="below" onClick={() => onFull(true)}>
                <WIcon name="Fullscreen" />
              </button>
            ) : null}
            {edit ? (
              <button type="button" className="wk-ib" aria-label={`Remove ${block.title}`} data-tip="Remove from canvas" data-at="below" onClick={() => edit.remove(block)}>
                <WIcon name="Close" />
              </button>
            ) : null}
          </>
        )}
      </header>
      {block.copied_from_name ? <div className="wk-from">Copied from {block.copied_from_name}</div> : null}
      <div className="wk-body">{children}</div>
      {edit && !full ? (
        <button
          type="button"
          className="wk-size"
          aria-label={`Resize ${block.title} with the arrow keys`}
          onPointerDown={(e) => drag(e, sized)}
          onKeyDown={(e) => nudge(e, sized)}
        />
      ) : null}
    </section>
  );
}
