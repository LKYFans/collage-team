// Who counts as whose teammate, from the team log.
//
// Pinned here: two people are teammates on a team once they were on it at the
// same time for ten minutes in all, an open stint runs until now, each team
// shared counts once however it was split, and a team deleted since still
// counts. The weights rank repeats: more teams together, then more recent.

import { describe, expect, it } from "vitest";
import { MIN_TOGETHER_MS, pairKey, pairWeights, teammateHistory, type TeamStint } from "./teammateHistory";

const T0 = new Date("2026-10-01T12:00:00Z").getTime();
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const at = (ms: number) => new Date(T0 + ms);

function stint(studentId: string, teamId: string, from: number, to: number | null): TeamStint {
  return {
    studentId,
    teamId,
    teamName: teamId.toUpperCase(),
    setId: "set",
    setName: "Week 1 teams",
    joinedAt: at(from),
    leftAt: to === null ? null : at(to),
  };
}

const record = (stints: TeamStint[], a: string, b: string, now = at(30 * DAY)) =>
  teammateHistory(stints, now).pairs.get(pairKey(a, b));

describe("teammateHistory — the ten-minute rule", () => {
  it("counts a pair together for exactly ten minutes", () => {
    expect(MIN_TOGETHER_MS).toBe(10 * MIN);
    const r = record([stint("ana", "t1", 0, 10 * MIN), stint("ben", "t1", 0, 10 * MIN)], "ana", "ben");
    expect(r).toEqual({ times: 1, lastTogether: at(10 * MIN) });
  });

  it("does not count 9 minutes 59 seconds", () => {
    const r = record([stint("ana", "t1", 0, 10 * MIN - 1000), stint("ben", "t1", 0, 10 * MIN)], "ana", "ben");
    expect(r).toBeUndefined();
  });

  it("counts only the time they overlapped, not the time each was on the team", () => {
    // Ana on the team an hour, Ben arriving for the last 5 minutes of it.
    expect(record([stint("ana", "t1", 0, 60 * MIN), stint("ben", "t1", 55 * MIN, 2 * 60 * MIN)], "ana", "ben"))
      .toBeUndefined();
  });

  it("runs an open stint until now", () => {
    const stints = [stint("ana", "t1", 0, null), stint("ben", "t1", 0, null)];
    expect(teammateHistory(stints, at(9 * MIN)).pairs.size).toBe(0);
    expect(teammateHistory(stints, at(10 * MIN)).pairs.get(pairKey("ana", "ben"))).toEqual({
      times: 1,
      lastTogether: at(10 * MIN),
    });
  });

  it("adds up the stretches on one team: moved off and back, six minutes twice is twelve", () => {
    const stints = [
      stint("ana", "t1", 0, 6 * MIN),
      stint("ana", "t1", 30 * MIN, 36 * MIN),
      stint("ben", "t1", 0, null),
    ];
    expect(record(stints, "ana", "ben")).toEqual({ times: 1, lastTogether: at(36 * MIN) });
  });

  it("does not count the same time twice when two stints of one student overlap", () => {
    // The backfill can log an activity's hour inside a set's stretch on the same team.
    const stints = [
      stint("ana", "t1", 0, 6 * MIN),
      stint("ana", "t1", 0, 6 * MIN),
      stint("ben", "t1", 0, 6 * MIN),
    ];
    expect(record(stints, "ana", "ben")).toBeUndefined();
  });
});

describe("teammateHistory — teams", () => {
  it("counts each team shared once, and remembers the last time together", () => {
    const stints = [
      stint("ana", "t1", 0, DAY),
      stint("ben", "t1", 0, DAY),
      stint("ana", "t2", 7 * DAY, 9 * DAY),
      stint("ben", "t2", 7 * DAY, 8 * DAY),
    ];
    expect(record(stints, "ben", "ana")).toEqual({ times: 2, lastTogether: at(8 * DAY) });
  });

  it("keeps a team that has since been deleted: its stints end, and still count", () => {
    // What the log holds after the owner deletes team t1: both stints ended at the delete.
    const stints = [stint("ana", "gone", 0, 3 * DAY), stint("ben", "gone", 0, 3 * DAY)];
    expect(record(stints, "ana", "ben")).toEqual({ times: 1, lastTogether: at(3 * DAY) });
  });

  it("does not pair people on different teams at the same time", () => {
    const stints = [stint("ana", "t1", 0, DAY), stint("ben", "t2", 0, DAY)];
    expect(teammateHistory(stints, at(2 * DAY)).pairs.size).toBe(0);
  });
});

describe("teammateHistory — a student's teams", () => {
  it("lists the stints that counted, newest first, each with who was there during it", () => {
    const stints = [
      stint("ana", "t1", 0, 2 * DAY),
      stint("ben", "t1", 0, DAY),
      stint("cat", "t1", DAY, 2 * DAY),
      stint("ana", "t2", 3 * DAY, null),
      stint("dev", "t2", 3 * DAY, null),
      // A minute on a third team makes nobody a teammate.
      stint("ana", "t3", 2 * DAY, 2 * DAY + MIN),
      stint("eve", "t3", 2 * DAY, 2 * DAY + MIN),
    ];
    const ana = teammateHistory(stints, at(4 * DAY)).stintsOf.get("ana") ?? [];
    expect(ana.map((l) => [l.stint.teamId, [...l.with].sort()])).toEqual([
      ["t2", ["dev"]],
      ["t1", ["ben", "cat"]],
    ]);
  });

  it("names only the teammates who were on the team during that stretch", () => {
    const stints = [
      stint("ana", "t1", 0, DAY),
      stint("ana", "t1", 3 * DAY, 4 * DAY),
      stint("ben", "t1", 0, 4 * DAY),
      stint("cat", "t1", 2 * DAY, 4 * DAY),
    ];
    const ana = teammateHistory(stints, at(5 * DAY)).stintsOf.get("ana") ?? [];
    expect(ana.map((l) => [l.stint.joinedAt, [...l.with].sort()])).toEqual([
      [at(3 * DAY), ["ben", "cat"]],
      [at(0), ["ben"]],
    ]);
  });

  it("has nothing for a student who has not been anyone's teammate", () => {
    const h = teammateHistory([stint("ana", "t1", 0, DAY)], at(2 * DAY));
    expect(h.stintsOf.get("ana")).toBeUndefined();
  });
});

describe("pairWeights", () => {
  const now = at(60 * DAY);
  const weights = (stints: TeamStint[]) => pairWeights(teammateHistory(stints, now), now);

  it("never weighs a repeat under 1", () => {
    const w = weights([stint("ana", "t1", 0, DAY), stint("ben", "t1", 0, DAY)]);
    expect(w.get(pairKey("ana", "ben"))).toBeGreaterThanOrEqual(1);
  });

  it("weighs a pair together more recently more", () => {
    const w = weights([
      stint("ana", "t1", 0, DAY),
      stint("ben", "t1", 0, DAY),
      stint("cat", "t2", 50 * DAY, 51 * DAY),
      stint("dev", "t2", 50 * DAY, 51 * DAY),
    ]);
    expect(w.get(pairKey("cat", "dev"))).toBeGreaterThan(w.get(pairKey("ana", "ben")) as number);
  });

  it("weighs two teams together over one, even when the one was more recent", () => {
    const w = weights([
      stint("ana", "t1", 0, DAY),
      stint("ben", "t1", 0, DAY),
      stint("ana", "t2", DAY, 2 * DAY),
      stint("ben", "t2", DAY, 2 * DAY),
      stint("cat", "t3", 59 * DAY, null),
      stint("dev", "t3", 59 * DAY, null),
    ]);
    expect(w.get(pairKey("ana", "ben"))).toBeGreaterThan(w.get(pairKey("cat", "dev")) as number);
  });
});
