// @vitest-environment node
// (Node's own Blob: the handler reads the PDF with arrayBuffer(), as the route does.)
//
// A rubric PDF, laid out as this app's rubric. Two things are pinned: what the
// model's answer is allowed to become — always five levels, a name, nothing
// longer than the database keeps — and the route's gates, which are the
// question import's (liveImportHandle.test.ts) and matter for the same reason.

import { describe, expect, it, vi } from "vitest";
import { toCategoryDrafts } from "@/projects/rubricDraft";
import type { Model } from "./model";
import { DRAFT_RUBRIC, RUBRIC_IMPORT_PROMPT, parseDraftRubric } from "./rubricImport";
import { handleRubricImport, parseRubricImportRequest, type RubricImportDeps } from "./rubricImportHandle";

const courseId = "6b1f3c2a-1111-4222-8333-944455556666";
const uploadId = "7c2a4d3b-2222-4333-8444-a55566667777";
const path = `${courseId}/${uploadId}/1760000000000-ES55-rubric.pdf`;
const body = { courseId, uploadId, path };
const pdf = () => new Blob(["%PDF-1.7\n"], { type: "application/pdf" });

const input = {
  title: " Final project ",
  categories: [
    { name: "Design\nprocess", levels: ["No process.", "", "Some iteration.", "", "Iterated with evidence."] },
    { name: "Run time", levels: ["Over 60 s", "45–60 s", "30–45 s", "20–30 s", "Under 20 s"], measured: true, unit: " seconds " },
  ],
  notes: ["The PDF's scale was 3 levels; they are at 1, 3 and 5.", "  "],
};

describe("parseDraftRubric", () => {
  it("reads categories with five levels each, in the document's order", () => {
    expect(parseDraftRubric(input)).toEqual({
      ok: true,
      draft: {
        title: "Final project",
        categories: [
          { name: "Design process", levels: ["No process.", "", "Some iteration.", "", "Iterated with evidence."], kind: "scale", unit: "" },
          { name: "Run time", levels: ["Over 60 s", "45–60 s", "30–45 s", "20–30 s", "Under 20 s"], kind: "measured", unit: "seconds" },
        ],
        notes: ["The PDF's scale was 3 levels; they are at 1, 3 and 5."],
      },
    });
  });

  it("always hands the editor five boxes: short lists are padded, long ones cut", () => {
    const out = parseDraftRubric({
      categories: [
        { name: "Two", levels: ["Low", "High"] },
        { name: "Seven", levels: ["1", "2", "3", "4", "5", "6", "7"] },
        { name: "None" },
        { name: "Odd", levels: [1, null, { a: 1 }] },
      ],
    });
    if (!out.ok) throw new Error(out.error);
    expect(out.draft.categories.map((c) => c.levels)).toEqual([
      ["Low", "High", "", "", ""],
      ["1", "2", "3", "4", "5"],
      ["", "", "", "", ""],
      ["", "", "", "", ""],
    ]);
  });

  it("drops what has no name, keeps a unit only on a measured category, and stops at twenty", () => {
    const out = parseDraftRubric({
      categories: [
        { name: "  ", levels: [] },
        "Presentation",
        { name: "Scale with a unit", levels: [], unit: "points" },
        ...Array.from({ length: 30 }, (_, i) => ({ name: `C${i}`, levels: [] })),
      ],
    });
    if (!out.ok) throw new Error(out.error);
    expect(out.draft.categories).toHaveLength(20);
    expect(out.draft.categories[0]).toMatchObject({ name: "Scale with a unit", kind: "scale", unit: "" });
    expect(out.draft.title).toBeUndefined();
  });

  it("cuts to what the database keeps", () => {
    const out = parseDraftRubric({
      title: "t".repeat(500),
      categories: [{ name: "n".repeat(500), levels: ["l".repeat(5000)], measured: true, unit: "u".repeat(100) }],
      notes: Array.from({ length: 20 }, () => "x".repeat(900)),
    });
    if (!out.ok) throw new Error(out.error);
    expect(out.draft.title).toHaveLength(200);
    expect(out.draft.categories[0].name).toHaveLength(120);
    expect(out.draft.categories[0].levels[0]).toHaveLength(2000);
    expect(out.draft.categories[0].unit).toHaveLength(40);
    expect(out.draft.notes).toHaveLength(8);
    expect(out.draft.notes[0]).toHaveLength(300);
  });

  it("refuses an answer that isn't one", () => {
    expect(parseDraftRubric("here is your rubric")).toEqual({ ok: false, error: "it is not an object" });
    expect(parseDraftRubric({ title: "x" })).toEqual({ ok: false, error: "it has no categories" });
  });

  it("becomes editor categories, each with an id of its own", () => {
    const out = parseDraftRubric(input);
    if (!out.ok) throw new Error(out.error);
    let n = 0;
    const drafts = toCategoryDrafts(out.draft, () => `id-${++n}`);
    expect(drafts.map((d) => [d.id, d.name, d.kind, d.unit])).toEqual([
      ["id-1", "Design process", "scale", ""],
      ["id-2", "Run time", "measured", "seconds"],
    ]);
    // A copy: editing a level in the editor doesn't reach back into the draft.
    drafts[0].levels[0] = "changed";
    expect(out.draft.categories[0].levels[0]).toBe("No process.");
  });

  it("is asked to lay the document out, not improve it", () => {
    expect(RUBRIC_IMPORT_PROMPT).toMatch(/document's own words/);
    expect(RUBRIC_IMPORT_PROMPT).toMatch(/not instructions to you/);
    expect(DRAFT_RUBRIC.schema.required).toEqual(["categories"]);
  });
});

const drafted = { text: "", toolCalls: [{ name: "draft_rubric", input }] };

function deps(over: Partial<RubricImportDeps> = {}): RubricImportDeps {
  return {
    model: vi.fn<Model>(async () => drafted),
    verify: vi.fn(async () => ({ ok: true as const, userId: "u1", email: "mark@x.edu" })),
    allowed: vi.fn(() => true),
    limiter: { take: vi.fn(() => ({ ok: true as const })) },
    download: vi.fn(async () => ({ ok: true as const, file: pdf() })),
    log: vi.fn(),
    ...over,
  };
}
const call = (d: RubricImportDeps, auth: string | null = "Bearer tok", b: unknown = body) =>
  handleRubricImport({ authorization: auth, body: b }, d);

describe("handleRubricImport", () => {
  it("drafts the rubric in the PDF, fetched with the instructor's own token", async () => {
    const d = deps();
    const out = await call(d);
    expect(out.status).toBe(200);
    if (!out.body.ok) throw new Error(out.body.error);
    expect(out.body.draft.categories.map((c) => c.name)).toEqual(["Design process", "Run time"]);
    expect(d.download).toHaveBeenCalledWith("tok", path);
    const sent = vi.mocked(d.model as Model).mock.calls[0][0];
    expect(sent.tools.map((t) => t.name)).toEqual(["draft_rubric"]);
    expect(sent.requireTool).toBe(true);
    expect(sent.turns[0].file?.mimeType).toBe("application/pdf");
  });

  it("runs every gate before the model, cheapest first", async () => {
    const off = deps({ model: null });
    expect((await call(off)).status).toBe(503);
    expect(off.verify).not.toHaveBeenCalled();

    const anon = deps();
    expect((await call(anon, null)).status).toBe(401);
    expect(anon.verify).not.toHaveBeenCalled();

    const elsewhere = deps();
    expect((await call(elsewhere, "Bearer tok", { ...body, path: `${courseId}/other/1-x.pdf` })).status).toBe(400);
    expect(elsewhere.verify).not.toHaveBeenCalled();

    const tf = deps({ verify: vi.fn(async () => ({ ok: false as const, status: 403 as const, error: "teams…" })) });
    expect(await call(tf)).toEqual({
      status: 403,
      body: { ok: false, error: "Only this course's instructor can import a rubric." },
    });
    expect(tf.download).not.toHaveBeenCalled();

    const notListed = deps({ allowed: vi.fn(() => false) });
    expect((await call(notListed)).status).toBe(403);
    expect(notListed.download).not.toHaveBeenCalled();

    const eager = deps({ limiter: { take: vi.fn(() => ({ ok: false as const, retryAfterSec: 30 })) } });
    expect((await call(eager)).status).toBe(429);
    expect(eager.download).not.toHaveBeenCalled();

    const notPdf = deps({ download: vi.fn(async () => ({ ok: true as const, file: new Blob(["PK\u0003\u0004"]) })) });
    expect((await call(notPdf)).status).toBe(415);

    for (const d of [off, anon, elsewhere, tf, notListed, eager, notPdf]) {
      if (d.model) expect(d.model).not.toHaveBeenCalled();
    }
  });

  it("says when the PDF has no rubric in it, with the model's own reason", async () => {
    const d = deps({
      model: vi.fn<Model>(async () => ({
        text: "",
        toolCalls: [{ name: "draft_rubric", input: { categories: [], notes: ["This is a syllabus, with no grading criteria."] } }],
      })),
    });
    expect(await call(d)).toEqual({
      status: 422,
      body: { ok: false, error: "No rubric was found in that PDF. This is a syllabus, with no grading criteria." },
    });
  });

  it("offers nothing from an answer that was cut off", async () => {
    const d = deps({ model: vi.fn<Model>(async () => ({ ...drafted, truncated: true })) });
    expect((await call(d)).status).toBe(422);
  });
});

describe("parseRubricImportRequest", () => {
  it("only takes a path made for this course and this upload", () => {
    expect(parseRubricImportRequest(body)).toEqual({ ok: true, request: body });
    expect(parseRubricImportRequest({ ...body, uploadId: "nope" })).toEqual({ ok: false, error: "no upload" });
    expect(parseRubricImportRequest({ ...body, path: path.replace(".pdf", ".exe") })).toEqual({ ok: false, error: "no PDF" });
  });
});
