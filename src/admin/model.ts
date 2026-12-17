// The admin page's rules, without React or the database: what a class row
// is, how buckets are grouped and picked, and how the list is searched.

import { BUCKETS, bucketDef } from "@/buckets/registry";
import type { BucketId } from "@/buckets/types";
import { RULES } from "@/classRules/registry";
import type { RuleDef, RuleId } from "@/classRules/types";

/** One row of admin_classes() (0069): class details and counts, no student names. */
export interface AdminClass {
  id: string;
  name: string;
  code: string | null;
  term: string | null;
  created_at: string;
  instructor_email: string | null;
  instructor_name: string | null;
  /** Made for an address nobody has signed in with yet. */
  waiting_for_instructor: boolean;
  students: number;
  tfs: number;
  buckets: string[];
  rules: string[];
  student_code: string | null;
}

/** admin_class_staff(): the instructor and the TFs. */
export interface StaffRow {
  role: "instructor" | "tf";
  name: string | null;
  email: string | null;
  signed_in: boolean;
}

/** admin_class_changes(): one switch, newest first. */
export interface ChangeRow {
  changed_at: string;
  kind: "bucket" | "rule";
  item_id: string;
  enabled: boolean;
  changed_by: string | null;
}

/** The buckets in the order and groups the admin page shows them. */
export const BUCKET_GROUPS: readonly { label: string; ids: readonly BucketId[] }[] = [
  { label: "Coursework", ids: ["assignments"] },
  { label: "In class", ids: ["live_questions", "live_discussion", "projects"] },
  { label: "Teams", ids: ["teams", "peer_eval", "team_files"] },
  { label: "Insight and help", ids: ["instructor_ai"] },
];

/**
 * Buckets planned and not built (docs/buckets.md). Shown so an admin sees
 * what is coming; never switchable, and the database has no row for them.
 */
export const PLANNED: readonly { id: string; group: string; label: string; blurb: string; status: string; needs?: string }[] = [
  {
    id: "on_platform_work",
    group: "Coursework",
    label: "On-platform work",
    blurb: "Students work here; drafts and notes show their thinking, not just the final answer.",
    status: "To build",
  },
  {
    id: "ai_for_students",
    group: "Coursework",
    label: "AI for students",
    blurb: "An AI helper students use while working, with every use recorded.",
    status: "To build",
    needs: "On-platform work",
  },
  {
    id: "student_progress",
    group: "Insight and help",
    label: "Student progress",
    blurb: "One page per student showing how they're doing across the class.",
    status: "Partly built",
  },
  {
    id: "formative_checks",
    group: "Insight and help",
    label: "Formative checks",
    blurb: "Low-stakes checks that give feedback rather than grades. Waiting on a definition.",
    status: "To define",
  },
];

const KNOWN = new Set<string>(BUCKETS.map((b) => b.id));

/** Whether an id names a bucket this code knows. */
export function isBucketId(id: string): id is BucketId {
  return KNOWN.has(id);
}

/**
 * The buckets picked and everything they need, as the database will make
 * them (admin_create_course follows requires the same way).
 */
export function withNeeds(picked: Iterable<BucketId>): Set<BucketId> {
  const out = new Set<BucketId>();
  const visit = (id: BucketId) => {
    if (out.has(id)) return;
    out.add(id);
    for (const r of bucketDef(id).requires) visit(r);
  };
  for (const id of picked) visit(id);
  return out;
}

/**
 * The buckets that are on only because something picked needs them, each
 * with the first picked bucket that needs it: "Teams, for Project grading".
 */
export function addedFor(picked: ReadonlySet<BucketId>): Map<BucketId, BucketId> {
  const out = new Map<BucketId, BucketId>();
  for (const p of BUCKETS.map((b) => b.id).filter((id) => picked.has(id))) {
    for (const need of withNeeds([p])) {
      if (need !== p && !picked.has(need) && !out.has(need)) out.set(need, p);
    }
  }
  return out;
}

/**
 * The buckets that need this one and are on: switching it off leaves them on
 * but unusable (active.ts counts a bucket active only with what it needs).
 */
export function dependents(id: BucketId, on: ReadonlySet<string>): BucketId[] {
  return BUCKETS.filter((b) => on.has(b.id) && b.requires.includes(id)).map((b) => b.id);
}

/** The class rules in sets, AP 50's first, as the admin page lists them. */
export function rulesBySet(): { set: RuleDef["set"]; label: string; rules: RuleDef[] }[] {
  return [
    { set: "ap50" as const, label: "AP 50 rules", rules: RULES.filter((r) => r.set === "ap50") },
    { set: "common" as const, label: "Common rules", rules: RULES.filter((r) => r.set === "common") },
  ];
}

/** The rules a rule needs that are off: switching it on is refused until they're on. */
export function missingNeeds(id: RuleId, on: ReadonlySet<string>): RuleId[] {
  const def = RULES.find((r) => r.id === id);
  return (def?.needs ?? []).filter((n) => !on.has(n));
}

/** The rules that need this one and are on: switching it off is refused until they're off. */
export function ruleDependents(id: RuleId, on: ReadonlySet<string>): RuleId[] {
  return RULES.filter((r) => on.has(r.id) && (r.needs ?? []).includes(id)).map((r) => r.id);
}

/** "AP 50 · 7", "Common · 1": a class's rules counted by set, for the list. */
export function ruleCounts(rules: readonly string[]): string[] {
  const out: string[] = [];
  const ap50 = rules.filter((r) => r.startsWith("ap50.")).length;
  const common = rules.filter((r) => r.startsWith("common.")).length;
  if (ap50) out.push(`AP 50 · ${ap50}`);
  if (common) out.push(`Common · ${common}`);
  return out;
}

/** Every term the classes use, newest-looking first (as written; terms are free text). */
export function termsOf(classes: readonly AdminClass[]): string[] {
  const seen = new Set<string>();
  for (const c of classes) if (c.term) seen.add(c.term);
  return [...seen].sort((a, b) => b.localeCompare(a));
}

/**
 * The classes matching a search and a term. The search reads the class's
 * name, code and term and its instructor's name and email, ignoring case.
 */
export function filterClasses(classes: readonly AdminClass[], query: string, term: string | null): AdminClass[] {
  const q = query.trim().toLowerCase();
  return classes.filter((c) => {
    if (term && c.term !== term) return false;
    if (!q) return true;
    return [c.name, c.code, c.term, c.instructor_name, c.instructor_email]
      .some((v) => (v ?? "").toLowerCase().includes(q));
  });
}

/** Whether a string looks enough like an email to send to the database. */
export function looksLikeEmail(s: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim());
}

/** An entry for the AI list: an address, or "@" and a domain. */
export function looksLikeAiEntry(s: string): boolean {
  const e = s.trim().toLowerCase();
  return /^@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e) || /^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e);
}

/** A bucket's or rule's name for the change log; the id when it's not one this code knows. */
export function itemLabel(kind: "bucket" | "rule", id: string): string {
  if (kind === "bucket") return isBucketId(id) ? bucketDef(id).label : id;
  return RULES.find((r) => r.id === id)?.label ?? id;
}
