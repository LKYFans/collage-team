"use client";

// A shared tab on the canvas (0078). In the student's own block it is the tab
// itself while they share it, and a button to share it. In anybody else's, and
// in a replay, it is the last picture kept.

import { useCallback, useEffect, useState } from "react";
import { singleFlight } from "@/live/singleFlight";
import { WIcon } from "./icons";
import { fmtAt, pictures, sayPicked } from "./ledger";
import { loadLatestShot, watchShots, type Seen } from "./tabShots";
import type { Drawn } from "./types";
import { canShare, useTabShare } from "./useTabShare";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** One picture, with its time. The same <img> from one to the next, so there is no blank between them. */
export function TabPicture({
  title,
  shot,
  opens = false,
}: {
  title: string;
  shot: Seen;
  /** Pressing it opens it full size, in a tab of its own. */
  opens?: boolean;
}) {
  const name = `${title} at ${fmtAt(shot.taken_at)}`;
  const img = shot.url ? (
    <img src={shot.url} width={shot.width} height={shot.height} alt={name} loading="lazy" draggable={false} />
  ) : null;
  return (
    <figure className="wk-shot">
      {img && opens ? (
        <a href={shot.url!} target="_blank" rel="noreferrer" aria-label={`Open ${name} full size`}>
          {img}
        </a>
      ) : (
        (img ?? <div>This picture can’t be shown</div>)
      )}
      <figcaption>{fmtAt(shot.taken_at)}</figcaption>
    </figure>
  );
}

/** The block's last picture, followed as more are kept. Undefined until first read. */
function useLatestShot(blockId: string, on: boolean) {
  const [shot, setShot] = useState<Seen | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const read = singleFlight(() =>
      loadLatestShot(blockId).then(
        (s) => {
          if (!alive) return;
          setShot(s);
          setError(null);
        },
        (e: unknown) => {
          if (alive) setError(messageOf(e));
        },
      ),
    );
    void read();
    const stop = watchShots(blockId, () => void read());
    return () => {
      alive = false;
      stop();
    };
  }, [blockId, on]);
  return { shot, error };
}

/** Somebody else's shared tab. */
export function WatchedTab({ block }: { block: Drawn }) {
  const { shot, error } = useLatestShot(block.id, true);
  return (
    <div className="wk-tab">
      {error ? <p role="alert">{error}</p> : null}
      {shot ? <TabPicture title={block.title} shot={shot} /> : shot === null ? <p>Nothing shared yet</p> : null}
    </div>
  );
}

export function MyTab({ block, session }: { block: Drawn; session: () => string }) {
  const { stream, count, busy, trouble, picked, error, start, stop } = useTabShare(block.id, session);
  const { shot, error: unread } = useLatestShot(block.id, !stream);
  const show = useCallback(
    (el: HTMLVideoElement | null) => {
      if (el) el.srcObject = stream;
    },
    [stream],
  );
  // Known only in the browser, after the first draw.
  const [able, setAble] = useState(true);
  useEffect(() => setAble(canShare()), []);

  if (stream) {
    return (
      <div className="wk-tab">
        <div className="wk-tabbar">
          <strong className="wk-chip ok" role="status">
            Sharing
          </strong>
          <span>{pictures(count)}</span>
          <button type="button" className="wk-b mini" onClick={stop}>
            Stop sharing
          </button>
        </div>
        {trouble ? <p role="alert">Pictures aren’t being saved. Trying again…</p> : null}
        <video ref={show} aria-label={`${block.title}, live`} autoPlay muted playsInline />
      </div>
    );
  }
  return (
    <div className="wk-tab">
      {able ? (
        <div className="wk-taboffer">
          {shot ? null : (
            <>
              <strong>Use your own Claude account</strong>
              <p>Pictures of the tab are kept while you share it. Your team, your instructor and anyone you share your workspace with can see them.</p>
            </>
          )}
          <button type="button" className="wk-b p" disabled={busy} onClick={() => void start()}>
            <WIcon name="ScreenShare" /> {shot ? "Share again" : "Share my Claude tab"}
          </button>
        </div>
      ) : (
        <p>This browser can’t share a tab. Open your workspace in Chrome or Edge on a computer.</p>
      )}
      {picked ? (
        <p role="alert">
          You picked {sayPicked(picked)}. Press the button again and pick your Claude tab. If you see no tabs to pick, use Chrome or Edge.
        </p>
      ) : null}
      {error || unread ? <p role="alert">{error ?? unread}</p> : null}
      {shot ? (
        <>
          <p>Last picture, {fmtAt(shot.taken_at)}</p>
          <TabPicture title={block.title} shot={shot} />
        </>
      ) : null}
    </div>
  );
}
