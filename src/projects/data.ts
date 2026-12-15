// Reads and writes for projects (0059).
//
// Straight to the tables, under RLS: staff read, the owner writes projects
// and their rubric, graders write gradings and scores. The rules the
// database keeps — a reason for every score before done, nothing cleared
// while done, one team set per project — come back as errors worded for the
// person who hit them, and are passed on as they are.
//
// Measured categories (0062) add three columns: a category's kind and unit,
// and a score's value. They're written only when a rubric has, or had, a
// measured category in it, so a rubric of scales saves on a database without
// 0062 just as before; making a category measured there says to run it.
//
// A panel rubric (0067) adds a category's guidance, weight, staff_only and
// cap, two kinds (check, note), and a score's met. As with 0062, they're
// written only when a rubric uses, or used, one of them; using one on a
// database without 0067 says to run it.
//
// Release (0063) adds projects.released_at, which only the owner sets, and
// the student side: a student reads their course's projects and rubrics
// straight from the tables, and their own team's results only through
// project_results(), which says nothing until the project is released.
//
// 0073 adds projects.description: what the project is about, which Collage
// Capture matches a student's chats against. Like 0062's columns it's written
// only when there is, or was, one, so a project without one saves on a
// database without 0073; writing one there says to run it.

import { requireSupabase } from "@/lib/supabaseClient";
import { dbError, selectAll, selectAllIn } from "@/checkins/data";
import type { CategoryDraft } from "./defaults";
import type {
  CategoryKind,
  GradingKey,
  Project,
  ProjectCategory,
  ProjectGrading,
  ProjectResults,
  ProjectScore,
  ProjectSnapshot,
  ProjectsOverview,
  ReleasedScore,
  StudentProject,
} from "./types";

const db = () => requireSupabase();

type Paged<Row> = PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;

/** A database without 0059: the tables aren't there. */
export class ProjectsNotInstalledError extends Error {
  constructor() {
    super(
      "This database has no project tables yet — run supabase/migrations/0059_projects.sql " +
        "in the Supabase SQL editor.",
    );
    this.name = "ProjectsNotInstalledError";
  }
}

/** A database with 0059 and not 0062: no measured categories. */
export class MeasurementsNotInstalledError extends Error {
  constructor() {
    super(
      "This database can't keep measurements yet — run supabase/migrations/0062_project_measurements.sql " +
        "in the Supabase SQL editor.",
    );
    this.name = "MeasurementsNotInstalledError";
  }
}

/** A database without 0067: no checks, notes, weights, guidance or staff-only categories. */
export class PanelNotInstalledError extends Error {
  constructor() {
    super(
      "This database can't keep requirements, notes, weights or judges-only categories yet — run " +
        "supabase/migrations/0067_project_panel_rubric.sql in the Supabase SQL editor.",
    );
    this.name = "PanelNotInstalledError";
  }
}

/** A database without 0073: a project can't say what it's about. */
export class DescriptionNotInstalledError extends Error {
  constructor() {
    super(
      "This database can't keep what a project is about yet — run supabase/migrations/0073_capture_project_text.sql " +
        "in the Supabase SQL editor.",
    );
    this.name = "DescriptionNotInstalledError";
  }
}

/** A database with 0062 and not 0063: no releasing, nothing for students. */
export class ReleaseNotInstalledError extends Error {
  constructor() {
    super(
      "This database can't release project results yet — run supabase/migrations/0063_project_release.sql " +
        "in the Supabase SQL editor.",
    );
    this.name = "ReleaseNotInstalledError";
  }
}

const TABLES = /\b(projects|project_categories|project_gradings|project_scores)\b/;
const MISSING = /does not exist|schema cache|could not find/i;
/** PostgREST: "Could not find the 'unit' column of …"; Postgres: 'column "unit" of relation … does not exist'. */
const MEASURE_COLUMN = /['"](kind|unit|value)['"] (column|of relation)/i;
/** The release column, or the function a student reads results through (0063). */
const RELEASE_THING = /\breleased_at\b|\bproject_results\b/i;
/** A column 0067 adds — or, written with every column there, a kind 0067 allows. */
const PANEL_COLUMN = /['"](guidance|weight|staff_only|caps_category|cap_score|met)['"] (column|of relation)/i;
const PANEL_KIND = /project_categories_kind_check/;
const DESCRIPTION_COLUMN = /['"]description['"] (column|of relation)/i;

function notInstalled(e: unknown): boolean {
  const m = String((e as Error)?.message ?? e);
  return TABLES.test(m) && MISSING.test(m);
}

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    // Before the tables check, which a missing column also matches.
    if (PANEL_COLUMN.test(m) && MISSING.test(m)) throw new PanelNotInstalledError();
    if (PANEL_KIND.test(m)) throw new PanelNotInstalledError();
    if (MEASURE_COLUMN.test(m) && MISSING.test(m)) throw new MeasurementsNotInstalledError();
    if (RELEASE_THING.test(m) && MISSING.test(m)) throw new ReleaseNotInstalledError();
    if (DESCRIPTION_COLUMN.test(m) && MISSING.test(m)) throw new DescriptionNotInstalledError();
    if (notInstalled(e)) throw new ProjectsNotInstalledError();
    throw e;
  }
}

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw dbError(res.error);
  return res.data as T;
}

/** Without 0063 there's no released_at: nothing is released. Without 0073, no description. */
const asProject = (row: Record<string, unknown>): Project => ({
  ...(row as unknown as Project),
  description: typeof row.description === "string" ? row.description : "",
  released_at: typeof row.released_at === "string" ? row.released_at : null,
});

/** The column's value: null for nothing, so a blank never stands in for a description. */
const descriptionColumn = (text: string): string | null => (text.trim() ? text.trim() : null);

/** A number however PostgREST sends a numeric, or null — never NaN. */
const asValue = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

const KINDS: readonly CategoryKind[] = ["scale", "measured", "check", "note"];

const asCategory = (row: Record<string, unknown>): ProjectCategory => {
  const levels = Array.isArray(row.levels) ? (row.levels as unknown[]).map((l) => String(l ?? "")) : [];
  while (levels.length < 5) levels.push("");
  // Without 0062 there's no kind or unit: every category is a scale. Without
  // 0067, none of the panel's columns: no guidance, an equal share, shown to
  // students, no cap.
  const kind: CategoryKind = KINDS.includes(row.kind as CategoryKind) ? (row.kind as CategoryKind) : "scale";
  const unit = typeof row.unit === "string" ? row.unit : "";
  const cap = asValue(row.cap_score);
  return {
    ...(row as unknown as ProjectCategory),
    levels: levels.slice(0, 5),
    kind,
    unit,
    guidance: typeof row.guidance === "string" ? row.guidance : "",
    weight: asValue(row.weight),
    staff_only: row.staff_only === true,
    caps_category: typeof row.caps_category === "string" ? row.caps_category : null,
    cap_score: cap,
  };
};

const asMet = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

const asScore = (row: Record<string, unknown>): ProjectScore => ({
  ...(row as unknown as ProjectScore),
  value: asValue(row.value),
  met: asMet(row.met),
});

/**
 * Every row of one project's table, a page at a time. `order` is the table's
 * whole key: pages are only stable when no two rows tie, and a tie at a page
 * edge is a row read twice or not at all (see selectAll).
 */
function byProject<Row>(table: string, projectId: string, order: string[]): Promise<Row[]> {
  return selectAll<Row>((from, to) => {
    let q = db().from(table).select("*").eq("project_id", projectId);
    for (const col of order) q = q.order(col);
    return q.range(from, to) as unknown as Paged<Row>;
  });
}

// ------------------------------------------------------------------ reads

/** A course's project rows, in the order the list shows them. */
function courseProjects(courseId: string): Promise<Record<string, unknown>[]> {
  return selectAll<Record<string, unknown>>(
    (from, to) =>
      db()
        .from("projects")
        .select("*")
        .eq("course_id", courseId)
        .order("position")
        .order("created_at")
        .order("id")
        .range(from, to) as unknown as Paged<Record<string, unknown>>,
  );
}

/** A course's projects, with what the list shows about each. */
export function listProjects(courseId: string): Promise<ProjectsOverview> {
  return guarded(async () => {
    const projects = (await courseProjects(courseId)).map(asProject);
    const ids = projects.map((p) => p.id);
    const [cats, gradings] = ids.length
      ? await Promise.all([
          selectAllIn<{ project_id: string }>(
            ids,
            (chunk, from, to) =>
              db()
                .from("project_categories")
                .select("project_id,id")
                .in("project_id", chunk)
                .order("project_id")
                .order("id")
                .range(from, to) as unknown as Paged<{ project_id: string }>,
          ),
          selectAllIn<ProjectsOverview["gradings"][number]>(
            ids,
            (chunk, from, to) =>
              db()
                .from("project_gradings")
                .select("project_id,team_id,slot,done_at")
                .in("project_id", chunk)
                .order("project_id")
                .order("team_id")
                .order("slot")
                .range(from, to) as unknown as Paged<ProjectsOverview["gradings"][number]>,
          ),
        ])
      : [[], []];
    const categoryCount = new Map<string, number>();
    for (const c of cats) categoryCount.set(c.project_id, (categoryCount.get(c.project_id) ?? 0) + 1);
    return { projects, categoryCount, gradings };
  });
}

/** One project and everything graded on it. Null when it's gone. */
export function loadProject(projectId: string): Promise<ProjectSnapshot | null> {
  return guarded(async () => {
    const { data, error } = await db().from("projects").select("*").eq("id", projectId).maybeSingle();
    if (error) throw dbError(error);
    if (!data) return null;
    const [categories, gradings, scores] = await Promise.all([
      byProject<Record<string, unknown>>("project_categories", projectId, ["position", "id"]),
      byProject<ProjectGrading>("project_gradings", projectId, ["team_id", "slot"]),
      byProject<Record<string, unknown>>("project_scores", projectId, ["team_id", "slot", "category_id"]),
    ]);
    return {
      project: asProject(data as Record<string, unknown>),
      categories: categories
        .map(asCategory)
        .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at)),
      gradings,
      scores: scores.map(asScore),
    };
  });
}

/**
 * The signed-in TF's own name on this course's roster, or "". A TF can always
 * read their own row (0007), even where the rest of the TF list is closed.
 */
export async function myTFName(courseId: string): Promise<string> {
  const { data: auth } = await db().auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) return "";
  const { data, error } = await db()
    .from("course_tfs")
    .select("name")
    .eq("course_id", courseId)
    .eq("user_id", uid)
    .limit(1);
  if (error) return "";
  return ((data?.[0] as { name?: string | null } | undefined)?.name ?? "").trim();
}

// ------------------------------------------------------------ for students

/**
 * A student's course's projects (0063), each with its rubric once its results
 * are released: before that the database sends no categories, so `categories`
 * is empty. On a database without 0063 a student reads no rows, so this is
 * simply empty.
 */
export function listStudentProjects(courseId: string): Promise<StudentProject[]> {
  return guarded(async () => {
    const projects = (await courseProjects(courseId)).map(asProject);
    const ids = projects.map((p) => p.id);
    const cats = ids.length
      ? await selectAllIn<Record<string, unknown>>(
          ids,
          (chunk, from, to) =>
            db()
              .from("project_categories")
              .select("*")
              .in("project_id", chunk)
              .order("project_id")
              .order("position")
              .order("id")
              .range(from, to) as unknown as Paged<Record<string, unknown>>,
        )
      : [];
    const categories = cats.map(asCategory);
    return projects.map((project) => ({
      project,
      categories: categories
        .filter((c) => c.project_id === project.id)
        .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at)),
    }));
  });
}

const asReleasedScore = (row: Record<string, unknown>): ReleasedScore => ({
  grader: Number(row.grader),
  category_id: String(row.category_id),
  score: row.score === null || row.score === undefined ? null : Number(row.score),
  value: asValue(row.value),
  met: asMet(row.met),
  reason: typeof row.reason === "string" ? row.reason : "",
});

/**
 * The signed-in student's own team's results on this project: nothing until
 * the instructor releases it, then each done grading's scores and reasons,
 * graders numbered rather than named (0063).
 */
export function myProjectResults(projectId: string): Promise<ProjectResults> {
  return guarded(async () => {
    const { data, error } = await db().rpc("project_results", { pid: projectId });
    if (error) throw dbError(error);
    const r = (data ?? { released: false }) as Record<string, unknown>;
    if (!r.released) return { released: false };
    const releasedAt = String(r.released_at ?? "");
    const team = r.team as { id?: unknown; name?: unknown } | null | undefined;
    if (!team) return { released: true, released_at: releasedAt, team: null };
    return {
      released: true,
      released_at: releasedAt,
      team: { id: String(team.id), name: String(team.name ?? "") },
      graders: Number(r.graders ?? 0),
      scores: Array.isArray(r.scores) ? (r.scores as Record<string, unknown>[]).map(asReleasedScore) : [],
    };
  });
}

// ------------------------------------------------------- the owner's rows

type Previous = Pick<ProjectCategory, "kind"> &
  Partial<Pick<ProjectCategory, "guidance" | "weight" | "staff_only" | "caps_category" | "cap_score">>;

/** Uses something only 0067 keeps. */
export const usesPanel = (c: Previous): boolean =>
  c.kind === "check" ||
  c.kind === "note" ||
  Boolean(c.guidance?.trim()) ||
  c.weight != null ||
  c.staff_only === true ||
  c.caps_category != null ||
  c.cap_score != null;

/**
 * The rubric's rows, in the order shown. Kind and unit go on every row or on
 * none — PostgREST fills a key one row of a batch leaves out with null — and
 * on none only when no category is measured or was: a scale turned back from
 * measured has to say so. The panel's columns (0067) the same: on every row
 * once any category uses one, or used one, so taking the last weight off is
 * saved too. A cap is a check's, and only with both halves.
 */
export function categoryRows(
  projectId: string,
  drafts: CategoryDraft[],
  previous: Previous[] = [],
): Record<string, unknown>[] {
  const all = [...drafts, ...previous];
  const panel = all.some(usesPanel);
  const measuring = panel || all.some((c) => c.kind === "measured");
  return drafts.map((c, position) => {
    const capped = c.kind === "check" && c.caps_category !== null && c.cap_score !== null;
    return {
      id: c.id,
      project_id: projectId,
      position,
      name: c.name.trim(),
      levels: c.levels.map((l) => l.trim()),
      ...(measuring ? { kind: c.kind, unit: c.unit.trim() } : {}),
      ...(panel
        ? {
            guidance: c.guidance.trim(),
            weight: c.kind === "scale" || c.kind === "measured" ? c.weight : null,
            staff_only: c.staff_only,
            caps_category: capped ? c.caps_category : null,
            cap_score: capped ? c.cap_score : null,
          }
        : {}),
    };
  });
}

export function createProject(
  input: { courseId: string; title: string; description?: string; gradersPerTeam: number; position: number },
  categories: CategoryDraft[],
): Promise<Project> {
  return guarded(async () => {
    const description = descriptionColumn(input.description ?? "");
    const project = asProject(
      unwrap(
        await db()
          .from("projects")
          .insert({
            course_id: input.courseId,
            title: input.title.trim(),
            graders_per_team: input.gradersPerTeam,
            position: input.position,
            // Only when there is one: a database without 0073 has no column for it.
            ...(description ? { description } : {}),
          })
          .select()
          .single(),
      ) as Record<string, unknown>,
    );
    if (categories.length) {
      const { error } = await db().from("project_categories").insert(categoryRows(project.id, categories));
      if (error) {
        // Half a project is worse than none: the next try starts clean.
        await db().from("projects").delete().eq("id", project.id);
        throw dbError(error);
      }
    }
    return project;
  });
}

export function updateProject(
  projectId: string,
  patch: Partial<Pick<Project, "title" | "graders_per_team" | "description">>,
): Promise<void> {
  return guarded(async () => {
    const { description, ...rest } = patch;
    const row = description === undefined ? rest : { ...rest, description: descriptionColumn(description) };
    const { error } = await db().from("projects").update(row).eq("id", projectId);
    if (error) throw dbError(error);
  });
}

/**
 * Let students see their team's results on this project, or hide them again
 * (0063). The owner's alone: the database refuses anyone else's write.
 */
export function setProjectReleased(projectId: string, released: boolean): Promise<Project> {
  return guarded(async () => {
    const rows = unwrap(
      await db()
        .from("projects")
        .update({ released_at: released ? new Date().toISOString() : null })
        .eq("id", projectId)
        .select(),
    ) as Record<string, unknown>[];
    // RLS turns somebody else's update into no rows rather than an error.
    if (!rows.length) throw new Error("Only the instructor can release a project's results.");
    return asProject(rows[0]);
  });
}

export function deleteProject(projectId: string): Promise<void> {
  return guarded(async () => {
    const { error } = await db().from("projects").delete().eq("id", projectId);
    if (error) throw dbError(error);
  });
}

/**
 * Make the rubric what the editor shows: categories taken out are deleted
 * (their scores with them), the rest written in the order shown. New ones
 * reopen any done grading they leave incomplete, in the database, and so does
 * a change of kind or cap that does (0062, 0067).
 *
 * A cap points at another category, maybe a new one; one write is one
 * statement, and Postgres checks the reference once every row is in.
 */
export function saveCategories(
  projectId: string,
  drafts: CategoryDraft[],
  existing: (Pick<ProjectCategory, "id"> & Previous)[],
): Promise<void> {
  return guarded(async () => {
    const keep = new Set(drafts.map((c) => c.id));
    const gone = existing.filter((c) => !keep.has(c.id)).map((c) => c.id);
    if (gone.length) {
      const { error } = await db().from("project_categories").delete().in("id", gone);
      if (error) throw dbError(error);
    }
    if (drafts.length) {
      const { error } = await db()
        .from("project_categories")
        .upsert(categoryRows(projectId, drafts, existing), { onConflict: "id" });
      if (error) throw dbError(error);
    }
  });
}

// ------------------------------------------------------------ the grading

const keyOf = (k: GradingKey) => ({ project_id: k.projectId, team_id: k.teamId, slot: k.slot });

/** Set who's grading, opening the grading if this is the first thing said. */
export function saveGraderName(k: GradingKey, name: string): Promise<ProjectGrading> {
  return guarded(async () => {
    const rows = unwrap(
      await db()
        .from("project_gradings")
        .upsert({ ...keyOf(k), grader_name: name.trim() }, { onConflict: "project_id,team_id,slot" })
        .select(),
    ) as ProjectGrading[];
    return rows[0];
  });
}

/**
 * Write one category of a grading: its score and its reason, both, so an
 * existing row never has one blanked by a write about the other — and, for a
 * measured category, its number (0062), which a scale's write leaves out. The
 * first one opens the grading (0059).
 */
export function saveScore(
  k: GradingKey,
  categoryId: string,
  draft: { score: number | null; reason: string; value?: number | null; met?: boolean | null },
): Promise<ProjectScore> {
  return guarded(async () => {
    const row: Record<string, unknown> = {
      ...keyOf(k),
      category_id: categoryId,
      score: draft.score,
      reason: draft.reason,
    };
    if (draft.value !== undefined) row.value = draft.value;
    // A check's verdict (0067), likewise only on a check's write.
    if (draft.met !== undefined) row.met = draft.met;
    const rows = unwrap(
      await db()
        .from("project_scores")
        .upsert(row, { onConflict: "project_id,team_id,slot,category_id" })
        .select(),
    ) as Record<string, unknown>[];
    return asScore(rows[0]);
  });
}

/** Mark a grading done, or reopen it. The database checks it's complete. */
export function setGradingDone(k: GradingKey, done: boolean): Promise<ProjectGrading> {
  return guarded(async () => {
    const rows = unwrap(
      await db()
        .from("project_gradings")
        .update({ done_at: done ? new Date().toISOString() : null })
        .eq("project_id", k.projectId)
        .eq("team_id", k.teamId)
        .eq("slot", k.slot)
        .select(),
    ) as ProjectGrading[];
    if (!rows.length) throw new Error("That grading isn't there any more. Reload and try again.");
    return rows[0];
  });
}

/**
 * Give a slot back if nothing has been graded on it: no score, no reason, not
 * done — and, given a name, only while the slot is still under that name.
 * Says whether it went. Anything written meanwhile, from another phone, keeps
 * it; so does somebody else's name on it.
 */
export function releaseGrading(k: GradingKey, onlyIfNamed?: string): Promise<boolean> {
  return guarded(async () => {
    // Every column, not a list: a database without 0062 has no value to name.
    const scores = unwrap(
      await db()
        .from("project_scores")
        .select("*")
        .eq("project_id", k.projectId)
        .eq("team_id", k.teamId)
        .eq("slot", k.slot),
    ) as Record<string, unknown>[];
    if (scores.map(asScore).some((s) => s.score !== null || (s.reason ?? "").trim() || s.value !== null || s.met !== null)) {
      return false;
    }
    let q = db()
      .from("project_gradings")
      .delete()
      .eq("project_id", k.projectId)
      .eq("team_id", k.teamId)
      .eq("slot", k.slot)
      .is("done_at", null);
    if (onlyIfNamed !== undefined) q = q.eq("grader_name", onlyIfNamed.trim());
    const gone = unwrap(await q.select("slot")) as unknown[];
    return gone.length > 0;
  });
}

/** Throw a grading away, scores and all. */
export function clearGrading(k: GradingKey): Promise<void> {
  return guarded(async () => {
    const { error } = await db()
      .from("project_gradings")
      .delete()
      .eq("project_id", k.projectId)
      .eq("team_id", k.teamId)
      .eq("slot", k.slot);
    if (error) throw dbError(error);
  });
}

// --------------------------------------------------------------- realtime

const LIVE = ["project_categories", "project_gradings", "project_scores"] as const;

/**
 * Say when anyone writes to this project, so a copy open on another grader's
 * phone fills in as they go. The caller re-reads. Returns the unsubscribe; a
 * database without realtime simply never calls.
 *
 * `onLive` is the server saying changes are flowing. The channel reports
 * SUBSCRIBED when its join is accepted, which on a cold start can be seconds
 * before that, and a write in between is never heard: re-read on `onLive` to
 * catch it. It may come more than once; re-reading each time does no harm.
 */
export function watchProject(projectId: string, onChange: () => void, onLive?: () => void): () => void {
  const channel = db().channel(`project:${projectId}`);
  for (const table of LIVE) {
    channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table, filter: `project_id=eq.${projectId}` },
      () => onChange(),
    );
  }
  channel.on(
    "postgres_changes",
    { event: "*", schema: "public", table: "projects", filter: `id=eq.${projectId}` },
    () => onChange(),
  );
  channel.on("system", {}, (p: { extension?: string; status?: string }) => {
    if (p?.extension === "postgres_changes" && p?.status === "ok") onLive?.();
  });
  channel.subscribe();
  return () => {
    void db().removeChannel(channel);
  };
}
