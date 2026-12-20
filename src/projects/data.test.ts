// Measured categories (0062) against the database: kind, unit and value are
// written only when a measurement is involved, so a database without 0062
// keeps saving rubrics of scales; and when one is involved there, the error
// says which file to run. Video activities (0066): their projects stay off
// the Projects lists, are read by activity, and are released through one
// call. The Supabase client is a fake that records writes, filters and calls.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CategoryDraft } from "./defaults";

type Answer = { data: unknown; error: { message: string } | null };
/** What the fake database says to the next request on each table. */
let answers: Record<string, Answer>;
/** Every write, as [table, method, payload]. */
let writes: [string, string, unknown][];
/** Paged reads already answered, per table: the next page is empty, which ends the read (selectAll). */
let paged: Set<string>;
/** Every equality filter, as [table, column, value]. */
let filters: [string, string, unknown][];
/** Every database function called, as [name, args], and what each answers. */
let calls: [string, unknown][];
let rpcAnswers: Record<string, Answer>;

vi.mock("@/lib/supabaseClient", () => ({
  isSupabaseConfigured: true,
  requireSupabase: () => ({
    rpc: (fn: string, args: unknown) => {
      calls.push([fn, args]);
      return Promise.resolve(rpcAnswers[fn] ?? { data: null, error: null });
    },
    from: (table: string) => {
      let ranged = false;
      const answer = (): Answer => {
        if (ranged && paged.has(table)) return { data: [], error: null };
        if (ranged) paged.add(table);
        return answers[table] ?? { data: [], error: null };
      };
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "in", "order", "is", "limit", "delete"]) chain[m] = () => chain;
      chain.eq = (column: string, value: unknown) => {
        filters.push([table, column, value]);
        return chain;
      };
      chain.range = () => {
        ranged = true;
        return chain;
      };
      for (const m of ["insert", "upsert", "update"]) {
        chain[m] = (payload: unknown) => {
          writes.push([table, m, payload]);
          return chain;
        };
      }
      chain.maybeSingle = () => chain;
      chain.single = () => chain;
      chain.then = (ok: (a: Answer) => unknown, bad: (e: unknown) => unknown) =>
        Promise.resolve(answer()).then(ok, bad);
      return chain;
    },
  }),
}));

const {
  categoryRows,
  createProject,
  listProjects,
  listStudentProjects,
  loadProject,
  loadVideoProject,
  releaseVideo,
  saveCategories,
  saveScore,
  MeasurementsNotInstalledError,
  ProjectsNotInstalledError,
} = await import("./data");

const draft = (id: string, kind: "scale" | "measured" = "scale", unit = ""): CategoryDraft => ({
  id,
  name: ` ${id} `,
  levels: ["a", "b", "c", "d", "e"],
  kind,
  unit,
});
const key = { projectId: "p1", teamId: "t1", slot: 1 };

beforeEach(() => {
  answers = {};
  writes = [];
  paged = new Set();
  filters = [];
  calls = [];
  rpcAnswers = {};
});

describe("the rubric's rows", () => {
  it("leaves kind and unit out of a rubric of scales, as before 0062", () => {
    const rows = categoryRows("p1", [draft("a"), draft("b")]);
    expect(rows.map((r) => Object.keys(r).sort())).toEqual([
      ["id", "levels", "name", "position", "project_id"],
      ["id", "levels", "name", "position", "project_id"],
    ]);
    expect(rows[1]).toMatchObject({ name: "b", position: 1 });
  });

  it("puts them on every row once one category is measured", () => {
    const rows = categoryRows("p1", [draft("a"), draft("run", "measured", " seconds ")]);
    expect(rows.map((r) => [r.kind, r.unit])).toEqual([
      ["scale", ""],
      ["measured", "seconds"],
    ]);
  });

  it("and when one was measured and is a scale again, so the database hears it", () => {
    const rows = categoryRows("p1", [draft("run", "scale", "seconds")], [{ kind: "measured" }]);
    expect(rows[0]).toMatchObject({ kind: "scale", unit: "seconds" });
  });

  it("saves with what was there before, so a turned-back scale is written as one", async () => {
    await saveCategories("p1", [draft("run")], [{ id: "run", kind: "measured" }]);
    const [, method, payload] = writes.find(([t]) => t === "project_categories")!;
    expect(method).toBe("upsert");
    expect((payload as Record<string, unknown>[])[0]).toMatchObject({ id: "run", kind: "scale" });
  });
});

describe("a score", () => {
  it("leaves the number out of a scale's write, and sends it for a measured one", async () => {
    answers.project_scores = { data: [{ score: 4, reason: "", value: null }], error: null };
    await saveScore(key, "rob", { score: 4, reason: "" });
    expect(writes[0][2]).not.toHaveProperty("value");

    answers.project_scores = { data: [{ score: 4, reason: "", value: "18.4" }], error: null };
    const row = await saveScore(key, "run", { score: 4, reason: "", value: 18.4 });
    expect(writes[1][2]).toMatchObject({ value: 18.4 });
    // However PostgREST sends a numeric, it comes back a number.
    expect(row.value).toBe(18.4);

    await saveScore(key, "run", { score: 4, reason: "", value: null });
    expect(writes[2][2]).toHaveProperty("value", null);
  });
});

describe("a database without 0062", () => {
  it("reads every category as a scale and every score with no number", async () => {
    answers.projects = { data: { id: "p1", title: "Fair" }, error: null };
    answers.project_categories = {
      data: [{ id: "c1", position: 0, name: "Run", levels: ["", "", "", "", ""], created_at: "" }],
      error: null,
    };
    answers.project_scores = { data: [{ category_id: "c1", score: 3, reason: "ok" }], error: null };
    const snap = await loadProject("p1");
    expect(snap?.categories[0]).toMatchObject({ kind: "scale", unit: "" });
    expect(snap?.scores[0]).toMatchObject({ value: null });
  });

  it("says to run 0062 when a measurement is saved there", async () => {
    answers.project_categories = {
      data: null,
      error: { message: "Could not find the 'kind' column of 'project_categories' in the schema cache" },
    };
    await expect(saveCategories("p1", [draft("run", "measured", "s")], [])).rejects.toBeInstanceOf(
      MeasurementsNotInstalledError,
    );

    answers.project_scores = {
      data: null,
      error: { message: 'column "value" of relation "project_scores" does not exist' },
    };
    await expect(saveScore(key, "run", { score: 4, reason: "", value: 18 })).rejects.toThrow(/0062/);
  });

  it("still says to run 0059 when the tables aren't there at all", async () => {
    answers.project_scores = {
      data: null,
      error: { message: 'relation "public.project_scores" does not exist' },
    };
    await expect(saveScore(key, "rob", { score: 4, reason: "" })).rejects.toBeInstanceOf(ProjectsNotInstalledError);
  });
});

describe("video activities (0066)", () => {
  const row = (id: string, activity_id?: string | null) => ({
    id,
    course_id: "c1",
    title: id,
    ...(activity_id === undefined ? {} : { activity_id }),
  });

  it("leave their projects off the staff's Projects list", async () => {
    answers.projects = { data: [row("fair", null), row("video", "a1"), row("old")], error: null };
    const { projects } = await listProjects("c1");
    // "old" comes from a database without 0066: a project on its own.
    expect(projects.map((p) => [p.id, p.activity_id])).toEqual([
      ["fair", null],
      ["old", null],
    ]);
  });

  it("and off a student's", async () => {
    answers.projects = { data: [row("fair", null), row("video", "a1")], error: null };
    const listed = await listStudentProjects("c1");
    expect(listed.map((p) => p.project.id)).toEqual(["fair"]);
  });

  it("read their project by the activity, with everything graded on it", async () => {
    answers.projects = { data: { ...row("p9", "a1"), takes_video: true }, error: null };
    answers.project_categories = {
      data: [{ id: "c1", project_id: "p9", position: 0, name: "Story", levels: ["", "", "", "", ""], created_at: "" }],
      error: null,
    };
    answers.project_scores = { data: [{ project_id: "p9", category_id: "c1", score: 4, reason: "Clear" }], error: null };
    const snap = await loadVideoProject("a1");
    expect(filters).toContainEqual(["projects", "activity_id", "a1"]);
    expect(snap?.project).toMatchObject({ id: "p9", activity_id: "a1", takes_video: true });
    expect(snap?.categories.map((c) => c.name)).toEqual(["Story"]);
    expect(snap?.scores).toMatchObject([{ score: 4, reason: "Clear" }]);
    // Its rows are read by the project's id, not the activity's.
    expect(filters).toContainEqual(["project_scores", "project_id", "p9"]);
  });

  it("read nothing when the activity has no project to show", async () => {
    answers.projects = { data: null, error: null };
    expect(await loadVideoProject("a1")).toBeNull();
  });

  it("release, and hide, through the one database call", async () => {
    await releaseVideo("a1", true);
    await releaseVideo("a1", false);
    expect(calls).toEqual([
      ["release_video", { aid: "a1", released: true }],
      ["release_video", { aid: "a1", released: false }],
    ]);
  });

  it("pass on the database's refusal in its own words", async () => {
    rpcAnswers.release_video = { data: null, error: { message: "Add a category to the rubric before you release results" } };
    await expect(releaseVideo("a1", true)).rejects.toThrow("Add a category to the rubric before you release results");
  });

  it("leave a project made on the Projects tab without a video", async () => {
    answers.projects = { data: row("fair", null), error: null };
    await createProject({ courseId: "c1", title: " Fair ", gradersPerTeam: 2, position: 0 }, []);
    const [, method, payload] = writes.find(([t]) => t === "projects")!;
    expect(method).toBe("insert");
    expect(payload).toEqual({ course_id: "c1", title: "Fair", graders_per_team: 2, position: 0 });
  });
});
