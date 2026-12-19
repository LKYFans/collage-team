"use client";

// A team's video for a project, from the student's side (0065).
//
// On a project that takes one, any member of the team hands in one video for
// all of them: a file they filmed and exported somewhere else. It can be
// watched back here by the team and by the staff, and nobody else — the
// database decides that, not this page. The team can take it back and hand in
// another until a grader has started on them; after that it is what they were
// graded on, and only the staff can remove it.
//
// It says plainly that the staff may have an AI model help review the video,
// and that a person gives every score: a team should know who, and what, is
// watching before they upload.

import { useEffect, useRef, useState } from "react";
import { RESIGN_MS } from "@/checkins/storage";
import type { Project } from "@/projects/types";
import { MAX_VIDEO_BYTES, fmtClock, fmtSize, type ProjectVideo } from "@/projects/video";
import {
  loadTeamVideo,
  myProjectTeam,
  problemWithVideo,
  removeTeamVideo,
  uploadTeamVideo,
  videoUrl,
} from "@/projects/videoData";
import { ConfirmDialog } from "../ConfirmDialog";

/** "Nov 16". */
function fmtDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type State =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  /** Not on any of the teams this project grades. */
  | { kind: "noteam" }
  | { kind: "ready"; teamId: string; video: ProjectVideo | null };

export function TeamVideo({ project }: { project: Project }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    setState({ kind: "loading" });
    setProblem(null);
    (async () => {
      const teamId = await myProjectTeam(project.id);
      if (!teamId) return { kind: "noteam" } as State;
      return { kind: "ready", teamId, video: await loadTeamVideo(project.id, teamId) } as State;
    })()
      .then((s) => alive && setState(s))
      .catch((e) => alive && setState({ kind: "failed", message: String((e as Error)?.message ?? e) }));
    return () => {
      alive = false;
    };
  }, [project.id]);

  const video = state.kind === "ready" ? state.video : null;
  const path = video?.path ?? null;
  useEffect(() => {
    if (!path) {
      setUrl(null);
      return;
    }
    let alive = true;
    const sign = () => void videoUrl(path).then((u) => alive && u && setUrl(u));
    sign();
    const t = setInterval(sign, RESIGN_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [path]);

  if (state.kind === "loading") return null;

  const add = async (file: File) => {
    if (state.kind !== "ready") return;
    const why = problemWithVideo(file);
    if (why) {
      setProblem(why);
      return;
    }
    setProblem(null);
    setBusy("upload");
    try {
      const v = await uploadTeamVideo({ projectId: project.id, teamId: state.teamId, file });
      setState({ kind: "ready", teamId: state.teamId, video: v });
    } catch (e) {
      setProblem(String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  };

  const takeBack = async () => {
    if (state.kind !== "ready" || !state.video) return;
    setBusy("remove");
    try {
      await removeTeamVideo(state.video);
      setState({ kind: "ready", teamId: state.teamId, video: null });
      setProblem(null);
    } catch (e) {
      setProblem(String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
      setAsking(false);
    }
  };

  return (
    <section className="sv-card sv-pjvideo" aria-label="Your team's video">
      <div className="sv-eyebrow">Your team&rsquo;s video</div>

      {state.kind === "failed" ? (
        <p className="sv-sub" role="alert">
          The video didn&rsquo;t load: {state.message}
        </p>
      ) : state.kind === "noteam" ? (
        <p className="sv-sub">You aren&rsquo;t on a team for this project, so there is nothing for you to hand in.</p>
      ) : video ? (
        <>
          {url ? (
            <video className="sv-pjplayer" src={url} controls playsInline preload="metadata" aria-label="Your team's project video" />
          ) : null}
          <div className="sv-pjvideometa">
            <span className="sv-sub">
              {[
                `Handed in ${fmtDay(video.created_at)}`.trim(),
                video.duration_s ? fmtClock(video.duration_s) : null,
                fmtSize(video.size_bytes),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {/* Not offered once results are out: by then it has been graded. */}
            {!project.released_at ? (
              <button type="button" className="sv-btn outline sm" disabled={busy !== null} onClick={() => setAsking(true)}>
                Remove
              </button>
            ) : null}
          </div>
        </>
      ) : project.released_at ? (
        <p className="sv-sub">Your team didn&rsquo;t hand in a video for this project.</p>
      ) : (
        <>
          <p className="sv-pjvideohow">
            One video for the whole team: anyone on it can upload it. An .mp4, .mov or .webm file, up to{" "}
            {fmtSize(MAX_VIDEO_BYTES)}.
          </p>
          <input
            ref={picker}
            type="file"
            accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"
            hidden
            aria-label="Choose your team's video"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void add(f);
            }}
          />
          <button type="button" className="sv-btn primary" disabled={busy !== null} onClick={() => picker.current?.click()}>
            {busy === "upload" ? "Uploading… keep this page open" : "Upload your team's video"}
          </button>
        </>
      )}

      {problem ? (
        <p className="sv-pjvideoproblem" role="alert">
          {problem}
        </p>
      ) : null}

      {state.kind === "ready" ? (
        <p className="sv-sub sv-pjvideonote">
          Your team and the course staff can watch this; nobody else can. The staff may use an AI model to help them
          review it. A person gives every score.
        </p>
      ) : null}

      {asking ? (
        <ConfirmDialog
          title="Remove your team's video?"
          body="The file is deleted for your whole team. You can hand in another afterwards."
          confirmLabel="Remove video"
          busy={busy === "remove"}
          busyLabel="Removing…"
          onConfirm={() => void takeBack()}
          onCancel={() => setAsking(false)}
        />
      ) : null}
    </section>
  );
}
