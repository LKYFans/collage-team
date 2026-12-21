// Sections inside a course (0069), as the screens read them.
//
// A student is in one section or in none. A TEAM HAS NO SECTION OF ITS OWN:
// it is in the section its members are in, so a team can never disagree with
// the roster about where it meets. That also makes "everyone on a team is in
// one section" something the app checks by looking, not a rule it has to keep
// in step with a second column — a team with people from two sections is
// mixed, and is shown under both with a mark saying so.
//
// Students in no section are a group of their own wherever sections matter:
// teams are formed among them, never across into a section.

import { formTeams, type FormSpec } from "@/faculty/assistant/formTeams";
import type { CourseSection, CourseTF, Student, TeamWithMembers } from "./types";

/** What a screen is showing: everyone, one section, or the students in none. */
export type SectionFilter = "all" | "none" | (string & {});

/**
 * Two section names are one section when they differ only in capitals and
 * spacing. The database's unique index (0069) folds less — case and the ends —
 * so this is the stricter of the two, and a name it calls new is one the
 * database will take.
 */
export function sectionNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A group's key: the section id, or "none". */
export const NO_SECTION = "none";

export function sectionKey(s: Pick<Student, "section_id">, known?: ReadonlySet<string>): string {
  const id = s.section_id;
  // A section_id naming a section this page did not read is no section here.
  return id && (!known || known.has(id)) ? id : NO_SECTION;
}

export interface SectionGroup {
  /** The section id, or "none". */
  key: string;
  /** Null for the students in no section. */
  section: CourseSection | null;
  name: string;
  students: Student[];
}

/**
 * The roster by section, in section order, the students in none last. A
 * section with nobody in it is left out, and so is "none" when it is empty. A
 * course without sections is one group holding everyone.
 */
export function groupBySection(roster: Student[], sections: CourseSection[]): SectionGroup[] {
  const known = new Set(sections.map((s) => s.id));
  const by = new Map<string, Student[]>();
  for (const s of roster) {
    const key = sectionKey(s, known);
    by.set(key, [...(by.get(key) ?? []), s]);
  }
  const groups: SectionGroup[] = sections.flatMap((section) => {
    const students = by.get(section.id);
    return students ? [{ key: section.id, section, name: section.name, students }] : [];
  });
  const none = by.get(NO_SECTION);
  if (none) groups.push({ key: NO_SECTION, section: null, name: sections.length ? "No section" : "Whole class", students: none });
  return groups;
}

export function inFilter(filter: SectionFilter, s: Pick<Student, "section_id">, known: ReadonlySet<string>): boolean {
  return filter === "all" || sectionKey(s, known) === filter;
}

/** The sections a team's members are in. More than one key means it is mixed. */
export function teamSectionKeys(team: Pick<TeamWithMembers, "members">, known: ReadonlySet<string>): string[] {
  return [...new Set(team.members.map((m) => sectionKey(m, known)))];
}

/** Teams with anyone in the section on them. A mixed team is in each of its sections. */
export function teamsIn(filter: SectionFilter, teams: TeamWithMembers[], known: ReadonlySet<string>): TeamWithMembers[] {
  if (filter === "all") return teams;
  return teams.filter((t) => teamSectionKeys(t, known).includes(filter));
}

/** The TFs who lead a section, by name. A TF put on no section leads none by name. */
export function tfsOf(sectionId: string, tfs: Pick<CourseTF, "name" | "section_ids">[]): string[] {
  return tfs.filter((t) => t.section_ids?.includes(sectionId)).map((t) => t.name);
}

/** One drafted team, and the section group it was drawn from. */
export interface DraftTeam {
  key: string;
  ids: string[];
}

/**
 * Teams drawn inside each group, never across two. The same settings for
 * every group; each group gets a seed of its own so two sections of one size
 * are not shuffled alike.
 */
export function formBySection(
  groups: Pick<SectionGroup, "key" | "students">[],
  spec: FormSpec,
  seed: number,
): DraftTeam[] {
  return groups.flatMap((g, gi) =>
    formTeams({
      people: g.students.map((s) => ({ id: s.id, values: {} })),
      currentTeam: new Map(),
      spec,
      seed: seed + gi * 101,
    }).teams.map((t) => ({ key: g.key, ids: t.members })),
  );
}

/** `count` names "Team N" that none of `taken` has, lowest numbers first. */
export function freeTeamNames(count: number, taken: string[]): string[] {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  const out: string[] = [];
  for (let n = 1; out.length < count; n++) {
    if (!used.has(`team ${n}`)) out.push(`Team ${n}`);
  }
  return out;
}
