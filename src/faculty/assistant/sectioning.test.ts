// A drafted change to the sections, checked against the course as it is NOW,
// written, and put back. The model's refs are only trusted once they are found
// here; anything it invented keeps Apply shut, and nothing it drafts deletes a
// section or touches a team.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SectionMove, SectionsProposal } from "@/assistant/types";
import type { CourseSection, Student } from "@/checkins/types";
import { ada, alan, grace, kj, section, team } from "./fixtures";

const addSection = vi.fn(async (_course: string, name: string, position: number) => ({
  id: `new-${name}`,
  course_id: "c1",
  name,
  position,
  created_at: "",
}));
const renameSection = vi.fn(async () => undefined);
const removeSection = vi.fn(async () => undefined);
const setStudentsSection = vi.fn(async () => undefined);
vi.mock("@/checkins/data", () => ({ addSection, renameSection, removeSection, setStudentsSection }));

const { applySections, applySectionsUndo, planSections, planSectionsUndo, sectionsOutcomeText } = await import(
  "./sectioning"
);

const tue = section("sec-tue", "Tuesday", 0);
const thu = section("sec-thu", "Thursday", 1);
const sections = [tue, thu];
const inSection = (s: Student, c: CourseSection | null): Student => ({ ...s, section_id: c?.id ?? null });
// Ada and Alan on Tuesday, Grace on Thursday, Katherine in none.
const roster = [inSection(ada, tue), inSection(alan, tue), inSection(grace, thu), inSection(kj, null)];
const refs = {
  students: new Map([
    ["s1", ada.id],
    ["s2", alan.id],
    ["s3", grace.id],
    ["s4", kj.id],
  ]),
  teams: new Map<string, string>(),
  sections: new Map([
    ["c1", tue.id],
    ["c2", thu.id],
  ]),
};

const draft = (over: Partial<SectionsProposal> = {}): SectionsProposal => ({
  kind: "sections",
  summary: "x",
  newSections: [],
  renames: [],
  moves: [],
  unresolved: [],
  ...over,
});
const to = (student: string, target: SectionMove["to"]): SectionMove => ({ student, to: target });
const plan = (p: SectionsProposal, cs: CourseSection[] | null = sections, people = roster) =>
  planSections(p, refs, people, cs, []);

beforeEach(() => vi.clearAllMocks());

describe("planSections", () => {
  it("moves students between sections, into a new one, and out of any, dropping moves that change nothing", () => {
    const out = plan(
      draft({
        moves: [
          to("s1", { kind: "section", section: "c2" }),
          to("s2", { kind: "section", section: "c1" }),
          to("s3", { kind: "new", name: "Lab B" }),
          to("s4", { kind: "none" }),
        ],
      }),
    );
    expect(out.problems).toEqual([]);
    expect(out.changes.map((c) => [c.student.name, c.from, c.to, c.toNew])).toEqual([
      ["Ada Lovelace", "Tuesday", "Thursday", false],
      ["Grace Hopper", "Thursday", "Lab B", true],
    ]);
    expect(out.create).toEqual(["Lab B"]);
    expect(out.after).toEqual([
      { name: "Tuesday", count: 1, isNew: false },
      { name: "Thursday", count: 1, isNew: false },
      { name: "Lab B", count: 1, isNew: true },
    ]);
  });

  it("takes a student out of their section", () => {
    const out = plan(draft({ moves: [to("s3", { kind: "none" })] }));
    expect(out.changes.map((c) => [c.student.name, c.from, c.to])).toEqual([["Grace Hopper", "Thursday", null]]);
    expect(out.emptied).toEqual(["Thursday"]);
  });

  it("makes a section nobody is moved into yet", () => {
    const out = plan(draft({ newSections: ["Lab B"] }));
    expect(out.create).toEqual(["Lab B"]);
    expect(out.after).toEqual([{ name: "Lab B", count: 0, isNew: true }]);
  });

  // A name the course already has IS that section, as the importer reads a
  // Section column — and it is what lets Apply run again after a failure.
  it("joins a section the course already has rather than making a second, ignoring case and spaces", () => {
    const out = plan(draft({ newSections: [" tuesday "], moves: [to("s4", { kind: "new", name: "THURSDAY" })] }));
    expect(out.problems).toEqual([]);
    expect(out.create).toEqual([]);
    expect(out.changes.map((c) => [c.to, c.toNew])).toEqual([["Thursday", false]]);
  });

  it("renames, and refuses a rename that lands on another section's name", () => {
    expect(plan(draft({ renames: [{ section: "c1", name: "Tue AM" }] })).renames).toEqual([
      { sectionId: tue.id, from: "Tuesday", to: "Tue AM" },
    ]);
    expect(plan(draft({ renames: [{ section: "c1", name: "thursday" }] })).problems).toEqual([
      'Two sections would both be called "thursday".',
    ]);
  });

  it("keeps Apply shut on a ref the course does not have, and on a student sent to two sections", () => {
    expect(plan(draft({ moves: [to("s9", { kind: "none" })] })).problems).toEqual([
      "The draft names a student (s9) the class does not have.",
    ]);
    expect(plan(draft({ moves: [to("s1", { kind: "section", section: "c7" })] })).problems).toEqual([
      "The draft names a section (c7) the course does not have.",
    ]);
    expect(
      plan(draft({ moves: [to("s1", { kind: "section", section: "c2" }), to("s1", { kind: "none" })] })).problems,
    ).toEqual(["The draft puts Ada Lovelace in two sections."]);
    // Removed in another tab since the request was sent.
    expect(plan(draft({ moves: [to("s1", { kind: "section", section: "c2" })] }), [tue]).problems).toEqual([
      "A section the draft names (c2) has since been removed.",
    ]);
  });

  it("refuses everything on a database without sections", () => {
    expect(plan(draft({ newSections: ["Lab B"] }), null).problems[0]).toMatch(/0069_sections\.sql/);
  });

  it("says which teams the draft would split across two sections, without refusing", () => {
    const together = team("tm-1", "Team 1", 0, [roster[0], roster[1]]);
    const out = planSections(draft({ moves: [to("s1", { kind: "section", section: "c2" })] }), refs, roster, sections, [
      together,
    ]);
    expect(out.problems).toEqual([]);
    expect(out.mixed).toEqual(["Team 1"]);
    // Moving the whole team together keeps it inside one section.
    const both = planSections(
      draft({ moves: [to("s1", { kind: "section", section: "c2" }), to("s2", { kind: "section", section: "c2" })] }),
      refs,
      roster,
      sections,
      [together],
    );
    expect(both.mixed).toEqual([]);
  });
});

describe("applySections", () => {
  it("renames, makes, then puts each group in its section — and records what it did", async () => {
    const p = plan(
      draft({
        renames: [{ section: "c1", name: "Tue AM" }],
        moves: [to("s1", { kind: "new", name: "Lab B" }), to("s3", { kind: "none" }), to("s4", { kind: "section", section: "c1" })],
      }),
    );
    const out = await applySections("c1", p);
    expect(renameSection).toHaveBeenCalledWith(tue.id, "Tue AM");
    expect(addSection).toHaveBeenCalledWith("c1", "Lab B", 2);
    expect(setStudentsSection.mock.calls).toEqual([
      [[ada.id], "new-Lab B"],
      [[grace.id], null],
      [[kj.id], tue.id],
    ]);
    expect(renameSection.mock.invocationCallOrder[0]).toBeLessThan(addSection.mock.invocationCallOrder[0]);
    expect(sectionsOutcomeText(out)).toBe("Applied — moved 3 students, made 1 section, renamed 1 section. Nothing was deleted.");
    expect(out.record).toEqual({
      moved: [
        { studentId: ada.id, from: tue.id, to: "new-Lab B" },
        { studentId: grace.id, from: thu.id, to: null },
        { studentId: kj.id, from: null, to: tue.id },
      ],
      created: [{ sectionId: "new-Lab B", name: "Lab B" }],
      renamed: [{ sectionId: tue.id, from: "Tuesday", to: "Tue AM" }],
    });
  });

  it("writes nothing for a draft that cannot be applied", async () => {
    await expect(applySections("c1", plan(draft({ moves: [to("s9", { kind: "none" })] })))).rejects.toThrow(/cannot be applied/);
    expect(setStudentsSection).not.toHaveBeenCalled();
  });
});

describe("Undo", () => {
  const labB = section("new-Lab B", "Lab B", 2);
  const record = {
    moved: [
      { studentId: ada.id, from: tue.id, to: labB.id },
      { studentId: grace.id, from: thu.id, to: null },
    ],
    created: [{ sectionId: labB.id, name: "Lab B" }],
    renamed: [{ sectionId: tue.id, from: "Tuesday", to: "Tue AM" }],
  };
  // The course after that Apply.
  const renamed = { ...tue, name: "Tue AM" };
  const afterApply = [inSection(ada, labB), inSection(alan, renamed), inSection(grace, null), inSection(kj, null)];

  it("puts every student back, renames back, and removes the section it made once it is empty", async () => {
    const undo = planSectionsUndo(record, afterApply, [renamed, thu, labB], []);
    expect(undo.restore).toEqual([
      { sectionId: tue.id, studentIds: [ada.id] },
      { sectionId: thu.id, studentIds: [grace.id] },
    ]);
    const said = await applySectionsUndo(undo);
    expect(setStudentsSection.mock.calls).toEqual([
      [[ada.id], tue.id],
      [[grace.id], thu.id],
    ]);
    expect(renameSection).toHaveBeenCalledWith(tue.id, "Tuesday");
    expect(removeSection).toHaveBeenCalledWith(labB.id);
    expect(said).toBe("Undone — moved 2 students back, renamed 1 section back, removed 1 section it made.");
  });

  it("leaves alone a student moved since, a section with others in it, and one a TF now leads", async () => {
    const since = [inSection(ada, thu), inSection(alan, renamed), inSection(grace, null), inSection(kj, labB)];
    const undo = planSectionsUndo(record, since, [renamed, thu, labB], []);
    expect(undo.remove).toEqual([]);
    expect(undo.notes).toEqual([
      "Ada Lovelace has been moved since, so was left where they are.",
      "Lab B has students in it the draft did not put there, so it stays.",
    ]);
    const led = planSectionsUndo(record, afterApply, [renamed, thu, labB], [{ section_ids: [labB.id] }]);
    expect(led.remove).toEqual([]);
    expect(led.notes).toEqual(["Lab B has a TF on it now, so it stays."]);
    await applySectionsUndo(led);
    expect(removeSection).not.toHaveBeenCalled();
  });

  it("does nothing a second time once everything is back", () => {
    const undo = planSectionsUndo(record, roster, [tue, thu], []);
    expect(undo).toEqual({ restore: [], renameBack: [], remove: [], notes: [] });
  });
});
