"use client";

// The canvas on screen: a layer of blocks moved and scaled with one CSS
// transform, over a stage that hears the pointer.
//
// Drag the background, or scroll, to pan. Pinch, or scroll with Ctrl or
// Command, to zoom about the pointer. Drag a block by its bar and resize it by
// its corner; the arrow keys do both from the same two handles. A move is one
// change however far it went: nothing is said until the block is dropped.
//
// Without `edit` it is somebody else's canvas: it pans, zooms and opens blocks
// full screen, and changes nothing. With `onCopy` its docs, notes and links can
// be copied onto the looker's own.
//
// Full screen is the same element with other CSS, not a second copy: a chat
// waiting on its reply, or a cursor in the middle of a doc, isn't disturbed.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { SIZES, fit, place, reveal, zoomAt, type Box, type Point, type Size, type View } from "./canvas";
import { WIcon } from "./icons";
import { isCopyable, type Block, type BlockKind, type BlockPatch, type Drawn } from "./types";

export interface CanvasEdit<B extends Drawn = Block> {
  add: (kind: BlockKind, box: Box, z: number) => Promise<B | null>;
  change: (id: string, patch: BlockPatch, wait: number) => void;
  remove: (block: B) => void;
  /** A block was opened full screen, or closed again. */
  opened: (id: string, open: boolean) => void;
}

const KIND_NAME: Record<BlockKind, string> = { chat: "Claude chat", tab: "Shared tab", doc: "Doc", note: "Note", link: "Link" };

/** Which kinds the Add buttons offer, in order. */
const ADDS: BlockKind[] = ["chat", "tab", "doc", "note", "link"];

/** Arrow keys held down are one move, once they have been still this long. */
const KEYS_SETTLE_MS = 700;
/** How far one arrow key moves or resizes a block. */
const KEY_STEP = 20;
/** A press that moves less than this is a press, not a drag. */
const DRAG_FROM = 3;

/** "Doc 3", when Doc 1 and Doc 2 are there. */
export function nextTitle(kind: BlockKind, blocks: Pick<Block, "title">[]): string {
  const name = KIND_NAME[kind];
  const taken = blocks.map((b) => (b.title.startsWith(`${name} `) ? Number(b.title.slice(name.length + 1)) : 0));
  return `${name} ${Math.max(0, ...taken.filter(Number.isInteger)) + 1}`;
}

export function CanvasView<B extends Drawn>({
  blocks,
  edit,
  body,
  frame,
  mark,
  bring,
  onCopy,
}: {
  blocks: B[];
  edit?: CanvasEdit<B>;
  /** What is inside a block. `fresh`: it was just added here, so it can take the cursor. */
  body: (block: B, fresh: boolean) => ReactNode;
  /** What to fit on screen, when that isn't the blocks as they are now. */
  frame?: Box[];
  /** The block to pick out from the rest. */
  mark?: string | null;
  /** A block to bring on screen, each time this changes. */
  bring?: B | null;
  /** On somebody else's canvas: copy a block onto the looker's own. Settles once it is done or has failed. */
  onCopy?: (block: B) => Promise<void>;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [full, setFull] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const boxes: Box[] = frame ?? blocks;
  const boxesRef = useRef(boxes);
  boxesRef.current = boxes;

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      // Hidden behind another tab: keep the last real size.
      if (!next.w || !next.h) return;
      setSize(next);
      setView((v) => v ?? fit(boxesRef.current, next));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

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
      if (keys.current && size && !fullRef.current) setView((v) => (v ? reveal(v, block, size) : v));
    },
    [size],
  );

  useEffect(() => {
    if (bring && size) setView((v) => (v ? reveal(v, bring, size) : v));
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
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      // A dialog over it takes its own Escape.
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[aria-modal="true"]')) open(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, open]);

  const add = async (kind: BlockKind) => {
    if (!edit || !view || !size) return;
    setAdding(true);
    const box = place(SIZES[kind].start, blocks, view, size);
    const made = await edit.add(kind, box, top + 1);
    setAdding(false);
    if (!made) return;
    setFresh(made.id);
    setView((v) => (v ? reveal(v, box, size) : v));
  };

  return (
    <div
      className="wk-stage"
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
          {blocks.map((b) => (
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
              {body(b, fresh === b.id)}
            </BlockFrame>
          ))}
        </div>
      ) : null}
      {view && !shown ? (
        <>
          {edit ? (
            <div className="wk-tools add" role="toolbar" aria-label="Add to the canvas">
              {ADDS.map((kind) => (
                <button key={kind} type="button" disabled={adding} onClick={() => void add(kind)}>
                  <WIcon name="add" /> {KIND_NAME[kind]}
                </button>
              ))}
            </div>
          ) : null}
          <div className="wk-tools zoom" role="toolbar" aria-label="Zoom">
            <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25)}>
              <WIcon name="minus" />
            </button>
            <output aria-label="Zoom level">{Math.round(view.zoom * 100)}%</output>
            <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>
              <WIcon name="add" />
            </button>
            <button type="button" onClick={() => size && setView(fit(boxes, size))}>
              Fit all
            </button>
          </div>
        </>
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
  const [naming, setNaming] = useState(false);
  const [copying, setCopying] = useState(false);
  const box: Box = { x: block.x, y: block.y, w: block.w, h: block.h, ...held };
  const least = SIZES[block.kind].least;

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
    setNaming(false);
    const title = to.trim();
    if (title && title !== block.title) edit?.change(block.id, { title }, 0);
  };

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
      >
        {edit && !full ? (
          <button type="button" className="wk-move" aria-label={`Move ${block.title} with the arrow keys`} onKeyDown={(e) => nudge(e, moved)}>
            <WIcon name={block.kind} />
          </button>
        ) : (
          <span className="wk-move">
            <WIcon name={block.kind} />
          </span>
        )}
        {naming ? (
          <input
            aria-label={`New name for ${block.title}`}
            defaultValue={block.title}
            maxLength={120}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => rename(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setNaming(false);
              }
            }}
          />
        ) : (
          <h2>{block.title}</h2>
        )}
        {edit && !naming ? (
          <button type="button" aria-label={`Rename ${block.title}`} title="Rename" onClick={() => setNaming(true)}>
            <WIcon name="pencil" />
          </button>
        ) : null}
        {full ? null : (
          <button type="button" aria-label={`Open ${block.title} full screen`} title="Full screen" onClick={() => onFull(true)}>
            <WIcon name="expand" />
          </button>
        )}
        {edit ? (
          <button type="button" aria-label={`Remove ${block.title}`} title="Remove" onClick={() => edit.remove(block)}>
            <WIcon name="close" />
          </button>
        ) : null}
        {full ? (
          <button type="button" className="wk-btn primary" onClick={() => onFull(false)}>
            Back to canvas
          </button>
        ) : null}
      </header>
      {block.copied_from_name ? <div className="wk-from">Copied from {block.copied_from_name}</div> : null}
      <div className="wk-body">{children}</div>
      {onCopy ? (
        <button
          type="button"
          className="wk-btn wk-copy"
          disabled={copying}
          onClick={() => {
            setCopying(true);
            void onCopy().finally(() => setCopying(false));
          }}
        >
          {copying ? "Copying…" : "Copy to my canvas"}
        </button>
      ) : null}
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
