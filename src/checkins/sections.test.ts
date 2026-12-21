// Sections inside a course: a team is in the section its members are in, and
// teams are drawn inside a section, never across two.

import { describe, expect, it } from "vitest";
import {
  NO_SECTION,
  formBySection,
  freeTeamNames,
  groupBySection,
  teamSectionKeys,
  teamsIn,
  tfsOf,
} from "./sections";
import type { CourseSection, Student, TeamWithMembers } from "./types";

const sec = (id: string, name: string, position: number): CourseSection => ({
  id,
  course_id: "c1",
  name,
  position,
  created_at: "",
});
const A = sec("a", "Section A", 0);
const B = sec("b", "Section B", 1);
const stu = (i: number, section_id: string | null): Student => ({
  id: `s${i}`,
  user_id: null,
  course_id: "c1",
  name: `Student ${i}`,
  email: null,
  avatar_tint: null,
  position: i,
  created_at: "",
  section_id,
});
const team = (id: string, members: Student[]): TeamWithMembers => ({
  id,
  team_set_id: "set",
  name: id,
  position: 0,
  created_at: "",
  members,
});
const known = new Set([A.id, B.id]);

describe("groupBySection", () => {
  it("groups in section order, the students in none last, empty sections left out", () => {
    const roster = [stu(1, null), stu(2, "b"), stu(3, "b")];
    const groups = groupBySection(roster, [A, B]);
    expect(groups.map((g) => [g.key, g.name, g.students.length])).toEqual([
      ["b", "Section B", 2],
      [NO_SECTION, "No section", 1],
    ]);
  });

  it("is one group of everyone on a course with no sections", () => {
    const groups = groupBySection([stu(1, null), stu(2, null)], []);
    expect(groups.map((g) => [g.key, g.name, g.students.length])).toEqual([[NO_SECTION, "Whole class", 2]]);
  });

  it("reads a section the course no longer has as no section", () => {
    expect(groupBySection([stu(1, "gone")], [A]).map((g) => g.key)).toEqual([NO_SECTION]);
  });
});

describe("a team's section", () => {
  const whole = team("t1", [stu(1, "a"), stu(2, "a")]);
  const mixed = team("t2", [stu(3, "a"), stu(4, "b")]);
  const empty = team("t3", []);

  it("is its members', and two of them make it mixed", () => {
    expect(teamSectionKeys(whole, known)).toEqual(["a"]);
    expect(teamSectionKeys(mixed, known)).toEqual(["a", "b"]);
  });

  it("shows a mixed team under each of its sections, and an empty one only under All", () => {
    const teams = [whole, mixed, empty];
    expect(teamsIn("a", teams, known).map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(teamsIn("b", teams, known).map((t) => t.id)).toEqual(["t2"]);
    expect(teamsIn("all", teams, known)).toBe(teams);
  });
});

describe("formBySection", () => {
  it("never puts two sections on one team, and seats everyone", () => {
    const roster = [...Array.from({ length: 7 }, (_, i) => stu(i, "a")), ...Array.from({ length: 6 }, (_, i) => stu(10 + i, "b"))];
    const groups = groupBySection(roster, [A, B]);
    const draft = formBySection(groups, { teamSize: 3, avoidCurrent: false, avoidColumns: [], balance: [] }, 1);
    const sectionOf = new Map(roster.map((s) => [s.id, s.section_id]));
    for (const t of draft) {
      expect(new Set(t.ids.map((id) => sectionOf.get(id))).size).toBe(1);
      expect(sectionOf.get(t.ids[0])).toBe(t.key);
    }
    expect(draft.flatMap((t) => t.ids).sort()).toEqual(roster.map((s) => s.id).sort());
  });
});

describe("freeTeamNames", () => {
  it("takes the lowest numbers no team has, whatever their capitals", () => {
    expect(freeTeamNames(3, ["Team 1", "team 3", "Helix"])).toEqual(["Team 2", "Team 4", "Team 5"]);
    expect(freeTeamNames(2, [])).toEqual(["Team 1", "Team 2"]);
  });
});

describe("tfsOf", () => {
  it("names the TFs put on a section, and not one put on none", () => {
    const tfs = [
      { name: "Sam", section_ids: ["a"] },
      { name: "Ravi", section_ids: ["a", "b"] },
      { name: "Lee", section_ids: [] },
      { name: "Old", section_ids: undefined },
    ];
    expect(tfsOf("a", tfs)).toEqual(["Sam", "Ravi"]);
    expect(tfsOf("b", tfs)).toEqual(["Ravi"]);
  });
});
