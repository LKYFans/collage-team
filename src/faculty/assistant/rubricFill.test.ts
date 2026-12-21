// Putting a fill_rubric draft into the rubric on screen: which rows keep their
// ids — scores hang off them — and what the card says changed.

import { describe, expect, it } from "vitest";
import type { RubricProposal } from "@/assistant/types";
import type { CategoryDraft } from "@/projects/defaults";
import { fillRubric, rubricContext } from "./rubricFill";

const levels = (name: string) => [1, 2, 3, 4, 5].map((n) => `${name} ${n}`);
const cat = (id: string, name: string, over: Partial<CategoryDraft> = {}): CategoryDraft => ({
  id,
  name,
  levels: levels(name),
  kind: "scale",
  unit: "",
  ...over,
});
const before = (): CategoryDraft[] => [cat("a", "Robustness"), cat("b", "Design"), cat("c", "Physics")];
const draft = (over: Partial<RubricProposal>): RubricProposal => ({
  kind: "rubric",
  summary: "s",
  categories: null,
  categoryEdits: null,
  removes: [],
  notApplied: [],
  ...over,
});
const none = [null, null, null, null, null];
let n = 0;
const newId = () => `new${++n}`;

describe("fillRubric", () => {
  it("rewords one category where it stands and leaves the others untouched", () => {
    const was = before();
    const out = fillRubric(
      was,
      draft({ categoryEdits: [{ position: 2, name: null, levels: [null, null, null, "Thoughtful.", "Inventive."], measured: null, unit: null }] }),
    );
    expect(out.next[1]).toEqual({ ...was[1], levels: ["Design 1", "Design 2", "Design 3", "Thoughtful.", "Inventive."] });
    expect(out.next[0]).toBe(was[0]);
    expect(out.next[2]).toBe(was[2]);
    expect(out.changes).toEqual(["Design: 2 descriptions reworded"]);
    expect(out.show).toBe("b");
  });

  it("adds a category one past the last, and says what it could not find", () => {
    const out = fillRubric(
      before(),
      draft({
        categoryEdits: [
          { position: 4, name: "Teamwork", levels: levels("Teamwork"), measured: null, unit: null },
          { position: 9, name: null, levels: ["x", null, null, null, null], measured: null, unit: null },
        ],
        removes: [7],
      }),
      newId,
    );
    expect(out.next.map((c) => c.name)).toEqual(["Robustness", "Design", "Physics", "Teamwork"]);
    expect(out.next[3]).toMatchObject({ kind: "scale", unit: "", levels: levels("Teamwork") });
    expect(out.changes).toEqual(["Added Teamwork"]);
    expect(out.skipped).toEqual([
      "Category 9: the rubric has no category 9 to change",
      "Category 7: the rubric has no category 7 to remove",
    ]);
    expect(out.show).toBe(out.next[3].id);
  });

  it("removes by the numbers the rubric showed, keeping every other row", () => {
    const out = fillRubric(
      before(),
      draft({ removes: [1], categoryEdits: [{ position: 3, name: "Science", levels: none, measured: null, unit: null }] }),
    );
    expect(out.next.map((c) => [c.id, c.name])).toEqual([
      ["b", "Design"],
      ["c", "Science"],
    ]);
    expect(out.changes).toEqual(["Removed Robustness", "Physics → Science"]);
  });

  it("turns a category into a measured one and back, keeping its unit", () => {
    const timed = fillRubric(before(), draft({ categoryEdits: [{ position: 1, name: null, levels: none, measured: true, unit: "seconds" }] }));
    expect(timed.next[0]).toMatchObject({ id: "a", kind: "measured", unit: "seconds" });
    expect(timed.changes).toEqual(["Robustness: also takes a number in seconds"]);
    const back = fillRubric(timed.next, draft({ categoryEdits: [{ position: 1, name: null, levels: none, measured: false, unit: null }] }));
    expect(back.next[0]).toMatchObject({ id: "a", kind: "scale", unit: "seconds" });
    expect(back.changes).toEqual(["Robustness: a score only"]);
  });

  it("lays out a whole rubric, keeping a row only where the name is unchanged", () => {
    const out = fillRubric(
      before(),
      draft({
        categories: [
          { name: "physics", levels: levels("P"), measured: false, unit: "" },
          { name: "Run time", levels: levels("R"), measured: true, unit: "s" },
          { name: "Robustness", levels: levels("Robustness"), measured: false, unit: "" },
        ],
      }),
      newId,
    );
    expect(out.next.map((c) => c.id)).toEqual(["c", expect.stringMatching(/^new/), "a"]);
    expect(out.next[1]).toMatchObject({ kind: "measured", unit: "s" });
    expect(out.changes).toEqual([
      "Removed Design",
      "Physics → physics",
      "physics: 5 descriptions reworded",
      "Added Run time",
      "Categories put in a new order",
    ]);
  });

  it("says a rubric written from nothing in one line, and nothing when nothing changes", () => {
    const whole = [{ name: "Design", levels: levels("Design"), measured: false, unit: "" }];
    expect(fillRubric([], draft({ categories: whole }), newId).changes).toEqual(["1 category: Design"]);
    const same = fillRubric([cat("b", "Design")], draft({ categories: whole }));
    expect(same.changes).toEqual([]);
    expect(same.show).toBeNull();
  });
});

describe("rubricContext", () => {
  it("shows the words and what graders give, and never a row id or a scale's old unit", () => {
    const ctx = rubricContext(
      { project: "Fair", categories: [cat("a", "Run", { kind: "measured", unit: "s" }), cat("b", "Design", { unit: "kg", levels: ["one"] })] },
      true,
    );
    expect(ctx).toEqual({
      kind: "rubric",
      project: "Fair",
      graded: true,
      categories: [
        { name: "Run", levels: levels("Run"), measured: true, unit: "s" },
        { name: "Design", levels: ["one", "", "", "", ""], measured: false, unit: "" },
      ],
    });
  });
});
