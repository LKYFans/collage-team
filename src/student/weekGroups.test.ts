// "This week" on the student's Assignments list is the week the course is in:
// the instructor's live week, else the week whose deadline is nearest today.
// Never simply the newest week the student can see.

import { describe, expect, it } from "vitest";
import { currentWeek, groupByWeek, type WeekItem } from "./weekGroups";

/** One activity in `week`, due at `due` (ISO), optionally with its date range. */
function act(week: number | null, due: string | null, dates: string | null = null, position = 0): WeekItem {
  return {
    activity: { week, position, dates_label: dates, due_at: due, individual_due_at: null, team_due_at: null },
  };
}

// MG486 on the dev database: a deadline every Tuesday or Thursday, weeks 1-8.
const TERM = [
  act(1, "2026-10-27T09:00:00Z"),
  act(2, "2026-11-03T09:00:00Z"),
  act(3, "2026-11-10T09:00:00Z"),
  act(4, "2026-11-17T09:00:00Z"),
  act(5, "2026-11-24T09:00:00Z"),
  act(6, "2026-12-01T09:00:00Z", "Nov 30–Dec 4"),
  act(7, "2026-12-10T09:00:00Z", "Dec 7–11"),
  act(8, "2026-12-15T09:00:00Z", "Dec 14–18"),
];
const WED_DEC_9 = Date.parse("2026-12-09T12:00:00Z");

const labels = (groups: { label: string }[]) => groups.map((g) => g.label);

describe("the week the course is in", () => {
  it("is the live week when the instructor has set one", () => {
    expect(currentWeek(TERM, 5, WED_DEC_9)).toBe(5);
  });

  it("is otherwise the week whose deadline is nearest today", () => {
    expect(currentWeek(TERM, null, WED_DEC_9)).toBe(7);
    // Sunday 13 Dec: Week 8's Tuesday deadline is now nearer than Week 7's Thursday one.
    expect(currentWeek(TERM, null, Date.parse("2026-12-13T12:00:00Z"))).toBe(8);
  });

  it("is no week before term or well after it", () => {
    expect(currentWeek(TERM, null, Date.parse("2026-10-01T12:00:00Z"))).toBeNull();
    expect(currentWeek(TERM, null, Date.parse("2027-02-01T12:00:00Z"))).toBeNull();
  });

  it("ignores undated activities and deadlines it can't read", () => {
    expect(currentWeek([act(null, "2026-12-09T09:00:00Z"), act(3, "not a date"), act(4, null)], null, WED_DEC_9)).toBeNull();
  });

  it("counts the per-half deadlines too", () => {
    const teamOnly: WeekItem = {
      activity: { week: 6, position: 0, dates_label: null, due_at: null, individual_due_at: null, team_due_at: "2026-12-08T17:00:00Z" },
    };
    expect(currentWeek([teamOnly], null, WED_DEC_9)).toBe(6);
  });
});

describe("week headings", () => {
  it("puts This week on the live week, not on a week posted early", () => {
    // The instructor has opened Week 8 ahead of time; Week 7 is running.
    const groups = groupByWeek(TERM, 7, WED_DEC_9);
    expect(labels(groups).slice(0, 4)).toEqual(["Week 8", "This week", "Last week", "Week 5"]);
    expect(groups[1].dates).toBe("Week 7 · Dec 7–11");
    expect(groups[2].dates).toBe("Week 6 · Nov 30–Dec 4");
    expect(groups[0].dates).toBe("Dec 14–18");
  });

  it("doesn't call an old week This week when nothing newer is posted", () => {
    // Weeks 1-5 visible, Week 7 live: the newest visible week is a fortnight old.
    const groups = groupByWeek(TERM.slice(0, 5), 7, WED_DEC_9);
    expect(labels(groups)).toEqual(["Week 5", "Week 4", "Week 3", "Week 2", "Week 1"]);
    expect(groups[0].dates).toBe("");
  });

  it("falls back to today's date when no week is live", () => {
    expect(labels(groupByWeek(TERM, null, WED_DEC_9)).slice(0, 3)).toEqual(["Week 8", "This week", "Last week"]);
  });

  it("names no week after term", () => {
    expect(labels(groupByWeek(TERM, null, Date.parse("2027-02-01T12:00:00Z")))[0]).toBe("Week 8");
    expect(labels(groupByWeek(TERM, null, Date.parse("2027-02-01T12:00:00Z")))).not.toContain("This week");
  });

  it("keeps newest first, undated last, and each week's activities in their order", () => {
    const list = [act(2, null, null, 1), act(null, null), act(3, null), act(2, null, null, 0)];
    const groups = groupByWeek(list, 3, WED_DEC_9);
    expect(groups.map((g) => g.key)).toEqual(["3", "2", "none"]);
    expect(labels(groups)).toEqual(["This week", "Last week", "Undated"]);
    expect(groups[1].items.map((i) => i.activity.position)).toEqual([0, 1]);
  });
});
