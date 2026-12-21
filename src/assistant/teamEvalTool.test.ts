// fill_team_eval: what the model may send back, and what reaches the form.
//
// Strict where a half-read draft would fill the form wrongly (a level with no
// score, a penalty of 140%), forgiving where models habitually pad (blank
// optional fields, levels out of order).

import { describe, expect, it } from "vitest";
import { FILL_TEAM_EVAL, parseFillTeamEval } from "./teamEvalTool";

const levels = (name: string) => [5, 4, 3, 2, 1].map((score) => ({ score, text: `${name} ${score}` }));

describe("parseFillTeamEval", () => {
  it("reads a one-setting change as that change and nothing else", () => {
    const out = parseFillTeamEval({ summary: "Sets the late penalty to 3 points.", late_points: 3 });
    expect(out).toEqual({
      kind: "teameval",
      summary: "Sets the late penalty to 3 points.",
      title: null,
      instructions: null,
      due: null,
      categories: null,
      categoryEdits: null,
      questions: null,
      peerComments: null,
      releaseComments: null,
      anonymize: null,
      lateOn: null,
      latePoints: 3,
      notApplied: [],
    });
  });

  it("puts levels in score order whatever order they came in", () => {
    const out = parseFillTeamEval({
      summary: "Fills in the rubric.",
      categories: [{ name: "Contributing to the Team's Work", levels: levels("C") }],
    });
    expect(out.categories).toEqual([
      { name: "Contributing to the Team's Work", levels: ["C 1", "C 2", "C 3", "C 4", "C 5"] },
    ]);
  });

  it("leaves a score the document did not describe empty, not invented", () => {
    const out = parseFillTeamEval({
      summary: "x",
      categories: [{ name: "Quality", levels: [{ score: 1, text: "Low" }, { score: 3, text: "Mid" }, { score: 5, text: "High" }] }],
    });
    expect(out.categories?.[0].levels).toEqual(["Low", "", "Mid", "", "High"]);
  });

  it("keeps questions in order with their audience", () => {
    const out = parseFillTeamEval({
      summary: "x",
      questions: [
        { audience: "peer", prompt: "  One thing that helped  " },
        { audience: "self", prompt: "One thing to improve" },
        { audience: "instructor", prompt: "Anything for your instructor?" },
      ],
    });
    expect(out.questions).toEqual([
      { audience: "peer", prompt: "One thing that helped" },
      { audience: "self", prompt: "One thing to improve" },
      { audience: "instructor", prompt: "Anything for your instructor?" },
    ]);
  });

  it("reads switches, title, instructions and a due date", () => {
    const out = parseFillTeamEval({
      summary: "x",
      title: "AP50 Teamwork Evaluation",
      instructions: "Rate each teammate.\n\n- 3 means meets expectations.",
      due: "2026-11-21T17:00",
      peer_comments: true,
      release_comments: false,
      anonymize: true,
      not_applied: ["A “Not enough information” choice"],
    });
    expect(out).toMatchObject({
      title: "AP50 Teamwork Evaluation",
      instructions: "Rate each teammate.\n\n- 3 means meets expectations.",
      due: "2026-11-21T17:00",
      peerComments: true,
      releaseComments: false,
      anonymize: true,
      notApplied: ["A “Not enough information” choice"],
    });
  });

  it("treats blank optional fields as left alone", () => {
    const out = parseFillTeamEval({ summary: "x", title: "  ", instructions: "", due: "", late_points: null, anonymize: false });
    expect(out).toMatchObject({ title: null, instructions: null, due: null, latePoints: null, anonymize: false });
  });

  it("reads the late penalty switch on its own", () => {
    expect(parseFillTeamEval({ summary: "Turns off the late penalty.", late_penalty_on: false })).toMatchObject({
      lateOn: false,
      latePoints: null,
    });
  });

  it.each([
    [{ late_points: 140 }, "late penalty"],
    [{ late_points: -5 }, "late penalty"],
    [{ late_penalty_on: "off" }, "late penalty"],
    [{ due: "next Friday" }, "due date"],
    [{ due: "2026-02-31T17:00" }, "due date"],
    [{ categories: [] }, "category"],
    [{ categories: [{ name: "", levels: levels("x") }] }, "name"],
    [{ categories: [{ name: "A", levels: [{ score: 6, text: "x" }] }] }, "score"],
    [{ categories: [{ name: "A", levels: [{ score: 2, text: "a" }, { score: 2, text: "b" }] }] }, "twice"],
    [{ questions: [{ audience: "staff", prompt: "x" }] }, "audience"],
    [{ questions: [{ audience: "peer", prompt: " " }] }, "empty"],
    [{ anonymize: "yes" }, "anonymize"],
  ])("refuses %j", (extra, why) => {
    expect(() => parseFillTeamEval({ summary: "x", ...extra })).toThrow(new RegExp(why, "i"));
  });

  it("refuses a draft with no summary", () => {
    expect(() => parseFillTeamEval({ late_points: 3 })).toThrow(/summary/);
  });

  it("refuses a draft that changes nothing", () => {
    expect(() => parseFillTeamEval({ summary: "Nothing to do." })).toThrow(/changes nothing/);
  });

  it("refuses names and levels past what the builder keeps", () => {
    expect(() => parseFillTeamEval({ summary: "x", categories: [{ name: "n".repeat(121), levels: levels("x") }] })).toThrow(
      /120/,
    );
    expect(() =>
      parseFillTeamEval({ summary: "x", categories: [{ name: "A", levels: [{ score: 1, text: "w".repeat(2001) }] }] }),
    ).toThrow(/2,000/);
  });
});

describe("FILL_TEAM_EVAL", () => {
  it("uses only schema features every provider accepts", () => {
    const json = JSON.stringify(FILL_TEAM_EVAL.schema);
    expect(json).not.toMatch(/oneOf|anyOf|allOf|\$ref/);
    expect(FILL_TEAM_EVAL.schema.required).toEqual(["summary"]);
  });
});

describe("parseFillTeamEval — category_edits", () => {
  const punctuality = [
    { score: 5, text: "On time to every meeting and deadline." },
    { score: 4, text: "Late once; no deadline missed." },
    { score: 3, text: "Late 2–3 times, or 1 deadline missed." },
    { score: 2, text: "Late 4–5 times, or 2 deadlines missed." },
    { score: 1, text: "Late 6+ times, or 3+ deadlines missed." },
  ];

  it("reads a scale written for one category, by its number, 1 first", () => {
    const out = parseFillTeamEval({
      summary: "Writes a punctuality scale into category 3.",
      category_edits: [{ category: 3, name: "Punctuality", levels: punctuality }],
    });
    expect(out.categories).toBeNull();
    expect(out.categoryEdits).toEqual([
      { position: 3, name: "Punctuality", levels: [...punctuality].reverse().map((l) => l.text) },
    ]);
  });

  it("leaves the name and the scores it does not mention alone", () => {
    const out = parseFillTeamEval({
      summary: "Makes a 3 for Reliability stricter.",
      category_edits: [{ category: 2, levels: [{ score: 3, text: "Misses at most 1 deadline." }] }],
    });
    expect(out.categoryEdits).toEqual([{ position: 2, name: null, levels: [null, null, "Misses at most 1 deadline.", null, null] }]);
  });

  it("puts edits in the form's order and drops one that changes nothing", () => {
    const out = parseFillTeamEval({
      summary: "x",
      category_edits: [{ category: 4, name: "Quality" }, { category: 2 }, { category: 1, name: " Effort\n" }],
    });
    expect(out.categoryEdits?.map((e) => [e.position, e.name])).toEqual([[1, "Effort"], [4, "Quality"]]);
    expect(() => parseFillTeamEval({ summary: "x", category_edits: [{ category: 2 }] })).toThrow("changes nothing");
  });

  it("refuses an edit that cannot be placed", () => {
    const edit = (category: unknown) => () => parseFillTeamEval({ summary: "x", category_edits: [{ category, name: "A" }] });
    expect(edit(0)).toThrow("does not say which category");
    expect(edit("Reliability")).toThrow("does not say which category");
    expect(edit(2.5)).toThrow("does not say which category");
    expect(() =>
      parseFillTeamEval({ summary: "x", category_edits: [{ category: 2, name: "A" }, { category: 2, name: "B" }] }),
    ).toThrow("category 2 is edited twice");
    expect(() =>
      parseFillTeamEval({
        summary: "x",
        category_edits: [{ category: 1, levels: [{ score: 6, text: "Beyond" }] }],
      }),
    ).toThrow("no score from 1 to 5");
  });

  it("refuses the whole list and single edits in one draft", () => {
    expect(() =>
      parseFillTeamEval({
        summary: "x",
        categories: [{ name: "Quality", levels: [] }],
        category_edits: [{ category: 1, name: "Effort" }],
      }),
    ).toThrow("both replaces the whole list");
  });

  it("offers the model the field", () => {
    expect(Object.keys((FILL_TEAM_EVAL.schema as { properties: object }).properties)).toContain("category_edits");
  });
});
