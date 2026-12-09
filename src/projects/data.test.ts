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

const {
  categoryRows,
  loadProject,
  saveCategories,
  saveScore,
  MeasurementsNotInstalledError,
  PanelNotInstalledError,
  ProjectsNotInstalledError,
} = await import("./data");

const draft = (id: string, kind: "scale" | "measured" = "scale", unit = ""): CategoryDraft => ({
  id,
  name: ` ${id} `,
  levels: ["a", "b", "c", "d", "e"],
  kind,
  unit,
  guidance: "",
  weight: null,
  staff_only: false,
  caps_category: null,
  cap_score: null,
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

// A panel's rubric (0067): its columns go on every row once one category
// uses one, and never on a rubric that doesn't, so a plain rubric still saves
// on a database without 0067.
describe("a panel's rubric", () => {
  const check = (id: string, extra: Partial<CategoryDraft> = {}): CategoryDraft => ({ ...draft(id), kind: "check", ...extra });

  it("puts the panel's columns on every row once a category is a requirement", () => {
    const rows = categoryRows("p1", [
      { ...draft("g"), weight: 20, guidance: " Cites the dossier " },
      check("cite", { caps_category: "g", cap_score: 2, weight: 50 }),
      { ...draft("qs"), kind: "note", staff_only: true },
    ]);
    expect(rows[0]).toMatchObject({ kind: "scale", guidance: "Cites the dossier", weight: 20, staff_only: false, caps_category: null });
    // A weight is a scored category's; a requirement's cap goes with it.
    expect(rows[1]).toMatchObject({ kind: "check", weight: null, caps_category: "g", cap_score: 2 });
    expect(rows[2]).toMatchObject({ kind: "note", staff_only: true, cap_score: null });
  });

  it("writes a cap only with both halves, and only on a requirement", () => {
    const rows = categoryRows("p1", [
      draft("g"),
      check("half", { caps_category: "g", cap_score: null }),
      { ...draft("s"), caps_category: "g", cap_score: 2 },
    ]);
    expect(rows.map((r) => [r.caps_category, r.cap_score])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
  });

  it("still writes them when the last one is taken off, so the database hears it", () => {
    const rows = categoryRows("p1", [draft("g")], [{ kind: "scale", weight: 20 }]);
    expect(rows[0]).toMatchObject({ weight: null, guidance: "", staff_only: false });
  });

  it("reads a verdict, and a rubric's weights and caps", async () => {
    answers.projects = { data: { id: "p1", title: "Demo Day" }, error: null };
    answers.project_categories = {
      data: [
        { id: "g", position: 0, name: "Grounding", levels: [], kind: "scale", weight: "20", created_at: "" },
        { id: "c", position: 1, name: "Cite", levels: [], kind: "check", caps_category: "g", cap_score: 2, created_at: "" },
        { id: "n", position: 2, name: "Notes", levels: [], kind: "note", staff_only: true, created_at: "" },
      ],
      error: null,
    };
    answers.project_scores = { data: [{ category_id: "c", score: null, reason: "made up", met: false }], error: null };
    const snap = await loadProject("p1");
    expect(snap?.categories.map((c) => [c.kind, c.weight, c.staff_only, c.caps_category, c.cap_score])).toEqual([
      ["scale", 20, false, null, null],
      ["check", null, false, "g", 2],
      ["note", null, true, null, null],
    ]);
    expect(snap?.scores[0].met).toBe(false);
  });

  it("sends a requirement's verdict, and nothing of the kind on a scale's write", async () => {
    answers.project_scores = { data: [{ score: null, reason: "", met: true }], error: null };
    const row = await saveScore(key, "cite", { score: null, reason: "", met: true });
    expect(writes[0][2]).toMatchObject({ met: true });
    expect(row.met).toBe(true);
    await saveScore(key, "rob", { score: 4, reason: "" });
    expect(writes[1][2]).not.toHaveProperty("met");
  });

  it("says to run 0067 when the database hasn't got it", async () => {
    answers.project_categories = {
      data: null,
      error: { message: "Could not find the 'staff_only' column of 'project_categories' in the schema cache" },
    };
    await expect(saveCategories("p1", [check("cite")], [])).rejects.toBeInstanceOf(PanelNotInstalledError);
    answers.project_scores = {
      data: null,
      error: { message: 'column "met" of relation "project_scores" does not exist' },
    };
    await expect(saveScore(key, "cite", { score: null, reason: "", met: false })).rejects.toThrow(/0067/);
  });
});
