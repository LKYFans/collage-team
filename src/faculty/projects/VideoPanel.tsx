"use client";

// A team's project video, as the staff watch it (0065). Two modes.
//
// "team", on the team's page: the player, what the file is, and a way for
// whoever may grade to add a video the team sent them, or take one away.
//
// "grade", beside a grading sheet: the player, and under it one bar with the
// moments the AI first pass marked. Green marks help the team, orange ones
// count against it, and each says so in words to a screen reader. Pressing a
// mark plays from there and shows what happens in it; what was said is one
// press away. Opened on a video with no draft about it, it starts one
// (drafts.ts) and says so while the grader scores. Nothing here grades: a
// suggestion reaches a sheet only when its grader picks a number.
//
// With the AI off for the site (useAiOn), grade mode is a player and a bare
// bar: nothing about AI at all.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject,
} from "react";
import { RESIGN_MS } from "@/checkins/storage";
import type { TeamWithMembers } from "@/checkins/types";
import { startDraft, useAiOn, useDraftsRunning, wasRefused } from "@/projects/drafts";
import type { Project } from "@/projects/types";
import {
  fmtClock,
  fmtSize,
  isStale,
  lineAt,
  placeMarks,
  timelineLength,
  watchingLabel,
  type Moment,
  type ProjectAiReview,
  type ProjectVideo,
} from "@/projects/video";
import { loadReview, loadTeamVideo, problemWithVideo, removeTeamVideo, uploadTeamVideo, videoUrl } from "@/projects/videoData";
import { ConfirmDialog } from "../ConfirmDialog";
import { fmtDay } from "../teameval/format";

/** What a grading sheet can do to the panel beside it. */
export interface VideoHandle {
  /** Go to a time in the video and play from there. */
  seek: (seconds: number) => void;
  /** Select one of the draft's moments, by its index, and play from its start. */
  showMark: (index: number) => void;
}

/** The grading screen's phone layout: one category at a time, the video on top. */
const NARROW = "(max-width: 760px)";

const watchNarrow = (changed: () => void) => {
  const query = typeof window === "undefined" ? undefined : window.matchMedia?.(NARROW);
  query?.addEventListener?.("change", changed);
  return () => query?.removeEventListener?.("change", changed);
};

/** Whether the grading screen is on a phone. No matchMedia (the server, jsdom): wide. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    watchNarrow,
    () => window.matchMedia?.(NARROW).matches ?? false,
    () => false,
  );
}

/** "1:10, helps: Arm lifts the full 2 kg load": a moment as words, never as a colour. */
export function momentName(m: Pick<Moment, "start" | "weighs" | "label">): string {
  const way = m.weighs === "for" ? ", helps" : m.weighs === "against" ? ", counts against" : "";
  return `${fmtClock(m.start)}${way}: ${m.label}`;
}

/** A mark is drawn at least this wide, so a two-second moment can still be pressed. */
const MIN_MARK_PX = 20;
/** The bar's width before it has been measured (and always, in jsdom). */
const DEFAULT_BAR_PX = 600;
/** Each lane of marks: where the first sits, and how far down the next one is. */
const LANE_TOP = 5;
const LANE_STEP = 24;

const pct = (f: number) => `${Math.min(1, Math.max(0, f)) * 100}%`;

/** An element's width, kept current while it's on screen. */
function useWidth(el: HTMLElement | null, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return width;
}

type Loaded = { video: ProjectVideo | null; review: ProjectAiReview | null };

export function VideoPanel({
  mode,
  project,
  team,
  canGrade = false,
  mayDraft = false,
  only = null,
  handle,
  onReview,
  onError,
}: {
  mode: "team" | "grade";
  project: Project;
  team: TeamWithMembers;
  /** Team mode: may add or remove the video (0065: whoever may grade). */
  canGrade?: boolean;
  /** Grade mode: may start a draft when there's none about this video. */
  mayDraft?: boolean;
  /** Grade mode on a phone: only the marks about this category. */
  only?: string | null;
  /** Grade mode: filled in with how to move the player, for the sheet's evidence. */
  handle?: MutableRefObject<VideoHandle | null>;
  /** Grade mode: the draft about this video, with the AI on; null when there is none. */
  onReview?: (review: ProjectAiReview | null) => void;
  onError: (e: unknown) => void;
}) {
  const grading = mode === "grade";
  const projectId = project.id;
  const teamId = team.id;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  /** The moment the caption is about, by its index in the draft. */
  const [selected, setSelected] = useState<number | null>(null);
  const [saidOpen, setSaidOpen] = useState(false);
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const player = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const narrow = useNarrow();
  const aiOn = useAiOn(grading);
  const running = useDraftsRunning(projectId).has(teamId);

  const errorRef = useRef(onError);
  errorRef.current = onError;
  const reviewRef = useRef(onReview);
  reviewRef.current = onReview;

  // --------------------------------------------------------------- loading
  // The team's page shows no AI, so it never reads a draft.
  useEffect(() => {
    let alive = true;
    setLoaded(null);
    setUrl(null);
    setDuration(null);
    setNow(0);
    setSelected(null);
    setProblem(null);
    Promise.all([loadTeamVideo(projectId, teamId), grading ? loadReview(projectId, teamId) : null])
      .then(([video, review]) => {
        if (alive) setLoaded({ video, review });
      })
      .catch((e) => {
        if (!alive) return;
        setLoaded({ video: null, review: null });
        errorRef.current(e);
      });
    return () => {
      alive = false;
    };
  }, [projectId, teamId, grading]);

  // The player's link is signed for an hour; a sheet can be open for longer.
  const path = loaded?.video?.path ?? null;
  useEffect(() => {
    if (!path) {
      setUrl(null);
      return;
    }
    let alive = true;
    const sign = () =>
      void videoUrl(path).then((u) => {
        if (alive && u) setUrl((was) => (player.current && !player.current.paused && was ? was : u));
      });
    sign();
    const t = setInterval(sign, RESIGN_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [path]);

  const video = loaded?.video ?? null;
  const review = loaded?.review ?? null;
  /** The draft this screen shows: about the video the team has now, with the AI on. */
  const fresh = grading && aiOn === true && review && !isStale(review, video) ? review : null;
  useEffect(() => {
    reviewRef.current?.(fresh);
  }, [fresh]);

  // --------------------------------------------------- the draft, unasked
  // A grader who opens a team whose video has no draft yet gets one started,
  // and grades meanwhile. Asked once per visit; a draft already on its way
  // from the team list is joined, not asked for twice. A video the route has
  // refused to draft (drafts.ts) is not sent again: a new one from the team is.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const asked = useRef(false);
  const draftPath =
    grading && mayDraft && aiOn === true && video && !fresh && !wasRefused(projectId, { teamId, path: video.path })
      ? video.path
      : null;
  useEffect(() => {
    if (!draftPath || asked.current) return;
    asked.current = true;
    void startDraft(projectId, teamId, draftPath).then((r) => {
      if (r && mounted.current) setLoaded((l) => (l ? { ...l, review: r } : l));
    });
  }, [draftPath, projectId, teamId]);

  // ------------------------------------------------------------ the marks
  const barWidth = useWidth(bar, DEFAULT_BAR_PX);
  const length = timelineLength(duration ?? video?.duration_s, fresh);
  const placed = useMemo(() => {
    if (!fresh) return { marks: [], lanes: 0 };
    // On a phone, only what bears on the category on screen.
    const keep = fresh.moments
      .map((moment, index) => ({ moment, index }))
      .filter(({ moment }) => !only || moment.categories.includes(only));
    const p = placeMarks(
      keep.map((k) => k.moment),
      length,
      MIN_MARK_PX / barWidth,
    );
    return { lanes: p.lanes, marks: p.marks.map((m) => ({ ...m, index: keep[m.index].index })) };
  }, [fresh, only, length, barWidth]);

  // ------------------------------------------------------------ the player
  const seek = useCallback((seconds: number) => {
    const t = Math.max(0, seconds);
    setNow(t);
    const el = player.current;
    if (!el) return;
    el.currentTime = t;
    void el.play()?.catch(() => undefined);
    el.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, []);
  const showMark = useCallback(
    (index: number) => {
      const m = fresh?.moments[index];
      if (!m) return;
      setSelected(index);
      seek(m.start);
    },
    [fresh, seek],
  );
  useEffect(() => {
    if (!handle) return;
    handle.current = { seek, showMark };
    return () => {
      handle.current = null;
    };
  }, [handle, seek, showMark]);

  /** As it plays, the caption follows the mark under the playhead; one already showing stays while it runs. */
  const follow = (t: number) => {
    setNow(t);
    if (!fresh) return;
    setSelected((sel) => {
      const cur = sel === null ? null : fresh.moments[sel];
      if (cur && cur.start <= t && t < cur.end) return sel;
      return placed.marks.find(({ moment }) => moment.start <= t && t < moment.end)?.index ?? sel;
    });
  };

  // ---------------------------------------------------------------- writes
  const add = async (file: File) => {
    const why = problemWithVideo(file);
    if (why) {
      setProblem(why);
      return;
    }
    setProblem(null);
    setBusy("upload");
    try {
      const v = await uploadTeamVideo({ projectId, teamId, file });
      setLoaded({ video: v, review: null });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const removeIt = async () => {
    if (!video) return;
    setBusy("remove");
    try {
      await removeTeamVideo(video);
      setLoaded({ video: null, review: null });
    } catch (e) {
      onError(e);
    } finally {
      setBusy(null);
      setAsking(false);
    }
  };

  const playerEl = url ? (
    <video
      ref={player}
      className={`pj-player${grading ? " gv-player" : ""}`}
      src={url}
      controls
      playsInline
      preload="metadata"
      aria-label={`${team.name}'s project video`}
      onLoadedMetadata={(e) => {
        const d = e.currentTarget.duration;
        if (Number.isFinite(d) && d > 0) setDuration(d);
      }}
      onTimeUpdate={(e) => follow(e.currentTarget.currentTime)}
    />
  ) : (
    <div className={`pj-player pj-playerwait${grading ? " gv-player" : ""}`}>
      {loaded && !video ? `${team.name} hasn’t handed in a video yet.` : "Getting the video…"}
    </div>
  );

  // ------------------------------------------------------------ grade mode
  if (grading) {
    const caption = selected !== null ? fresh?.moments[selected] : undefined;
    const watching = aiOn === true && running && !fresh;
    const said = fresh?.transcript ?? [];
    return (
      <section className="gv-video" aria-label={`${team.name}'s video`}>
        {playerEl}
        {video ? (
          <div
            ref={setBar}
            className="gv-bar"
            role="group"
            aria-label="Marked moments"
            style={{ height: LANE_TOP * 2 + 18 + Math.max(0, placed.lanes - 1) * LANE_STEP }}
          >
            <span className="gv-rail" aria-hidden="true" />
            {placed.marks.map((m) => (
              <button
                key={m.index}
                type="button"
                className={`gv-mark ${m.moment.weighs}${selected === m.index ? " on" : ""}`}
                style={{ left: pct(m.left), width: pct(m.width), top: LANE_TOP + m.lane * LANE_STEP }}
                aria-label={momentName(m.moment)}
                aria-pressed={selected === m.index}
                title={momentName(m.moment)}
                onClick={() => showMark(m.index)}
              />
            ))}
            {length > 0 ? <span className="gv-playhead" aria-hidden="true" style={{ left: pct(now / length) }} /> : null}
          </div>
        ) : null}

        {watching ? (
          <p className="gv-watching" role="status">
            {watchingLabel(duration ?? video?.duration_s)}
          </p>
        ) : null}

        {/* A phone has one category under the bar, and room for nothing else. */}
        {!narrow && caption ? (
          <div className="gv-caption">
            <span className="gv-captime">
              {caption.weighs === "for" ? "+ " : caption.weighs === "against" ? "− " : ""}
              {fmtClock(caption.start)}
            </span>
            <div className="gv-capbody">
              <div className="gv-caplabel">{caption.label}</div>
              {caption.why ? <div className="gv-capwhy">{caption.why}</div> : null}
            </div>
          </div>
        ) : null}

        {!narrow && (placed.marks.length || said.length) ? (
          <div className="gv-legend">
            <span>{placed.marks.length ? project.individual ? "Green marks help the student. Orange marks count against them." : "Green marks help the team. Orange marks count against it." : ""}</span>
            {said.length ? (
              <button type="button" className="gv-link" aria-expanded={saidOpen} onClick={() => setSaidOpen((o) => !o)}>
                {saidOpen ? "Hide what was said" : "What was said"}
              </button>
            ) : null}
          </div>
        ) : null}
        {!narrow && fresh?.notes ? <p className="gv-notes">{fresh.notes}</p> : null}
        {!narrow && saidOpen && said.length ? (
          <ol className="gv-lines" aria-label="What was said">
            {said.map((l, i) => (
              <li key={i} className={i === lineAt(said, now) ? "on" : undefined}>
                <button type="button" className="gv-time" aria-label={`Play from ${fmtClock(l.t)}`} onClick={() => seek(l.t)}>
                  {fmtClock(l.t)}
                </button>
                <span>{l.text}</span>
              </li>
            ))}
          </ol>
        ) : null}
      </section>
    );
  }

  // ------------------------------------------------------------- team mode
  if (!loaded) return <div className="fv-card pj-video fv-sub">Loading the video…</div>;

  return (
    <section className="fv-card pj-video" aria-label={`${team.name}'s video`}>
      <div className="pj-videohead">
        <span className="fv-eyebrow">Video</span>
        {video ? (
          <span className="fv-sub">
            {[
              video.duration_s ? fmtClock(video.duration_s) : null,
              fmtSize(video.size_bytes),
              `handed in ${fmtDay(video.created_at) ?? ""}`.trim(),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        ) : null}
        <span style={{ flex: 1 }} />
        {video && canGrade ? (
          <button type="button" className="fv-btn outline sm" disabled={busy !== null} onClick={() => setAsking(true)}>
            Remove video
          </button>
        ) : null}
      </div>

      {video ? (
        playerEl
      ) : (
        <div className="pj-novideo">
          <p className="fv-sub">
            {team.name} hasn&rsquo;t handed in a video yet.
          </p>
          {canGrade ? (
            <>
              <input
                ref={picker}
                type="file"
                accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"
                hidden
                aria-label={`Add a video for ${team.name}`}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void add(f);
                }}
              />
              <button
                type="button"
                className="fv-btn outline sm"
                disabled={busy !== null}
                onClick={() => picker.current?.click()}
              >
                {busy === "upload" ? "Uploading…" : "Add a video"}
              </button>
            </>
          ) : null}
        </div>
      )}

      {problem ? (
        <p className="pj-miss" role="alert">
          {problem}
        </p>
      ) : null}

      {asking && video ? (
        <ConfirmDialog
          title={`Remove ${team.name}'s video?`}
          body={project.individual ? "The file is deleted. The student can hand in another." : "The file is deleted. The team can hand in another."}
          confirmLabel="Remove video"
          busy={busy === "remove"}
          busyLabel="Removing…"
          onConfirm={() => void removeIt()}
          onCancel={() => setAsking(false)}
        />
      ) : null}
    </section>
  );
}

/** The moments behind a suggested score, each a press away: it selects the mark and plays from it. */
export function Evidence({
  items,
  onShow,
}: {
  items: { index: number; moment: Moment }[];
  onShow: (index: number) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="gv-chips" role="group" aria-label="Moments in the video">
      {items.map(({ index, moment }) => (
        <button
          key={index}
          type="button"
          className="gv-chip"
          aria-label={momentName(moment)}
          title={moment.why || undefined}
          onClick={() => onShow(index)}
        >
          <span className={`gv-dot ${moment.weighs}`} aria-hidden="true" />
          <span className="gv-chiptime">{fmtClock(moment.start)}</span>
          <span className="gv-chiplabel">{moment.label}</span>
        </button>
      ))}
    </div>
  );
}
