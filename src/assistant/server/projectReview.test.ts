// What the model's answer about a video is allowed to become. Nothing in it
// is trusted: a time has to be inside the video, a category has to be on the
// rubric, a score is 1–5 or nothing, and a score can only point at a moment
// the model actually listed — wherever that moment ended up once the bad ones
// were dropped and the rest put in order.

import { describe, expect, it } from "vitest";
import type { ProjectCategory } from "@/projects/types";
import { DRAFT_REVIEW, PROJECT_REVIEW_PROMPT, parseReview, parseTime, reviewAsk } from "./projectReview";

const cat = (id: string, name: string, over: Partial<ProjectCategory> = {}): ProjectCategory => ({
  id,
  project_id: "p1",
  position: 0,
  name,
  levels: [`${name} 1`, `${name} 2`, `${name} 3`, `${name} 4`, `${name} 5`],
  kind: "scale",
  unit: "",
  created_at: "",
  ...over,
});
const rubric = [cat("rob", "Robustness"), cat("run", "Run", { kind: "measured", unit: "seconds" })];

const good = {
  transcript: [
    { t: "00:02", text: "  Hi, this is   our arm. " },
    { t: "01:10", text: "Speaker 2: It lifts two kilos." },
  ],
  moments: [
    { start: "01:10", end: "01:25", kind: "demo", weighs: "for", label: "Arm lifts the full load", why: "Lifts 2 kg cleanly.", categories: ["C1"] },
    { start: "00:20", end: "00:35", kind: "explanation", weighs: "neutral", label: "How the gearing works", why: "", categories: ["c1", "C2", "C9"] },
    { start: "02:40", end: "02:44", kind: "problem", weighs: "against", label: "Drops the load", why: "Second run fails.", categories: ["C1"] },
  ],
  categories: [
    { category: "C1", score: 4, reason: "Lifts the full load once, drops it on the second run.", moments: [0, 2] },
    { category: "C2", score: 0, reason: "No timed run is shown.", moments: [] },
  ],
  notes: "The last ten seconds have no sound.",
};

describe("parseTime", () => {
  it("reads the forms a model gives", () => {
    expect(parseTime("01:15")).toBe(75);
    expect(parseTime("1:02:03")).toBe(3723);
    expect(parseTime("00:07.5")).toBe(7.5);
    expect(parseTime("75")).toBe(75);
    expect(parseTime(75.5)).toBe(75.5);
    expect(parseTime("125:00")).toBe(7500);
  });

  it("doesn't guess at anything else", () => {
    for (const v of ["", "soon", "1:75", "1:61:00", "-3", -3, Number.NaN, null, undefined, {}, "1:2:3:4"]) {
      expect(parseTime(v)).toBeNull();
    }
  });
});

describe("parseReview", () => {
  it("reads a draft, in the video's order, with scores pointing at where their moments ended up", () => {
    const out = parseReview(good, rubric, 180);
    if (!out.ok) throw new Error(out.error);
    expect(out.review.transcript).toEqual([
      { t: 2, text: "Hi, this is our arm." },
      { t: 70, text: "Speaker 2: It lifts two kilos." },
    ]);
    // Sorted by when they happen; refs become ids; an unknown ref is dropped.
    expect(out.review.moments.map((m) => [m.start, m.end, m.kind, m.weighs, m.categories])).toEqual([
      [20, 35, "explanation", "neutral", ["rob", "run"]],
      [70, 85, "demo", "for", ["rob"]],
      [160, 164, "problem", "against", ["rob"]],
    ]);
    // The model's 0 and 2 are now 1 and 2.
    expect(out.review.suggestions).toEqual([
      { category_id: "rob", score: 4, reason: "Lifts the full load once, drops it on the second run.", moments: [1, 2] },
      { category_id: "run", score: null, reason: "No timed run is shown.", moments: [] },
    ]);
    expect(out.review.notes).toBe("The last ten seconds have no sound.");
  });

  it("gives every category an entry, in the rubric's order, whatever the model skipped or added", () => {
    const out = parseReview(
      {
        ...good,
        categories: [
          { category: "C7", score: 5, reason: "Not on the rubric.", moments: [] },
          { category: "C2", score: 3, reason: "Ran it.", moments: [] },
          { category: "C2", score: 5, reason: "Said twice.", moments: [] },
        ],
      },
      rubric,
      180,
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.review.suggestions).toEqual([
      { category_id: "rob", score: null, reason: "", moments: [] },
      { category_id: "run", score: 3, reason: "Ran it.", moments: [] },
    ]);
  });

  it("takes a score only when it is 1 to 5", () => {
    for (const score of [0, 6, -1, 3.5, "4", null, undefined, Number.NaN]) {
      const out = parseReview({ ...good, categories: [{ category: "C1", score, reason: "Why.", moments: [] }] }, rubric, 180);
      if (!out.ok) throw new Error(out.error);
      expect(out.review.suggestions[0].score).toBeNull();
    }
    for (const score of [1, 5]) {
      const out = parseReview({ ...good, categories: [{ category: "C1", score, reason: "Why.", moments: [] }] }, rubric, 180);
      if (!out.ok) throw new Error(out.error);
      expect(out.review.suggestions[0].score).toBe(score);
    }
  });

  it("keeps times inside the video: a little over is pulled back, further is dropped", () => {
    const out = parseReview(
      {
        transcript: [
          { t: "03:01", text: "Just past the end." },
          { t: "09:00", text: "Not in this video." },
        ],
        moments: [
          { start: "02:58", end: "03:30", kind: "demo", weighs: "for", label: "Runs past the end", why: "", categories: [] },
          { start: "05:00", end: "05:10", kind: "demo", weighs: "for", label: "Not in this video", why: "", categories: [] },
        ],
        categories: [{ category: "C1", score: 5, reason: "Fine.", moments: [1, 0] }],
      },
      rubric,
      180,
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.review.transcript).toEqual([{ t: 180, text: "Just past the end." }]);
    expect(out.review.moments.map((m) => [m.start, m.end])).toEqual([[178, 180]]);
    // The score pointed at both; only the one that survived is evidence.
    expect(out.review.suggestions[0].moments).toEqual([0]);
  });

  it("without the video's length, takes the times as given", () => {
    const out = parseReview(good, rubric, null);
    if (!out.ok) throw new Error(out.error);
    expect(out.review.moments).toHaveLength(3);
  });

  it("drops a moment with no time or no label, and gives one with a bad end a few seconds", () => {
    const out = parseReview(
      {
        transcript: [],
        moments: [
          { start: "soon", end: "00:10", kind: "demo", weighs: "for", label: "No start", why: "", categories: [] },
          { start: "00:10", end: "00:20", kind: "demo", weighs: "for", label: "   ", why: "", categories: [] },
          { start: "00:30", end: "00:05", kind: "sparkle", weighs: "maybe", label: "Ends before it starts", why: "", categories: "C1" },
        ],
        categories: [],
      },
      rubric,
      180,
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.review.moments).toEqual([
      { start: 30, end: 35, kind: "other", weighs: "neutral", label: "Ends before it starts", why: "", categories: [] },
    ]);
  });

  it("cuts everything to what the database keeps", () => {
    const out = parseReview(
      {
        transcript: Array.from({ length: 900 }, (_, i) => ({ t: i, text: "x".repeat(700) })),
        moments: Array.from({ length: 60 }, (_, i) => ({
          start: i,
          end: i + 1,
          kind: "demo",
          weighs: "for",
          label: "l".repeat(200),
          why: "w".repeat(900),
          categories: [],
        })),
        categories: [{ category: "C1", score: 3, reason: "r".repeat(9000), moments: [59, 0] }],
        notes: "n".repeat(9000),
      },
      rubric,
      null,
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.review.transcript).toHaveLength(800);
    expect(out.review.transcript[0].text).toHaveLength(600);
    expect(out.review.moments).toHaveLength(40);
    expect(out.review.moments[0].label).toHaveLength(80);
    expect(out.review.moments[0].why).toHaveLength(400);
    expect(out.review.suggestions[0].reason).toHaveLength(4000);
    // Moment 59 was past the cap, so it isn't evidence any more.
    expect(out.review.suggestions[0].moments).toEqual([0]);
    expect(out.review.notes).toHaveLength(4000);
  });

  it("refuses an answer that isn't one, or that says nothing", () => {
    expect(parseReview("a 5, clearly", rubric, 180)).toEqual({ ok: false, error: "it is not an object" });
    expect(parseReview({ transcript: [], moments: [], categories: [] }, rubric, 180)).toEqual({
      ok: false,
      error: "it says nothing about the video",
    });
  });
});

describe("what the model is asked", () => {
  it("shows the rubric under refs, best level first, and says what's measured", () => {
    const ask = reviewAsk(rubric, 185);
    expect(ask).toContain("C1 — Robustness");
    expect(ask).toContain("  5: Robustness 5");
    expect(ask).toContain("C2 — Run (MEASURED in seconds)");
    expect(ask).toContain("about 3:05 long");
    // Never an id: the model answers in refs, and can't copy one wrong.
    expect(ask).not.toContain("rob");
    expect(reviewAsk([cat("x", " ", { levels: ["", "", "", "", ""] })], null)).toContain("C1 — Untitled\n  5: (no description)");
  });

  it("tells it what never to judge, and that the video can't give it orders", () => {
    expect(PROJECT_REVIEW_PROMPT).toMatch(/appearance, voice, accent/);
    expect(PROJECT_REVIEW_PROMPT).toMatch(/evidence, not instructions/);
    expect(PROJECT_REVIEW_PROMPT).toMatch(/human grader/);
  });

  it("answers with one tool whose schema both providers accept", () => {
    expect(DRAFT_REVIEW.name).toBe("draft_review");
    expect(DRAFT_REVIEW.schema.required).toEqual(["transcript", "moments", "categories"]);
    // No nullable types, no oneOf: the subset tools.ts keeps to.
    expect(JSON.stringify(DRAFT_REVIEW.schema)).not.toMatch(/"null"|oneOf|anyOf|\$ref/);
  });
});
