"use client";

// A canvas on screen: the student's own, which they change, and a teammate's,
// which only follows along.
//
// What is drawn is the database's rows with whatever hasn't been saved yet laid
// over them (saver.ts), so typing never waits for a round trip and a re-read
// never takes back what was just typed.

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { singleFlight } from "@/live/singleFlight";
import { requireSupabase } from "@/lib/supabaseClient";
import {
  RefusedError,
  addBlock,
  copyBlock,
  drawInk,
  loadBlocks,
  logEvent,
  removeBlock,
  restoreBlock,
  reportLeaving,
  saveBlock,
  watchBlocks,
  type NewBlock,
} from "./data";
import { BlockSaver } from "./saver";
import type { Box } from "./canvas";
import type { Block, BlockPatch } from "./types";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

export interface Canvas {
  /** Null until first read. */
  blocks: Block[] | null;
  /** Why the last read or change failed. */
  error: string | null;
}

/** The rows of a canvas, read again whenever somebody else's sitting changes them. */
function useBlocks(workspaceId: string, isMine: (session: string) => boolean) {
  const [rows, setRows] = useState<Block[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Moves with every change made here, so a read that started before one is thrown away. */
  const version = useRef(0);
  const isMineRef = useRef(isMine);
  isMineRef.current = isMine;

  const change = useCallback((next: (rows: Block[]) => Block[]) => {
    version.current += 1;
    setRows((r) => next(r ?? []));
  }, []);

  const [reload, setReload] = useState<() => Promise<void>>(() => async () => undefined);
  useEffect(() => {
    let alive = true;
    const read = singleFlight(async () => {
      try {
        for (;;) {
          const v = version.current;
          const got = await loadBlocks(workspaceId);
          if (!alive) return;
          if (v !== version.current) continue;
          setRows(got);
          setError(null);
          return;
        }
      } catch (e) {
        if (alive) setError(messageOf(e));
      }
    });
    setReload(() => read);
    void read();
    const stop = watchBlocks(workspaceId, (session) => {
      if (session === null || !isMineRef.current(session)) void read();
    });
    return () => {
      alive = false;
      stop();
    };
  }, [workspaceId]);

  return { rows, error, setError, change, reload };
}

/** Somebody else's canvas, to look at. */
export function useWatchedCanvas(workspaceId: string): Canvas {
  const { rows, error } = useBlocks(workspaceId, () => false);
  return { blocks: rows, error };
}

export interface MyCanvas extends Canvas {
  /** This visit to the workspace, on every row it leaves in the ledger. */
  session: () => string;
  /** Changes aren't getting through; they are being sent again. */
  unsaved: boolean;
  add: (block: NewBlock) => Promise<Block | null>;
  /** Copy a block of somebody else's onto this canvas. Rejects with why not. */
  copy: (id: string) => Promise<Block>;
  /** Change a block, saved within `wait` ms. */
  edit: (id: string, patch: BlockPatch, wait: number) => void;
  /** Whether it came off. */
  remove: (id: string) => Promise<boolean>;
  /** Put a removed block back where it was. Null when it couldn't be. */
  restore: (id: string) => Promise<Block | null>;
  /** A stroke of the pen. */
  draw: (box: Box, path: string) => Promise<Block | null>;
  /** Report a block, or its link, being looked at. */
  report: (what: "block_opened" | "block_closed" | "link_opened", id: string) => void;
  /** Save everything typed so far. */
  flush: () => Promise<void>;
}

export function useMyCanvas(workspaceId: string): MyCanvas {
  const sitting = useRef("");
  if (!sitting.current) sitting.current = crypto.randomUUID();
  const { rows, error, setError, change, reload } = useBlocks(workspaceId, (s) => s === sitting.current);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const [saver] = useState(
    () =>
      new BlockSaver({
        send: (id, patch) => saveBlock(id, sitting.current, patch),
        isRefusal: (e) => e instanceof RefusedError,
        saved: (row) => change((all) => all.map((b) => (b.id === row.id ? row : b))),
        refused: (_id, e) => {
          // Read first: a read that works clears the last error.
          void reloadRef.current().then(() => setError(messageOf(e)));
        },
        changed: redraw,
      }),
  );

  // The visit itself. Said a tick late, so an effect React runs twice on a
  // developer's machine doesn't say it twice.
  useEffect(() => {
    let token: string | null = null;
    const { data } = requireSupabase().auth.onAuthStateChange((_event, session) => {
      token = session?.access_token ?? null;
    });
    // Not worth stopping anybody's work for: the ledger is missing "opened the
    // workspace", and everything they do in it still logs itself.
    const say = (what: "session_started" | "session_ended") =>
      logEvent(workspaceId, what, sitting.current).catch(() => undefined);
    let here = false;
    const started = setTimeout(() => {
      here = true;
      void say("session_started");
    }, 0);
    const onHide = () => {
      if (!here) return;
      here = false;
      if (token) reportLeaving(token, workspaceId, sitting.current, saver.unsaved());
    };
    // Back to a page the browser kept: a new visit.
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      here = true;
      sitting.current = crypto.randomUUID();
      void say("session_started");
      void reloadRef.current();
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      clearTimeout(started);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      data.subscription.unsubscribe();
      if (here) void saver.flush().then(() => say("session_ended"));
    };
  }, [workspaceId, saver]);

  const report = useCallback<MyCanvas["report"]>(
    (what, id) => void logEvent(workspaceId, what, sitting.current, id).catch(() => undefined),
    [workspaceId],
  );
  const session = useCallback(() => sitting.current, []);
  const edit = useCallback<MyCanvas["edit"]>((id, patch, wait) => saver.edit(id, patch, wait), [saver]);
  const flush = useCallback(() => saver.flush(), [saver]);

  const add = useCallback<MyCanvas["add"]>(
    async (block) => {
      try {
        const row = await addBlock(workspaceId, sitting.current, block);
        change((all) => [...all, row]);
        setError(null);
        return row;
      } catch (e) {
        setError(messageOf(e));
        return null;
      }
    },
    [workspaceId, change, setError],
  );

  const copy = useCallback<MyCanvas["copy"]>(
    async (id) => {
      const row = await copyBlock(id, sitting.current);
      change((all) => [...all, row]);
      return row;
    },
    [change],
  );

  const remove = useCallback<MyCanvas["remove"]>(
    async (id) => {
      // What was typed last is part of the record, so it goes first.
      await saver.flush();
      try {
        await removeBlock(id, sitting.current);
        saver.drop(id);
        change((all) => all.filter((b) => b.id !== id));
        return true;
      } catch (e) {
        await reloadRef.current();
        setError(messageOf(e));
        return false;
      }
    },
    [saver, change, setError],
  );

  const put = useCallback(
    async (make: () => Promise<Block>) => {
      try {
        const row = await make();
        change((all) => [...all.filter((b) => b.id !== row.id), row]);
        setError(null);
        return row;
      } catch (e) {
        setError(messageOf(e));
        return null;
      }
    },
    [change, setError],
  );
  const restore = useCallback<MyCanvas["restore"]>((id) => put(() => restoreBlock(id, sitting.current)), [put]);
  const draw = useCallback<MyCanvas["draw"]>(
    (box, path) => put(() => drawInk(workspaceId, sitting.current, box, path)),
    [put, workspaceId],
  );

  return {
    blocks: rows?.map((b) => saver.patched(b)) ?? null,
    error,
    session,
    unsaved: saver.trouble,
    add,
    copy,
    edit,
    remove,
    restore,
    draw,
    report,
    flush,
  };
}
