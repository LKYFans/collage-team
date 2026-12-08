// The course as the screens get it from the database: its own-evidence target
// is the course's (progress_terms), and a course that sets none has none.

import { describe, expect, it } from "vitest";
import { courseOf, type CourseRow, type ProgressTermRow } from "./rows";

const course: CourseRow = { id: "c1", name: "Digital Innovation", code: "MG486", current_team_set_id: null };
const term = (own_evidence_share: ProgressTermRow["own_evidence_share"]): ProgressTermRow => ({
  course_id: "c1",
  week1_starts_on: "2027-01-11",
  own_evidence_share,
});
const NOW = "2027-02-01T12:00:00Z";

describe("courseOf: the course's targets", () => {
  it("carries the course's own-evidence share", () => {
    expect(courseOf(course, term(0.25), [], NOW).targets).toEqual({ ownEvidenceShare: 0.25 });
  });

  it("reads a share that arrives as text (Postgres numeric) as a number", () => {
    expect(courseOf(course, term("0.25"), [], NOW).targets).toEqual({ ownEvidenceShare: 0.25 });
  });

  it("has no targets when the course sets none, or has no term row", () => {
    expect(courseOf(course, term(null), [], NOW)).not.toHaveProperty("targets");
    expect(courseOf(course, null, [], NOW)).not.toHaveProperty("targets");
  });
});
