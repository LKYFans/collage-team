// The Assignments list's week headings: which week is "This week", which is
// "Last week", and the rest by number.
//
// "This week" has to mean the week the course is in. It used to go to the
// newest week a student could see, which is wrong as soon as an instructor
// posts next week's work early (Week 8 became "This week" while Week 7 was
// running) or stops posting (a Week 5 from a month ago stayed "This week").

import type { Activity } from "@/checkins/types";

/** What grouping reads from an assignment. Assignment satisfies it. */
export interface WeekItem {
  activity: Pick<Activity, "week" | "position" | "dates_label" | "due_at" | "individual_due_at" | "team_due_at">;
}

export interface WeekGroup<T extends WeekItem> {
  key: string;
  label: string;
  dates: string;
  items: T[];
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The week the course is in at `now`.
 *
 * The instructor's live week, when one is set: that is the course saying which
 * week is running. Without one, the week whose deadline is nearest to `now`,
 * as long as that deadline is within a week either side. During term some
 * week's deadline is always that close; before the first week or well after
 * the last, none is, and no week is called "this week". Null then.
 */
export function currentWeek(list: WeekItem[], liveWeek: number | null | undefined, now: number): number | null {
  if (liveWeek != null) return liveWeek;

  let best: { week: number; distance: number; upcoming: boolean } | null = null;
  for (const { activity } of list) {
    if (activity.week == null) continue;
    for (const due of [activity.due_at, activity.individual_due_at, activity.team_due_at]) {
      const at = due ? Date.parse(due) : NaN;
      if (Number.isNaN(at)) continue;
      const distance = Math.abs(at - now);
      if (distance > WEEK_MS) continue;
      const upcoming = at >= now;
      // Equally near: the deadline still ahead is the one being worked on.
      if (!best || distance < best.distance || (distance === best.distance && upcoming && !best.upcoming)) {
        best = { week: activity.week, distance, upcoming };
      }
    }
  }
  return best?.week ?? null;
}

/**
 * Newest week first, undated last. The week the course is in (currentWeek) is
 * "This week" and the one before it "Last week", each with its number in the
 * dates line; every other week is "Week N". A week posted ahead of time sits
 * above "This week" under its own number.
 */
export function groupByWeek<T extends WeekItem>(
  list: T[],
  liveWeek: number | null | undefined,
  now: number,
): WeekGroup<T>[] {
  const buckets = new Map<number | null, T[]>();
  for (const a of list) {
    const bucket = buckets.get(a.activity.week);
    if (bucket) bucket.push(a);
    else buckets.set(a.activity.week, [a]);
  }

  const keys = [...buckets.keys()].sort((x, y) => {
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x;
  });

  const current = currentWeek(list, liveWeek, now);

  return keys.map((week) => {
    const items = (buckets.get(week) ?? []).slice().sort((p, q) => p.activity.position - q.activity.position);
    const named =
      week === null || current === null ? null : week === current ? "This week" : week === current - 1 ? "Last week" : null;
    const weekLabel = week === null ? "Undated" : `Week ${week}`;
    const range = items.find((it) => it.activity.dates_label)?.activity.dates_label ?? null;
    const parts: string[] = [];
    if (named) parts.push(weekLabel);
    if (range) parts.push(range);
    return {
      key: week === null ? "none" : String(week),
      label: named ?? weekLabel,
      dates: parts.join(" · "),
      items,
    };
  });
}
