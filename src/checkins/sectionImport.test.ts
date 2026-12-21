// A class list's Section column: who goes where, and which sections are new.

import { describe, expect, it, vi } from "vitest";
import { parseRoster } from "./rosterImport";
import { applySectionPlan, planSectionImport } from "./sectionImport";
import type { CourseSection, Student } from "./types";

const A: CourseSection = { id: "a", course_id: "c1", name: "Section A", position: 0, created_at: "" };
const stu = (id: string, name: string, email: string | null, section_id: string | null = null): Student => ({
  id,
  user_id: null,
  course_id: "c1",
  name,
  email,
  avatar_tint: null,
  position: 0,
  created_at: "",
  section_id,
});

const file = [
  "Name,Email,Section,Team",
  "Ada Lovelace,ada@x.edu,section a,1",
  "Alan Turing,alan@x.edu,Section B,2",
  "Grace Hopper,grace@x.edu,,2",
  "Katherine Johnson,kj@x.edu,Section B,1",
].join("\n");

describe("parseRoster", () => {
  it("reads a headed Section column, and keeps the team column beside it", () => {
    const { students, warnings } = parseRoster(file);
    expect(students.map((s) => s.section)).toEqual(["section a", "Section B", undefined, "Section B"]);
    expect(students.map((s) => s.team)).toEqual([1, 2, 2, 1]);
    expect(warnings[0]).toBe("Detected columns: name, email, team, section.");
  });

  it("gives no student a section when no column is headed one", () => {
    const { students } = parseRoster("Name,Email\nAda Lovelace,ada@x.edu");
    expect(students[0].section).toBeUndefined();
  });
});

describe("planSectionImport", () => {
  const roster = [
    stu("1", "Ada Lovelace", "ada@x.edu", "a"),
    stu("2", "Alan Turing", "alan@x.edu", "a"),
    stu("3", "Grace Hopper", "grace@x.edu", "a"),
    stu("4", "Katherine Johnson", null),
  ];
  const plan = planSectionImport(roster, parseRoster(file).students, [A]);

  it("matches a section by name whatever its capitals, and leaves a student already in it", () => {
    expect(plan.unchanged).toBe(1);
    expect(plan.place.map((p) => p.student.id)).not.toContain("1");
  });

  it("names each new section once, as the file first spells it", () => {
    expect(plan.create).toEqual(["Section B"]);
    expect(plan.place.map((p) => [p.student.id, p.section])).toEqual([
      ["2", "Section B"],
      ["4", "Section B"],
    ]);
  });

  it("leaves a student whose cell is blank where they are", () => {
    expect(plan.place.map((p) => p.student.id)).not.toContain("3");
  });

  it("makes the new sections after the ones there, then moves everyone in one write each", async () => {
    const make = vi.fn(async (name: string, position: number) => ({ ...A, id: "b", name, position }));
    const put = vi.fn(async () => undefined);
    expect(await applySectionPlan(plan, [A], { make, put })).toBe(2);
    expect(make.mock.calls).toEqual([["Section B", 1]]);
    expect(put.mock.calls).toEqual([[["2", "4"], "b"]]);
  });
});
