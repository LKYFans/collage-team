"use client";

// A team's video for a project, from the student's side (0065).
//
// On a project that takes one, any member of the team hands in one video for
// all of them: a file they filmed and exported somewhere else. It can be
// watched back here by the team and by the staff, and nobody else — the
// database decides that, not this page. The team can replace it until a
// grader has started on them; after that it is what they were graded on, and
// only the staff can remove it.
//
// It says plainly who can watch the video, that an AI first pass marks key
// moments for the grader when the site has one switched on, and that a person
// gives every score: a team should know who, and what, is watching before
// they upload.

import { useEffect, useRef, useState } from "react";
import type { Enrolment } from "@/checkins/studentData";
import { RESIGN_MS } from "@/checkins/storage";
import { useAiOn } from "@/projects/drafts";
import type { Project } from "@/projects/types";
import { MAX_VIDEO_BYTES, fmtClock, fmtSize, type ProjectVideo } from "@/projects/video";
import {
  loadTeamVideo,
  mayReplaceVideo,
  myProjectTeam,
  problemWithVideo,
  removeTeamVideo,
  uploadTeamVideo,
  videoUrl,
} from "@/projects/videoData";

/** The team this student is judged with on a project, as far as it is known yet. */
export type ProjectTeam =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  /** teamId null: not on any of the teams this project grades. */
  | { kind: "ready"; teamId: string | null };

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** Asks my_project_team once per project. Not enabled (a project with no video): asks nothing. */
export function useProjectTeam(projectId: string, enabled: boolean): ProjectTeam {
  const [team, setTeam] = useState<ProjectTeam>({ kind: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setTeam({ kind: "loading" });
    myProjectTeam(projectId).then(
      (teamId) => alive && setTeam({ kind: "ready", teamId }),
      (e: unknown) => alive && setTeam({ kind: "failed", message: messageOf(e) }),
    );
    return () => {
      alive = false;
    };
  }, [projectId, enabled]);
  return team;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * "Team 4 · Ada, Bo and you", when the project's team is the one the student
 * is on now: the only team whose members this page knows. Null otherwise.
 */
export function teamLine(enrolment: Enrolment, teamId: string | null): string | null {
  const { student, team, teammates } = enrolment;
  if (!teamId || team?.id !== teamId) return null;
  const others = teammates.filter((t) => t.id !== student.id).map((t) => firstName(t.name));
  return `${team.name} · ${others.length ? `${others.join(", ")} and you` : "just you"}`;
}

/** Up to this long ago, an upload is "just now". */
const JUST_NOW_MS = 5 * 60_000;

/** "3:20 · uploaded by you just now", "uploaded by Bo on Nov 16". */
export function uploadedLine(video: ProjectVideo, enrolment: Enrolment, now: number): string {
  const by = video.uploaded_by;
  const mate = by ? enrolment.teammates.find((t) => t.user_id === by) : undefined;
  const who = by && by === enrolment.student.user_id ? "you" : mate ? firstName(mate.name) : "a teammate";
  const at = new Date(video.created_at).getTime();
  const when = Number.isNaN(at)
    ? ""
    : now - at < JUST_NOW_MS
      ? " just now"
      : ` on ${new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  return [video.duration_s ? fmtClock(video.duration_s) : null, `uploaded by ${who}${when}`].filter(Boolean).join(" · ");
}

type Load = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; video: ProjectVideo | null };

export function TeamVideo({ project, team, enrolment }: { project: Project; team: ProjectTeam; enrolment: Enrolment }) {
  const teamId = team.kind === "ready" ? team.teamId : null;
  const released = Boolean(project.released_at);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [url, setUrl] = useState<string | null>(null);
  /** Whether the team may still replace it (can_remove_project_video). Null while asking, or nothing to replace. */
  const [mayReplace, setMayReplace] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<"upload" | "replace" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const aiOn = useAiOn(project.takes_video);

  useEffect(() => {
    if (!teamId) return;
    let alive = true;
    setLoad({ kind: "loading" });
    setProblem(null);
    loadTeamVideo(project.id, teamId).then(
      (video) => alive && setLoad({ kind: "ready", video }),
      (e: unknown) => alive && setLoad({ kind: "failed", message: messageOf(e) }),
    );
    return () => {
      alive = false;
    };
  }, [project.id, teamId]);

  const video = load.kind === "ready" ? load.video : null;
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

  // Once results are out there is nothing to replace, so nothing to ask.
  useEffect(() => {
    setMayReplace(null);
    if (!path || !teamId || released) return;
    let alive = true;
    void mayReplaceVideo(project.id, teamId).then((ok) => alive && setMayReplace(ok));
    return () => {
      alive = false;
    };
  }, [project.id, teamId, path, released]);

  if (team.kind === "loading" || (teamId && load.kind === "loading")) return null;

  const add = async (file: File) => {
    if (!teamId) return;
    setBusy("upload");
    try {
      setLoad({ kind: "ready", video: await uploadTeamVideo({ projectId: project.id, teamId, file }) });
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setBusy(null);
    }
  };

  // One video per team, and none replaced in place (0065): the old one goes, then the new one.
  const replace = async (file: File, old: ProjectVideo) => {
    if (!teamId) return;
    setBusy("replace");
    try {
      await removeTeamVideo(old);
    } catch (e) {
      // The row may have gone even so (its file is what failed): what's there now decides.
      const now = await loadTeamVideo(project.id, teamId).catch(() => old);
      if (now) {
        setLoad({ kind: "ready", video: now });
        setProblem(messageOf(e));
        setBusy(null);
        return;
      }
    }
    setLoad({ kind: "ready", video: null });
    setBusy("upload");
    try {
      setLoad({ kind: "ready", video: await uploadTeamVideo({ projectId: project.id, teamId, file }) });
    } catch (e) {
      setProblem(
        `Your old video was removed, but the new one didn’t upload: ${messageOf(e).replace(/[.\s]+$/, "")}. ` +
          "Your team has no video handed in now, so upload it again.",
      );
    } finally {
      setBusy(null);
    }
  };

  const choose = (file: File) => {
    const why = problemWithVideo(file);
    setProblem(why);
    if (why) return;
    void (video ? replace(file, video) : add(file));
  };

  const failed = team.kind === "failed" ? team.message : load.kind === "failed" ? load.message : null;
  const ready = teamId !== null && load.kind === "ready";

  return (
    <section className="sv-pjvideo" aria-label="Your team's video">
      {failed !== null ? (
        <p className="sv-pjvideoproblem" role="alert">
          The video didn&rsquo;t load: {failed}
        </p>
      ) : !teamId ? (
        <p className="sv-pjvideoline">You aren&rsquo;t on a team for this project, so there is nothing for you to hand in.</p>
      ) : video ? (
        <div className="sv-pjhandedin">
          <div className="sv-pjplayer">
            {url ? <video src={url} controls playsInline preload="metadata" aria-label="Your team's project video" /> : null}
          </div>
          <div className="sv-pjvideometa">
            <div>
              <div className="sv-pjdone">Handed in</div>
              <div className="sv-pjvideoline">{uploadedLine(video, enrolment, Date.now())}</div>
            </div>
            {mayReplace ? (
              <button
                type="button"
                className="sv-btn outline sv-pjreplace"
                disabled={busy !== null}
                onClick={() => picker.current?.click()}
              >
                {busy === "replace" ? "Replacing…" : "Replace"}
              </button>
            ) : null}
          </div>
          {mayReplace === false ? (
            <p className="sv-pjvideoline">
              Grading has started, so this video can&rsquo;t be replaced. Ask your instructor if something is wrong.
            </p>
          ) : null}
        </div>
      ) : released ? (
        <p className="sv-pjvideoline">Your team didn&rsquo;t hand in a video for this project.</p>
      ) : (
        <button
          type="button"
          className="sv-pjupload"
          disabled={busy !== null}
          aria-busy={busy === "upload"}
          onClick={() => picker.current?.click()}
        >
          <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 16V5" />
            <path d="M7 10l5-5 5 5" />
            <path d="M5 19h14" />
          </svg>
          <span className="sv-pjuploadtitle">
            {busy === "upload" ? "Uploading… keep this page open" : "Upload your team's video"}
          </span>
          <span className="sv-pjvideoline">One video for the whole team. Up to {fmtSize(MAX_VIDEO_BYTES)}.</span>
        </button>
      )}

      {ready && !released && (!video || mayReplace) ? (
        <input
          ref={picker}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"
          hidden
          aria-label="Choose your team's video"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) choose(f);
          }}
        />
      ) : null}

      {problem ? (
        <p className="sv-pjvideoproblem" role="alert">
          {problem}
        </p>
      ) : null}

      {ready ? (
        <p className="sv-pjvideoline">
          {[
            "Only your team and course staff can watch your video.",
            aiOn ? "An AI first pass marks key moments for the grader." : null,
            "A person gives every score.",
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      ) : null}
    </section>
  );
}
