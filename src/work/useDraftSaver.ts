// Keeps each new version of the answer box as a draft (0071): once typing
// pauses, or after the longest wait, and on the way off the page.

import { useCallback, useEffect, useRef, useState } from "react";
import { saveDueAt, type SaveState, worthSaving } from "./model";

export interface DraftSaver {
  state: SaveState;
  /** The number of the last draft kept, or null before there is one. */
  latest: number | null;
  /** The box's text changed. */
  onText: (text: string) => void;
  /** Keep what's in the box now, if it's new. Resolves when kept (or failed). */
  flush: () => Promise<void>;
}

export function useDraftSaver(opts: {
  /**
   * The last draft kept, once known: its number and text, or null for none.
   * Undefined while it loads; nothing is saved until it is known, so text that
   * merely matches the last draft is never sent again.
   */
  start: { n: number; body: string } | null | undefined;
  /** False when nothing may be saved: graded work, or the drafts couldn't be read. */
  enabled: boolean;
  save: (body: string) => Promise<number>;
  /** A draft was kept: its number and text. */
  onSaved?: (n: number, body: string) => void;
  now?: () => number;
}): DraftSaver {
  const { start, enabled } = opts;
  // Through a ref, so a new function each render doesn't remake the timers.
  const nowRef = useRef(opts.now ?? Date.now);
  nowRef.current = opts.now ?? Date.now;
  const now = () => nowRef.current();
  const [state, setState] = useState<SaveState>({ kind: "idle" });
  const [latest, setLatest] = useState<number | null>(null);

  // Refs, because the timer and the unmount flush run outside any render.
  const ready = start !== undefined && enabled;
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const saveRef = useRef(opts.save);
  saveRef.current = opts.save;
  const onSavedRef = useRef(opts.onSaved);
  onSavedRef.current = opts.onSaved;
  const lastSaved = useRef<string | null>(null);
  /**
   * What the box held when the last draft became known, while drafts exist:
   * not kept until it changes. An empty box on a new device must not become
   * a draft over the real one.
   */
  const untouched = useRef<string | null>(null);
  const text = useRef<string | null>(null);
  const lastChange = useRef(0);
  const firstUnsaved = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);

  const set = (s: SaveState) => {
    if (mounted.current) setState(s);
  };

  /** Whether the box holds something to keep. */
  const due = () =>
    text.current !== null &&
    text.current !== untouched.current &&
    worthSaving(text.current, lastSaved.current);

  const again = useRef(false);
  const scheduleRef = useRef<() => void>(() => {});

  // Keeps what's in the box, once. Asked again while saving (the timer, a
  // flush, leaving the page), it keeps the newest text straight after.
  // Typing during a save waits for the next pause, as any typing does.
  const run = useCallback((): Promise<void> => {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const go = async (): Promise<boolean> => {
      do {
        again.current = false;
        if (!readyRef.current || !due()) return true;
        const body = text.current!;
        set({ kind: "saving" });
        try {
          const n = await saveRef.current(body);
          lastSaved.current = body;
          untouched.current = null;
          // Changes made during the save have waited since it finished.
          firstUnsaved.current = text.current === body ? null : now();
          if (mounted.current) setLatest(n);
          onSavedRef.current?.(n, body);
          set({ kind: "saved", n });
        } catch (e) {
          // Not retried on its own: a bucket switched off would only be asked
          // again and again. The next change in the box tries again.
          set({
            kind: "error",
            message:
              e instanceof Error && e.message
                ? e.message
                : "Something went wrong.",
          });
          return false;
        }
      } while (again.current);
      return true;
    };
    const p = go().then((ok) => {
      running.current = null;
      // Anything typed during the save now waits for its pause.
      if (ok && mounted.current) scheduleRef.current();
    });
    running.current = p;
    return p;
  }, []);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (running.current) return; // picked up when the save returns
    if (!readyRef.current || text.current === null) return;
    if (!due()) {
      // Typed back to what's kept: nothing is waiting any more.
      firstUnsaved.current = null;
      set({ kind: "idle" });
      return;
    }
    const first = firstUnsaved.current ?? lastChange.current;
    firstUnsaved.current = first;
    set({ kind: "waiting" });
    timer.current = setTimeout(
      () => {
        timer.current = null;
        void run();
      },
      Math.max(0, saveDueAt(lastChange.current, first) - now()),
    );
  }, [run]);
  scheduleRef.current = schedule;

  // The last draft became known (or saving became possible): start from it.
  useEffect(() => {
    if (start === undefined) return;
    lastSaved.current = start ? start.body : null;
    // With no draft yet, what's in the box (an answer handed in before, or
    // typing kept on this device) is the first. With drafts, it waits.
    untouched.current = start ? text.current : null;
    setLatest(start ? start.n : null);
    schedule();
  }, [start, enabled, schedule]);

  const onText = useCallback(
    (t: string) => {
      if (t === text.current) return;
      text.current = t;
      lastChange.current = now();
      schedule();
    },
    [schedule],
  );

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    await run();
  }, [run]);

  // On the way out, keep what's there. The request outlives the screen.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      void run();
    };
  }, [run]);

  return { state, latest, onText, flush };
}
