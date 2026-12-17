import { describe, expect, it } from "vitest";
import { activeFrom } from "./active";
import { describeRecorded } from "./recordedUnder";
import { BUCKETS } from "./registry";

const without = (...off: string[]) =>
  activeFrom(BUCKETS.map((b) => ({ bucket_id: b.id, enabled: !off.includes(b.id) })));

describe("what a delete takes with it, in words", () => {
  const rows = [
    { source: "check_ins", n: 1 },
    { source: "check_in_results", n: 2 },
    { source: "live_questions", n: 2 },
    { source: "live_state", n: 1 },
    { source: "rubric_items", n: 1 },
  ];

  it("groups the tables into the basics and buckets", () => {
    expect(describeRecorded(rows, without())).toBe(
      "Also deleted with it: 3 records in the gradebook and attendance, 1 record in Assignments, 3 records in Live questions.",
    );
  });

  it("says when some of it is in a bucket that is off", () => {
    expect(describeRecorded(rows, without("live_questions"))).toContain(
      "3 records in Live questions (switched off for this class, so on no screen)",
    );
  });

  it("counts a table it doesn't know, rather than leaving it out", () => {
    expect(describeRecorded([{ source: "new_table", n: 4 }], without(), "them")).toBe(
      "Also deleted with them: 4 records elsewhere.",
    );
  });

  it("says nothing when nothing is recorded", () => {
    expect(describeRecorded([], without())).toBeNull();
  });
});
