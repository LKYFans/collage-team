// The Section column of a class list (0069), turned into what to write.
//
// A file row says "this student, that section" by the section's NAME. A name
// the course already has (whatever its capitals or spacing) is that section; a
// name it does not have is a section to make. Only a row the file gives a
// section to is touched: a blank cell leaves the student where they are, the
// same promise the team column makes.

import type { ParsedStudent } from "./rosterImport";
import { matchRows } from "./teamImport";
import type { CourseSection, Student } from "./types";

export interface SectionPlan {
  /** Sections the file names that the course does not have, in the order met. */
  create: string[];
  /** Students whose section changes, by the name of the one they go to. */
  place: { student: Student; section: string }[];
  /** Rows already in the section the file gives them. */
  unchanged: number;
}

const fold = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

export function planSectionImport(roster: Student[], rows: ParsedStudent[], sections: CourseSection[]): SectionPlan {
  const { hits } = matchRows(roster, rows);
  const byName = new Map(sections.map((s) => [fold(s.name), s]));
  const create = new Map<string, string>();
  const place: SectionPlan["place"] = [];
  let unchanged = 0;
  for (const row of rows) {
    const hit = hits.get(row);
    if (!hit || !row.section) continue;
    const has = byName.get(fold(row.section));
    if (has && hit.student.section_id === has.id) {
      unchanged++;
      continue;
    }
    if (!has && !create.has(fold(row.section))) create.set(fold(row.section), row.section);
    place.push({ student: hit.student, section: has?.name ?? (create.get(fold(row.section)) as string) });
  }
  return { create: [...create.values()], place, unchanged };
}

/**
 * Make the sections the plan needs, then put each student in theirs. Returns
 * how many students moved. `make` and `put` are the two writes (data.ts).
 */
export async function applySectionPlan(
  plan: SectionPlan,
  sections: CourseSection[],
  io: {
    make: (name: string, position: number) => Promise<CourseSection>;
    put: (studentIds: string[], sectionId: string) => Promise<void>;
  },
): Promise<number> {
  const byName = new Map(sections.map((s) => [fold(s.name), s.id]));
  let position = sections.reduce((n, s) => Math.max(n, s.position), -1) + 1;
  for (const name of plan.create) byName.set(fold(name), (await io.make(name, position++)).id);
  const ids = new Map<string, string[]>();
  for (const p of plan.place) {
    const id = byName.get(fold(p.section));
    if (id) ids.set(id, [...(ids.get(id) ?? []), p.student.id]);
  }
  for (const [sectionId, studentIds] of ids) await io.put(studentIds, sectionId);
  return plan.place.length;
}
