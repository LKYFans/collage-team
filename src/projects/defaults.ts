// What a new project starts with. A project fair: four categories a fair is
// usually judged on, each point a description rather than a number. Or a
// panel of judges, as MG486's syllabus grades its board rehearsal and Demo
// Day: five criteria at 20% each, the six requirements as met / not met — one
// fabricated citation capping grounding at Pass — and room for the judges'
// own notes, most of them never shown to students. Or nothing. All editable.

import type { CategoryKind, ProjectCategory } from "./types";

export interface CategoryDraft {
  id: string;
  name: string;
  /** levels[0] describes a 1, levels[4] a 5. */
  levels: string[];
  kind: CategoryKind;
  /** What a measured category's number is in. Kept while it's a scale, for if it's measured again. */
  unit: string;
  /** What to look for (0067). */
  guidance: string;
  /** Share of the score in percent, or null for an equal share (0067). */
  weight: number | null;
  /** Never shown to students (0067). */
  staff_only: boolean;
  /** A check's cap on a scored category while it isn't met (0067). */
  caps_category: string | null;
  cap_score: number | null;
}

/** The panel fields a category has when it uses none of them. */
const PLAIN = { guidance: "", weight: null, staff_only: false, caps_category: null, cap_score: null } as const;

/** A saved category as the editor holds it. */
export const draftOf = (c: ProjectCategory): CategoryDraft => ({
  id: c.id,
  name: c.name,
  levels: [...c.levels],
  kind: c.kind,
  unit: c.unit,
  // A row read without 0067's columns has none of these.
  guidance: c.guidance ?? "",
  weight: c.weight ?? null,
  staff_only: c.staff_only ?? false,
  caps_category: c.caps_category ?? null,
  cap_score: c.cap_score ?? null,
});

type Seed = Pick<CategoryDraft, "name" | "levels"> & Partial<Omit<CategoryDraft, "id" | "name" | "levels">>;

const DEFAULT_CATEGORIES: Seed[] = [
  {
    name: "Robustness",
    levels: [
      "Doesn't work, or breaks during the demo.",
      "Works only with help; fragile.",
      "Works, with a failure or two.",
      "Works reliably; minor wobbles.",
      "Works every time, however it's handled.",
    ],
  },
  {
    name: "Design",
    levels: [
      "No design choices of their own.",
      "Few choices, mostly the obvious ones.",
      "Sensible design with some original choices.",
      "Thoughtful design; can say why for each choice.",
      "Inventive; solves the problem in a way that surprises.",
    ],
  },
  {
    name: "Physics",
    levels: [
      "Can't explain how it works.",
      "Names the ideas but can't tie them to the build.",
      "Explains the main physics correctly.",
      "Explains it clearly, with numbers or estimates.",
      "Predicted how it would behave and tested the prediction.",
    ],
  },
  {
    name: "Presentation",
    levels: [
      "Hard to follow; no clear story.",
      "Some parts clear; key steps missing.",
      "Clear: what they built and why.",
      "Clear and well paced; every member takes part.",
      "Compelling; answers questions before they're asked.",
    ],
  },
];

// ------------------------------------------------- MG486: a panel of judges

/** The syllabus's bands, 1 to 5: "caps the grounding criterion at Pass" is a 2. */
const MG486_CRITERIA: Seed[] = [
  {
    name: "Framework application",
    guidance:
      "Explains its reasoning in the course's terms, including where its own locus of computation sits and whose objective it serves.",
    levels: [
      "Fail: course frameworks absent or misused; no account of where computation sits or whose objective the artifact serves.",
      "Pass: names course concepts but applies them loosely; locus of computation and objectives asserted, not argued.",
      "Merit: applies the frameworks correctly to the firm's decision; says where computation sits and whose objective it serves.",
      "Distinction: the frameworks drive the analysis; the claim follows from them, with computation and objectives traced through the decision.",
      "Outstanding: the frameworks reveal something about the decision the team couldn't have seen without them, and the team knows their limits.",
    ],
  },
  {
    name: "Grounding and provenance",
    guidance:
      "Answers only from the team's curated dossier and cites its sources; every source has a URL or DOI. At least a quarter of the dossier is the team's own evidence. One fabricated or misattributed citation caps this at Pass.",
    levels: [
      "Fail: answers go beyond the dossier, or citations don't say what is claimed.",
      "Pass: mostly answers from the dossier; citations loose or hard to check.",
      "Merit: answers from the dossier with correct citations; every source traceable.",
      "Distinction: every answer traceable to a specific source; the team's own evidence carries real weight.",
      "Outstanding: sources weighed for quality, own evidence decisive, unseen questions answered with exact citations.",
    ],
  },
  {
    name: "Honesty under uncertainty",
    guidance:
      "Says when its sources do not support an answer, and declines the unseen test questions the dossier can't support. At Demo Day: did the registered claim survive, and what did the evidence change?",
    levels: [
      "Fail: answers confidently where the dossier is silent.",
      "Pass: sometimes says when the sources don't support an answer; not consistently.",
      "Merit: reliably says when the dossier doesn't support an answer and declines what it can't support.",
      "Distinction: separates well supported, weakly supported and unknown; says what evidence would change the claim.",
      "Outstanding: uncertainty is designed in; the team reports honestly how the registered claim fared.",
    ],
  },
  {
    name: "Robustness under questioning",
    guidance:
      "The panel chooses which member answers each question, on design choices as well as content. On Demo Day the judges bring one new item of news to reason about live. Audit flags become questions.",
    levels: [
      "Fail: the artifact or the team can't answer basic questions about the claim.",
      "Pass: answers prepared questions; struggles with follow-ups or the live news item.",
      "Merit: holds up under the panel's questions; whichever member is chosen can answer.",
      "Distinction: handles hard follow-ups and the live news item with reasoning, not recital.",
      "Outstanding: uses each challenge to strengthen the claim; every member defends the work with command.",
    ],
  },
  {
    name: "Design rationale and ethics",
    guidance:
      "The design and strategy memo: for each major design choice (what the dossier includes, how uncertainty is handled, the claim itself), at least two alternatives considered and rejected, and why.",
    levels: [
      "Fail: no reasons given for design choices; ethical questions ignored.",
      "Pass: some choices explained; alternatives and ethics treated superficially.",
      "Merit: each major choice explained with at least two rejected alternatives; ethical questions named.",
      "Distinction: trade-offs argued convincingly; ethics (who it serves, how it could mislead) addressed in the design.",
      "Outstanding: a model of design judgment; ethics shapes the artifact rather than being added on.",
    ],
  },
].map((c) => ({ ...c, kind: "scale" as const, weight: 20 }));

const NO_LEVELS = ["", "", "", "", ""];

/** The six requirements, met or not. The fourth is two: the questions, and the citation rule. */
const MG486_REQUIREMENTS: Seed[] = [
  {
    name: "Own evidence (at least a quarter of the dossier)",
    guidance:
      "Interviews with at least two practitioners, the team's own analysis of public data, or a test with at least five users. Notes, transcripts or data submitted, with interviewees' contact details for spot checks.",
  },
  {
    name: "Claim registered in Week 3",
    guidance: "The strategic claim and what evidence would change the team's mind, registered in Week 3.",
  },
  {
    name: "Record of the process",
    guidance:
      "A build log (what changed, why, what was tested), shared links to the build conversations in Claude, and the Week 8 red-team findings fixed and recorded.",
  },
  {
    name: "Unseen test questions",
    guidance:
      "The ten questions sent before Week 10: answered from the dossier with correct citations, and declined where the dossier can't support them.",
  },
  {
    name: "No fabricated or misattributed citation",
    guidance:
      "Not met if any citation is made up, or attributed to a source that doesn't say it. While not met, grounding and provenance can be at most a 2 (Pass).",
    cap_score: 2,
  },
  {
    name: "Individual defence",
    guidance: "Each member the panel chose could answer, on design choices as well as content.",
  },
  {
    name: "Rejected alternatives",
    guidance: "The memo names at least two rejected alternatives, and why, for each major design choice.",
  },
].map((c) => ({ ...c, levels: NO_LEVELS, kind: "check" as const }));

/** The judges' own boxes. Only the last is for the team. */
const MG486_NOTES: Seed[] = [
  {
    name: "Questions asked, and who answered",
    guidance: "Which member the panel picked for each question, and how they did. For peer evaluation and the individual defence.",
    staff_only: true,
  },
  {
    name: "Live news item",
    guidance: "The item of news the judges brought, and how the team reasoned about it.",
    staff_only: true,
  },
  {
    name: "AI audit flags",
    guidance: "Each flag the audit agent raised, the question it became, and the answer. The teaching team decides the mark, not the agent.",
    staff_only: true,
  },
  {
    name: "Prize nomination",
    guidance: "Best artifact prize: nominate this team, and say why.",
    staff_only: true,
  },
  {
    name: "Comments for the team",
    guidance: "What the team should hear. Students see this once results are released.",
  },
].map((c) => ({ ...c, levels: NO_LEVELS, kind: "note" as const }));

const newId = (): string => crypto.randomUUID();

const fromSeed = (c: Seed): CategoryDraft => ({
  ...PLAIN,
  kind: "scale",
  unit: "",
  ...c,
  levels: [...c.levels],
  id: newId(),
});

export const defaultCategories = (): CategoryDraft[] => DEFAULT_CATEGORIES.map(fromSeed);

/** MG486's panel, with the citation rule pointing at grounding and provenance. */
export function panelCategories(): CategoryDraft[] {
  const criteria = MG486_CRITERIA.map(fromSeed);
  const grounding = criteria[1].id;
  const requirements = MG486_REQUIREMENTS.map(fromSeed).map((c) =>
    c.cap_score !== null ? { ...c, caps_category: grounding } : c,
  );
  return [...criteria, ...requirements, ...MG486_NOTES.map(fromSeed)];
}

export const blankCategory = (kind: CategoryKind = "scale"): CategoryDraft => ({
  ...PLAIN,
  id: newId(),
  name: "",
  levels: ["", "", "", "", ""],
  kind,
  unit: "",
});

export interface RubricTemplate {
  key: "fair" | "panel" | "blank";
  name: string;
  /** One line on what's in it. */
  about: string;
  graders: number;
  categories: () => CategoryDraft[];
}

/** What a new project can start from. The first is the default. */
export const TEMPLATES: RubricTemplate[] = [
  {
    key: "fair",
    name: "Project fair",
    about: "Four 1–5 scores, each with a reason: robustness, design, physics, presentation.",
    graders: 2,
    categories: defaultCategories,
  },
  {
    key: "panel",
    name: "Panel of judges (MG486)",
    about:
      "The syllabus's five criteria at 20% each, its six requirements as met / not met, and notes for the judges.",
    graders: 3,
    categories: panelCategories,
  },
  {
    key: "blank",
    name: "Blank",
    about: "One empty category to start from.",
    graders: 2,
    categories: () => [blankCategory()],
  },
];

/** The first thing stopping these from being saved, in words, or null. */
export function problemWith(title: string, graders: number, categories: CategoryDraft[]): string | null {
  if (!title.trim()) return "Give the project a title";
  if (!Number.isInteger(graders) || graders < 1 || graders > 8) return "Graders per team: 1 to 8";
  if (categories.length === 0) return "Add a category";
  const unnamed = categories.findIndex((c) => !c.name.trim());
  if (unnamed >= 0) return `Category ${unnamed + 1} needs a name`;
  for (const c of categories) {
    if (c.weight !== null && !(Number.isFinite(c.weight) && c.weight >= 0 && c.weight <= 100)) {
      return `${c.name.trim()}: a weight is 0 to 100%`;
    }
    if (c.kind === "check" && c.cap_score !== null) {
      const target = categories.find((t) => t.id === c.caps_category);
      if (!target || (target.kind !== "scale" && target.kind !== "measured")) {
        return `${c.name.trim()}: pick the score it caps`;
      }
      if (!Number.isInteger(c.cap_score) || c.cap_score < 1 || c.cap_score > 4) {
        return `${c.name.trim()}: a cap is 1 to 4`;
      }
    }
  }
  return null;
}
