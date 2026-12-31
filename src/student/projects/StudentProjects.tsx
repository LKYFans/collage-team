"use client";

// Projects, from the student's side (0063).
//
// The list is every project on their course. Until the instructor releases a
// project's results it's only a title: no grade, not even a hint of one, and
// no rubric either — the database doesn't send a project's categories before
// release, and this page wouldn't show them if it did. Once released, a
// project opens to their own team's results: the score in each category
// averaged over the graders who finished, the total, every grader's score and
// reason, and what a 5 down to a 1 means in each category. Graders are
// numbered, never named; the database never sends a name (project_results).
//
// A project that takes a video (0065) has one more thing on its page, before
// and after release: the team's video, to hand in and watch back (TeamVideo),
// and under its title the team it is judged with: the class's, or one made
// for that project alone (0073). Since 0066 that is a video activity's page: it opens
// from Assignments (VideoAssignment), on the project the database links to
// it, which this list leaves out. Only a video project made before 0066 still
// shows its video here.

import { useCallback, useEffect, useState } from "react";
import { BriefText } from "@/checkins/BriefText";
import type { Enrolment } from "@/checkins/studentData";
import { listStudentProjects, myProjectResults } from "@/projects/data";
import { fmt, fmtMeasure, isMeasured, outOf, releasedResult } from "@/projects/model";
import { POINTS_PER_CATEGORY, type ProjectCategory, type ProjectResults, type StudentProject } from "@/projects/types";
import { SIcon } from "../icons";
import { TeamVideo, teamLine, useProjectTeam } from "./TeamVideo";

/** Best first: people read down from what a 5 looks like. */
const SCORES = [5, 4, 3, 2, 1] as const;

/** The row accent: a trophy's gold, apart from every activity type's. */
const ACCENT = "#a16207";

/** "Nov 16". */
function fmtDay(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The released score a row shows, or null while there isn't one. */
function scoreLine(p: StudentProject, r: ProjectResults | undefined): string | null {
  if (!r || !r.released || !r.team || !r.graders) return null;
  const result = releasedResult(p.categories, r);
  return result.total === null ? null : `${fmt(result.total)} / ${result.outOf}`;
}

/** Re-read when the tab comes back to the front: a release is a moment to be told about. */
export function useOnFocus(again: () => void) {
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") again();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", again);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", again);
    };
  }, [again]);
}

export function StudentProjects({
  enrolment,
  openId,
  onOpen,
  onBack,
  onWorkspace,
  chosenTeams,
}: {
  enrolment: Enrolment;
  /** The project open, or null for the list. */
  openId: string | null;
  onOpen: (id: string) => void;
  onBack: () => void;
  /** Open their workspace on the open project (0074). */
  onWorkspace: () => void;
  /** The team they chose for each project whose own teams students choose (0075). */
  chosenTeams?: Map<string, string>;
}) {
  const courseId = enrolment.course.id;
  const [projects, setProjects] = useState<StudentProject[] | null>(null);
  const [results, setResults] = useState<Map<string, ProjectResults>>(new Map());
  /** Released projects whose results didn't come back, and why. */
  const [failed, setFailed] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await listStudentProjects(courseId);
      setProjects(list);
      setError(null);
      // The released ones' results, for the score on each row and the page
      // behind it. One that fails just shows no score; the page says why.
      const released = list.filter((p) => p.project.released_at);
      const got = await Promise.all(
        released.map((p) =>
          myProjectResults(p.project.id).then(
            (r) => ({ id: p.project.id, r, why: null }),
            (e: unknown) => ({ id: p.project.id, r: null, why: String((e as Error)?.message ?? e) }),
          ),
        ),
      );
      const ok = new Map<string, ProjectResults>();
      const bad = new Map<string, string>();
      for (const g of got) {
        if (g.r) ok.set(g.id, g.r);
        else bad.set(g.id, g.why ?? "");
      }
      setResults(ok);
      setFailed(bad);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    }
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);
  const again = useCallback(() => void load(), [load]);
  useOnFocus(again);

  if (openId) {
    const p = projects?.find((x) => x.project.id === openId) ?? null;
    return (
      <section className="sv-screen">
        <div className="sv-head">
          <button type="button" className="sv-btn link" onClick={onBack} style={{ gap: 4 }}>
            <SIcon name="chevronLeft" size={15} />
            All projects
          </button>
        </div>
        <div className="sv-scroll" style={{ paddingTop: 10 }}>
          {!projects && !error ? <p>Loading…</p> : null}
          {error ? <Note>{error}</Note> : null}
          {projects && !p ? (
            <Note>That project isn&rsquo;t available.</Note>
          ) : null}
          {p ? (
            <ProjectDetail
              p={p}
              enrolment={enrolment}
              results={results.get(p.project.id)}
              failed={failed.get(p.project.id) ?? null}
              onWorkspace={onWorkspace}
              chosenTeamId={chosenTeams?.get(p.project.id) ?? null}
            />
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section className="sv-screen">
      <div className="sv-head">
        <div style={{ display: "flex", alignItems: "baseline", gap: 14, flexWrap: "wrap", marginBottom: 18 }}>
          <h1 className="sv-h1">Projects</h1>
        </div>
      </div>
      <div className="sv-scroll">
        {error ? <Note>{error}</Note> : null}
        {!projects && !error ? <p>Loading…</p> : null}
        {projects && projects.length === 0 ? (
          <div className="sv-card" style={{ padding: "34px 20px", textAlign: "center" }}>
            <div className="sv-h2">No projects yet</div>
          </div>
        ) : null}
        {projects && projects.length ? (
          <ul className="sv-pjlist" aria-label="Projects">
            {projects.map((p) => {
              const released = Boolean(p.project.released_at);
              const n = p.categories.length;
              const score = scoreLine(p, results.get(p.project.id));
              return (
                <li key={p.project.id}>
                  <button
                    type="button"
                    className="sv-row"
                    style={{ "--row-accent": ACCENT } as React.CSSProperties}
                    onClick={() => onOpen(p.project.id)}
                  >
                    <span className="sv-rowtype">Project</span>
                    <span className="sv-rowmain">
                      <span className="sv-rowhead">
                        <span className="sv-rowtitle">{p.project.title}</span>
                      </span>
                      {released ? (
                        <span className="sv-rowdue">
                          {n ? `${n} ${n === 1 ? "category" : "categories"} · out of ${outOf(p.categories)}` : "No rubric yet"}
                        </span>
                      ) : null}
                    </span>
                    <span className={`sv-badge ${released ? "success" : "secondary"} sv-rowstatus`}>
                      {released ? "Results released" : "Not released yet"}
                    </span>
                    <span className="sv-num sv-rowgrade">{score ?? ""}</span>
                    <span className="sv-rowchev">
                      <SIcon name="chevronRight" size={18} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

// ------------------------------------------------------------ one project

export function ProjectDetail({
  p,
  enrolment,
  results,
  failed,
  due = null,
  brief = null,
  onWorkspace,
  chosenTeamId = null,
}: {
  p: StudentProject;
  enrolment: Enrolment;
  results: ProjectResults | undefined;
  /** Why the results didn't load, when they didn't. */
  failed: string | null;
  /** When it's due, ready to print. A video activity's; a project fair has none. */
  due?: string | null;
  /** The instructions, above the video. A video activity's; a project fair has none. */
  brief?: string | null;
  /** Open their workspace on it. A project fair's; a video activity has none. */
  onWorkspace?: () => void;
  /** The team they chose for it, where students choose the project's own teams (0075). */
  chosenTeamId?: string | null;
}) {
  const { project, categories } = p;
  const released = Boolean(project.released_at);
  const team = results?.released ? results.team : null;
  // Only a project that takes a video asks which team it is judged with.
  const myTeam = useProjectTeam(project.id, project.takes_video);
  // A video each student hands in alone (0072) judges a team of one: no team to name.
  // Teams students choose for the project are named here whatever it takes.
  const teamId = myTeam.kind === "ready" ? myTeam.teamId : chosenTeamId;
  const members = project.individual ? null : teamLine(enrolment, teamId);
  const instructions = brief?.trim();

  return (
    <div className="sv-pj">
      <h1 className="sv-h1">{project.title}</h1>
      {members ? <div className="sv-pjteam">{members}</div> : null}
      <div style={{ marginTop: 5 }}>
        {[
          due ? `Due ${due}` : null,
          // Nothing of the rubric before release, not even its size.
          released && categories.length ? `Out of ${outOf(categories)}` : null,
          team && !members ? team.name : null,
          released ? `Results released ${fmtDay(project.released_at)}`.trim() : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </div>

      {onWorkspace ? (
        <button type="button" className="sv-btn primary" style={{ marginTop: 16 }} onClick={onWorkspace}>
          Open workspace
        </button>
      ) : null}

      {instructions ? (
        <div className="sv-card sv-pjbrief">
          <p>
            <BriefText text={instructions} />
          </p>
        </div>
      ) : null}

      {project.takes_video ? <TeamVideo project={project} team={myTeam} enrolment={enrolment} /> : null}

      {!released ? (
        <Note>Your instructor hasn&rsquo;t released the results yet.</Note>
      ) : !results && failed !== null ? (
        <Note>Your results didn&rsquo;t load{failed ? `: ${failed}` : ""}. Try again in a moment.</Note>
      ) : !results ? (
        <p style={{ marginTop: 16 }}>
          Loading your results…
        </p>
      ) : !results.released ? (
        // Released on the list, not by the time we asked: hidden again since.
        <Note>Your instructor hasn&rsquo;t released the results yet.</Note>
      ) : !results.team ? (
        <>
          <Note>{project.individual ? "You weren’t on the list graded." : "You weren’t on any of the teams graded."}</Note>
          <Rubric categories={categories} />
        </>
      ) : results.graders === 0 ? (
        <>
          <Note>{project.individual ? "Your video hasn’t" : `${results.team.name} hasn’t`} been graded yet.</Note>
          <Rubric categories={categories} />
        </>
      ) : (
        <Results categories={categories} graders={results.graders} scores={results.scores} individual={project.individual} />
      )}
    </div>
  );
}

function Results({
  categories,
  graders,
  scores,
  individual,
}: {
  categories: ProjectCategory[];
  individual: boolean;
  graders: number;
  scores: Extract<ProjectResults, { graders: number }>["scores"];
}) {
  const r = releasedResult(categories, { graders, scores });
  return (
    <>
      <div className="sv-card sv-pjtotal">
        <b>{individual ? "Your score" : "Team score"}</b>
        <div className="sv-pjbig sv-num">
          {fmt(r.total)}
          <span className="sv-pjoutof"> / {r.outOf}</span>
        </div>
        <div>
          {r.graders === 1 ? "From 1 grader" : `Average of ${r.graders} graders`}
        </div>
      </div>

      {r.categories.map(({ category, average, valueAverage, entries }) => (
        <section key={category.id} className="sv-card sv-pjcat" aria-label={category.name}>
          <div className="sv-pjcathead">
            <h2 className="sv-pjcatname">{category.name}</h2>
            <span className="sv-pjcatscore sv-num">
              {fmt(average)}
              <span className="sv-pjoutof"> / {POINTS_PER_CATEGORY}</span>
            </span>
          </div>
          {isMeasured(category) && valueAverage !== null ? (
            <div className="sv-num">
              {r.graders > 1 ? "Average measurement: " : "Measurement: "}
              {fmtMeasure(valueAverage, category.unit)}
            </div>
          ) : null}

          <ul className="sv-pjcomments">
            {entries.map((e) => (
              <li key={e.grader}>
                <div className="sv-pjwho">
                  <span>Grader {e.grader}</span>
                  <span className="sv-badge secondary sv-num">
                    {e.score ?? "—"} / {POINTS_PER_CATEGORY}
                  </span>
                  {isMeasured(category) && e.value !== null ? (
                    <span className="sv-badge outline sv-num">{fmtMeasure(e.value, category.unit)}</span>
                  ) : null}
                </div>
                {e.reason.trim() ? (
                  <p className="sv-pjreason">{e.reason.trim()}</p>
                ) : (
                  <p className="sv-pjreason none">No comment</p>
                )}
              </li>
            ))}
          </ul>

          {category.levels.some((l) => l.trim()) ? <FoldedRubric category={category} /> : null}
        </section>
      ))}
    </>
  );
}

/** One category's rubric under its results, folded until asked for. */
function FoldedRubric({ category }: { category: ProjectCategory }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="sv-pjlevels" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{open ? "Hide Rubric" : "Show Rubric"}</summary>
      <Levels category={category} />
    </details>
  );
}

/** Released, with no results to show: what the project was graded on. */
function Rubric({ categories }: { categories: ProjectCategory[] }) {
  if (!categories.length) return null;
  return (
    <>
      <h2 className="sv-h2" style={{ fontSize: "var(--text-lg)", margin: "22px 0 10px" }}>
        How it&rsquo;s graded
      </h2>
      {categories.map((c) => (
        <section key={c.id} className="sv-card sv-pjcat" aria-label={c.name}>
          <div className="sv-pjcathead">
            <h3 className="sv-pjcatname">{c.name}</h3>
            <span>out of {POINTS_PER_CATEGORY}</span>
          </div>
          {isMeasured(c) ? (
            <div>Measured{c.unit.trim() ? ` in ${c.unit.trim()}` : ""}, then scored</div>
          ) : null}
          <Levels category={c} />
        </section>
      ))}
    </>
  );
}

function Levels({ category }: { category: ProjectCategory }) {
  if (!category.levels.some((l) => l.trim())) return null;
  return (
    <ol className="sv-pjlevellist">
      {SCORES.map((n) => (
        <li key={n}>
          <span className="sv-pjlevelnum sv-num">{n}</span>
          <span>{category.levels[n - 1]?.trim() || "—"}</span>
        </li>
      ))}
    </ol>
  );
}

export function Note({ children }: { children: React.ReactNode }) {
  return (
    <div className="sv-pjnote" role="status">
      {children}
    </div>
  );
}
