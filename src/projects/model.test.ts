import { describe, expect, it } from "vitest";
import {
  boardPlaces,
  capOn,
  earlierReasons,
  explained,
  fmt,
  fmtMeasure,
  fmtTally,
  outOf,
  weightedPercent,
  weightsOf,
  graderLabel,
  leaderboard,
  nothingLeft,
  progressOf,
  releasedResult,
  resultsRows,
  slotsFor,
  stateOf,
  teamResult,
  toProjectCsv,
  unitHugs,
  whatsLeft,
  type Draft,
} from "./model";
import { problemWith, defaultCategories, panelCategories, TEMPLATES } from "./defaults";
import type { ProjectCategory, ProjectGrading, ProjectScore, ProjectSnapshot } from "./types";

const cat = (id: string, name: string, position = 0): ProjectCategory => ({
  id,
  project_id: "p",
  position,
  name,
  levels: ["1", "2", "3", "4", "5"],
  kind: "scale",
  unit: "",
  guidance: "",
  weight: null,
  staff_only: false,
  caps_category: null,
  cap_score: null,
  created_at: "",
});

const grading = (team: string, slot: number, extra: Partial<ProjectGrading> = {}): ProjectGrading => ({
  project_id: "p",
  team_id: team,
  slot,
  grader_name: "",
  done_at: null,
  updated_by: null,
  updated_at: "",
  ...extra,
});

const score = (
  team: string,
  slot: number,
  category: string,
  value: number | null,
  reason = "",
  at = "2026-01-01T00:00:00Z",
): ProjectScore => ({
  project_id: "p",
  team_id: team,
  slot,
  category_id: category,
  score: value,
  reason,
  value: null,
  met: null,
  updated_at: at,
});

const project = { id: "p", graders_per_team: 2 };

/** A measured category: scored 1–5, and a number in `unit`. */
const measured = (id: string, name: string, unit: string, position = 0): ProjectCategory => ({
  ...cat(id, name, position),
  kind: "measured",
  unit,
});
const withValue = (s: ProjectScore, value: number | null): ProjectScore => ({ ...s, value });

describe("grader slots", () => {
  it("shows as many as the project asks for, and any used past that", () => {
    expect(slotsFor(project, [], "t1")).toEqual([1, 2]);
    expect(slotsFor(project, [grading("t1", 4)], "t1")).toEqual([1, 2, 3, 4]);
    expect(slotsFor(project, [grading("t2", 4)], "t1")).toEqual([1, 2]);
  });

  it("is empty, started or done", () => {
    expect(stateOf(undefined, [])).toBe("empty");
    expect(stateOf(grading("t1", 1), [{ score: 4, reason: "" }])).toBe("started");
    expect(stateOf(grading("t1", 1), [{ score: null, reason: "Wobbly" }])).toBe("started");
    expect(stateOf(grading("t1", 1, { done_at: "2026-01-01" }), [])).toBe("done");
  });

  it("isn't started by a slot opened and left with nothing on it", () => {
    expect(stateOf(grading("t1", 1), [])).toBe("empty");
    expect(stateOf(grading("t1", 1), [{ score: null, reason: " " }])).toBe("empty");
    // A measured category's number alone is grading too (0062).
    expect(stateOf(grading("t1", 1), [{ score: null, reason: "", value: 18.4 }])).toBe("started");
    expect(stateOf(grading("t1", 1), [{ score: null, reason: "", value: null }])).toBe("empty");
  });

  it("is called by its grader's name once it has one", () => {
    expect(graderLabel(undefined, 2)).toBe("Grader 2");
    expect(graderLabel(grading("t1", 2, { grader_name: "  " }), 2)).toBe("Grader 2");
    expect(graderLabel(grading("t1", 2, { grader_name: "Will" }), 2)).toBe("Will");
  });
});

describe("what's left before done", () => {
  const cats = [cat("r", "Robustness"), cat("t", "Time"), cat("d", "Design")];
  const drafts = (entries: [string, Draft][]) => new Map(entries);

  it("needs a name, a score and a reason in every category", () => {
    const left = whatsLeft(cats, drafts([["r", { score: 5, reason: "" }]]), "");
    expect(left).toEqual({ name: true, unscored: ["t", "d"], unexplained: ["r"], overCap: [] });
    expect(nothingLeft(left)).toBe(false);
  });

  it("counts a reason with no score as unscored, and whitespace as nothing", () => {
    const left = whatsLeft(
      cats,
      drafts([
        ["r", { score: null, reason: "fast" }],
        ["t", { score: 3, reason: "   " }],
        ["d", { score: 4, reason: "ok" }],
      ]),
      "Will",
    );
    expect(left).toEqual({ name: false, unscored: ["r"], unexplained: ["t"], overCap: [] });
  });

  it("is nothing once it's all there", () => {
    const all = drafts(cats.map((c) => [c.id, { score: 4, reason: "fine" }]));
    const left = whatsLeft(cats, all, "Will");
    expect(nothingLeft(left)).toBe(true);
  });

  it("takes a measured category's number in place of its reason, and only there", () => {
    const run = measured("run", "Run duration", "seconds");
    const rubric = [cat("r", "Robustness"), run];
    const left = whatsLeft(
      rubric,
      drafts([
        ["r", { score: 4, reason: "", value: 18.4 }],
        ["run", { score: 4, reason: "", value: 18.4 }],
      ]),
      "Will",
    );
    expect(left.unexplained).toEqual(["r"]);
  });

  it("takes a reason for a measured category with no number: the run that never finished", () => {
    const run = measured("run", "Run duration", "seconds");
    expect(explained(run, { reason: "Stalled at the ramp", value: null })).toBe(true);
    expect(explained(run, { reason: "  ", value: null })).toBe(false);
    expect(explained(run, { reason: "", value: 0 })).toBe(true);
    expect(explained(cat("r", "Robustness"), { reason: "", value: 3 })).toBe(false);
    expect(whatsLeft([run], drafts([["run", { score: 1, reason: "" }]]), "Will").unexplained).toEqual(["run"]);
  });
});

describe("a team's result", () => {
  const cats = [cat("r", "Robustness"), cat("t", "Time")];
  const snap = (gradings: ProjectGrading[], scores: ProjectScore[]) => ({ categories: cats, gradings, scores });

  it("averages each category over the done gradings only", () => {
    const r = teamResult(
      snap(
        [grading("t1", 1, { done_at: "x" }), grading("t1", 2, { done_at: "x" }), grading("t1", 3)],
        [
          score("t1", 1, "r", 5),
          score("t1", 1, "t", 3),
          score("t1", 2, "r", 4),
          score("t1", 2, "t", 4),
          // In progress: left out.
          score("t1", 3, "r", 1),
          score("t1", 3, "t", 1),
          // Another team.
          score("t2", 1, "r", 1),
        ],
      ),
      "t1",
    );
    expect(r.graders).toBe(2);
    expect(r.byCategory.get("r")).toBe(4.5);
    expect(r.byCategory.get("t")).toBe(3.5);
    expect(r.total).toBe(8);
  });

  it("has no total until a grading is done", () => {
    const r = teamResult(snap([grading("t1", 1)], [score("t1", 1, "r", 5)]), "t1");
    expect(r.graders).toBe(0);
    expect(r.total).toBeNull();
    expect(r.byCategory.get("r")).toBeNull();
  });

  it("averages a measured category's number over the done gradings that typed one", () => {
    const run = measured("run", "Run duration", "s", 1);
    const r = teamResult(
      {
        categories: [cat("r", "Robustness"), run],
        gradings: [
          grading("t1", 1, { done_at: "x" }),
          grading("t1", 2, { done_at: "x" }),
          grading("t1", 3, { done_at: "x" }),
          grading("t1", 4),
        ],
        scores: [
          withValue(score("t1", 1, "run", 4), 18.4),
          withValue(score("t1", 2, "run", 4), 18.5),
          // Done, and said why instead: not a zero.
          withValue(score("t1", 3, "run", 1, "Stalled"), null),
          // In progress: left out.
          withValue(score("t1", 4, "run", 5), 30),
        ],
      },
      "t1",
    );
    expect(r.byValue.get("run")).toBeCloseTo(18.45);
    expect(r.byValue.has("r")).toBe(false);
    expect(r.byCategory.get("run")).toBe(3);
  });

  it("prints a measurement with its unit", () => {
    expect(fmtMeasure(18.4, "seconds")).toBe("18.4 seconds");
    expect(fmtMeasure(18.4, " s ")).toBe("18.4 s");
    expect(fmtMeasure(45, "%")).toBe("45%");
    expect(fmtMeasure(12, "")).toBe("12");
    expect(fmtMeasure(1 / 3, "m")).toBe("0.333 m");
    expect(fmtMeasure(null, "s")).toBe("—");
  });

  it("prints at most two places", () => {
    expect(fmt(null)).toBe("—");
    expect(fmt(17.5)).toBe("17.5");
    expect(fmt(10 / 3)).toBe("3.33");
    expect(fmt(18)).toBe("18");
  });
});

describe("reasons given before", () => {
  const gradings = [
    grading("t1", 1, { grader_name: "Will" }),
    grading("t2", 1, { grader_name: "will " }),
    grading("t3", 2, { grader_name: "Kelly" }),
    grading("t4", 1, { grader_name: "Will" }),
  ];
  const scores = [
    score("t2", 1, "r", 5, "7 parts, cool pulley that actuates", "2026-01-01T10:00:00Z"),
    score("t3", 2, "r", 3, "Wobbled twice", "2026-01-01T11:00:00Z"),
    score("t3", 2, "r", 4, "Solid build", "2026-01-01T12:00:00Z"),
    // The same words again, from Kelly: one chip.
    score("t3", 2, "x", 4, "Elsewhere", "2026-01-01T12:00:00Z"),
    // This sheet's own reason: never offered back.
    score("t1", 1, "r", 5, "Mine right now", "2026-01-01T13:00:00Z"),
    score("t4", 1, "r", null, "   ", "2026-01-01T14:00:00Z"),
  ];
  const base = { categoryId: "r", teamId: "t1", slot: 1, graderName: "Will", score: null, current: "" };

  it("offers this category's reasons, the grader's own first", () => {
    const got = earlierReasons(scores, gradings, base);
    expect(got.map((r) => r.reason)).toEqual([
      "7 parts, cool pulley that actuates",
      "Solid build",
      "Wobbled twice",
    ]);
    expect(got[0].mine).toBe(true);
    expect(got[1].mine).toBe(false);
  });

  it("puts ones given with the same score next", () => {
    const got = earlierReasons(scores, gradings, { ...base, graderName: "Someone", score: 3 });
    expect(got.map((r) => r.reason)).toEqual([
      "Wobbled twice",
      "Solid build",
      "7 parts, cool pulley that actuates",
    ]);
  });

  it("leaves out what the box already says, and duplicates", () => {
    const dupes = [...scores, score("t3", 2, "r", 3, "  wobbled   TWICE ", "2026-01-01T09:00:00Z")];
    const got = earlierReasons(dupes, gradings, { ...base, current: "Solid build" });
    expect(got.map((r) => r.reason)).toEqual(["7 parts, cool pulley that actuates", "Wobbled twice"]);
  });

  it("stops at the limit", () => {
    expect(earlierReasons(scores, gradings, { ...base, limit: 1 })).toHaveLength(1);
  });
});

describe("progress", () => {
  it("counts done gradings, ones in progress, and teams with enough done", () => {
    const gradings = [
      grading("t1", 1, { done_at: "x" }),
      grading("t1", 2, { done_at: "x" }),
      grading("t2", 1, { done_at: "x" }),
      grading("t2", 2),
      grading("t9", 1, { done_at: "x" }),
      { ...grading("t1", 3, { done_at: "x" }), project_id: "other" },
    ];
    expect(progressOf(gradings, project, ["t1", "t2", "t3"])).toEqual({ done: 3, started: 1, teamsComplete: 1 });
  });
});

describe("the results spreadsheet", () => {
  it("has a row per team with averages, the total and every done grader's reasons", () => {
    const cats = [cat("r", "Robustness"), cat("t", "Time", 1)];
    const snap: ProjectSnapshot = {
      project: {
        id: "p",
        course_id: "c",
        title: "Fair",
        description: "",
        graders_per_team: 2,
        team_set_id: null,
        position: 0,
        released_at: null,
        created_at: "",
        updated_at: "",
      },
      categories: cats,
      gradings: [grading("t1", 1, { grader_name: "Will", done_at: "x" }), grading("t1", 2, { grader_name: "Kelly" })],
      scores: [
        score("t1", 1, "r", 5, "7 parts"),
        score("t1", 1, "t", 3, "-1 for the restart"),
        score("t1", 2, "r", 1, "draft"),
      ],
    };
    const rows = resultsRows(snap, [
      { id: "t1", name: "Team 1", members: [{ name: "Ada" }, { name: "Bo" }] },
      { id: "t2", name: "Team 2", members: [] },
    ]);
    expect(rows[0]).toEqual(["Team", "Members", "Graded by", "Robustness", "Time", "Total", "Out of", "Reasons"]);
    expect(rows[1]).toEqual([
      "Team 1",
      "Ada; Bo",
      "Will",
      5,
      3,
      8,
      10,
      "Will — Robustness 5: 7 parts; Time 3: -1 for the restart",
    ]);
    expect(rows[2]).toEqual(["Team 2", "", "", null, null, null, 10, ""]);

    const csv = toProjectCsv([["-1 for the restart", -1, "=SUM(A1)", 'say "hi"', null]]);
    expect(csv).toBe(`'-1 for the restart,-1,'=SUM(A1),"say ""hi""",\r\n`);
  });
});

describe("the editor's checks", () => {
  it("needs a title, 1–8 graders and named categories", () => {
    const cats = defaultCategories();
    expect(cats).toHaveLength(4);
    expect(new Set(cats.map((c) => c.id)).size).toBe(4);
    expect(cats.every((c) => c.levels.length === 5 && c.levels.every(Boolean))).toBe(true);
    expect(problemWith("", 2, cats)).toBe("Give the project a title");
    expect(problemWith("Fair", 0, cats)).toBe("Graders per team: 1 to 8");
    expect(problemWith("Fair", 2.5, cats)).toBe("Graders per team: 1 to 8");
    expect(problemWith("Fair", 2, [])).toBe("Add a category");
    expect(problemWith("Fair", 2, [...cats, { id: "x", name: " ", levels: [], kind: "scale" as const, unit: "", guidance: "", weight: null, staff_only: false, caps_category: null, cap_score: null }])).toBe("Category 5 needs a name");
    expect(problemWith("Fair", 2, cats)).toBeNull();
  });
});

describe("the results spreadsheet with a measured category", () => {
  it("puts the average number in its own column beside the score, and each grader's in the reasons", () => {
    const snap: ProjectSnapshot = {
      project: {
        id: "p",
        course_id: "c",
        title: "Fair",
        description: "",
        graders_per_team: 2,
        team_set_id: null,
        position: 0,
        released_at: null,
        created_at: "",
        updated_at: "",
      },
      categories: [measured("run", "Run duration", "seconds"), cat("r", "Robustness", 1)],
      gradings: [
        grading("t1", 1, { grader_name: "Will", done_at: "x" }),
        grading("t1", 2, { grader_name: "Kelly", done_at: "x" }),
      ],
      scores: [
        withValue(score("t1", 1, "run", 4, ""), 18.4),
        score("t1", 1, "r", 5, "Solid"),
        withValue(score("t1", 2, "run", 4, "Restarted once"), 18.5),
        score("t1", 2, "r", 4, "Fine"),
      ],
    };
    const rows = resultsRows(snap, [
      { id: "t1", name: "Team 1", members: [] },
      { id: "t2", name: "Team 2", members: [] },
    ]);
    expect(rows[0]).toEqual([
      "Team",
      "Members",
      "Graded by",
      "Run duration",
      "Run duration (seconds)",
      "Robustness",
      "Total",
      "Out of",
      "Reasons",
    ]);
    expect(rows[1]).toEqual([
      "Team 1",
      "",
      "Will; Kelly",
      4,
      18.45,
      4.5,
      8.5,
      10,
      "Will — Run duration 4 (18.4 seconds): —; Robustness 5: Solid | " +
        "Kelly — Run duration 4 (18.5 seconds): Restarted once; Robustness 4: Fine",
    ]);
    expect(rows[2]).toEqual(["Team 2", "", "", null, null, null, null, 10, ""]);
  });
});

describe("the leaderboard", () => {
  /** A grader's time for the run, typed on their sheet (score 4 whatever the time). */
  const timed = (team: string, slot: number, value: number | null, category = "run"): ProjectScore => ({
    ...score(team, slot, category, 4),
    value,
  });
  const teams = ["t1", "t2", "t3", "t4", "t5", "t6"];
  const board = (scores: ProjectScore[], gradings: ProjectGrading[] = []) =>
    leaderboard({ scores, gradings }, teams, "run");

  it("ranks every team with a time, highest first, on the average of its graders' times", () => {
    const rows = board([timed("t2", 1, 18.2), timed("t2", 2, 18.6), timed("t4", 1, 24.4), timed("t4", 2, 24.8), timed("t1", 1, 9.1)]);
    expect(rows.slice(0, 3)).toEqual([
      { teamId: "t4", state: "ranked", value: 24.6, rank: 1 },
      { teamId: "t2", state: "ranked", value: 18.4, rank: 2 },
      { teamId: "t1", state: "ranked", value: 9.1, rank: 3 },
    ]);
  });

  it("puts a time up as soon as it's typed, before anyone marks their grading done", () => {
    const rows = board([timed("t3", 1, 21.07)], [grading("t3", 1)]);
    expect(rows[0]).toMatchObject({ teamId: "t3", value: 21.07, rank: 1 });
  });

  it("only counts the category it's for, and a grader with no number yet doesn't drag the average", () => {
    const rows = board([timed("t1", 1, 20), timed("t1", 2, null), timed("t2", 1, 99, "distance")]);
    expect(rows[0]).toMatchObject({ teamId: "t1", value: 20 });
    expect(rows.find((r) => r.teamId === "t2")?.state).toBe("waiting");
  });

  it("gives times that read the same the same place, and the next one the place after", () => {
    // t3's graders average 19.845, which reads 19.85 on a board of two places: t2's time.
    const rows = board([
      timed("t1", 1, 22),
      timed("t3", 1, 19.84),
      timed("t3", 2, 19.85),
      timed("t2", 1, 19.85),
      timed("t4", 1, 15),
    ]);
    expect(rows.slice(0, 4).map((r) => [r.teamId, r.value, r.rank])).toEqual([
      ["t1", 22, 1],
      ["t2", 19.85, 2],
      ["t3", 19.85, 2],
      ["t4", 15, 4],
    ]);
  });

  it("puts teams scored with no time next, then the rest, each in the teams' own order", () => {
    const rows = board([timed("t5", 1, 12)], [grading("t6", 1, { done_at: "x" }), grading("t2", 1, { done_at: "x" }), grading("t3", 1)]);
    expect(rows.map((r) => [r.teamId, r.state])).toEqual([
      ["t5", "ranked"],
      ["t2", "dnf"],
      ["t6", "dnf"],
      ["t1", "waiting"],
      ["t3", "waiting"],
      ["t4", "waiting"],
    ]);
    expect(rows.slice(1).every((r) => r.rank === null && r.value === null)).toBe(true);
  });

  it("shows as many places as the most precise time typed, up to three", () => {
    expect(boardPlaces([timed("t1", 1, 18), timed("t2", 1, 18.4)], "run")).toBe(1);
    expect(boardPlaces([timed("t1", 1, 18.42), timed("t2", 1, 9.125)], "run")).toBe(3);
    expect(boardPlaces([timed("t1", 1, 1.23456)], "run")).toBe(3);
    expect(boardPlaces([timed("t1", 1, 18.42, "distance")], "run")).toBe(0);
    // The average is rounded to them: 18.4 and 18.45 is 18.43 on a board of two places.
    expect(board([timed("t1", 1, 18.4), timed("t1", 2, 18.45)])[0].value).toBe(18.43);
  });

  it("knows which units sit right against the number", () => {
    expect(unitHugs("%")).toBe(true);
    expect(unitHugs(" °C")).toBe(true);
    expect(unitHugs("s")).toBe(false);
    expect(unitHugs("seconds")).toBe(false);
  });
});

describe("a team's released results, as its students see them", () => {
  const run: ProjectCategory = { ...cat("run", "Run", 1), kind: "measured", unit: "seconds" };
  const cats = [cat("rob", "Robustness"), run];
  const scores = [
    { grader: 2, category_id: "rob", score: 2, value: null, met: null, reason: "Wobbled" },
    { grader: 1, category_id: "rob", score: 5, value: null, met: null, reason: "Held up" },
    { grader: 1, category_id: "run", score: 5, value: 18.4, met: null, reason: "" },
    { grader: 2, category_id: "run", score: 4, value: 18.9, met: null, reason: "Close call" },
  ];

  it("averages each category over the graders and totals them, as the staff's team page does", () => {
    const r = releasedResult(cats, { graders: 2, scores });
    expect(r.graders).toBe(2);
    expect(r.outOf).toBe(10);
    expect(r.categories.map((c) => c.average)).toEqual([3.5, 4.5]);
    expect(r.total).toBe(8);
    expect(r.categories[1].valueAverage).toBeCloseTo(18.65);
    expect(r.categories[0].valueAverage).toBeNull();
  });

  it("lists each grader's score and reason under its category, Grader 1 first", () => {
    const r = releasedResult(cats, { graders: 2, scores });
    expect(r.categories[0].entries.map((e) => `${e.grader}:${e.score}:${e.reason}`)).toEqual([
      "1:5:Held up",
      "2:2:Wobbled",
    ]);
  });

  it("has no total until a grader is done", () => {
    const r = releasedResult(cats, { graders: 0, scores: [] });
    expect(r.total).toBeNull();
    expect(r.categories.map((c) => c.average)).toEqual([null, null]);
  });

  it("matches teamResult on the same gradings", () => {
    const snap = {
      categories: cats,
      gradings: [grading("t", 1, { done_at: "x" }), grading("t", 3, { done_at: "x" })],
      // Slots 1 and 3 on the staff's side are Graders 1 and 2 on the student's.
      scores: scores.map((x) => ({ ...score("t", x.grader === 2 ? 3 : 1, x.category_id, x.score, x.reason), value: x.value })),
    };
    const staff = teamResult(snap, "t");
    const student = releasedResult(cats, { graders: 2, scores });
    expect(student.total).toBe(staff.total);
    expect(student.categories.map((c) => c.average)).toEqual(cats.map((c) => staff.byCategory.get(c.id)));
  });
});

// --------------------------------------------------------- a panel (0067)

describe("a panel's rubric", () => {
  const g = { ...cat("g", "Grounding", 0), weight: 60 };
  const d = { ...cat("d", "Design", 1), weight: 40 };
  const cite: ProjectCategory = { ...cat("cite", "No fabricated citation", 2), kind: "check", caps_category: "g", cap_score: 2 };
  const ev: ProjectCategory = { ...cat("ev", "Own evidence", 3), kind: "check" };
  const qs: ProjectCategory = { ...cat("qs", "Questions asked", 4), kind: "note", staff_only: true };
  const fb: ProjectCategory = { ...cat("fb", "Comments for the team", 5), kind: "note" };
  const cats = [g, d, cite, ev, qs, fb];
  const drafts = (entries: [string, Draft][]) => new Map<string, Draft>(entries);

  it("counts only scored categories toward the points", () => {
    expect(outOf(cats)).toBe(10);
    expect(outOf([cite, qs])).toBe(0);
  });

  it("needs a verdict on each requirement, a reason when one isn't met, and nothing in a notes box", () => {
    const left = whatsLeft(
      cats,
      drafts([
        ["g", { score: 4, reason: "ok" }],
        ["d", { score: 3, reason: "ok" }],
        ["ev", { score: null, reason: "", met: true }],
      ]),
      "Will",
    );
    expect(left).toEqual({ name: false, unscored: ["cite"], unexplained: [], overCap: [] });

    const notMet = whatsLeft(
      cats,
      drafts([
        ["g", { score: 4, reason: "ok" }],
        ["d", { score: 3, reason: "ok" }],
        ["cite", { score: null, reason: "", met: false }],
        ["ev", { score: null, reason: "", met: true }],
      ]),
      "Will",
    );
    // Not met with no reason, and Grounding's 4 above the cap of 2.
    expect(notMet).toEqual({ name: false, unscored: [], unexplained: ["cite"], overCap: ["g"] });
    expect(nothingLeft(notMet)).toBe(false);
    expect(explained(cite, { reason: "", met: true })).toBe(true);
    expect(explained(qs, { reason: "" })).toBe(true);
  });

  it("caps a score only while the requirement isn't met, at the lowest cap", () => {
    const strict: ProjectCategory = { ...cite, id: "c2", name: "Stricter", cap_score: 1 };
    expect(capOn(cats, drafts([["cite", { score: null, reason: "", met: true }]]), "g")).toBeNull();
    expect(capOn(cats, drafts([]), "g")).toBeNull();
    expect(capOn([...cats, strict], drafts([["cite", { score: null, reason: "", met: false }]]), "g")).toEqual({
      max: 2,
      by: "cite",
      name: "No fabricated citation",
    });
    expect(
      capOn(
        [...cats, strict],
        drafts([
          ["cite", { score: null, reason: "", met: false }],
          ["c2", { score: null, reason: "", met: false }],
        ]),
        "g",
      )?.max,
    ).toBe(1);
  });

  it("weighs scored categories by their weights, a blank one sharing what's left", () => {
    expect(weightsOf([cat("a", "A"), cat("b", "B")])).toBeNull();
    expect([...weightsOf([{ ...cat("a", "A"), weight: 50 }, cat("b", "B"), cat("c", "C"), cite])!]).toEqual([
      ["a", 50],
      ["b", 25],
      ["c", 25],
    ]);
    const w = weightsOf(cats)!;
    expect(weightedPercent(w, new Map([["g", 4], ["d", 5]]))).toBeCloseTo(88);
    // Weights that don't add up to 100 are scaled; a category nobody scored is left out.
    expect(weightedPercent(new Map([["a", 10], ["b", 10]]), new Map([["a", 5], ["b", null]]))).toBe(100);
  });

  it("tallies each requirement over the done gradings, and works out the percentage", () => {
    const snap = {
      categories: cats,
      gradings: [grading("t", 1, { done_at: "x" }), grading("t", 2, { done_at: "x" }), grading("t", 3)],
      scores: [
        score("t", 1, "g", 2),
        score("t", 1, "d", 5),
        { ...score("t", 1, "cite", null, "made up"), met: false },
        score("t", 2, "g", 2),
        score("t", 2, "d", 5),
        { ...score("t", 2, "cite", null), met: true },
        // Not done: doesn't count.
        { ...score("t", 3, "cite", null), met: true },
      ],
    };
    const r = teamResult(snap, "t");
    expect([...r.byCategory.keys()]).toEqual(["g", "d"]);
    expect(r.checks.get("cite")).toEqual({ met: 1, notMet: 1 });
    expect(fmtTally(r.checks.get("cite"))).toBe("Met by 1 of 2");
    expect(fmtTally(r.checks.get("ev"))).toBe("—");
    expect(fmtTally({ met: 0, notMet: 2 })).toBe("Not met (all 2)");
    expect(r.total).toBe(7);
    // 60% × 2/5 + 40% × 5/5.
    expect(r.percent).toBeCloseTo(64);
  });

  it("puts a requirement's verdicts and the notes in the spreadsheet, and the percentage", () => {
    const snap: ProjectSnapshot = {
      project: { id: "p", course_id: "c", title: "Demo Day", description: "", graders_per_team: 1, team_set_id: null, position: 0, released_at: null, created_at: "", updated_at: "" },
      categories: [g, d, cite, qs],
      gradings: [grading("t", 1, { done_at: "x", grader_name: "Will" })],
      scores: [
        score("t", 1, "g", 2, "Loose"),
        score("t", 1, "d", 5, "Clear"),
        { ...score("t", 1, "cite", null, "Source 12"), met: false },
        score("t", 1, "qs", null, "Q1 to Ada"),
      ],
    };
    const [head, row] = resultsRows(snap, [{ id: "t", name: "Team 1", members: [{ name: "Ada" }] }]);
    expect(head).toEqual([
      "Team",
      "Members",
      "Graded by",
      "Grounding",
      "Design",
      "No fabricated citation",
      "Total",
      "Out of",
      "Weighted %",
      "Reasons",
    ]);
    expect(row.slice(3, 9)).toEqual([2, 5, "Not met", 7, 10, 64]);
    expect(row[9]).toBe(
      "Will — Grounding 2: Loose; Design 5: Clear; No fabricated citation not met: Source 12; Questions asked: Q1 to Ada",
    );
  });

  it("shows students nothing judges-only, and a requirement's tally", () => {
    const r = releasedResult(cats, {
      graders: 1,
      scores: [
        { grader: 1, category_id: "g", score: 4, value: null, met: null, reason: "ok" },
        { grader: 1, category_id: "d", score: 5, value: null, met: null, reason: "ok" },
        { grader: 1, category_id: "cite", score: null, value: null, met: true, reason: "" },
        { grader: 1, category_id: "qs", score: null, value: null, met: null, reason: "secret" },
      ],
    });
    expect(r.categories.map((c) => c.category.id)).toEqual(["g", "d", "cite", "ev", "fb"]);
    expect(r.categories[2].tally).toEqual({ met: 1, notMet: 0 });
    expect(r.categories[0].weight).toBe(60);
    expect(r.percent).toBeCloseTo(88);
    expect(r.outOf).toBe(10);
  });
});

describe("the MG486 panel template", () => {
  const cats = panelCategories();

  it("has the syllabus's five criteria at 20% each, with Fail to Outstanding levels", () => {
    const criteria = cats.filter((c) => c.kind === "scale");
    expect(criteria.map((c) => c.name)).toEqual([
      "Framework application",
      "Grounding and provenance",
      "Honesty under uncertainty",
      "Robustness under questioning",
      "Design rationale and ethics",
    ]);
    expect(criteria.every((c) => c.weight === 20 && c.levels.every(Boolean) && c.guidance)).toBe(true);
    expect(criteria[1].levels[1]).toMatch(/^Pass:/);
  });

  it("has the six requirements, one fabricated citation capping grounding at Pass", () => {
    const checks = cats.filter((c) => c.kind === "check");
    expect(checks).toHaveLength(7);
    const capping = checks.filter((c) => c.cap_score !== null);
    expect(capping).toHaveLength(1);
    expect(capping[0]).toMatchObject({ name: "No fabricated or misattributed citation", cap_score: 2 });
    expect(cats.find((c) => c.id === capping[0].caps_category)?.name).toBe("Grounding and provenance");
  });

  it("has notes for the judges, all but the team's comments kept from students", () => {
    const notes = cats.filter((c) => c.kind === "note");
    expect(notes.map((c) => [c.name, c.staff_only])).toEqual([
      ["Questions asked, and who answered", true],
      ["Live news item", true],
      ["AI audit flags", true],
      ["Prize nomination", true],
      ["Comments for the team", false],
    ]);
  });

  it("is a rubric the editor accepts, for three judges", () => {
    expect(problemWith("Demo Day", 3, cats)).toBeNull();
    expect(TEMPLATES.find((t) => t.key === "panel")?.graders).toBe(3);
    expect(new Set(cats.map((c) => c.id)).size).toBe(cats.length);
  });

  it("won't save a cap with nothing to cap", () => {
    const broken = cats.map((c) => (c.cap_score !== null ? { ...c, caps_category: "gone" } : c));
    expect(problemWith("Demo Day", 3, broken)).toBe("No fabricated or misattributed citation: pick the score it caps");
    const heavy = cats.map((c, i) => (i === 0 ? { ...c, weight: 120 } : c));
    expect(problemWith("Demo Day", 3, heavy)).toBe("Framework application: a weight is 0 to 100%");
  });
});
