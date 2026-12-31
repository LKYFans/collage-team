"use client";

// Projects — grading a project fair, one team at a time.
//
// Four levels, each a page: the course's projects; one project's teams, with a
// dot per grader saying how far they've got; one team's graders; and one
// grader's sheet, where every category gets a score from 5 down to 1 and a
// reason. Plus the editor for a project's title and rubric, and the Rubric
// page a project that takes a video sends its instructor to. Everything below
// the list is one project's view (ProjectView), which a video activity opens
// too.
//
// Nothing here is an activity. What reaches students is only what the
// instructor releases (0063): each team's own scores and reasons, on the
// students' Projects tab. Every level is on the URL — see where.ts.

import { useCallback, useEffect, useRef, useState } from "react";
import { listProjects, ProjectsNotInstalledError } from "@/projects/data";
import { progressOf } from "@/projects/model";
import type { ProjectsOverview } from "@/projects/types";
import { loadPastLedgers, type PastLedger } from "@/workspace/data";
import type { FacultyData } from "../FacultyApp";
import { projectOwnTeams } from "../ownTeams";
import { FIcon } from "../icons";
import { LedgerPage } from "./LedgerPage";
import { ProjectEditor } from "./ProjectEditor";
import { ProjectView, type TeamsHost } from "./ProjectView";
import { AT_LIST, readProjectWhere, writeProjectWhere, type ProjectPlace, type ProjectWhere } from "./where";
import "@/projects/projects.css";

export function ProjectsScreen({
  data,
  me,
  home,
  teamsHost,
  onError,
}: {
  data: FacultyData;
  /** The signed-in person's name, to put on a grading they start. "" when unknown. */
  me: string;
  /** Bumped when the sidebar's Projects tab is pressed: back to the list. */
  home: number;
  /**
   * Roster and teams, for a project page's Form teams and Use class teams.
   * Told when a project is made or deleted too: the course's own read of its
   * projects is what the page offers Form teams from, and what counts a
   * project's teams as past teammates.
   */
  teamsHost?: TeamsHost;
  onError: (e: unknown) => void;
}): JSX.Element {
  const [where, setWhere] = useState<ProjectWhere>(AT_LIST);
  const [ready, setReady] = useState(false);
  // FacultyApp hands a fresh onError every render. Held here so the loaders
  // below don't re-run each time the app re-renders.
  const errorRef = useRef(onError);
  errorRef.current = onError;
  const fail = useCallback((e: unknown) => errorRef.current(e), []);

  // The URL is read after the first render, never during it: this component
  // server-renders, and the server has no window.
  useEffect(() => {
    setWhere(readProjectWhere(window.location.search));
    setReady(true);
    const onPop = () => setWhere(readProjectWhere(window.location.search));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((w: ProjectWhere, mode: "push" | "replace" = "push") => {
    setWhere(w);
    writeProjectWhere(w, mode);
  }, []);
  const whereRef = useRef(where);
  whereRef.current = where;

  const homeSeen = useRef(home);
  useEffect(() => {
    if (home === homeSeen.current) return;
    homeSeen.current = home;
    // Already on the list: pressing the tab again isn't somewhere new to go.
    const w = whereRef.current;
    if (w.project || w.edit) go(AT_LIST);
  }, [home, go]);

  /** The new-project editor was opened from the list in this tab, so leaving it is going back. */
  const newOpened = useRef(false);

  // ---------------------------------------------------------- the list
  const [overview, setOverview] = useState<ProjectsOverview | null>(null);
  /** Projects since deleted, whose ledgers were kept (0077). */
  const [past, setPast] = useState<PastLedger[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const atList = ready && ((!where.project && where.edit !== "new") || where.deleted);
  const courseId = data.course.id;
  const loadList = useCallback(async () => {
    try {
      setOverview(await listProjects(courseId));
      setPast(await loadPastLedgers(courseId));
      setListError(null);
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    }
  }, [courseId]);
  useEffect(() => {
    if (atList) void loadList();
  }, [atList, loadList]);

  // ------------------------------------------------------- one project
  const project = where.project;
  const goPlace = useCallback(
    (p: ProjectPlace, mode: "push" | "replace" = "push") => {
      if (project) go({ ...p, project, deleted: false }, mode);
    },
    [project, go],
  );

  // Only the instructor makes a project. A TF arriving on the editor's URL —
  // a pasted link — goes to the list instead.
  const noMaking = where.edit === "new" && !data.can.author;
  useEffect(() => {
    if (noMaking) go(AT_LIST, "replace");
  }, [noMaking, go]);

  if (!ready || noMaking) return <div className="fv-panel te-fac pj" />;

  // ------------------------------------------------------------ render
  if (where.edit === "new") {
    return (
      <ProjectEditor
        data={data}
        snap={null}
        nextPosition={overview ? overview.projects.length : 0}
        onCancel={() => {
          if (newOpened.current) {
            newOpened.current = false;
            window.history.back();
          } else {
            go(AT_LIST, "replace");
          }
        }}
        onSaved={(id, then) => {
          newOpened.current = false;
          void teamsHost?.changed();
          go({ ...AT_LIST, project: id, edit: then === "rubric" ? "rubric" : null }, "replace");
        }}
        onDeleted={() => go(AT_LIST, "replace")}
        onError={fail}
      />
    );
  }

  const gone = where.deleted ? past?.find((p) => p.project_id === project) : null;
  if (gone) {
    return (
      <LedgerPage
        project={{ id: gone.project_id, title: gone.title }}
        deleted
        teams={[]}
        roster={data.roster}
        pick={where.ledger ?? "first"}
        onPick={(ledger) => go({ ...where, ledger }, ledger !== "first" && "session" in ledger ? "push" : "replace")}
        onBack={() => go(AT_LIST)}
      />
    );
  }
  if (project && where.deleted && (!past || listError)) {
    return <div className="fv-panel te-fac pj">{listError ? <div role="alert">{listError}</div> : "Loading…"}</div>;
  }

  if (project && !where.deleted) {
    return (
      <ProjectView
        data={data}
        me={me}
        of={{ project }}
        place={{ team: where.team, slot: where.slot, edit: where.edit, board: where.board, ledger: where.ledger }}
        go={goPlace}
        back={{ label: "Back to projects", go: (mode) => go(AT_LIST, mode) }}
        teamsHost={teamsHost}
        editor={(snap, exits) => (
          <ProjectEditor
            data={data}
            snap={snap}
            nextPosition={0}
            onCancel={exits.leave}
            onSaved={(_id, then) => {
              exits.reread();
              if (then === "rubric") exits.rubric();
              else exits.leave();
            }}
            onDeleted={() => {
              void teamsHost?.changed();
              go(AT_LIST, "replace");
            }}
            onError={fail}
          />
        )}
        onError={fail}
      />
    );
  }

  return (
    <ProjectList
      data={data}
      overview={overview}
      past={past ?? []}
      error={listError}
      onNew={() => {
        newOpened.current = true;
        go({ ...AT_LIST, edit: "new" });
      }}
      onOpen={(id) => go({ ...AT_LIST, project: id })}
      onPast={(id) => go({ ...AT_LIST, project: id, ledger: "first", deleted: true })}
    />
  );
}

// ------------------------------------------------------------ the list

function ProjectList({
  data,
  overview,
  past,
  error,
  onNew,
  onOpen,
  onPast,
}: {
  data: FacultyData;
  overview: ProjectsOverview | null;
  past: PastLedger[];
  error: string | null;
  onNew: () => void;
  onOpen: (id: string) => void;
  onPast: (id: string) => void;
}) {
  const notInstalled = error === new ProjectsNotInstalledError().message;
  const teamIds = data.teams.map((t) => t.id);
  // The empty state has its own button; one on the header too is the same
  // button twice.
  const none = overview !== null && overview.projects.length === 0;
  // The app's own type scale, like the tabs beside it. Inside a project the
  // screens go a step larger (te-fac), as team evaluation's do: they're read
  // standing up, on a phone or an iPad.
  return (
    <div className="fv-panel pj">
      <div className="fv-head pj-head">
        <h1 className="fv-h1">Projects</h1>
        <div style={{ flex: 1 }} />
        {data.can.author && !notInstalled && !none ? (
          <button type="button" className="fv-btn primary sm" onClick={onNew}>
            <FIcon name="add" size={15} /> New project
          </button>
        ) : null}
      </div>

      <div className="fv-scroll">
        {error ? (
          <div className="pj-note" role="alert">
            {error}
          </div>
        ) : null}

        {!overview && !error ? <div>Loading…</div> : null}

        {overview && overview.projects.length === 0 ? (
          <div className="fv-card pj-empty">
            <div className="pj-emptytitle">No projects yet</div>
            {data.can.author ? (
              <button type="button" className="fv-btn primary sm" onClick={onNew}>
                <FIcon name="add" size={15} /> New project
              </button>
            ) : null}
          </div>
        ) : null}

        {overview && overview.projects.length ? (
          <ul className="pj-cards">
            {overview.projects.map((p) => {
              const cats = overview.categoryCount.get(p.id) ?? 0;
              // Progress against the teams it grades: its own (0073), or the
              // class's, which is what a project grades until its first grade;
              // one fixed to an older set just counts its done gradings.
              const own = projectOwnTeams(data, p);
              const counted = own
                ? own.teams.map((t) => t.id)
                : !p.team_set_id || p.team_set_id === data.teamSetId
                  ? teamIds
                  : null;
              const prog = progressOf(
                overview.gradings,
                p,
                counted ?? overview.gradings.filter((g) => g.project_id === p.id).map((g) => g.team_id),
              );
              return (
                <li key={p.id}>
                  <button type="button" className="fv-card pj-card" onClick={() => onOpen(p.id)}>
                    <span className="pj-cardtitle">{p.title}</span>
                    {p.released_at ? <span className="fv-badge secondary">Results released</span> : null}
                    {own ? <span className="fv-badge">Own teams</span> : null}
                    {!cats ? (
                      <span>No rubric yet</span>
                    ) : counted?.length ? (
                      <>
                        <span className="pj-cardprog">
                          <b>{prog.teamsComplete}</b> of {counted.length} teams done
                        </span>
                        <span className="pj-bar" aria-hidden="true">
                          <span style={{ width: `${(100 * prog.teamsComplete) / counted.length}%` }} />
                        </span>
                      </>
                    ) : (
                      <span className="pj-cardprog">
                        <b>{prog.done}</b> {prog.done === 1 ? "grader" : "graders"} done
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {past.length ? (
          <section className="pj-past" aria-labelledby="pj-past">
            <h2 id="pj-past">Deleted projects</h2>
            <ul>
              {past.map((p) => (
                <li key={p.project_id}>
                  <span>{p.title}</span>
                  <button
                    type="button"
                    className="fv-btn outline sm"
                    aria-label={`Ledger of ${p.title}`}
                    onClick={() => onPast(p.project_id)}
                  >
                    Ledger
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
