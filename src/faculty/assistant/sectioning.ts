// A drafted change to the sections, checked against the course as it is now,
// written, and put back.
//
// The assistant's set_sections draft says "this student, that section" in
// refs. This is the half that decides whether the draft still makes sense —
// every ref found, nobody sent to two sections, no two sections sharing a name
// — and turns it into the writes Roster and teams makes by hand: rename,
// make, put in.
//
// It keeps the promises seating.ts keeps for teams:
//
// NOTHING IS DELETED. A section the draft empties is left standing, and no
// team is touched: a student's section is their own row, and their team is
// where it was.
//
// ANYONE THE DRAFT DOES NOT MENTION STAYS PUT.
//
// A DRAFT IS APPLIED WHOLE OR NOT AT ALL. Any ref the course does not have
// keeps Apply shut.
//
// A new section the course already has, by its name folded the way the
// importer folds it, IS that section — joined, not made twice. That is also
// what lets Apply run again after a failure part-way: the section the first
// press made is now one the course has.

import type { SectionsProposal } from "@/assistant/types";
import { addSection, removeSection, renameSection, setStudentsSection } from "@/checkins/data";
import { NO_SECTION, sectionKey, sectionNameKey as fold, teamSectionKeys } from "@/checkins/sections";
import type { CourseSection, CourseTF, Student, TeamWithMembers } from "@/checkins/types";
import type { Refs } from "./snapshot";

/** Where students go: a section the course has, one to make (by its folded name), or none. */
type Dest = { kind: "existing"; section: CourseSection } | { kind: "new"; key: string } | { kind: "none" };

export interface SectionChange {
  student: Student;
  /** The section they are in today, by today's name. Null when in none. */
  from: string | null;
  /** The same, by id — what Undo puts them back in. */
  fromId: string | null;
  /** The section they will be in, by the name it will have. Null: none. */
  to: string | null;
  toNew: boolean;
}

/** Everyone going to one place. */
export interface SectionGroup {
  to: { kind: "existing"; sectionId: string } | { kind: "new"; name: string } | { kind: "none" };
  studentIds: string[];
}

export interface SectionsPlan {
  /** Sections to make, by name, in the order the draft names them. */
  create: string[];
  renames: { sectionId: string; from: string; to: string }[];
  changes: SectionChange[];
  groups: SectionGroup[];
  nextPosition: number;
  /** Each section the draft adds to, takes from or makes, and how many it ends with. */
  after: { name: string; count: number; isNew: boolean }[];
  /** Sections that have people today and will have nobody. Left standing. */
  emptied: string[];
  /** Teams that are inside one section today and will not be. Said, not refused. */
  mixed: string[];
  unresolved: { entry: string; reason: string }[];
  /** Anything that keeps Apply shut. */
  problems: string[];
}

/** What an Apply wrote, kept so Undo can put it back. */
export interface SectionsRecord {
  /** Each student moved: the section they were in before (null: none), and the one they went to. */
  moved: { studentId: string; from: string | null; to: string | null }[];
  created: { sectionId: string; name: string }[];
  renamed: { sectionId: string; from: string; to: string }[];
}

export interface SectionsOutcome {
  moved: number;
  created: number;
  renamed: number;
  record: SectionsRecord;
}

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;
const destKey = (d: Dest) => (d.kind === "existing" ? `id:${d.section.id}` : d.kind === "new" ? `new:${d.key}` : NO_SECTION);

const NO_TABLE =
  "This course's database has no sections yet. Run supabase/migrations/0069_sections.sql in the Supabase " +
  "SQL editor, then reload.";

export function planSections(
  proposal: SectionsProposal,
  refs: Refs,
  roster: Student[],
  /** Null on a database without sections (0069). */
  sections: CourseSection[] | null,
  /** The teams in use, only to say which ones the draft would split across two sections. */
  teams: TeamWithMembers[],
): SectionsPlan {
  const problems: string[] = [];
  const ordered = [...(sections ?? [])].sort(byPosition);
  const empty: SectionsPlan = {
    create: [],
    renames: [],
    changes: [],
    groups: [],
    nextPosition: 0,
    after: [],
    emptied: [],
    mixed: [],
    unresolved: proposal.unresolved,
    problems: [NO_TABLE],
  };
  if (!sections) return empty;

  const byId = new Map(ordered.map((c) => [c.id, c]));
  const find = (ref: string): CourseSection | null => {
    const id = refs.sections.get(ref);
    if (!id) problems.push(`The draft names a section (${ref}) the course does not have.`);
    else if (!byId.has(id)) problems.push(`A section the draft names (${ref}) has since been removed.`);
    return id ? (byId.get(id) ?? null) : null;
  };

  const renameTo = new Map<string, string>();
  for (const r of proposal.renames) {
    const section = find(r.section);
    if (!section) continue;
    const before = renameTo.get(section.id);
    if (before !== undefined && before !== r.name) {
      problems.push(`The draft renames ${section.name} twice — to "${before}" and to "${r.name}".`);
    } else if (r.name !== section.name) {
      renameTo.set(section.id, r.name);
    }
  }
  const nameOf = (c: CourseSection) => renameTo.get(c.id) ?? c.name;
  // Only clashes the DRAFT makes: two sections the database already let share
  // a folded name are not the assistant's doing.
  for (const [id, name] of renameTo) {
    if (ordered.some((c) => c.id !== id && fold(nameOf(c)) === fold(name))) {
      problems.push(`Two sections would both be called "${name}".`);
    }
  }
  // First on the screen wins when two already share a folded name.
  const byName = new Map([...ordered].reverse().map((c) => [fold(nameOf(c)), c]));

  const spelling = new Map<string, string>();
  const named = (name: string): Dest => {
    const key = fold(name);
    const twin = byName.get(key);
    if (twin) return { kind: "existing", section: twin };
    if (!spelling.has(key)) spelling.set(key, name);
    return { kind: "new", key };
  };
  for (const name of proposal.newSections) named(name);

  const student = new Map(roster.map((s) => [s.id, s]));
  const targets = new Map<string, Dest>();
  for (const m of proposal.moves) {
    const id = refs.students.get(m.student);
    if (!id) {
      problems.push(`The draft names a student (${m.student}) the class does not have.`);
      continue;
    }
    const s = student.get(id);
    if (!s) {
      problems.push(`A student the draft names (${m.student}) is no longer on the roster.`);
      continue;
    }
    let dest: Dest | null;
    if (m.to.kind === "section") {
      const section = find(m.to.section);
      dest = section ? { kind: "existing", section } : null;
    } else if (m.to.kind === "new") {
      dest = named(m.to.name);
    } else {
      dest = { kind: "none" };
    }
    if (!dest) continue;
    const prev = targets.get(s.id);
    if (prev && destKey(prev) !== destKey(dest)) {
      problems.push(`The draft puts ${s.name} in two sections.`);
      continue;
    }
    targets.set(s.id, dest);
  }

  const known = new Set(ordered.map((c) => c.id));
  const nowIn = (s: Student) => {
    const key = sectionKey(s, known);
    return key === NO_SECTION ? null : (byId.get(key) as CourseSection);
  };
  const nameOfDest = (d: Dest) =>
    d.kind === "existing" ? nameOf(d.section) : d.kind === "new" ? (spelling.get(d.key) as string) : null;

  const changes: SectionChange[] = [];
  const groups = new Map<string, SectionGroup>();
  for (const [sid, dest] of targets) {
    const s = student.get(sid) as Student;
    const from = nowIn(s);
    if (dest.kind === "none" ? from === null : dest.kind === "existing" && from?.id === dest.section.id) continue;
    changes.push({ student: s, from: from?.name ?? null, fromId: from?.id ?? null, to: nameOfDest(dest), toNew: dest.kind === "new" });
    const k = destKey(dest);
    const to: SectionGroup["to"] =
      dest.kind === "existing"
        ? { kind: "existing", sectionId: dest.section.id }
        : dest.kind === "new"
          ? { kind: "new", name: spelling.get(dest.key) as string }
          : { kind: "none" };
    const g = groups.get(k) ?? { to, studentIds: [] };
    groups.set(k, { ...g, studentIds: [...g.studentIds, sid] });
  }

  // Counted from the roster as it will be: everyone not moving stays where they are.
  const moving = new Map(changes.map((c) => [c.student.id, c]));
  const keyAfter = (s: Student): string => {
    const dest = moving.has(s.id) ? targets.get(s.id) : undefined;
    return dest ? destKey(dest) : sectionKey(s, known) === NO_SECTION ? NO_SECTION : `id:${sectionKey(s, known)}`;
  };
  const countAfter = (key: string) => roster.filter((s) => keyAfter(s) === key).length;
  const touched = ordered.filter(
    (c) => groups.has(`id:${c.id}`) || changes.some((ch) => ch.fromId === c.id) || renameTo.has(c.id),
  );
  const create = [...spelling.values()];
  const after = [
    ...touched.map((c) => ({ name: nameOf(c), count: countAfter(`id:${c.id}`), isNew: false })),
    ...[...spelling.keys()].map((key) => ({ name: spelling.get(key) as string, count: countAfter(`new:${key}`), isNew: true })),
  ];
  const emptied = touched.filter((c) => roster.some((s) => sectionKey(s, known) === c.id) && countAfter(`id:${c.id}`) === 0);

  // A team that is inside one section now and would not be afterwards. The
  // draft is still hers to apply — a student can change section mid-term —
  // but the teams screen would show the team as mixed, and she should know first.
  const afterOf = new Map(roster.map((s) => [s.id, keyAfter(s)]));
  const mixed = teams
    .filter((t) => t.members.some((m) => moving.has(m.id)))
    .filter((t) => teamSectionKeys(t, known).length === 1 && new Set(t.members.map((m) => afterOf.get(m.id))).size > 1)
    .map((t) => t.name);

  return {
    create,
    renames: [...renameTo].map(([sectionId, to]) => ({ sectionId, from: (byId.get(sectionId) as CourseSection).name, to })),
    changes,
    groups: [...groups.values()],
    nextPosition: ordered.reduce((n, c) => Math.max(n, c.position), -1) + 1,
    after,
    emptied: emptied.map(nameOf),
    mixed,
    unresolved: proposal.unresolved,
    // Once each: three moves into the same missing section are one problem.
    problems: [...new Set(problems)],
  };
}

/**
 * Rename, make, then put in. Renames go first so a name the draft frees is
 * free before a new section takes it.
 */
export async function applySections(courseId: string, plan: SectionsPlan): Promise<SectionsOutcome> {
  if (plan.problems.length) throw new Error(`This draft cannot be applied: ${plan.problems[0]}`);
  for (const r of plan.renames) await renameSection(r.sectionId, r.to);
  const made = new Map<string, string>();
  const created: SectionsRecord["created"] = [];
  let position = plan.nextPosition;
  for (const name of plan.create) {
    const row = await addSection(courseId, name, position++);
    made.set(fold(name), row.id);
    created.push({ sectionId: row.id, name });
  }
  const idOf = (g: SectionGroup) =>
    g.to.kind === "existing" ? g.to.sectionId : g.to.kind === "new" ? (made.get(fold(g.to.name)) as string) : null;
  for (const g of plan.groups) await setStudentsSection(g.studentIds, idOf(g));
  const toOf = new Map(plan.groups.flatMap((g) => g.studentIds.map((id) => [id, idOf(g)] as const)));
  return {
    moved: plan.changes.length,
    created: created.length,
    renamed: plan.renames.length,
    record: {
      moved: plan.changes.map((c) => ({ studentId: c.student.id, from: c.fromId, to: toOf.get(c.student.id) ?? null })),
      created,
      renamed: plan.renames,
    },
  };
}

export interface SectionsUndoPlan {
  /** Students to put back, by the section they go back to (null: none). */
  restore: { sectionId: string | null; studentIds: string[] }[];
  renameBack: { sectionId: string; to: string }[];
  /** Sections the draft made that end up with nobody in them. */
  remove: { sectionId: string; name: string }[];
  /** Everything left as it is, one sentence each. */
  notes: string[];
}

/**
 * Undo, checked against the course as it is NOW, as teamUndo.ts checks teams:
 * a student goes back only if still in the section the draft put them in, a
 * name goes back only if it is still the one the draft gave, and a section the
 * draft made is removed only if nobody is in it and no TF has been put on it.
 */
export function planSectionsUndo(
  record: SectionsRecord,
  roster: Student[],
  sections: CourseSection[],
  tfs: Pick<CourseTF, "section_ids">[],
): SectionsUndoPlan {
  const live = new Map(sections.map((c) => [c.id, c]));
  const known = new Set(live.keys());
  const byId = new Map(roster.map((s) => [s.id, s]));
  const now = (s: Student) => (sectionKey(s, known) === NO_SECTION ? null : sectionKey(s, known));
  const notes: string[] = [];
  const back = new Map<string | null, string[]>();
  for (const m of record.moved) {
    const s = byId.get(m.studentId);
    if (!s) {
      notes.push("A student is no longer on the roster, so was left out.");
    } else if (now(s) === m.from) {
      // Already back — a retry after an undo that failed part-way.
    } else if (now(s) !== m.to) {
      notes.push(`${s.name} has been moved since, so was left where they are.`);
    } else if (m.from !== null && !live.has(m.from)) {
      notes.push(`${s.name} was in a section that has since been removed, so was left where they are.`);
    } else {
      back.set(m.from, [...(back.get(m.from) ?? []), s.id]);
    }
  }

  const renameBack: SectionsUndoPlan["renameBack"] = [];
  for (const r of record.renamed) {
    const c = live.get(r.sectionId);
    if (!c || c.name === r.from) continue;
    if (c.name === r.to) renameBack.push({ sectionId: r.sectionId, to: r.from });
    else notes.push(`${c.name} has been renamed again since, so it keeps that name.`);
  }

  const leaving = new Set([...back.values()].flat());
  const remove: SectionsUndoPlan["remove"] = [];
  for (const made of record.created) {
    const c = live.get(made.sectionId);
    if (!c) continue;
    if (roster.some((s) => now(s) === c.id && !leaving.has(s.id))) {
      notes.push(`${c.name} has students in it the draft did not put there, so it stays.`);
    } else if (tfs.some((t) => t.section_ids?.includes(c.id))) {
      notes.push(`${c.name} has a TF on it now, so it stays.`);
    } else {
      remove.push({ sectionId: c.id, name: c.name });
    }
  }

  return { restore: [...back].map(([sectionId, studentIds]) => ({ sectionId, studentIds })), renameBack, remove, notes };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Put students back, then names, then remove the empty sections the draft made. Says what it did. */
export async function applySectionsUndo(plan: SectionsUndoPlan): Promise<string> {
  for (const r of plan.restore) await setStudentsSection(r.studentIds, r.sectionId);
  for (const r of plan.renameBack) await renameSection(r.sectionId, r.to);
  for (const r of plan.remove) await removeSection(r.sectionId);
  const restored = plan.restore.reduce((n, r) => n + r.studentIds.length, 0);
  const parts = [
    restored ? `moved ${plural(restored, "student", "students")} back` : "",
    plan.renameBack.length ? `renamed ${plural(plan.renameBack.length, "section", "sections")} back` : "",
    plan.remove.length ? `removed ${plural(plan.remove.length, "section", "sections")} it made` : "",
  ].filter(Boolean);
  return [parts.length ? `Undone — ${parts.join(", ")}.` : "Nothing was left to undo.", ...plan.notes].join("\n");
}

export function sectionsOutcomeText(out: SectionsOutcome): string {
  const parts = [
    out.moved ? `moved ${plural(out.moved, "student", "students")}` : "",
    out.created ? `made ${plural(out.created, "section", "sections")}` : "",
    out.renamed ? `renamed ${plural(out.renamed, "section", "sections")}` : "",
  ].filter(Boolean);
  return parts.length ? `Applied — ${parts.join(", ")}. Nothing was deleted.` : "Applied.";
}
