"use client";

// Sharing a browser tab in a block (0078): asking for it, taking pictures of it
// while it is shared, and saying when it stopped.
//
// Only a tab is taken. A window or a whole screen shows more than the student
// meant to, so either is let go of at once, and the refusal is logged.
//
// The student is in the shared tab while this runs, with the workspace hidden
// behind it. So nothing here waits for a frame to be drawn, and the pictures
// come off a video of their own, not the one on screen. Chrome doesn't slow the
// timers of a page that is capturing.

import { useCallback, useEffect, useRef, useState } from "react";
import { SAMPLE, SHOT_EVERY_MS, SHOT_QUALITY, brightness, changed, shotSize } from "./picture";
import { keepShot, refuseShare, startShare, stopShare, touchShare, type Share } from "./tabShots";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

const LOOK_EVERY_MS = 1000;
/** 0078 ends a share it hasn't heard from in 2 minutes. */
const TOUCH_EVERY_MS = 30_000;

/** Whether this browser can share anything at all. Phones can't. */
export const canShare = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

function canvasOf(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser can’t take pictures of the tab.");
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

/** The tab as it is now: its tiny copy at once, and the picture itself when asked for. */
function look(video: HTMLVideoElement) {
  const { ctx } = canvasOf(SAMPLE.w, SAMPLE.h);
  ctx.drawImage(video, 0, 0, SAMPLE.w, SAMPLE.h);
  const size = shotSize({ w: video.videoWidth, h: video.videoHeight });
  return {
    sample: brightness(ctx.getImageData(0, 0, SAMPLE.w, SAMPLE.h).data),
    size,
    picture: () =>
      new Promise<Blob>((resolve, reject) => {
        const full = canvasOf(size.w, size.h);
        full.ctx.drawImage(video, 0, 0, size.w, size.h);
        full.canvas.toBlob(
          (b) => (b?.type === "image/webp" ? resolve(b) : reject(new Error("This browser can’t take pictures of the tab."))),
          "image/webp",
          SHOT_QUALITY,
        );
      }),
  };
}

interface Handlers {
  kept: () => void;
  /** Whether pictures are failing to get through. */
  trouble: (on: boolean) => void;
  /** It ended without `stop`: the tab was closed, or shared from somewhere else. */
  over: (why: string | null) => void;
}

/** Takes pictures of a shared tab until it is stopped. */
class Recorder {
  private readonly video = document.createElement("video");
  private readonly timer: ReturnType<typeof setInterval>;
  private kept: Uint8Array | null = null;
  private keptAt = -Infinity;
  private heardAt = Date.now();
  private looking: Promise<void> | null = null;
  private done = false;

  constructor(
    readonly stream: MediaStream,
    private share: Share,
    private readonly startAgain: () => Promise<Share>,
    private readonly on: Handlers,
  ) {
    this.video.muted = true;
    this.video.srcObject = stream;
    void this.video.play().catch(() => undefined);
    const [track] = stream.getVideoTracks();
    track.addEventListener("ended", () => this.end(null));
    this.timer = setInterval(() => {
      if (track.readyState === "ended") return this.end(null);
      this.looking ??= this.look().finally(() => (this.looking = null));
    }, LOOK_EVERY_MS);
  }

  private async look() {
    try {
      if (Date.now() - this.keptAt >= SHOT_EVERY_MS && this.video.videoWidth) {
        const now = look(this.video);
        if (changed(this.kept, now.sample)) {
          const takenAt = Date.now();
          await keepShot(this.share, await now.picture(), now.size);
          this.kept = now.sample;
          this.keptAt = takenAt;
          this.heardAt = Date.now();
          if (!this.done) this.on.kept();
        }
      }
      if (Date.now() - this.heardAt >= TOUCH_EVERY_MS) await this.touch();
      if (!this.done) this.on.trouble(false);
    } catch {
      if (this.done) return;
      this.on.trouble(true);
      // The share may be over as far as the database goes: the laptop was shut.
      await this.touch().catch(() => undefined);
    }
  }

  private async touch() {
    const is = await touchShare(this.share);
    if (this.done) return;
    this.heardAt = Date.now();
    if (is === "replaced") return this.end("This tab is now shared from another window.");
    if (is === "open") return;
    try {
      const share = await this.startAgain();
      if (this.done) return void stopShare(share).catch(() => undefined);
      this.share = share;
      this.kept = null;
    } catch (e) {
      this.end(messageOf(e));
    }
  }

  private end(why: string | null) {
    if (this.done) return;
    void this.stop();
    this.on.over(why);
  }

  /** Let go of the tab, and say so once a picture on its way has landed. One that never gets through is left to the database. */
  async stop() {
    if (this.done) return;
    this.done = true;
    clearInterval(this.timer);
    for (const track of this.stream.getTracks()) track.stop();
    this.video.srcObject = null;
    await this.looking;
    await stopShare(this.share).catch(() => undefined);
  }
}

export interface TabShare {
  /** What is being shared now. */
  stream: MediaStream | null;
  /** How many pictures have been kept of it. */
  count: number;
  busy: boolean;
  trouble: boolean;
  /** What was picked instead of a tab, the last time. */
  picked: string | null;
  error: string | null;
  start: () => Promise<void>;
  stop: () => void;
}

export function useTabShare(blockId: string, session: () => string): TabShare {
  const recorder = useRef<Recorder | null>(null);
  const gone = useRef(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(async () => {
    setBusy(true);
    setPicked(null);
    setError(null);
    let got: MediaStream | null = null;
    try {
      got = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: "browser", frameRate: { max: 10 } },
        audio: false,
        // This page isn't one to share. Not in TypeScript's list yet.
        selfBrowserSurface: "exclude",
      } as DisplayMediaStreamOptions);
      const surface = got.getVideoTracks()[0]?.getSettings().displaySurface;
      if (surface !== "browser") {
        for (const track of got.getTracks()) track.stop();
        setPicked(surface ?? "unknown");
        await refuseShare(blockId, session(), surface ?? "unknown");
        return;
      }
      const again = () => startShare(blockId, session());
      const share = await again();
      const mine = new Recorder(got, share, again, {
        kept: () => setCount((n) => n + 1),
        trouble: setTrouble,
        over: (why) => {
          recorder.current = null;
          setStream(null);
          setError(why);
        },
      });
      if (gone.current) return void mine.stop();
      recorder.current = mine;
      setCount(0);
      setTrouble(false);
      setStream(got);
    } catch (e) {
      for (const track of got?.getTracks() ?? []) track.stop();
      // They closed the browser's list without picking.
      if ((e as Error)?.name !== "NotAllowedError") setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }, [blockId, session]);

  const stop = useCallback(() => {
    void recorder.current?.stop();
    recorder.current = null;
    setStream(null);
  }, []);

  // Leaving the workspace, or taking the block off it.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      void recorder.current?.stop();
      recorder.current = null;
    };
  }, []);

  return { stream, count, busy, trouble, picked, error, start, stop };
}
