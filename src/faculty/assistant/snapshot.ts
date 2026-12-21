// The class as the assistant is shown it, and the key back from its refs.
//
// Refs are handed out in the order the Teams screen lists things, so "s1" is
// the first name the instructor sees and "t1" the first team. The map back to
// row ids never leaves the browser: the server and the model only ever see
// refs, and a ref is only turned into a row here, against the class as it is
// when Apply is pressed.

import type { Snapshot } from "@/assistant/types";
import type { Course, CourseSection, Student, TeamWithMembers } from "@/checkins/types";

export interface Refs {
  /** ref → student id */
  students: Map<string, string>;
  /** ref → team id */
  teams: Map<string, string>;
  /** ref → section id */
  sections: Map<string, string>;
}

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

/**
 * A student's name is whatever they signed up with, uncapped. Shortened here
 * rather than refused on the server, so one very long name cannot get every
 * request for the course turned away — and cannot fill the prompt either.
 */
const MAX_NAME = 120;
const MAX_EMAIL = 254;
const clamp = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function buildSnapshot(input: {
  course: Pick<Course, "name" | "code" | "term">;
  roster: Student[];
  teams: TeamWithMembers[];
  /** Null on a database without sections (0069) — and the snapshot then says so. */
  sections: CourseSection[] | null;
}): { snapshot: Snapshot; refs: Refs } {
  const students = [...input.roster].sort(byPosition);
  const teams = [...input.teams].sort(byPosition);
  const sections = input.sections ? [...input.sections].sort(byPosition) : null;

  const refOf = new Map<string, string>();
  const refs: Refs = { students: new Map(), teams: new Map(), sections: new Map() };
  students.forEach((s, i) => {
    const ref = `s${i + 1}`;
    refOf.set(s.id, ref);
    refs.students.set(ref, s.id);
  });
  teams.forEach((t, i) => refs.teams.set(`t${i + 1}`, t.id));
  const sectionRef = new Map<string, string>();
  sections?.forEach((c, i) => {
    sectionRef.set(c.id, `c${i + 1}`);
    refs.sections.set(`c${i + 1}`, c.id);
  });

  return {
    snapshot: {
      course: { name: input.course.name, code: input.course.code ?? null, term: input.course.term ?? null },
      students: students.map((s) => ({
        ref: refOf.get(s.id) as string,
        name: clamp(s.name, MAX_NAME),
        email: s.email ? clamp(s.email, MAX_EMAIL) : null,
        // A section this page did not read is no section here, as on every screen (sectionKey).
        section: (s.section_id && sectionRef.get(s.section_id)) || null,
      })),
      teams: teams.map((t, i) => ({
        ref: `t${i + 1}`,
        name: clamp(t.name, MAX_NAME),
        // A member missing from the roster has no ref to give the model, and
        // the model has no use for a name it cannot move.
        members: [...t.members]
          .sort(byPosition)
          .flatMap((m) => (refOf.has(m.id) ? [refOf.get(m.id) as string] : [])),
      })),
      sections: sections && sections.map((c, i) => ({ ref: `c${i + 1}`, name: clamp(c.name, MAX_NAME) })),
    },
    refs,
  };
}
