// Students choosing their own teams (0075): how many teams and seats an
// instructor's one number comes to, and when a set is open to choose on. What
// a student may do on one is the database's to say (supabase/tests/0075).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { picksOpen, planSeats, whenPast } from "./picks";

describe("planSeats", () => {
  it("makes enough teams for a size, counting each section on its own", () => {
    expect(planSeats([5], { by: "size", size: 2 })).toEqual({ size: 2, teams: 3 });
    expect(planSeats([5, 4], { by: "size", size: 3 })).toEqual({ size: 3, teams: 4 });
  });

  it("gives a number of teams the fewest seats that hold everyone", () => {
    expect(planSeats([5], { by: "teams", teams: 2 })).toEqual({ size: 3, teams: 2 });
    // Three teams for sections of 5 and 4: at four each the five need two, the four one.
    expect(planSeats([5, 4], { by: "teams", teams: 3 })).toEqual({ size: 4, teams: 3 });
    // More teams than people is still that many teams.
    expect(planSeats([2], { by: "teams", teams: 5 })).toEqual({ size: 1, teams: 5 });
  });

  it("never makes fewer teams than there are sections", () => {
    expect(planSeats([5, 4], { by: "teams", teams: 1 })).toEqual({ size: 5, teams: 2 });
  });
});

describe("picksOpen", () => {
  const now = new Date("2027-01-05T17:00:00Z");
  it("is open until its time, or until it is closed", () => {
    expect(picksOpen({ picking: "open", picks_close_at: null }, now)).toBe(true);
    expect(picksOpen({ picking: "open", picks_close_at: "2027-01-05T17:00:01Z" }, now)).toBe(true);
    expect(picksOpen({ picking: "open", picks_close_at: "2027-01-05T17:00:00Z" }, now)).toBe(false);
    expect(picksOpen({ picking: "closed", picks_close_at: null }, now)).toBe(false);
  });
  it("is not open for a set the instructor forms, or on a database without 0075", () => {
    expect(picksOpen({ picking: "staff" }, now)).toBe(false);
    expect(picksOpen({}, now)).toBe(false);
  });
});

describe("whenPast", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2027-01-05T16:00:00Z") }));
  afterEach(() => vi.useRealTimers());

  it("runs once the time has passed, unless it is stopped first", () => {
    const run = vi.fn();
    whenPast("2027-01-05T17:00:00Z", run);
    vi.advanceTimersByTime(60 * 60_000 - 1);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(run).toHaveBeenCalledTimes(1);
    whenPast("2027-01-05T19:00:00Z", run)();
    vi.advanceTimersByTime(3 * 60 * 60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not run at once for a time further off than a timer can hold", () => {
    const run = vi.fn();
    whenPast("2027-06-05T17:00:00Z", run);
    vi.advanceTimersByTime(60_000);
    expect(run).not.toHaveBeenCalled();
  });
});
