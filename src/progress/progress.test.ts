// The Progress tab's logic, on the demo team from the designs: Team Alpha,
// "Zendesk: seats or resolutions?", on the Tuesday of week 7.

import { describe, expect, it } from "vitest";
import { bibliography, bibliographyText, shortName } from "./bibliography";
import { bibliographyReply, entryReply, routeQuestion, statusReply, weakReply } from "./assistant";
import { buildTimeline, fmtDay, weekOf, type Who } from "./model";
import { demoTrail } from "./demoTrail";
import { whenToDate } from "./demo";

const WEEK1 = "2026-10-26"; // a Monday
const NOW = whenToDate([7, 1, "18:00"], WEEK1); // Tue 8 Dec, evening
const who: Who = { me: "a1", names: new Map([["a2", "Bea"], ["a3", "Chidi"], ["a4", "Dev"]]) };
const trail = demoTrail(WEEK1);
const tl = buildTimeline(trail, who, NOW);

describe("weeks", () => {
  it("counts teaching weeks from the Monday of week 1", () => {
    expect(weekOf(new Date(2026, 9, 26, 0, 1), WEEK1)).toBe(1);
    expect(weekOf(new Date(2026, 10, 1, 23, 59), WEEK1)).toBe(1); // the Sunday
    expect(weekOf(new Date(2026, 10, 2, 0, 0), WEEK1)).toBe(2);
    expect(weekOf(new Date(2026, 9, 25, 12, 0), WEEK1)).toBe(0); // before term
    expect(weekOf(NOW, WEEK1)).toBe(7);
  });

  it("writes days the way the designs do", () => {
    expect(fmtDay(new Date(2026, 11, 8, 9, 0).toISOString())).toBe("Tue 8 Dec");
  });
});

describe("timeline", () => {
  it("puts the milestones still to come on top, soonest first", () => {
    const ahead = tl.groups[0];
    expect(ahead.title).toBe("Coming up");
    expect(ahead.ahead).toBe(true);
    expect(ahead.entries.map((e) => e.title)).toEqual(["Red-team findings", "Red-team fixes", "Demo Day"]);
    expect(ahead.entries[0].meta).toBe(`Due ${fmtDay(whenToDate([8, 4, "17:00"], WEEK1).toISOString())}`);
  });

  it("groups the rest by week, this week first, newest first inside a week", () => {
    expect(tl.groups.map((g) => g.title)).toEqual([
      "Coming up", "This week", "Week 6", "Week 5", "Week 4", "Week 3", "Week 2", "Week 1",
    ]);
    expect(tl.groups[1].entries.map((e) => e.key)).toEqual(["source:s5", "chat:c6"]);
    expect(tl.groups.find((g) => g.title === "Week 5")?.entries.map((e) => e.key)).toEqual([
      "milestone:m3", "source:s4", "chat:c4",
    ]);
  });

  it("counts a chat's messages, uploads and redactions", () => {
    const c6 = tl.byKey.get("chat:c6")!;
    expect(c6.stats).toEqual({ messages: 6, uploads: 2, redacted: 1 });
    expect(c6.summary).toBe("6 messages · 2 uploads · 1 redacted");
    expect(c6.links).toEqual(["source:s5"]);
    expect(c6.mine).toBe(true);
  });

  it("names the teammate on a chat that isn't yours, and doesn't make it yours", () => {
    const c3 = tl.byKey.get("chat:c3")!;
    expect(c3.mine).toBe(false);
    expect(c3.by).toBe("Bea");
    expect(c3.meta).toMatch(/· Bea$/);
  });

  it("links a source back to the chats that use it", () => {
    expect(tl.byKey.get("source:s1")!.links.sort()).toEqual(["chat:c1", "chat:c3"]);
    expect(tl.byKey.get("source:s6")!.links).toEqual([]);
    expect(tl.byKey.get("evidence:e1")!.meta).toMatch(/Own evidence$/);
  });

  it("marks a milestone on time or late against its own deadline", () => {
    expect(tl.byKey.get("milestone:m1")!.timing).toBe("on time");
    expect(tl.byKey.get("milestone:m1")!.claim).toMatch(/per resolution/);
    const late = buildTimeline(
      { ...trail, marks: trail.marks.map((k) => (k.milestone_id === "m3" ? { ...k, done_at: whenToDate([6, 0, "09:00"], WEEK1).toISOString() } : k)) },
      who,
      NOW,
    );
    expect(late.byKey.get("milestone:m3")!.timing).toBe("late");
  });

  it("calls a milestone overdue once its deadline passes without a mark", () => {
    const later = whenToDate([8, 5, "09:00"], WEEK1);
    const m4 = buildTimeline(trail, who, later).byKey.get("milestone:m4")!;
    expect(m4.overdue).toBe(true);
    expect(m4.meta).toMatch(/^Was due /);
  });

  it("without a term, shows one list instead of weeks", () => {
    const flat = buildTimeline({ ...trail, term: null }, who, NOW);
    expect(flat.groups.map((g) => g.title)).toEqual(["Coming up", "So far"]);
    expect(flat.currentWeek).toBeNull();
  });
});

describe("bibliography", () => {
  it("writes APA 7, sorted by first author", () => {
    const bib = bibliography(trail.sources, "apa");
    expect(bib.references.map((r) => r.source.id)).toEqual(["s4", "s2", "s7", "s5", "s1", "s3", "s6"]);
    expect(bib.references.find((r) => r.source.id === "s1")!.plain).toBe(
      "Goldfarb, A., & Tucker, C. (2019). Digital economics. Journal of Economic Literature, 57(1), 3–43. https://doi.org/10.1257/jel.20171452",
    );
    expect(bib.references.find((r) => r.source.id === "s6")!.plain).toBe(
      "Schluntz, E., & Zhang, B. (2024). Building effective agents. Anthropic. https://www.anthropic.com/engineering/building-effective-agents",
    );
  });

  it("writes Harvard", () => {
    const bib = bibliography(trail.sources, "harvard");
    expect(bib.references.find((r) => r.source.id === "s1")!.plain).toBe(
      "Goldfarb, A. and Tucker, C. (2019) ‘Digital economics’, Journal of Economic Literature, 57(1), pp. 3–43. Available at: https://doi.org/10.1257/jel.20171452.",
    );
    expect(bib.references.find((r) => r.source.id === "s2")!.plain).toMatch(/^Brynjolfsson, E., Li, D. and Raymond, L\. \(2025\)/);
  });

  it("italicises the journal and volume, and nothing invented", () => {
    const s1 = bibliography(trail.sources, "apa").references.find((r) => r.source.id === "s1")!;
    expect(s1.parts.filter((p) => p.italic).map((p) => p.text)).toEqual(["Journal of Economic Literature, 57"]);
  });

  it("names what's missing instead of guessing it", () => {
    const apa = bibliography(trail.sources, "apa");
    expect(apa.references.find((r) => r.source.id === "s3")!.problems.map((p) => p.message)).toEqual(["Add a DOI or a link."]);
    const harvard = bibliography(trail.sources, "harvard");
    expect(harvard.references.find((r) => r.source.id === "s6")!.problems[0].message).toMatch(/Accessed/);
  });

  it("leaves own evidence out of the list", () => {
    const bib = bibliography(trail.sources, "apa");
    expect(bib.references.some((r) => r.source.kind === "evidence")).toBe(false);
    expect(bib.ownEvidence.map((s) => s.id)).toEqual(["e1"]);
    expect(bibliographyText(bib).split("\n")[0]).toBe("References");
  });

  it("shortens a name for a chip", () => {
    const byId = new Map(trail.sources.map((s) => [s.id, s]));
    expect(shortName(byId.get("s1")!)).toBe("Goldfarb & Tucker (2019)");
    expect(shortName(byId.get("s5")!)).toBe("Eloundou et al. (2024)");
  });
});

describe("assistant", () => {
  it("says how the team is doing from milestones and dates alone", () => {
    const r = statusReply(tl, trail, NOW);
    expect(r.text).toMatch(/^On track: 3 of 6 milestones done, all on time\./);
    expect(r.text).toMatch(/Next: Red-team findings, due Fri 18 Dec \(in 10 days\)\./);
    expect(r.text).toMatch(/6 chats, 7 sources and 1 piece of your own evidence/);
    expect(r.chips).toContain("milestone:m4");
  });

  it("finds the gaps the record shows, and only those", () => {
    const r = weakReply(tl, trail, NOW);
    expect(r.text).toMatch(/^3 gaps in the record:/);
    expect(r.text).not.toMatch(/Red-team findings/); // ten days off: not a gap yet
    expect(r.text).toMatch(/Only one piece of your own evidence/);
    expect(r.text).toMatch(/1 source not used in any chat yet: Schluntz & Zhang \(2024\)/);
    expect(r.text).toMatch(/1 reference missing a year, the authors or a link/);
    const soon = weakReply(tl, trail, whenToDate([8, 1, "09:00"], WEEK1));
    expect(soon.text).toMatch(/^1\. Red-team findings is due in 3 days\. Record what the other team found\./m);
    expect(r.chips).toContain("source:s6");
  });

  it("offers the bibliography only when there are sources", () => {
    expect(bibliographyReply(trail).bibliography).toBe(true);
    expect(bibliographyReply({ ...trail, sources: [] }).bibliography).toBeUndefined();
  });

  it("answers an entry's Ask with facts about it", () => {
    expect(entryReply(tl.byKey.get("chat:c6")!, tl, NOW).text).toMatch(
      /^Your chat from .*: 6 messages over 2 uploads\. It draws on Eloundou et al\. \(2024\)\. 1 message redacted\.$/,
    );
    expect(entryReply(tl.byKey.get("chat:c3")!, tl, NOW).text).toMatch(/^Bea’s chat/);
    expect(entryReply(tl.byKey.get("source:s6")!, tl, NOW).text).toMatch(/isn’t used in any chat yet/);
    expect(entryReply(tl.byKey.get("milestone:m4")!, tl, NOW).text).toMatch(/is due Fri 18 Dec \(in 10 days\)\. Record what the other team found\./);
  });

  it("routes a typed question to one of the three it can answer, or none", () => {
    expect(routeQuestion("Create a bibliography from all my sources")).toBe("bibliography");
    expect(routeQuestion("what's weak in our argument?")).toBe("weak");
    expect(routeQuestion("How am I doing?")).toBe("status");
    expect(routeQuestion("Write my essay")).toBeNull();
  });
});
