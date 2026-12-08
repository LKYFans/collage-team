import { describe, expect, it } from "vitest";
import { FIXTURE_NOW } from "./fixture";
import { createFixtureTraceData } from "./fixtureAdapter";
import { checkpointStatus, chipLabel, entryMeta, formatDay, groupTimeline, linksOf, sortEntries, threadItems, weekOf } from "./model";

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

describe("shared display helpers", () => {
  it("dates in London time", () => {
    expect(formatDay("2027-01-14T10:00:00Z")).toBe("Thu 14 Jan");
    // Clocks change 28 Mar 2027: 23:30 UTC on the 27th is still Saturday in London;
    // 23:30 UTC on 1 Jun is 00:30 BST, already Wednesday.
    expect(formatDay("2027-03-27T23:30:00Z")).toBe("Sat 27 Mar");
    expect(formatDay("2027-06-01T23:30:00Z")).toBe("Wed 2 Jun");
  });

  it("groups the design's timeline: Coming up, This week, then earlier weeks newest first", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    const groups = groupTimeline(v.entries, FIXTURE_NOW, v.course.weekOneMonday);
    expect(groups.map((g) => g.title)).toEqual(["Coming up", "This week", "Week 6", "Week 5", "Week 4", "Week 3", "Week 2", "Week 1"]);
    expect(groups[0].entries.map((e) => e.id)).toEqual(["m4", "m5", "m6"]);
    expect(groups[1].entries.map((e) => e.id)).toEqual(["s5", "c6"]);
    expect(groups.flatMap((g) => g.entries)).toHaveLength(v.entries.length);
  });

  it("labels milestones by status and evidence as own evidence", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    const by = (id: string) => v.entries.find((e) => e.id === id)!;
    expect(entryMeta(by("m4"))).toBe("Due Fri 5 Mar");
    expect(entryMeta(by("m1"))).toBe("Mon 25 Jan");
    expect(entryMeta(by("e1"))).toBe("Fri 5 Feb · Own evidence");
    expect(entryMeta(by("c1"))).toBe("Thu 14 Jan");
  });

  it("links a source to the chats that used it, and a chat to what it builds on", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    const by = (id: string) => v.entries.find((e) => e.id === id)!;
    expect(linksOf(by("s1"), v.entries).map((l) => l.key)).toEqual(["c1", "m2", "c3"]);
    expect(linksOf(by("c4"), v.entries).map((l) => l.label)).toEqual(["Brynjolfsson et al. (2025)", "Interview"]);
  });

  it("puts a marker before each capture in a thread", async () => {
    const t = (await createFixtureTraceData({ role: "student", personId: "ba" }).studentChat("c6"))!;
    const items = threadItems(t);
    expect(items.filter((i) => i.type === "capture").map((i) => (i.type === "capture" ? [i.index, i.via, i.newMessages] : []))).toEqual([
      [1, "Collage Capture", 4],
      [2, "Collage Capture", 2],
    ]);
    expect(items).toHaveLength(8);
  });
});
