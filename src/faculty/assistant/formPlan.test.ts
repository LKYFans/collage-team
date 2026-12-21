// From the model's settings and the attached file to a draft the app can apply.
// The columns the model named are checked against the real file, the file is
// joined to the roster, the teams are formed by code, and the result is a
// seating — so Apply and Undo are the same as for any other draft.

import { describe, expect, it } from "vitest";
import type { FormProposal } from "@/assistant/types";
import { pairKey, teammateHistory, type TeamStint } from "@/checkins/teammateHistory";
import { student, team } from "./fixtures";
import { planForm } from "./formPlan";
import { parseTable } from "./table";

const roster = Array.from({ length: 8 }, (_, i) => student(`id${i}`, `Student ${String.fromCharCode(65 + i)}`, `s${i}@x.edu`, i));
// Two current teams of four.
const teams = [team("tA", "Team 1", 0, roster.slice(0, 4)), team("tB", "Team 2", 1, roster.slice(4, 8))];
const csv = ["Name,Email,Gender", ...roster.map((s, i) => `${s.name},${s.email},${i % 2 ? "F" : "M"}`)].join("\n");
const table = parseTable(csv, "class.csv");

function proposal(over: Partial<FormProposal> = {}): FormProposal {
  return {
    kind: "form",
    summary: "New teams of 4.",
    teamSize: 4,
    leftovers: "either",
    teamCount: null,
    layout: [],
    avoidCurrent: true,
    avoidPast: false,
    avoidColumns: [],
    nameColumns: ["Name"],
    emailColumn: "Email",
    balance: [{ column: "gender", kind: "category", values: [] }],
    noIsolation: [],
    atMost: [],
    notApplied: [],
    ...over,
  };
}

describe("planForm", () => {
  it("forms the teams and lands them on the existing team rows, everyone moved", () => {
    const p = planForm(proposal({ teamSize: 2 }), table, roster, teams, 1);
    expect(p.problems).toEqual([]);
    expect(p.result?.conflicts).toEqual([]);
    expect(p.result?.teams).toHaveLength(4);
    // Two existing rows reused, two new ones named after them.
    expect(p.targets.map((t) => [t.name, t.teamId])).toEqual([
      ["Team 1", "tA"],
      ["Team 2", "tB"],
      ["Team 3", null],
      ["Team 4", null],
    ]);
    expect(p.proposal.moves).toHaveLength(8);
    expect(p.proposal.moves.filter((m) => m.toNewTeam).map((m) => m.toNewTeam)).toEqual(["Team 3", "Team 3", "Team 4", "Team 4"]);
  });

  it("with teams in use, lands them in a NEW set — Team 1 to Team N, no existing row reused", () => {
    const p = planForm(proposal({ teamSize: 2 }), table, roster, teams, 1, true);
    expect(p.intoNewSet).toBe(true);
    expect(p.targets).toEqual([
      { name: "Team 1", teamId: null },
      { name: "Team 2", teamId: null },
      { name: "Team 3", teamId: null },
      { name: "Team 4", teamId: null },
    ]);
    // Still kept apart from who they are with NOW — the set in use.
    expect(p.result?.conflicts).toEqual([]);
  });

  it("fills the set in use when nobody is on it yet, as before", () => {
    const empty = [team("tA", "Team 1", 0, []), team("tB", "Team 2", 1, [])];
    const p = planForm(proposal({ teamSize: 2 }), table, roster, empty, 1, true);
    expect(p.intoNewSet).toBe(false);
    expect(p.targets.slice(0, 2).map((t) => t.teamId)).toEqual(["tA", "tB"]);
  });

  it("finds a column whatever its case — the model may not copy it exactly", () => {
    const p = planForm(proposal(), table, roster, teams, 1);
    expect(p.problems).toEqual([]);
    expect(p.result?.checks.some((c) => c.text.startsWith("Gender"))).toBe(true);
  });

  it("refuses a column the file does not have, naming it", () => {
    const p = planForm(proposal({ balance: [{ column: "Major", kind: "category", values: [] }] }), table, roster, teams, 1);
    expect(p.problems).toEqual(['The file has no column called "Major".']);
    expect(p.result).toBeNull();
  });

  // A value the model names that the column does not hold would otherwise be
  // ignored by the team-former while the check still showed a tick.
  it("refuses a value the column does not hold, rather than ignoring the rule", () => {
    const p = planForm(proposal({ balance: [{ column: "Gender", kind: "category", values: ["Female"] }] }), table, roster, teams, 1);
    expect(p.problems).toEqual(['The "Gender" column has no value "Female" — it holds F, M.']);
  });

  it("finds a value whatever its case", () => {
    const p = planForm(proposal({ balance: [{ column: "Gender", kind: "category", values: ["f"] }] }), table, roster, teams, 1);
    expect(p.problems).toEqual([]);
  });

  // Separately: in teams of two, "nobody the only woman" and "at most one woman"
  // cannot both hold — the team-former would say so, which is not this test.
  it("passes a nobody-alone rule through, by the file's own column", () => {
    const p = planForm(proposal({ teamSize: 2, balance: [], noIsolation: ["GENDER"] }), table, roster, teams, 1);
    expect(p.problems).toEqual([]);
    const lone = p.result!.checks.find((c) => c.text.startsWith("Gender:"));
    expect(lone).toEqual({ ok: true, text: "Gender: nobody is the only M or the only F on their team." });
  });

  it("passes an at-most rule through, by the file's own value", () => {
    const p = planForm(proposal({ teamSize: 2, balance: [], atMost: [{ column: "gender", values: ["f"], max: 1 }] }), table, roster, teams, 1);
    expect(p.problems).toEqual([]);
    expect(p.result!.checks.find((c) => c.text.startsWith("Gender F"))).toMatchObject({ ok: true });
  });

  it("refuses an at-most value the column does not hold", () => {
    const p = planForm(proposal({ atMost: [{ column: "Gender", values: ["Woman"], max: 1 }] }), table, roster, teams, 1);
    expect(p.problems).toEqual(['The "Gender" column has no value "Woman" — it holds F, M.']);
  });

  it("says which students the file gives no earlier team, and places them", () => {
    const newcomer = student("idN", "Student New", "new@x.edu", 9);
    const withNew = parseTable(
      ["Name,Email,Gender,Team", ...roster.map((s, i) => `${s.name},${s.email},${i % 2 ? "F" : "M"},Old ${i % 4}`), "Student New,new@x.edu,F,N/A"].join("\n"),
      "f",
    );
    const p = planForm(
      proposal({ teamSize: 3, balance: [], avoidColumns: ["Team"], avoidCurrent: false }),
      withNew,
      [...roster, newcomer],
      teams,
      1,
    );
    expect(p.problems).toEqual([]);
    expect(p.result!.teams.some((t) => t.members.includes("idN"))).toBe(true);
    expect(p.notes.join(" ")).toMatch(/Student New has no Team in the file — counted as new to the course/);
  });

  it("refuses a rule that needs a file when none is attached", () => {
    const p = planForm(proposal(), null, roster, teams, 1);
    expect(p.problems[0]).toMatch(/attach/);
  });

  it("needs no file just to keep current teammates apart", () => {
    // Teams of 2: with two current teams of four, any team of four would have to
    // repeat a pair — formTeams.test pins that case (reported, never hidden).
    const p = planForm(proposal({ teamSize: 2, balance: [], nameColumns: [], emailColumn: null }), null, roster, teams, 1);
    expect(p.problems).toEqual([]);
    expect(p.result?.conflicts).toEqual([]);
  });

  it("says who the file and the roster disagree about", () => {
    const short = parseTable(["Name,Email,Gender", ...roster.slice(0, 7).map((s) => `${s.name},${s.email},F`), "Someone Else,se@x.edu,M"].join("\n"), "f");
    const p = planForm(proposal(), short, roster, teams, 1);
    expect(p.notes.join(" ")).toMatch(/Student H/);
    expect(p.notes.join(" ")).toMatch(/Someone Else/);
  });

  it("refuses a written-out layout that does not place the whole class, saying by how much", () => {
    const p = planForm(proposal({ layout: [{ size: 2, count: 1 }] }), table, roster, teams, 1);
    expect(p.result).toBeNull();
    expect(p.problems[0]).toMatch(new RegExp(`place 2 students, and the class has ${roster.length}`));
  });

  it("makes exactly the layout written out when it does add up", () => {
    const p = planForm(proposal({ layout: [{ size: roster.length, count: 1 }] }), table, roster, teams, 1);
    expect(p.result?.teams.map((t) => t.members.length)).toEqual([roster.length]);
  });

  it("gives a different arrangement for another seed", () => {
    const a = planForm(proposal({ teamSize: 2 }), table, roster, teams, 1);
    const b = planForm(proposal({ teamSize: 2 }), table, roster, teams, 2);
    expect(a.proposal.moves).not.toEqual(b.proposal.moves);
  });
});

describe("planForm — no repeat teammates, from the team log", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const together = (teamId: string, ids: string[]): TeamStint[] =>
    ids.map((studentId) => ({
      studentId,
      teamId,
      teamName: teamId,
      setId: "old",
      setName: null,
      joinedAt: new Date("2026-10-01T12:00:00Z"),
      leftAt: new Date("2026-10-03T12:00:00Z"),
    }));
  const ids = roster.map((s) => s.id);
  const noFile = proposal({ teamSize: 2, avoidCurrent: false, avoidPast: true, balance: [], nameColumns: [], emailColumn: null });

  it("keeps apart everyone the log says has worked together, and says so", () => {
    const history = teammateHistory({ stints: [...together("x", ids.slice(0, 4)), ...together("y", ids.slice(4, 8))], frozen: [] }, now);
    const p = planForm(noFile, null, roster, teams, 1, false, { history, now });

    expect(p.problems).toEqual([]);
    for (const t of p.result?.teams ?? []) {
      expect(history.pairs.has(pairKey(t.members[0], t.members[1]))).toBe(false);
    }
    expect(p.result?.checks).toContainEqual({ ok: true, text: "Everyone has new teammates." });
  });

  it("names a repeat no arrangement avoids, with when the pair was last together", () => {
    const three = roster.slice(0, 3);
    const history = teammateHistory({ stints: together("x", ids.slice(0, 3)), frozen: [] }, now);
    const p = planForm({ ...noFile, teamSize: 3 }, null, three, [], 1, false, { history, now });
    const oct3 = new Date("2026-10-03T12:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric" });

    expect(p.result?.checks).toContainEqual({
      ok: false,
      text:
        `3 pairs have worked together before: Student A and Student B (last ${oct3}); ` +
        `Student A and Student C (last ${oct3}); Student B and Student C (last ${oct3}). ` +
        "No arrangement at this size avoids them all.",
    });
  });

  it("forms the teams anyway when the log cannot be read, and says it could not", () => {
    const p = planForm(noFile, null, roster, teams, 1, false, null);

    expect(p.problems).toEqual([]);
    expect(p.result?.teams).toHaveLength(4);
    expect(p.notes).toContain(
      "Earlier teams could not be read just now, so this draft does not know who has worked together.",
    );
  });

  it("leaves the log alone when she did not ask for new teammates", () => {
    const history = teammateHistory({ stints: together("x", ids.slice(0, 4)), frozen: [] }, now);
    const p = planForm({ ...noFile, avoidPast: false }, null, roster, teams, 1, false, { history, now });

    expect(p.result?.checks.map((c) => c.text)).not.toContain("Everyone has new teammates.");
  });
});

describe("planForm on a course with sections", () => {
  const sec = (id: string, name: string, position: number) => ({ id, course_id: "c1", name, position, created_at: "" });
  const sections = [sec("a", "Section A", 0), sec("b", "Section B", 1)];
  // Five in A, three in B: no split of eight into fours fits both.
  const sectioned = roster.map((s, i) => ({ ...s, section_id: i < 5 ? "a" : "b" }));
  const sectionOf = new Map(sectioned.map((s) => [s.id, s.section_id]));
  const plan = (over: Partial<FormProposal> = {}) =>
    planForm(proposal({ teamSize: 2, avoidCurrent: false, ...over }), table, sectioned, teams, 1, true, null, sections);

  it("forms teams inside each section, never across two, and seats everyone", () => {
    const p = plan();
    expect(p.problems).toEqual([]);
    for (const t of p.result?.teams ?? []) {
      expect(new Set(t.members.map((id) => sectionOf.get(id))).size).toBe(1);
    }
    expect(p.result?.teams.flatMap((t) => t.members).sort()).toEqual(sectioned.map((s) => s.id).sort());
    expect(p.proposal.moves).toHaveLength(8);
  });

  it("says so in the checks, with how many teams each section got", () => {
    const check = plan().result?.checks[1];
    expect(check?.ok).toBe(true);
    expect(check?.text).toContain("Sections: every team is inside one section (Section A 2, Section B 1).");
  });

  it("turns a number of teams into a size for each section, and says it did", () => {
    const p = plan({ teamCount: 4 });
    expect(p.notes.join(" ")).toContain("4 teams for the whole class became teams of about 2 in each");
    expect(p.result?.teams.every((t) => new Set(t.members.map((id) => sectionOf.get(id))).size === 1)).toBe(true);
  });

  it("refuses team sizes written out for the whole class", () => {
    const p = plan({ layout: [{ size: 4, count: 2 }] });
    expect(p.result).toBeNull();
    expect(p.problems[0]).toContain("teams are formed inside each one");
  });

  it("forms the class as one room when only one section has anyone in it", () => {
    const one = roster.map((s) => ({ ...s, section_id: "a" }));
    const p = planForm(proposal({ teamSize: 4, avoidCurrent: false }), table, one, teams, 1, true, null, sections);
    expect(p.result?.teams).toHaveLength(2);
    expect(p.result?.checks.some((c) => c.text.startsWith("Sections:"))).toBe(false);
  });
});
