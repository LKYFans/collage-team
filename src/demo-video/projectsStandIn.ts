// The demo video's Projects data: an in-memory stand-in for @/projects/data,
// swapped in by next.config.mjs only when COLLAGE_DEMO_VIDEO=1 (the recording
// build, scripts/demo-video). Same exports and the same shapes as the real
// module, so ProjectsScreen and everything under it run unchanged. Nothing is
// saved: a reload starts over.
//
// Seeded with MG486's two panels: Demo Day on the syllabus's panel rubric
// (panelCategories in @/projects/defaults: five criteria at 20%, seven
// requirements, the judges' notes), half graded, and the Week 10 board
// rehearsal, graded and released.

import { panelCategories, type CategoryDraft } from "@/projects/defaults";
import type {
  GradingKey,
  Project,
  ProjectCategory,
  ProjectGrading,
  ProjectResults,
  ProjectScore,
  ProjectSnapshot,
  ProjectsOverview,
  StudentProject,
} from "@/projects/types";
import { COURSE_ID, INSTRUCTOR_NAME, LEADER_LABEL, TEAM_SET_ID } from "./course";

export class ProjectsNotInstalledError extends Error {
  constructor() {
    super("This database has no project tables yet.");
    this.name = "ProjectsNotInstalledError";
  }
}
export class MeasurementsNotInstalledError extends Error {}
export class PanelNotInstalledError extends Error {}
export class ReleaseNotInstalledError extends Error {}

// ------------------------------------------------------------------ seed

const DEMO_DAY = "p-demo-day";
const REHEARSAL = "p-rehearsal";
const JUDGES = [INSTRUCTOR_NAME, "Sarah K. (guest judge)", LEADER_LABEL];
const at = (hhmm: string) => `2027-03-24T${hhmm}:00Z`;

function project(id: string, title: string, graders: number, position: number, released: string | null): Project {
  return {
    id,
    course_id: COURSE_ID,
    title,
    description: "",
    graders_per_team: graders,
    team_set_id: TEAM_SET_ID,
    position,
    released_at: released,
    created_at: "2027-02-01T10:00:00Z",
    updated_at: "2027-03-10T10:00:00Z",
  };
}

/** The syllabus's panel with ids a script can find: c1–c5, r1–r7, n1–n5. */
function demoDayCategories(): ProjectCategory[] {
  const drafts = panelCategories();
  const count = { scale: 0, check: 0, note: 0, measured: 0 };
  const idOf = new Map<string, string>();
  for (const d of drafts) {
    count[d.kind] += 1;
    idOf.set(d.id, `${d.kind === "scale" ? "c" : d.kind === "check" ? "r" : "n"}${count[d.kind]}`);
  }
  return drafts.map((d: CategoryDraft, position) => ({
    ...d,
    id: idOf.get(d.id)!,
    caps_category: d.caps_category ? idOf.get(d.caps_category)! : null,
    project_id: DEMO_DAY,
    position,
    created_at: "2027-02-01T10:00:00Z",
  }));
}

function rehearsalCategories(): ProjectCategory[] {
  const plain = { kind: "scale" as const, unit: "", guidance: "", weight: null, staff_only: false, caps_category: null, cap_score: null };
  const rows: [string, string, string[]][] = [
    ["h1", "The claim holds under questioning", ["Collapsed", "Badly dented", "Held, with gaps", "Held well", "Stronger for it"]],
    ["h2", "Unseen test questions", ["Invented answers", "Several unsupported", "Most answered from the dossier", "All answered or declined", "All, with exact citations"]],
    ["h3", "Whoever we picked could answer", ["Nobody", "One or two", "Most of the team", "Everyone", "Everyone, and they build on each other"]],
  ];
  return rows.map(([id, name, levels], position) => ({ ...plain, id, name, levels, project_id: REHEARSAL, position, created_at: "2027-02-01T10:00:00Z" }));
}

/** What each judge wrote for one criterion, by band. */
const REASONS: Record<string, string[]> = {
  c1: [
    "Frameworks named, not applied.",
    "Uses platform terms but the computation question is skipped.",
    "Locus of computation clear; objectives argued, mostly.",
    "Frameworks drive the claim; good on whose objective the AI serves.",
    "Framework analysis reshaped the decision itself.",
  ],
  c2: [
    "Several answers went beyond the dossier.",
    "Citations loose; hard to trace two of them.",
    "Every source traceable; own evidence is thin.",
    "Two practitioner interviews carry real weight.",
    "Own evidence decisive; exact citations under pressure.",
  ],
  c3: [
    "Confident where the dossier is silent.",
    "Admitted gaps only when pushed.",
    "Declined the questions it couldn't support.",
    "Clear on what would change the claim.",
    "Reported honestly how the claim fared.",
  ],
  c4: [
    "Couldn't answer basic follow-ups.",
    "Fine on prepared questions, shaky on the news item.",
    "Whoever we picked could answer.",
    "Handled the live news item with real reasoning.",
    "Used every challenge to strengthen the claim.",
  ],
  c5: [
    "No alternatives given.",
    "Alternatives mentioned, not argued.",
    "Two rejected alternatives per choice; ethics named.",
    "Trade-offs argued well; who it serves is explicit.",
    "Ethics shapes the artifact.",
  ],
  h1: ["", "", "Held, but 2028 was exposed.", "Held well against the board's challenges.", "Came out stronger."],
  h2: ["", "", "Two answers went beyond the dossier.", "Declined the two the dossier can't support.", "Every citation exact."],
  h3: ["", "", "Two did most of the talking.", "Everyone we picked could answer.", "Everyone, building on each other."],
};

interface Plan {
  team: string;
  slot: number;
  scores: Record<string, number>;
  done: string | null;
  /** Requirement ids not met, with why. */
  notMet?: Record<string, string>;
  notes?: Record<string, string>;
}

const ALL_MET = ["r1", "r2", "r3", "r4", "r5", "r6", "r7"];

const DEMO_DAY_PLAN: Plan[] = [
  // Team Beta presented first: all three judges are done.
  { team: "beta", slot: 1, scores: { c1: 3, c2: 2, c3: 3, c4: 3, c5: 3 }, done: at("13:40"), notMet: { r2: "No claim registered in Week 3; first stated after reading week." }, notes: { n5: "Sharper claim next time: say what would change your mind." } },
  { team: "beta", slot: 2, scores: { c1: 3, c2: 3, c3: 3, c4: 2, c5: 3 }, done: at("13:42"), notMet: { r2: "Registered late." } },
  { team: "beta", slot: 3, scores: { c1: 3, c2: 3, c3: 4, c4: 3, c5: 3 }, done: at("13:45"), notMet: { r2: "Not in Week 3." } },
  // Team Gamma: two done, the seminar leader still writing.
  { team: "gamma", slot: 1, scores: { c1: 4, c2: 5, c3: 4, c4: 4, c5: 4 }, done: at("14:05") },
  { team: "gamma", slot: 2, scores: { c1: 4, c2: 4, c3: 4, c4: 5, c5: 4 }, done: at("14:07") },
  { team: "gamma", slot: 3, scores: { c1: 4, c2: 4 }, done: null },
  // Team Alpha is presenting: the guest judge is done, the seminar leader has started, Youngjin is part-way.
  { team: "alpha", slot: 1, scores: { c1: 4, c2: 4, c3: 3 }, done: null, notes: { n1: "Ben: claim and 2028. Megan: the calculator's edge cases. Mateo: interview method. Aisha: Zendesk's revenue mix." } },
  { team: "alpha", slot: 2, scores: { c1: 4, c2: 4, c3: 4, c4: 4, c5: 3 }, done: at("14:32") },
  { team: "alpha", slot: 3, scores: { c1: 4, c2: 3, c3: 4 }, done: null },
];

// About ten minutes a team, in the Week 10 lecture slot.
const REHEARSAL_PLAN: Plan[] = [
  { team: "alpha", slot: 1, scores: { h1: 3, h2: 4, h3: 4 }, done: "2027-03-17T14:20:00Z" },
  { team: "beta", slot: 1, scores: { h1: 3, h2: 3, h3: 3 }, done: "2027-03-17T14:32:00Z" },
  { team: "gamma", slot: 1, scores: { h1: 4, h2: 5, h3: 4 }, done: "2027-03-17T14:44:00Z" },
  { team: "delta", slot: 1, scores: { h1: 3, h2: 3, h3: 3 }, done: "2027-03-17T15:06:00Z" },
  { team: "epsilon", slot: 1, scores: { h1: 4, h2: 4, h3: 3 }, done: "2027-03-17T15:18:00Z" },
];

function seed() {
  const projects = [
    project(DEMO_DAY, "Demo Day: final presentations", 3, 0, null),
    project(REHEARSAL, "Week 10: board rehearsal", 1, 1, "2027-03-18T09:00:00Z"),
  ];
  const categories = [...demoDayCategories(), ...rehearsalCategories()];
  const gradings: ProjectGrading[] = [];
  const scores: ProjectScore[] = [];
  const add = (projectId: string, judges: string[], plans: Plan[]) => {
    for (const p of plans) {
      const updated = p.done ?? at("14:30");
      gradings.push({ project_id: projectId, team_id: p.team, slot: p.slot, grader_name: judges[p.slot - 1], done_at: p.done, updated_by: "u-staff", updated_at: updated });
      const row = (category_id: string, v: Partial<ProjectScore>): ProjectScore => ({
        project_id: projectId,
        team_id: p.team,
        slot: p.slot,
        category_id,
        score: null,
        reason: "",
        value: null,
        met: null,
        updated_at: updated,
        ...v,
      });
      for (const [cat, score] of Object.entries(p.scores)) scores.push(row(cat, { score, reason: REASONS[cat][score - 1] }));
      // A finished panel grading has a verdict on every requirement.
      if (p.done && projectId === DEMO_DAY) {
        for (const r of ALL_MET) scores.push(row(r, p.notMet?.[r] ? { met: false, reason: p.notMet[r] } : { met: true }));
      }
      for (const [n, text] of Object.entries(p.notes ?? {})) scores.push(row(n, { reason: text }));
    }
  };
  add(DEMO_DAY, JUDGES, DEMO_DAY_PLAN);
  add(REHEARSAL, [INSTRUCTOR_NAME], REHEARSAL_PLAN);
  return { projects, categories, gradings, scores };
}

const db = seed();

// --------------------------------------------------------------- helpers

/** Answer a little later, as a network read would, with a copy (the real read hands back fresh objects too). */
const reply = <T>(value: T, ms = 90): Promise<T> => new Promise((r) => setTimeout(() => r(structuredClone(value)), ms));
const stamp = () => new Date().toISOString();

const listeners = new Map<string, Set<() => void>>();
/** What realtime does on the real database: tell the open project someone wrote. */
const changed = (projectId: string) => setTimeout(() => listeners.get(projectId)?.forEach((f) => f()), 120);

const sameKey = (k: GradingKey) => (g: { project_id: string; team_id: string; slot: number }) =>
  g.project_id === k.projectId && g.team_id === k.teamId && g.slot === k.slot;

function openGrading(k: GradingKey): ProjectGrading {
  let g = db.gradings.find(sameKey(k));
  if (!g) {
    g = { project_id: k.projectId, team_id: k.teamId, slot: k.slot, grader_name: "", done_at: null, updated_by: "u-me", updated_at: stamp() };
    db.gradings.push(g);
  }
  return g;
}

// ------------------------------------------------------------ the reads

export function listProjects(courseId: string): Promise<ProjectsOverview> {
  const projects = db.projects.filter((p) => p.course_id === courseId).sort((a, b) => a.position - b.position);
  const ids = new Set(projects.map((p) => p.id));
  const categoryCount = new Map<string, number>();
  for (const c of db.categories) if (ids.has(c.project_id)) categoryCount.set(c.project_id, (categoryCount.get(c.project_id) ?? 0) + 1);
  const gradings = db.gradings.filter((g) => ids.has(g.project_id)).map(({ project_id, team_id, slot, done_at }) => ({ project_id, team_id, slot, done_at }));
  return new Promise((r) => setTimeout(() => r({ projects: structuredClone(projects), categoryCount, gradings: structuredClone(gradings) }), 90));
}

export function loadProject(projectId: string): Promise<ProjectSnapshot | null> {
  const project = db.projects.find((p) => p.id === projectId);
  if (!project) return reply(null);
  const snap: ProjectSnapshot = {
    project,
    categories: db.categories.filter((c) => c.project_id === projectId).sort((a, b) => a.position - b.position),
    gradings: db.gradings.filter((g) => g.project_id === projectId),
    scores: db.scores.filter((s) => s.project_id === projectId),
  };
  return reply(snap);
}

export async function myTFName(): Promise<string> {
  return "";
}

export function listStudentProjects(courseId: string): Promise<StudentProject[]> {
  return reply(
    db.projects
      .filter((p) => p.course_id === courseId)
      .map((p) => ({ project: p, categories: p.released_at ? db.categories.filter((c) => c.project_id === p.id && !c.staff_only) : [] })),
  );
}

export function myProjectResults(): Promise<ProjectResults> {
  return reply({ released: false });
}

// ----------------------------------------------------------- the writes

export async function createProject(
  input: { courseId: string; title: string; gradersPerTeam: number; position: number },
  categories: CategoryDraft[],
): Promise<Project> {
  const p = project(`p-${db.projects.length + 1}`, input.title.trim(), input.gradersPerTeam, input.position, null);
  p.team_set_id = null;
  db.projects.push(p);
  db.categories.push(...categories.map((c, position) => ({ ...c, project_id: p.id, position, created_at: stamp() })));
  return reply(p);
}

export async function updateProject(projectId: string, patch: Partial<Pick<Project, "title" | "graders_per_team">>): Promise<void> {
  const p = db.projects.find((x) => x.id === projectId);
  if (p) Object.assign(p, patch, { updated_at: stamp() });
  changed(projectId);
  await reply(undefined);
}

export async function setProjectReleased(projectId: string, released: boolean): Promise<Project> {
  const p = db.projects.find((x) => x.id === projectId);
  if (!p) throw new Error("That project isn't there any more.");
  p.released_at = released ? stamp() : null;
  changed(projectId);
  return reply(p, 250);
}

export async function deleteProject(projectId: string): Promise<void> {
  db.projects = db.projects.filter((p) => p.id !== projectId);
  await reply(undefined);
}

export async function saveCategories(projectId: string, drafts: CategoryDraft[]): Promise<void> {
  db.categories = [
    ...db.categories.filter((c) => c.project_id !== projectId),
    ...drafts.map((c, position) => ({ ...c, project_id: projectId, position, created_at: stamp() })),
  ];
  changed(projectId);
  await reply(undefined);
}

export async function saveGraderName(k: GradingKey, name: string): Promise<ProjectGrading> {
  const g = openGrading(k);
  g.grader_name = name.trim();
  g.updated_at = stamp();
  changed(k.projectId);
  return reply(g);
}

export async function saveScore(
  k: GradingKey,
  categoryId: string,
  draft: { score: number | null; reason: string; value?: number | null; met?: boolean | null },
): Promise<ProjectScore> {
  const g = openGrading(k);
  g.updated_at = stamp();
  let s = db.scores.find((x) => sameKey(k)(x) && x.category_id === categoryId);
  if (!s) {
    s = { project_id: k.projectId, team_id: k.teamId, slot: k.slot, category_id: categoryId, score: null, reason: "", value: null, met: null, updated_at: stamp() };
    db.scores.push(s);
  }
  s.score = draft.score;
  s.reason = draft.reason;
  if (draft.value !== undefined) s.value = draft.value;
  if (draft.met !== undefined) s.met = draft.met;
  s.updated_at = stamp();
  changed(k.projectId);
  return reply(s);
}

export async function setGradingDone(k: GradingKey, done: boolean): Promise<ProjectGrading> {
  const g = db.gradings.find(sameKey(k));
  if (!g) throw new Error("That grading isn't there any more. Reload and try again.");
  g.done_at = done ? stamp() : null;
  g.updated_at = stamp();
  changed(k.projectId);
  return reply(g, 200);
}

export async function releaseGrading(k: GradingKey, onlyIfNamed?: string): Promise<boolean> {
  const scored = db.scores.some((s) => sameKey(k)(s) && (s.score !== null || s.reason.trim() || s.value !== null || s.met !== null));
  const g = db.gradings.find(sameKey(k));
  if (scored || !g || g.done_at || (onlyIfNamed !== undefined && g.grader_name !== onlyIfNamed.trim())) return reply(false);
  db.gradings = db.gradings.filter((x) => x !== g);
  changed(k.projectId);
  return reply(true);
}

export async function clearGrading(k: GradingKey): Promise<void> {
  db.gradings = db.gradings.filter((g) => !sameKey(k)(g));
  db.scores = db.scores.filter((s) => !sameKey(k)(s));
  changed(k.projectId);
  await reply(undefined);
}

export function watchProject(projectId: string, onChange: () => void): () => void {
  const set = listeners.get(projectId) ?? new Set<() => void>();
  set.add(onChange);
  listeners.set(projectId, set);
  return () => {
    set.delete(onChange);
  };
}
