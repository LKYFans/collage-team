import { describe, expect, it } from "vitest";
import { activeFrom } from "@/buckets/active";
import { BUCKETS } from "@/buckets/registry";
import {
  deltaLabel,
  draftRange,
  IDLE_MS,
  MAX_WAIT_MS,
  notesAt,
  saveDueAt,
  saveLine,
  sessions,
  summaryRows,
  timeline,
  wordCount,
  workHistoryOn,
  workspaceOn,
  worthSaving,
} from "./model";
import type { DraftStamp, WorkNote } from "./types";

const at = (min: number) =>
  new Date(Date.UTC(2026, 11, 14, 15, 0) + min * 60_000).toISOString();
const d = (n: number, min: number, words: number): DraftStamp => ({
  n,
  created_at: at(min),
  words,
});
const note = (id: string, min: number, draft_n: number | null): WorkNote => ({
  id,
  activity_id: "a",
  student_id: "s",
  body: id,
  color: "yellow",
  draft_n,
  created_at: at(min),
});

describe("when a draft is saved", () => {
  it("waits for a pause in typing", () => {
    expect(saveDueAt(10_000, 9_000)).toBe(10_000 + IDLE_MS);
  });

  it("but not longer than the longest wait, however fast the typing", () => {
    expect(saveDueAt(100_000, 60_000)).toBe(60_000 + MAX_WAIT_MS);
    expect(IDLE_MS).toBeLessThan(MAX_WAIT_MS);
  });

  it("keeps only text that is new", () => {
    expect(worthSaving("a", null)).toBe(true);
    expect(worthSaving("a", "a")).toBe(false);
    expect(worthSaving("ab", "a")).toBe(true);
  });

  it("doesn't keep an empty box as a first draft, but does keep clearing one", () => {
    expect(worthSaving("", null)).toBe(false);
    expect(worthSaving("  \n", null)).toBe(false);
    expect(worthSaving("", "something")).toBe(true);
  });
});

describe("the save line", () => {
  it("says what was kept", () => {
    expect(saveLine({ kind: "saved", n: 7 }, 7)).toBe(
      "Saved · draft 7 · every change is kept",
    );
    expect(saveLine({ kind: "idle" }, 3)).toBe(
      "Saved · draft 3 · every change is kept",
    );
    expect(saveLine({ kind: "idle" }, null)).toBe(
      "Every change you make is kept as a draft",
    );
  });

  it("says when it's still saving, or couldn't", () => {
    expect(saveLine({ kind: "waiting" }, 3)).toBe("Saving…");
    expect(saveLine({ kind: "saving" }, 3)).toBe("Saving…");
    expect(saveLine({ kind: "error", message: "It's switched off." }, 3)).toBe(
      "Not saved: It's switched off.",
    );
  });
});

describe("drafts over time", () => {
  it("counts words as the database does", () => {
    expect(wordCount("")).toBe(0);
    expect(wordCount("  one two\n three ")).toBe(3);
  });

  it("groups drafts into sittings, a long break starting the next", () => {
    const s = sessions([d(1, 0, 5), d(2, 10, 12), d(3, 39, 10), d(4, 120, 30)]);
    expect(s.map((x) => [x.from, x.to, x.words, x.delta])).toEqual([
      [1, 3, 10, 10],
      [4, 4, 30, 20],
    ]);
    expect(s[0].start).toBe(at(0));
    expect(s[0].end).toBe(at(39));
  });

  it("measures a break from the last draft, not the first", () => {
    expect(sessions([d(1, 0, 1), d(2, 25, 2), d(3, 50, 3)]).length).toBe(1);
    expect(sessions([d(1, 0, 1), d(2, 31, 2)]).length).toBe(2);
  });

  it("has nothing for no drafts", () => {
    expect(sessions([])).toEqual([]);
    expect(timeline([], [])).toEqual([]);
  });

  it("puts sittings and notes together, oldest first, by day", () => {
    const t = timeline(
      [d(1, 0, 5), d(2, 5, 8), d(3, 24 * 60, 9)],
      [note("idea", 3, 1), note("later", 24 * 60 + 1, 3)],
    );
    expect(t.length).toBe(2);
    expect(t[0].items.map((i) => i.kind)).toEqual(["session", "note"]);
    expect(
      t[1].items.map((i) => (i.kind === "note" ? i.note.body : i.session.from)),
    ).toEqual([3, "later"]);
    expect(t[0].day).not.toBe(t[1].day);
  });

  it("labels changes and ranges", () => {
    expect(deltaLabel(12)).toBe("+12 words");
    expect(deltaLabel(-1)).toBe("−1 word");
    expect(deltaLabel(0)).toBe("same length");
    expect(draftRange({ from: 4, to: 4 })).toBe("Draft 4");
    expect(draftRange({ from: 4, to: 9 })).toBe("Drafts 4–9");
  });

  it("finds the notes written beside a draft", () => {
    const ns = [
      note("a", 0, null),
      note("b", 1, 2),
      note("c", 2, 2),
      note("d", 3, 3),
    ];
    expect(notesAt(ns, 2).map((n) => n.id)).toEqual(["b", "c"]);
    expect(notesAt(ns, 1)).toEqual([]);
  });
});

describe("the staff summary", () => {
  it("lists every student on the roster in order, with none for no work", () => {
    const rows = summaryRows(
      [{ id: "s1" }, { id: "s2" }, { id: "s3" }],
      [
        {
          student_id: "s3",
          drafts: 4,
          notes: 1,
          first_at: at(0),
          last_at: at(9),
        },
        {
          student_id: "gone",
          drafts: 2,
          notes: 0,
          first_at: at(0),
          last_at: at(1),
        },
      ],
    );
    expect(
      rows.map((r) => [r.student.id, r.drafts, r.notes, r.last_at]),
    ).toEqual([
      ["s1", 0, 0, null],
      ["s2", 0, 0, null],
      ["s3", 4, 1, at(9)],
    ]);
  });
});

describe("where the work space shows", () => {
  const all = activeFrom(
    BUCKETS.map((b) => ({ bucket_id: b.id, enabled: true })),
  );
  const without = (off: string) =>
    activeFrom(
      BUCKETS.map((b) => ({ bucket_id: b.id, enabled: b.id !== off })),
    );

  it("is a student's own answer, in a class with the bucket", () => {
    expect(workspaceOn("indiv", all)).toBe(true);
    expect(workspaceOn("team", all)).toBe(false);
    expect(workspaceOn("indiv", without("on_platform_work"))).toBe(false);
    // It needs Assignments: off with it.
    expect(workspaceOn("indiv", without("assignments"))).toBe(false);
    // A class whose switches can't be read is as before the bucket existed.
    expect(workspaceOn("indiv", undefined)).toBe(false);
  });

  it("shows staff the same answers: an assignment's individual half", () => {
    expect(workHistoryOn("assignment", false, all)).toBe(true);
    expect(workHistoryOn("challenge", false, all)).toBe(true);
    expect(workHistoryOn("assignment", true, all)).toBe(false);
    expect(workHistoryOn("live", false, all)).toBe(false);
    expect(workHistoryOn("teameval", false, all)).toBe(false);
    expect(
      workHistoryOn("assignment", false, without("on_platform_work")),
    ).toBe(false);
    expect(workHistoryOn("assignment", false, undefined)).toBe(false);
  });
});
