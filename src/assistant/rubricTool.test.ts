// fill_rubric as it comes back from the model: what is read, what is dropped,
// and what is refused rather than half-read.

import { describe, expect, it } from "vitest";
import { parseToolCall, toolsFor } from "./tools";
import type { RubricProposal } from "./types";

const read = (input: unknown) => parseToolCall("fill_rubric", input);
const draft = (input: unknown): RubricProposal => {
  const out = read(input);
  if (!out.ok || out.proposal.kind !== "rubric") throw new Error(out.ok ? "not a rubric" : out.error);
  return out.proposal;
};

describe("fill_rubric", () => {
  it("is offered only while a project's rubric is open", () => {
    const names = (open: Parameters<typeof toolsFor>[0]) => toolsFor(open).map((t) => t.name);
    expect(names({ attachment: false, form: null, sections: false })).not.toContain("fill_rubric");
    expect(names({ attachment: false, form: "teameval", sections: false })).not.toContain("fill_rubric");
    expect(names({ attachment: false, form: "criteria", sections: false })).not.toContain("fill_rubric");
    expect(names({ attachment: false, form: "rubric", sections: false })).toEqual([
      "seat_students",
      "prepare_import",
      "form_teams",
      "fill_rubric",
    ]);
  });

  it("reads an edit by number, with scores in any order and the rest left alone", () => {
    const p = draft({
      summary: "Makes Design stricter.",
      category_edits: [
        { category: 2, levels: [{ score: 5, text: "Inventive." }, { score: 4, text: " Thoughtful. " }] },
        { category: 1 },
      ],
    });
    expect(p.categories).toBeNull();
    expect(p.removes).toEqual([]);
    // The padded edit that changes nothing is dropped.
    expect(p.categoryEdits).toEqual([
      { position: 2, name: null, levels: [null, null, null, "Thoughtful.", "Inventive."], measured: null, unit: null },
    ]);
  });

  it("takes a unit as asking for the number", () => {
    const p = draft({ summary: "Times the run.", category_edits: [{ category: 3, unit: "seconds" }] });
    expect(p.categoryEdits?.[0]).toMatchObject({ measured: true, unit: "seconds" });
    const whole = draft({
      summary: "From the doc.",
      categories: [
        { name: "Run\ntime", levels: [{ score: 1, text: "Over 60 s" }], unit: "s" },
        { name: "Design", levels: [], measured: false, unit: "ignored" },
      ],
    });
    expect(whole.categories).toEqual([
      { name: "Run time", levels: ["Over 60 s", "", "", "", ""], measured: true, unit: "s" },
      { name: "Design", levels: ["", "", "", "", ""], measured: false, unit: "" },
    ]);
  });

  it("reads removals by number, once each and in order", () => {
    expect(draft({ summary: "Removes two.", remove_categories: [4, 2, 4] }).removes).toEqual([2, 4]);
  });

  it("refuses a draft that replaces the rubric and edits it at once", () => {
    const whole = [{ name: "Design", levels: [] }];
    expect(read({ summary: "x", categories: whole, remove_categories: [1] })).toMatchObject({ ok: false });
    expect(read({ summary: "x", categories: whole, category_edits: [{ category: 1, name: "D" }] })).toMatchObject({ ok: false });
  });

  it("refuses what a rubric cannot hold, and a draft that changes nothing", () => {
    expect(read({ summary: "x" })).toMatchObject({ ok: false, error: "the draft changes nothing" });
    expect(read({ category_edits: [{ category: 1, name: "D" }] })).toMatchObject({ ok: false });
    expect(read({ summary: "x", categories: [] })).toMatchObject({ ok: false });
    expect(read({ summary: "x", remove_categories: [0] })).toMatchObject({ ok: false });
    expect(read({ summary: "x", category_edits: [{ category: 1, name: "n".repeat(121) }] })).toMatchObject({ ok: false });
    expect(read({ summary: "x", category_edits: [{ category: 1, unit: "u".repeat(41) }] })).toMatchObject({ ok: false });
    expect(
      read({ summary: "x", category_edits: [{ category: 1, levels: [{ score: 6, text: "Beyond" }] }] }),
    ).toMatchObject({ ok: false });
    // Something it could not do is still worth saying.
    expect(draft({ summary: "Nothing here fits.", not_applied: ["Weights per category"] }).notApplied).toEqual([
      "Weights per category",
    ]);
  });
});
