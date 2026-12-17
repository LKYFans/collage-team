// A quiz started from a PDF: the live import's drafts, as quiz questions.

import { describe, expect, it } from "vitest";
import { blankQuestion, type DraftQuestion } from "../live/draft";
import { blankDraft } from "@/quiz/model";
import { fromLive, untouched, withImported } from "./fromLive";

const live = (patch: Partial<DraftQuestion>): DraftQuestion => ({
  ...blankQuestion(),
  stem: "Q?",
  ...patch,
});

describe("questions imported from a PDF", () => {
  it("keep their key in the quiz's shape, kind by kind", () => {
    expect(
      fromLive(
        live({
          id: "1",
          kind: "mc",
          options: ["a", "b"],
          correct: 1,
          explanation: "why",
        }),
      ),
    ).toMatchObject({
      id: "1",
      kind: "mc",
      prompt: "Q?",
      options: ["a", "b"],
      correct: [1],
      explanation: "why",
      points: "1",
    });
    expect(
      fromLive(live({ kind: "mc", options: ["a", "b"], correct: null }))
        .correct,
    ).toEqual([]);
    expect(
      fromLive(
        live({ kind: "multi", options: ["a", "b", "c"], corrects: [0, 2] }),
      ).correct,
    ).toEqual([0, 2]);
    expect(
      fromLive(
        live({
          kind: "number",
          options: [],
          answer: "9.8",
          tolerance: "0.1",
          unit: "m/s²",
        }),
      ),
    ).toMatchObject({
      options: [],
      answer: "9.8",
      tolerance: "0.1",
      unit: "m/s²",
    });
    expect(
      fromLive(live({ kind: "expression", options: [], accept: ["F/2"] }))
        .accept,
    ).toEqual(["F/2"]);
  });

  it("carry their figure and where they came from", () => {
    const d = fromLive(
      live({
        figure_path: "A/live-x.png",
        source: { page: 3, needsPick: true, note: "unsure" },
      }),
    );
    expect(d.figure_path).toBe("A/live-x.png");
    expect(d.source).toEqual({ page: 3, needsPick: true, note: "unsure" });
  });

  it("replace the blank question a new quiz opens with, and nothing else", () => {
    const blank = blankDraft();
    const started = { ...blankDraft(), prompt: "Mine" };
    expect(untouched(blank)).toBe(true);
    expect(untouched(started)).toBe(false);
    const out = withImported([blank, started], [live({ id: "imp" })]);
    expect(out.map((d) => d.id)).toEqual([started.id, "imp"]);
  });
});
