"use client";

// A team's project video, as the staff watch it (0065): the player, a
// timeline with the moments an AI draft marked on it, and — on the team's
// page — the draft itself and what was said.
//
// The marks are the point. A grader with twenty videos to get through doesn't
// watch each one twice; the draft says "the arm lifts the load at 1:12, and
// drops it at 2:40", and one press goes there. Marks that count for the team
// are green, against it red, and each says which categories it bears on, so a
// suggested score can be checked against the footage in seconds rather than
// taken on trust.
//
// Nothing here grades. "Draft with AI" asks the route to watch the video and
// keep a draft (project_ai_reviews); scores are only ever what a grader puts
// on their own sheet, where the draft sits beside each category to take or
// leave. Two sizes: the whole thing on the team's page, and `compact` — the
// player and its timeline — on top of a grading sheet.

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { RESIGN_MS } from "@/checkins/storage";
import type { TeamWithMembers } from "@/checkins/types";
import { POINTS_PER_CATEGORY, type Project, type ProjectCategory } from "@/projects/types";
import {
  MOMENT_KIND_LABEL,
  evidenceFor,
  fmtClock,
  fmtSize,
  isStale,
  lineAt,
  markerSpan,
  timelineLength,
  type Moment,
  type ProjectAiReview,
  type ProjectVideo,
} from "@/projects/video";
import {
  loadReview,
  loadTeamVideo,
  problemWithVideo,
  removeTeamVideo,
  requestReview,
  uploadTeamVideo,
  videoUrl,
} from "@/projects/videoData";
import { ConfirmDialog } from "../ConfirmDialog";
import { fmtDay } from "../teameval/format";

/** What a grading sheet needs of the panel above it. */
export interface VideoHandle {
  /** Go to a time in the video and play from there. */
  seek: (seconds: number) => void;
}

type Loaded = { video: ProjectVideo | null; review: ProjectAiReview | null };

export function VideoPanel({
  project,
  team,
  categories,
  canGrade,
  compact = false,
  handle,
  onReview,
  onError,
}: {
  project: Project;
  team: TeamWithMembers;
  categories: ProjectCategory[];
  /** May add or remove the video and ask for a draft (0065: whoever may grade). */
  canGrade: boolean;
  /** Just the player and its timeline, for on top of a grading sheet. */
  compact?: boolean;
  /** Filled in with how to move the player, for whoever renders the evidence. */
  handle?: MutableRefObject<VideoHandle | null>;
  /** The draft as it is now: loaded, made again, or none. */
  onReview?: (review: ProjectAiReview | null, video: ProjectVideo | null) => void;
  onError: (e: unknown) => void;
}) {
  const projectId = project.id;
  const teamId = team.id;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | "review" | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const player = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  const errorRef = useRef(onError);
  errorRef.current = onError;
  const reviewRef = useRef(onReview);
  reviewRef.current = onReview;

  // --------------------------------------------------------------- loading
  useEffect(() => {
    let alive = true;
    setLoaded(null);
    setUrl(null);
    setDuration(null);
    setNow(0);
    setProblem(null);
    Promise.all([loadTeamVideo(projectId, teamId), loadReview(projectId, teamId)])
      .then(([video, review]) => {
        if (!alive) return;
        setLoaded({ video, review });
        reviewRef.current?.(review, video);
      })
      .catch((e) => {
        if (!alive) return;
        setLoaded({ video: null, review: null });
        errorRef.current(e);
      });
    return () => {
      alive = false;
      abort.current?.abort();
    };
  }, [projectId, teamId]);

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
  const stale = isStale(review, video);
  // A stale draft's times are about other footage: its marks stay off this video.
  const marks = review && !stale ? review.moments : [];
  const length = timelineLength(duration ?? video?.duration_s, stale ? null : review);

  // --------------------------------------------------------------- the player
  const seek = useCallback((seconds: number) => {
    const el = player.current;
    if (!el) return;
    el.currentTime = Math.max(0, seconds);
    void el.play()?.catch(() => undefined);
    el.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, []);
  useEffect(() => {
    if (!handle) return;
    handle.current = { seek };
    return () => {
      handle.current = null;
    };
  }, [handle, seek]);

  // ---------------------------------------------------------------- writes
  const set = (next: Loaded) => {
    setLoaded(next);
    reviewRef.current?.(next.review, next.video);
  };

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
      set({ video: v, review: loaded?.review ?? null });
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
      set({ video: null, review: loaded?.review ?? null });
    } catch (e) {
      onError(e);
    } finally {
      setBusy(null);
      setAsking(false);
    }
  };

  const draft = async () => {
    if (!video || busy) return;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setProblem(null);
    setBusy("review");
    try {
      const r = await requestReview(projectId, teamId, ctl.signal);
      set({ video, review: r });
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      if (abort.current === ctl) setBusy(null);
    }
  };

  const nameOf = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  if (!loaded) return compact ? null : <div className="fv-card pj-video fv-sub">Loading the video…</div>;
  if (compact && !video) return null;

  return (
    <section className={`fv-card pj-video${compact ? " compact" : ""}`} aria-label={`${team.name}'s video`}>
      {!compact ? (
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
      ) : null}

      {video ? (
        <>
          {url ? (
            <video
              ref={player}
              className="pj-player"
              src={url}
              controls
              playsInline
              preload="metadata"
              aria-label={`${team.name}'s project video`}
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setDuration(d);
              }}
              onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
            />
          ) : (
            <div className="pj-player pj-playerwait fv-sub">Getting the video…</div>
          )}
          {marks.length ? <Timeline marks={marks} length={length} now={now} nameOf={nameOf} onSeek={seek} /> : null}
        </>
      ) : (
        <div className="pj-novideo">
          <p className="fv-sub">
            {team.name} hasn&rsquo;t handed in a video yet.
            {canGrade ? " If they sent you the file, you can add it for them." : ""}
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

      {!compact && video ? (
        <div className="pj-ai">
          <div className="pj-aihead">
            <span className="pj-aibadge">AI draft</span>
            {review ? (
              <span className="fv-sub">
                {[review.model, fmtDay(review.created_at)].filter(Boolean).join(" · ")}
              </span>
            ) : (
              <span className="fv-sub">
                A model watches the video, marks the moments that matter to the rubric, and suggests a score and a
                reason for each category. Graders see it on their sheet and decide every score themselves.
              </span>
            )}
            <span style={{ flex: 1 }} />
            {canGrade ? (
              <button
                type="button"
                className={`fv-btn ${review ? "outline" : "primary"} sm`}
                disabled={busy !== null || categories.length === 0}
                title={categories.length === 0 ? "The project needs a rubric first" : undefined}
                onClick={() => void draft()}
              >
                {busy === "review" ? "Watching…" : review ? "Draft again" : "Draft with AI"}
              </button>
            ) : null}
          </div>
          {busy === "review" ? (
            <p className="fv-sub" role="status">
              Watching the video. This takes a few minutes, about as long as the video runs. You can leave this page; the
              draft is kept when it&rsquo;s ready.
            </p>
          ) : null}
          {stale ? (
            <p className="pj-note" role="note">
              This draft was made from a video the team has since replaced. Draft again before relying on it.
            </p>
          ) : null}
          {review && review.notes ? <p className="pj-ainotes">{review.notes}</p> : null}

          {review && !stale ? (
            <>
              <ul className="pj-aicats" aria-label="Suggested scores">
                {categories.map((c) => {
                  const s = review.suggestions.find((x) => x.category_id === c.id);
                  if (!s) return null;
                  return (
                    <li key={c.id}>
                      <div className="pj-aicathead">
                        <span className="pj-aicatname">{c.name}</span>
                        <span className="pj-aiscore">
                          {s.score === null ? "Can't say from the video" : `Suggests ${s.score} / ${POINTS_PER_CATEGORY}`}
                        </span>
                      </div>
                      {s.reason ? <p className="pj-aireason">{s.reason}</p> : null}
                      <Evidence items={evidenceFor(review, s)} onSeek={seek} />
                    </li>
                  );
                })}
              </ul>

              {review.moments.length ? (
                <>
                  <h3 className="pj-aih">Marked moments</h3>
                  <ol className="pj-moments">
                    {review.moments.map((m, i) => (
                      <li key={i} className={`pj-moment ${m.weighs}`}>
                        <button type="button" className="pj-time" onClick={() => seek(m.start)} aria-label={`Play from ${fmtClock(m.start)}`}>
                          {fmtClock(m.start)}
                        </button>
                        <div className="pj-momentbody">
                          <div className="pj-momenthead">
                            <span className={`pj-kind ${m.weighs}`}>{MOMENT_KIND_LABEL[m.kind]}</span>
                            <span className="pj-momentlabel">{m.label}</span>
                          </div>
                          {m.why ? <p className="pj-momentwhy">{m.why}</p> : null}
                          {m.categories.length ? (
                            <p className="fv-sub pj-momentcats">
                              {m.categories
                                .map((id) => nameOf.get(id))
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                </>
              ) : null}

              {review.transcript.length ? (
                <details className="pj-transcript">
                  <summary>What was said</summary>
                  <Transcript lines={review.transcript} at={lineAt(review.transcript, now)} onSeek={seek} />
                </details>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      {asking && video ? (
        <ConfirmDialog
          title={`Remove ${team.name}'s video?`}
          body="The file is deleted. The team can hand in another; an AI draft made from this one will be out of date."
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

/**
 * The video end to end, with a mark for each moment and a line where the
 * player is. A mark is a button: press it and the video plays from there.
 */
function Timeline({
  marks,
  length,
  now,
  nameOf,
  onSeek,
}: {
  marks: Moment[];
  length: number;
  now: number;
  nameOf: Map<string, string>;
  onSeek: (t: number) => void;
}) {
  if (!(length > 0)) return null;
  return (
    <div className="pj-tl" role="group" aria-label="Marked moments on the video">
      <div className="pj-tltrack">
        {marks.map((m, i) => {
          const span = markerSpan(m, length);
          const about = m.categories.map((id) => nameOf.get(id)).filter(Boolean).join(", ");
          const words = `${fmtClock(m.start)} · ${MOMENT_KIND_LABEL[m.kind]}: ${m.label}`;
          return (
            <button
              key={i}
              type="button"
              className={`pj-mark ${m.weighs}`}
              style={{ left: `${span.left * 100}%`, width: `max(10px, ${span.width * 100}%)` }}
              title={about ? `${words} (${about})` : words}
              aria-label={words}
              onClick={() => onSeek(m.start)}
            />
          );
        })}
        <span className="pj-playhead" style={{ left: `${Math.min(1, Math.max(0, now / length)) * 100}%` }} aria-hidden="true" />
      </div>
      <div className="pj-tllegend fv-sub" aria-hidden="true">
        <span className="pj-key for" /> counts for <span className="pj-key against" /> counts against{" "}
        <span className="pj-key neutral" /> worth a look
      </div>
    </div>
  );
}

/** The moments behind a suggested score, each a press away. */
export function Evidence({
  items,
  onSeek,
}: {
  items: { index: number; moment: Moment }[];
  onSeek: (t: number) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="pj-evidence" role="group" aria-label="Evidence in the video">
      {items.map(({ index, moment }) => (
        <button
          key={index}
          type="button"
          className={`pj-ev ${moment.weighs}`}
          title={moment.why || moment.label}
          aria-label={`Play from ${fmtClock(moment.start)}: ${moment.label}`}
          onClick={() => onSeek(moment.start)}
        >
          <span className="pj-evtime">{fmtClock(moment.start)}</span>
          <span className="pj-evlabel">{moment.label}</span>
        </button>
      ))}
    </div>
  );
}

function Transcript({
  lines,
  at,
  onSeek,
}: {
  lines: ProjectAiReview["transcript"];
  /** The line being said now, or -1. */
  at: number;
  onSeek: (t: number) => void;
}) {
  return (
    <ol className="pj-lines">
      {lines.map((l, i) => (
        <li key={i} className={i === at ? "on" : undefined}>
          <button type="button" className="pj-time" onClick={() => onSeek(l.t)} aria-label={`Play from ${fmtClock(l.t)}`}>
            {fmtClock(l.t)}
          </button>
          <span>{l.text}</span>
        </li>
      ))}
    </ol>
  );
}
