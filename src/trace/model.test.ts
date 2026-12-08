import { describe, expect, it } from "vitest";
import { checkpointStatus, chipLabel, sortEntries, weekOf } from "./model";

describe("weekOf", () => {
  it("counts teaching weeks from the Monday of week 1", () => {
    expect(weekOf("2027-01-11", "2027-01-11T00:00:00Z")).toBe(1);
    expect(weekOf("2027-01-11", "2027-01-17T23:59:59Z")).toBe(1);
    expect(weekOf("2027-01-11", "2027-01-18T00:00:00Z")).toBe(2);
    expect(weekOf("2027-01-11", "2027-02-22T10:14:00Z")).toBe(7);
    expect(weekOf("2027-01-11", "2027-03-24T14:00:00Z")).toBe(11);
    expect(weekOf("2027-01-11", "2027-01-10T12:00:00Z")).toBe(0);
  });
});

describe("checkpointStatus", () => {
  const due = "2027-03-05T23:59:00Z";
  it("done on or before the deadline is done; after it, late", () => {
    expect(checkpointStatus(due, "2027-03-05T20:00:00Z", "2027-03-10T00:00:00Z")).toBe("done");
    expect(checkpointStatus(due, due, "2027-03-10T00:00:00Z")).toBe("done");
    expect(checkpointStatus(due, "2027-03-06T09:00:00Z", "2027-03-10T00:00:00Z")).toBe("late");
  });
  it("not done: missed after the deadline, due soon within a week, otherwise upcoming", () => {
    expect(checkpointStatus(due, null, "2027-03-06T00:00:00Z")).toBe("missed");
    expect(checkpointStatus(due, null, "2027-03-01T00:00:00Z")).toBe("due_soon");
    expect(checkpointStatus(due, null, "2027-02-24T12:00:00Z")).toBe("upcoming");
  });
  it("no deadline and not done is upcoming", () => {
    expect(checkpointStatus(undefined, null, "2027-03-01T00:00:00Z")).toBe("upcoming");
    expect(checkpointStatus(undefined, "2027-03-01T00:00:00Z", "2027-03-02T00:00:00Z")).toBe("done");
  });
});

describe("sortEntries and chipLabel", () => {
  it("sorts oldest first with a stable tie-break", () => {
    const e = [
      { id: "b", at: "2027-01-02T00:00:00Z" },
      { id: "a", at: "2027-01-02T00:00:00Z" },
      { id: "c", at: "2027-01-01T00:00:00Z" },
    ];
    expect(sortEntries(e).map((x) => x.id)).toEqual(["c", "a", "b"]);
  });
  it("never shows a redacted entry's title on a chip", () => {
    expect(chipLabel({ title: "secret", short: "s", redacted: true })).toBe("Redacted by student");
    expect(chipLabel({ title: "Full title", short: "Short", redacted: false })).toBe("Short");
    expect(chipLabel({ title: "Full title", redacted: false })).toBe("Full title");
  });
});
