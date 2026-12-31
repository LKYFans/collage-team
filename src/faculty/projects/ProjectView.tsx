"use client";

// One project's pages: its teams, one team's graders, one grader's sheet, its
// Rubric page and its editor, each on the URL (where.ts). The Projects tab
// opens a project fair here; a video activity (0066) opens the project the
// database linked to it.
//
// What differs between the two is said once, by `of`: a video activity's
// project is read by the activity's id, released with release_video (which
// posts the gradebook grade too, and may be the TFs' when the course lets
// them release), and has one grader per team, so no other slot ever opens.
// The editor behind "Edit" is the host's: the project's own on the Projects
// tab, the activity's settings on a video activity.
//
// Like the check-in sheet it's filled in standing up, often by several people
// at once, so the open project follows what the others write (0059's
// realtime).

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listTeams } from "@/checkins/data";
import { pointAt } from "@/checkins/ownSets";
import type { TeamWithMembers } from "@/checkins/types";
import { loadProject, loadVideoProject, myTFName, releaseVideo, setProjectReleased, watchProject } from "@/projects/data";
import { useDraftsRunning } from "@/projects/drafts";
import { mySlot } from "@/projects/model";
import type { ProjectGrading, ProjectScore, ProjectSnapshot } from "@/projects/types";
import { nextToGrade, teamRows, type DraftIndex, type ProjectAiReview, type VideoIndex } from "@/projects/video";
import { listDraftPaths, listVideoTeams } from "@/projects/videoData";
import type { FacultyData } from "../FacultyApp";
import { ownTeamsChoices, projectOwnTeams } from "../ownTeams";
import { ProjectPage, type HiddenFromStudents, type TeamsControl } from "./ProjectPage";
import { RubricPage } from "./RubricPage";
import { TeamPage } from "./TeamPage";
import { GradingSheet } from "./GradingSheet";
import { LedgerPage } from "./LedgerPage";
import { TopBar } from "./TopBar";
import { ON_TEAMS, type ProjectPlace } from "./where";
import "@/teameval/teameval.css";
import "@/projects/projects.css";
import "@/projects/gradeVideo.css";
import "@/projects/teamTable.css";
import "@/projects/rubricPage.css";

/** How long a burst of live events settles before one re-read. */
const LIVE_COALESCE_MS = 300;
const NO_VIDEOS: VideoIndex = new Map();

/** Which project: a project fair on the Projects tab, by its id, or a video activity's, by the activity's. */
export type ProjectOf = { project: string } | { activity: string };

/** The ways out of the editor, for the host's editor to call. */
export interface EditorExits {
  /** Back to the page under the editor. */
  leave: () => void;
  /** Read the project again: something it shows has changed. */
  reread: () => void;
  /** On to the Rubric page, in the editor's place. */
  rubric: () => void;
}

/** Roster and teams, as a project page reaches it. */
export interface TeamsHost {
  form: (choiceKey: string) => void;
  /** Re-read the course, done once what Roster and teams shows has caught up. */
  changed: () => Promise<void>;
}

export function ProjectView({
  data,
  me,
  of,
  place,
  go,
  back,
  editor,
  hidden,
  landOnEditor = false,
  rubricSteps,
  teamsHost,
  onChanged,
  onError,
}: {
  data: FacultyData;
  /** The signed-in person's name, to put on a grading they start. "" when unknown. */
  me: string;
  of: ProjectOf;
  place: ProjectPlace;
  go: (p: ProjectPlace, mode?: "push" | "replace") => void;
  /** Where Back from the team list goes, and what its button says. "replace" when it's a correction: the project isn't there. */
  back: { label: string; go: (mode?: "push" | "replace") => void };
  /** The page behind "Edit". */
  editor: (snap: ProjectSnapshot, exits: EditorExits) => JSX.Element;
  /** A video activity students can't see yet, said on the team list. */
  hidden?: HiddenFromStudents;
  /** Open the editor once the project is read: a video activity just made. */
  landOnEditor?: boolean;
  /** Across the top of the Rubric page until the rubric is first saved. */
  rubricSteps?: ReactNode;
  /**
   * Roster and teams, as the project page reaches it: Form teams with one
   * choice ticked (its key, ownTeamsChoices), and a re-read once the project
   * has been pointed at other teams.
   */
  teamsHost?: TeamsHost;
  /** The rubric or the results changed what the host shows about this project. */
  onChanged?: () => void;
  onError: (e: unknown) => void;
}): JSX.Element {
  const key = "project" in of ? of.project : of.activity;
  /** The video activity this project grades, or null for a project fair. */
  const activityId = "activity" in of ? of.activity : null;
  const isOpen = useCallback(
    (s: ProjectSnapshot) => (activityId ? s.project.activity_id === activityId : s.project.id === key),
    [activityId, key],
  );
  // FacultyApp hands a fresh onError every render. Held here so the loaders
  // below don't re-run — and re-subscribe — each time the app re-renders.
  const errorRef = useRef(onError);
  errorRef.current = onError;
  const fail = useCallback((e: unknown) => errorRef.current(e), []);
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;
  const backRef = useRef(back.go);
  backRef.current = back.go;

  /**
   * The editor was opened from the page under it in this tab, so leaving it is
   * going back — not a second copy of that page on top of the first, which
   * made the next Back look like it did nothing.
   */
  const editOpened = useRef(false);
  const openEditor = (p: ProjectPlace) => {
    editOpened.current = true;
    go(p);
  };
  const leaveEditor = () => {
    if (editOpened.current) {
      editOpened.current = false;
      window.history.back();
    } else {
      go(ON_TEAMS, "replace");
    }
  };

  // Who the signed-in person is, for a grading they start. FacultyApp knows
  // the instructor's name, and a TF's when it loaded the TF list; a TF it
  // didn't load the list for asks for their own row.
  const [myName, setMyName] = useState(me);
  useEffect(() => {
    setMyName(me);
    if (me || data.can.isOwner) return;
    let alive = true;
    myTFName(data.course.id)
      .then((n) => alive && n && setMyName(n))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [me, data.can.isOwner, data.course.id]);

  // ------------------------------------------------------- the project
  const [snap, setSnap] = useState<ProjectSnapshot | null>(null);
  const [snapError, setSnapError] = useState<string | null>(null);
  const openRef = useRef(key);
  openRef.current = key;
  const courseId = data.course.id;

  /**
   * Which read, or local change, is newest. Reads overlap on a slow network,
   * and an older one landing last would put a done dot back to amber with
   * nothing to correct it — or undo a change this copy just made. Anything
   * older than the newest is dropped; the write behind it brings another read.
   */
  const version = useRef(0);

  const reread = useCallback(async () => {
    const v = ++version.current;
    const asked = key;
    try {
      const found = activityId ? await loadVideoProject(activityId) : await loadProject(asked);
      if (openRef.current !== asked || v !== version.current) return;
      // A link to another course's project is not one to open on this course:
      // its teams, permissions and names would all be this course's.
      const s = found && found.project.course_id === courseId ? found : null;
      if (!s) {
        // Deleted, or a link to another course's project: say so, go home.
        setSnap(null);
        fail(
          new Error(
            activityId
              ? "This video activity's grading couldn't be found. It may have been deleted."
              : "That project isn't on this course any more. It may have been deleted.",
          ),
        );
        backRef.current("replace");
        return;
      }
      setSnap(s);
      setSnapError(null);
    } catch (e) {
      if (openRef.current !== asked || v !== version.current) return;
      setSnapError(e instanceof Error ? e.message : String(e));
    }
  }, [key, activityId, fail, courseId]);

  useEffect(() => {
    setSnap((s) => (s && isOpen(s) ? s : null));
    void reread();
  }, [isOpen, reread]);

  // Every grader's phone writes to the same project; this copy re-reads when
  // any of them does, once a burst settles. A video activity's project id is
  // known once it's read.
  const projectId = activityId ? (snap?.project.id ?? null) : key;
  useEffect(() => {
    if (!projectId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = watchProject(projectId, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void reread(), LIVE_COALESCE_MS);
    });
    return () => {
      stop();
      if (timer) clearTimeout(timer);
    };
  }, [projectId, reread]);

  // A grading this copy just wrote goes straight into the snapshot, so the
  // dots and averages move without waiting for the round trip back.
  const patchGrading = useCallback((row: ProjectGrading | null, k?: { team_id: string; slot: number }) => {
    version.current += 1;
    setSnap((s) => {
      if (!s) return s;
      const at = row ?? k;
      if (!at) return s;
      const rest = s.gradings.filter((g) => !(g.team_id === at.team_id && g.slot === at.slot));
      const scores = row ? s.scores : s.scores.filter((x) => !(x.team_id === at.team_id && x.slot === at.slot));
      return { ...s, gradings: row ? [...rest, row] : rest, scores };
    });
  }, []);
  const patchScore = useCallback((row: ProjectScore) => {
    version.current += 1;
    setSnap((s) => {
      if (!s) return s;
      const rest = s.scores.filter(
        (x) => !(x.team_id === row.team_id && x.slot === row.slot && x.category_id === row.category_id),
      );
      const opened = s.gradings.some((g) => g.team_id === row.team_id && g.slot === row.slot);
      const gradings = opened
        ? s.gradings
        : [
            ...s.gradings,
            {
              project_id: row.project_id,
              team_id: row.team_id,
              slot: row.slot,
              grader_name: "",
              done_at: null,
              updated_by: null,
              updated_at: row.updated_at,
            },
          ];
      return { ...s, scores: [...rest, row], gradings };
    });
  }, []);

  /** Release the results to students, or hide them. A video activity's also posts, or takes back, the gradebook grade. */
  const release = async (on: boolean) => {
    if (!snap) return;
    if (activityId) {
      await releaseVideo(activityId, on);
      await reread();
      changedRef.current?.();
      return;
    }
    const row = await setProjectReleased(snap.project.id, on);
    version.current += 1;
    setSnap((s) => (s && s.project.id === row.id ? { ...s, project: row } : s));
  };

  // A video activity just made has no name yet: its editor is where it starts,
  // and saving that goes on to the Rubric page. Once, when it's first read — by
  // then FacultyApp has put the activity's own page on the URL, so this
  // replaces it.
  const landed = useRef(false);
  useEffect(() => {
    if (!landOnEditor || landed.current || !snap) return;
    landed.current = true;
    if (data.can.author) go({ ...ON_TEAMS, edit: "edit" }, "replace");
  }, [landOnEditor, snap, data.can.author, go]);

  // ------------------------------------------- videos and drafts (0065)
  // Only for a project that takes a video: any other makes no reads here.
  // Read when the project opens and each time its team list shows again, so
  // the list is current when the grader comes back to it; a sheet opened
  // straight from a link reads them once, for its "Save and next".
  const videoProject = snap && isOpen(snap) && snap.project.takes_video ? snap.project.id : null;
  const onTeamList = !place.team && !place.edit;
  const onSheet = Boolean(place.team && place.slot && !place.edit);
  const [videos, setVideos] = useState<VideoIndex | null>(null);
  const [drafts, setDrafts] = useState<DraftIndex | null>(null);
  const videosFor = useRef<string | null>(null);
  const videoRead = useRef(0);
  useEffect(() => {
    if (!videoProject) {
      videoRead.current += 1;
      videosFor.current = null;
      setVideos(null);
      setDrafts(null);
      return;
    }
    const opened = videosFor.current !== videoProject;
    if (!onTeamList && !(onSheet && opened)) return;
    if (opened) {
      setVideos(null);
      setDrafts(null);
    }
    videosFor.current = videoProject;
    const read = ++videoRead.current;
    const newest = () => read === videoRead.current;
    listVideoTeams(videoProject).then(
      (v) => newest() && setVideos(v),
      (e) => newest() && fail(e),
    );
    // Unknown drafts stay null rather than empty: an empty index would have
    // the list draft every team again.
    listDraftPaths(videoProject).then(
      (d) => newest() && setDrafts(d),
      () => undefined,
    );
  }, [videoProject, onTeamList, onSheet, fail]);
  const onDrafted = useCallback((teamId: string, review: ProjectAiReview) => {
    setDrafts((d) => (d ? new Map(d).set(teamId, review.video_path) : d));
  }, []);
  const watching = useDraftsRunning(projectId ?? "");

  // --------------------------------------------------------- the teams
  // A project grades the teams of one set: its own, made for it before the
  // first grade (0073); else the course's current set until the first grade,
  // then whichever set that was (0059).
  const setId = snap?.project.team_set_id ?? null;
  const own = snap ? projectOwnTeams(data, snap.project) : null;
  const [otherTeams, setOtherTeams] = useState<{ setId: string; teams: TeamWithMembers[] } | null>(null);
  const needsOther = Boolean(setId && setId !== data.teamSetId && !own);
  useEffect(() => {
    if (!needsOther || !setId || otherTeams?.setId === setId) return;
    let alive = true;
    listTeams(setId, data.roster)
      .then((teams) => alive && setOtherTeams({ setId, teams }))
      .catch((e) => alive && fail(e));
    return () => {
      alive = false;
    };
  }, [needsOther, setId, otherTeams, data.roster, fail]);
  const teams: TeamWithMembers[] | null = own
    ? own.teams
    : needsOther
      ? otherTeams?.setId === setId
        ? otherTeams.teams
        : null
      : data.teams;

  // A team that isn't on the project (a stale link, a team deleted since)
  // falls back to the project rather than an empty page.
  const team = useMemo(
    () => (place.team && teams ? (teams.find((t) => t.id === place.team) ?? null) : null),
    [place.team, teams],
  );
  useEffect(() => {
    if (place.team && teams && snap && !team) go(ON_TEAMS, "replace");
  }, [place.team, teams, snap, team, go]);

  const can = data.can;

  // ----------------------------------------------- changing the teams
  // The same choice Form teams offers for this project: a video activity is
  // offered under the activity, and one each student hands in alone is not.
  const choice = useMemo(
    () => (snap ? (ownTeamsChoices(data).find((c) => c.key === (activityId ?? snap.project.id)) ?? null) : null),
    [data, snap, activityId],
  );
  const [teamsBusy, setTeamsBusy] = useState(false);
  /** The set "Use class teams" just left, so one press puts it back. */
  const [left, setLeft] = useState<{ setId: string; name: string } | null>(null);
  const pointProject = async (to: string | null, after: () => void) => {
    if (!snap) return;
    setTeamsBusy(true);
    try {
      await pointAt({ kind: "project", id: snap.project.id }, to);
      after();
      await Promise.all([teamsHost?.changed(), reread()]);
    } catch (e) {
      fail(e);
    } finally {
      setTeamsBusy(false);
    }
  };
  // A grade fixes a project's teams (0059): then nothing here changes them.
  const graded = Boolean(snap?.gradings.length) || Boolean(choice?.locked);
  const teamsControl: TeamsControl | null =
    teamsHost && can.manageRoster && choice && !graded
      ? {
          busy: teamsBusy,
          onForm: () => teamsHost.form(choice.key),
          onClassTeams:
            own && setId
              ? () => void pointProject(null, () => setLeft({ setId, name: own.name }))
              : undefined,
          again:
            !own && left
              ? { name: left.name, onAgain: () => void pointProject(left.setId, () => setLeft(null)) }
              : undefined,
        }
      : null;

  // Only the instructor edits a project. A TF arriving on the editor's URL —
  // a pasted link — goes to what it was about instead.
  const noEditing = Boolean(place.edit) && !can.author;
  useEffect(() => {
    if (noEditing) go(ON_TEAMS, "replace");
  }, [noEditing, go]);

  // A video activity has one grader per team: a link to any other slot opens
  // the one there is.
  const otherSlot = Boolean(activityId && place.slot && place.slot !== 1);
  useEffect(() => {
    if (otherSlot) go({ ...place, slot: 1 }, "replace");
  }, [otherSlot, place, go]);

  if (noEditing || otherSlot) return <div className="fv-panel te-fac pj" />;

  // ------------------------------------------------------------ render
  if (!snap || !isOpen(snap)) {
    return (
      <div className="fv-panel te-fac pj">
        <TopBar onBack={() => back.go()} label={back.label} title={activityId ? "Video" : "Project"} />
        <div>{snapError ?? "Loading…"}</div>
      </div>
    );
  }

  if (place.edit === "edit") {
    return editor(snap, {
      leave: leaveEditor,
      reread: () => void reread(),
      rubric: () => go({ ...ON_TEAMS, edit: "rubric" }, "replace"),
    });
  }

  if (place.edit === "rubric") {
    return (
      <RubricPage
        data={data}
        snap={snap}
        steps={rubricSteps}
        onBack={leaveEditor}
        onSaved={() => {
          void reread();
          changedRef.current?.();
          leaveEditor();
        }}
        onError={fail}
      />
    );
  }

  if (!teams) {
    return (
      <div className="fv-panel te-fac pj">
        <TopBar onBack={() => back.go()} label={back.label} title={snap.project.title} />
        <div>Loading teams…</div>
      </div>
    );
  }

  // A video activity's students hand in a video; the workspace is a project fair's.
  if (place.ledger && !activityId) {
    return (
      <LedgerPage
        project={snap.project}
        teams={teams}
        roster={data.roster}
        pick={place.ledger}
        // A replay is a page of its own: Back leaves it for the list it was opened from.
        onPick={(who) => go({ ...ON_TEAMS, ledger: who }, who !== "first" && "session" in who ? "push" : "replace")}
        onBack={() => go(ON_TEAMS)}
      />
    );
  }

  if (team && place.slot) {
    const next = nextToGrade(teamRows(snap, teams, videos ?? NO_VIDEOS, watching, myName), team.id);
    return (
      <GradingSheet
        key={`${snap.project.id}:${team.id}:${place.slot}`}
        data={data}
        snap={snap}
        team={team}
        slot={place.slot}
        me={myName}
        canGrade={can.grade}
        onBack={() => go({ ...ON_TEAMS, team: team.id })}
        onTeams={() => go(ON_TEAMS)}
        onSlot={(n) => go({ ...ON_TEAMS, team: team.id, slot: n }, "replace")}
        onGrading={patchGrading}
        onScore={patchScore}
        onError={fail}
        position={{ index: teams.findIndex((t) => t.id === team.id) + 1, count: teams.length }}
        next={
          next?.slot != null
            ? { teamId: next.teamId, slot: next.slot, name: teams.find((t) => t.id === next.teamId)?.name ?? "" }
            : null
        }
        onNext={(n) => go({ ...ON_TEAMS, team: n.teamId, slot: n.slot })}
        onProject={() => go(ON_TEAMS)}
      />
    );
  }

  if (team) {
    return (
      <TeamPage
        snap={snap}
        team={team}
        canGrade={can.grade}
        onBack={() => go(ON_TEAMS)}
        onOpen={(slot) => go({ ...ON_TEAMS, team: team.id, slot })}
        onGrading={patchGrading}
        onError={fail}
      />
    );
  }

  return (
    <ProjectPage
      snap={snap}
      teams={teams}
      canEdit={can.author}
      canGrade={can.grade}
      // A project fair's results are the instructor's to release (0063); a
      // video activity's go to the gradebook, so they follow its rule (0055).
      canRelease={activityId ? can.release : can.author}
      postsGrades={activityId !== null}
      ownTeams={own?.name ?? null}
      fixedToOtherSet={needsOther}
      teamsControl={teamsControl}
      board={place.board}
      // A tab, not a page: Back from either goes to the list.
      onBoard={(open) => go({ ...ON_TEAMS, board: open }, "replace")}
      backLabel={back.label}
      onBack={() => back.go()}
      onEdit={() => openEditor({ ...ON_TEAMS, edit: "edit" })}
      onTeam={(teamId) => go({ ...ON_TEAMS, team: teamId })}
      onGrade={(teamId, slot) => go({ ...ON_TEAMS, team: teamId, slot })}
      onRelease={release}
      onError={fail}
      hidden={hidden}
      videos={videos}
      drafts={drafts}
      me={myName}
      onRubric={() => openEditor({ ...ON_TEAMS, edit: "rubric" })}
      onLedger={activityId ? undefined : () => go({ ...ON_TEAMS, ledger: "first" })}
      onGradeTeam={(teamId) => {
        const slot = mySlot(snap.project, snap.gradings, teamId, myName);
        go({ ...ON_TEAMS, team: teamId, slot });
      }}
      onDrafted={onDrafted}
    />
  );
}
