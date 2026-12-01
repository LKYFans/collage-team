// Measured categories (0062) against the database: kind, unit and value are
// written only when a measurement is involved, so a database without 0062
// keeps saving rubrics of scales; and when one is involved there, the error
// says which file to run. The Supabase client is a fake that records writes.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CategoryDraft } from "./defaults";

type Answer = { data: unknown; error: { message: string } | null };
/** What the fake database says to the next request on each table. */
let answers: Record<string, Answer>;
/** Every write, as [table, method, payload]. */
let writes: [string, string, unknown][];
/** Paged reads already answered, per table: the next page is empty, which ends the read (selectAll). */
let paged: Set<string>;

vi.mock("@/lib/supabaseClient", () => ({
  isSupabaseConfigured: true,
  requireSupabase: () => ({
    from: (table: string) => {
      let ranged = false;
      const answer = (): Answer => {
        if (ranged && paged.has(table)) return { data: [], error: null };
        if (ranged) paged.add(table);
        return answers[table] ?? { data: [], error: null };
      };
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "is", "limit", "delete"]) chain[m] = () => chain;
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

const { categoryRows, loadProject, saveCategories, saveScore, MeasurementsNotInstalledError, ProjectsNotInstalledError } =
  await import("./data");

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
