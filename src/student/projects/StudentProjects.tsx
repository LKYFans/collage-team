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
// A panel's rubric (0067): a weighted score is a percentage, each category
// showing its weight; a requirement shows each grader's met or not met and
// why; a notes box the judges filled in for the team shows what they wrote.
// "Judges only" categories never reach a student: the database doesn't send
// them, and this page leaves out any that came anyway.

import { useCallback, useEffect, useState } from "react";
import type { Enrolment } from "@/checkins/studentData";
import { listStudentProjects, myProjectResults } from "@/projects/data";
import {
  fmt,
  fmtMeasure,
  fmtPercent,
  fmtTally,
  isCheck,
  isMeasured,
  isNote,
  isScored,
  outOf,
  releasedResult,
  weightsOf,
} from "@/projects/model";
import type { CheckTally } from "@/projects/model";
import {
  POINTS_PER_CATEGORY,
  type ProjectCategory,
  type ProjectResults,
  type ReleasedScore,
  type StudentProject,
} from "@/projects/types";
import { SIcon } from "../icons";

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
  if (result.percent !== null) return fmtPercent(result.percent);
  return result.total === null || !result.outOf ? null : `${fmt(result.total)} / ${result.outOf}`;
}

/** Re-read when the tab comes back to the front: a release is a moment to be told about. */
function useOnFocus(again: () => void) {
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
}: {
  enrolment: Enrolment;
  /** The project open, or null for the list. */
  openId: string | null;
  onOpen: (id: string) => void;
  onBack: () => void;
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
          {!projects && !error ? <p className="sv-sub">Loading…</p> : null}
          {error ? <Note>{error}</Note> : null}
          {projects && !p ? (
            <Note>That project isn&rsquo;t available. It may have been deleted, or belong to another class.</Note>
          ) : null}
          {p ? (
            <ProjectDetail p={p} results={results.get(p.project.id)} failed={failed.get(p.project.id) ?? null} />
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
          <span className="sv-sub">How your team did, once your instructor releases the results.</span>
        </div>
      </div>
      <div className="sv-scroll">
        {error ? <Note>{error}</Note> : null}
        {!projects && !error ? <p className="sv-sub">Loading…</p> : null}
        {projects && projects.length === 0 ? (
          <div className="sv-card" style={{ padding: "34px 20px", textAlign: "center" }}>
            <div className="sv-h2">No projects yet</div>
            <p className="sv-sub" style={{ margin: "8px 0 0" }}>
              When your instructor sets up a project in {enrolment.course.name}, it shows up here.
            </p>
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
                          {n
                            ? `${n} ${n === 1 ? "category" : "categories"} · ${
                                weightsOf(p.categories) ? "weighted" : `out of ${outOf(p.categories)}`
                              }`
                            : "No rubric yet"}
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

function ProjectDetail({
  p,
  results,
  failed,
}: {
  p: StudentProject;
  results: ProjectResults | undefined;
  /** Why the results didn't load, when they didn't. */
  failed: string | null;
}) {
  const { project } = p;
  const categories = p.categories.filter((c) => !c.staff_only);
  const shown = categories;
  const released = Boolean(project.released_at);
  const team = results?.released ? results.team : null;

  return (
    <div className="sv-pj">
      <h1 className="sv-h1">{project.title}</h1>
      <div className="sv-sub" style={{ marginTop: 5 }}>
        {[
          // Nothing of the rubric before release, not even its size.
          released && outOf(shown) ? (weightsOf(shown) ? "Weighted percentage" : `Out of ${outOf(shown)}`) : null,
          team ? team.name : null,
          released ? `Results released ${fmtDay(project.released_at)}`.trim() : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </div>

      {!released ? (
        <Note>
          Your instructor hasn&rsquo;t released this project&rsquo;s results yet. When they do, your team&rsquo;s
          scores, the graders&rsquo; comments and the rubric will appear here.
        </Note>
      ) : !results && failed !== null ? (
        <Note>Your results didn&rsquo;t load{failed ? `: ${failed}` : ""}. Try again in a moment.</Note>
      ) : !results ? (
        <p className="sv-sub" style={{ marginTop: 16 }}>
          Loading your results…
        </p>
      ) : !results.released ? (
        // Released on the list, not by the time we asked: hidden again since.
        <Note>Your instructor hasn&rsquo;t released this project&rsquo;s results yet.</Note>
      ) : !results.team ? (
        <>
          <Note>You weren&rsquo;t on any of the teams graded for this project, so there are no results for you.</Note>
          <Rubric categories={categories} />
        </>
      ) : results.graders === 0 ? (
        <>
          <Note>{results.team.name} hasn&rsquo;t been graded yet. Check back later.</Note>
          <Rubric categories={categories} />
        </>
      ) : (
        <Results categories={categories} graders={results.graders} scores={results.scores} />
      )}
    </div>
  );
}

function Results({
  categories,
  graders,
  scores,
}: {
  categories: ProjectCategory[];
  graders: number;
  scores: Extract<ProjectResults, { graders: number }>["scores"];
}) {
  const r = releasedResult(categories, { graders, scores });
  const by = r.graders === 1 ? "From 1 grader" : `Average of ${r.graders} graders`;
  return (
    <>
      {r.outOf ? (
        <div className="sv-card sv-pjtotal">
          <div className="sv-eyebrow">Team score</div>
          {r.percent !== null ? (
            <div className="sv-pjbig sv-num">{fmtPercent(r.percent)}</div>
          ) : (
            <div className="sv-pjbig sv-num">
              {fmt(r.total)}
              <span className="sv-pjoutof"> / {r.outOf}</span>
            </div>
          )}
          <div className="sv-sub">{r.percent !== null ? `${by} · weighted` : by}</div>
        </div>
      ) : null}

      {r.categories.map(({ category, average, valueAverage, entries, tally, weight }) =>
        isNote(category) ? (
          <NoteResult key={category.id} category={category} entries={entries} />
        ) : isCheck(category) ? (
          <CheckResult key={category.id} category={category} entries={entries} tally={tally} />
        ) : (
        <section key={category.id} className="sv-card sv-pjcat" aria-label={category.name}>
          <div className="sv-pjcathead">
            <h2 className="sv-pjcatname">{category.name}</h2>
            <span className="sv-pjcatscore sv-num">
              {fmt(average)}
              <span className="sv-pjoutof"> / {POINTS_PER_CATEGORY}</span>
              {weight !== null ? <span className="sv-pjweight"> · {fmt(weight)}%</span> : null}
            </span>
          </div>
          {category.guidance?.trim() ? <p className="sv-sub sv-pjguidance">{category.guidance.trim()}</p> : null}
          {isMeasured(category) && valueAverage !== null ? (
            <div className="sv-sub sv-num">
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
        ),
      )}
    </>
  );
}

/** A requirement: how the graders found it, then each one's verdict and why. */
function CheckResult({
  category,
  entries,
  tally,
}: {
  category: ProjectCategory;
  entries: ReleasedScore[];
  tally: CheckTally | null;
}) {
  return (
    <section className="sv-card sv-pjcat" aria-label={category.name}>
      <div className="sv-pjcathead">
        <h2 className="sv-pjcatname">{category.name}</h2>
        <span className={`sv-badge ${tally?.notMet ? "warning" : tally?.met ? "success" : "secondary"}`}>
          {fmtTally(tally ?? undefined)}
        </span>
      </div>
      {category.guidance?.trim() ? <p className="sv-sub sv-pjguidance">{category.guidance.trim()}</p> : null}
      <ul className="sv-pjcomments">
        {entries.map((e) => (
          <li key={e.grader}>
            <div className="sv-pjwho">
              <span>Grader {e.grader}</span>
              <span className="sv-badge secondary">{e.met === true ? "Met" : e.met === false ? "Not met" : "—"}</span>
            </div>
            {e.reason.trim() ? <p className="sv-pjreason">{e.reason.trim()}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A notes box the judges wrote in for the team: what each wrote, and nothing if none did. */
function NoteResult({ category, entries }: { category: ProjectCategory; entries: ReleasedScore[] }) {
  const written = entries.filter((e) => e.reason.trim());
  if (!written.length) return null;
  return (
    <section className="sv-card sv-pjcat" aria-label={category.name}>
      <div className="sv-pjcathead">
        <h2 className="sv-pjcatname">{category.name}</h2>
      </div>
      <ul className="sv-pjcomments">
        {written.map((e) => (
          <li key={e.grader}>
            <div className="sv-pjwho">
              <span>Grader {e.grader}</span>
            </div>
            <p className="sv-pjreason">{e.reason.trim()}</p>
          </li>
        ))}
      </ul>
    </section>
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
function Rubric({ categories: all }: { categories: ProjectCategory[] }) {
  // A notes box isn't something a team is graded on.
  const categories = all.filter((c) => !isNote(c));
  const weights = weightsOf(categories);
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
            <span className="sv-sub">
              {isScored(c)
                ? weights
                  ? `${fmt(weights.get(c.id) ?? 0)}% of the score`
                  : `out of ${POINTS_PER_CATEGORY}`
                : "Requirement: met or not met"}
            </span>
          </div>
          {c.guidance?.trim() ? <p className="sv-sub sv-pjguidance">{c.guidance.trim()}</p> : null}
          {isMeasured(c) ? (
            <div className="sv-sub">Measured{c.unit.trim() ? ` in ${c.unit.trim()}` : ""}, then scored</div>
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

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div className="sv-pjnote" role="status">
      {children}
    </div>
  );
}
