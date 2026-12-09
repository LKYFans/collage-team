// Projects: everything worked out from the rows, with no reads or writes —
// progress, a team's averages, what a grader has left, and the reasons they
// gave before.
//
// Only scored categories — scales and measured ones — count toward a score.
// A check (0067) is tallied, met or not, and a note is only words. A rubric
// with a weight on any category is scored as a weighted percentage as well.

import {
  MAX_SLOTS,
  POINTS_PER_CATEGORY,
  type Project,
  type ProjectCategory,
  type ProjectGrading,
  type ProjectScore,
  type ProjectSnapshot,
  type ReleasedScore,
} from "./types";

export type GradingState = "empty" | "started" | "done";

type Slotted = Pick<ProjectGrading, "team_id" | "slot">;

export function gradingOf<G extends Slotted>(gradings: G[], teamId: string, slot: number): G | undefined {
  return gradings.find((g) => g.team_id === teamId && g.slot === slot);
}

export function scoresOf(scores: ProjectScore[], teamId: string, slot: number): ProjectScore[] {
  return scores.filter((s) => s.team_id === teamId && s.slot === slot);
}

/**
 * Done once marked; started once there's a score, a reason, a measured
 * number (0062) or a check's verdict (0067) on the sheet. A slot somebody opened and left with nothing on
 * it — a score tapped and tapped back — is still empty: "in progress" has to
 * mean someone is grading, or a team nobody has graded looks covered.
 * `scores` are that slot's rows.
 */
export function stateOf(
  grading: Pick<ProjectGrading, "done_at"> | undefined,
  scores: (Pick<ProjectScore, "score" | "reason"> & Partial<Pick<ProjectScore, "value" | "met">>)[],
): GradingState {
  if (!grading) return "empty";
  if (grading.done_at) return "done";
  return scores.some((s) => s.score !== null || s.reason.trim() !== "" || s.value != null || s.met != null)
    ? "started"
    : "empty";
}

/**
 * The grader slots a team shows: as many as the project asks for, and any
 * past that somebody has used.
 */
export function slotsFor(project: Pick<Project, "graders_per_team">, gradings: Slotted[], teamId: string): number[] {
  const used = gradings.filter((g) => g.team_id === teamId).map((g) => g.slot);
  const n = Math.min(MAX_SLOTS, Math.max(project.graders_per_team, 0, ...used));
  return Array.from({ length: n }, (_, i) => i + 1);
}

/** What a grader is called on screen: their name, or the slot until they give one. */
export function graderLabel(grading: Pick<ProjectGrading, "grader_name"> | undefined, slot: number): string {
  return grading?.grader_name.trim() || `Grader ${slot}`;
}

type Kinded = Partial<Pick<ProjectCategory, "kind">>;

/** Scored 1–5 and counted toward the total: a scale, or a measured category. A category with no kind is a scale. */
export const isScored = (c: Kinded): boolean => c.kind === undefined || c.kind === "scale" || c.kind === "measured";

/** Met or not met, with a reason when it isn't (0067). */
export const isCheck = (c: Kinded): boolean => c.kind === "check";

/** Free text only: nothing to give, nothing required (0067). */
export const isNote = (c: Kinded): boolean => c.kind === "note";

/** Five points for every scored category. Checks and notes aren't points. */
export const outOf = (categories: Kinded[]): number => POINTS_PER_CATEGORY * categories.filter(isScored).length;

/** A grader types a number in this category, as well as scoring it (0062). */
export const isMeasured = (c: Kinded): boolean => c.kind === "measured";

/** One category as a grader has it on screen. */
export interface Draft {
  score: number | null;
  reason: string;
  /** A measured category's number; absent or null when there isn't one. */
  value?: number | null;
  /** A check's verdict; absent or null until given. */
  met?: boolean | null;
}

/**
 * Said why: a reason, or — in a measured category, where the number is the
 * point — the number. A run that never finished has no number, and its
 * reason says so. The database holds a grading to the same (0062). A check
 * that's met needs no reason; one that isn't does. A note needs nothing (0067).
 */
export function explained(c: Kinded, d: Pick<Draft, "reason" | "value" | "met">): boolean {
  if (isNote(c)) return true;
  if (isCheck(c)) return d.met === true || Boolean(d.reason.trim());
  return Boolean(d.reason.trim()) || (isMeasured(c) && d.value != null);
}

type Capping = Pick<ProjectCategory, "id"> &
  Partial<Pick<ProjectCategory, "name" | "kind" | "caps_category" | "cap_score">>;

export interface Cap {
  /** The highest score allowed. */
  max: number;
  /** The check that isn't met. */
  by: string;
  /** Its name. */
  name: string;
}

/**
 * The cap on a scored category while a check that caps it isn't met — the
 * lowest, if more than one — or null. "One fabricated citation caps
 * grounding at Pass" (0067).
 */
export function capOn(
  categories: Capping[],
  drafts: ReadonlyMap<string, Pick<Draft, "met">>,
  categoryId: string,
): Cap | null {
  let cap: Cap | null = null;
  for (const c of categories) {
    if (!isCheck(c) || c.caps_category !== categoryId || c.cap_score == null) continue;
    if (drafts.get(c.id)?.met !== false) continue;
    if (!cap || c.cap_score < cap.max) cap = { max: c.cap_score, by: c.id, name: c.name ?? "" };
  }
  return cap;
}

export interface Left {
  /** No grader's name yet. */
  name: boolean;
  /** Category ids with no score — or, for a check, no verdict. */
  unscored: string[];
  /** Category ids with a score but nothing said about why (no reason, and no number where it's measured); a check not met, with no reason. */
  unexplained: string[];
  /** Category ids scored above a cap that applies (0067). */
  overCap: string[];
}

/** What stands between a grading and marking it done. A note never does. */
export function whatsLeft(categories: Capping[], drafts: ReadonlyMap<string, Draft>, graderName: string): Left {
  const unscored: string[] = [];
  const unexplained: string[] = [];
  const overCap: string[] = [];
  for (const c of categories) {
    if (isNote(c)) continue;
    const d = drafts.get(c.id);
    if (isCheck(c) ? d?.met == null : !d || d.score === null) unscored.push(c.id);
    else if (!explained(c, d as Draft)) unexplained.push(c.id);
    const cap = isScored(c) && d?.score != null ? capOn(categories, drafts, c.id) : null;
    if (cap && (d?.score as number) > cap.max) overCap.push(c.id);
  }
  return { name: !graderName.trim(), unscored, unexplained, overCap };
}

export const nothingLeft = (left: Left): boolean =>
  !left.name && left.unscored.length === 0 && left.unexplained.length === 0 && left.overCap.length === 0;

// ----------------------------------------------------------------- weights

type Weighted = Pick<ProjectCategory, "id"> & Partial<Pick<ProjectCategory, "kind" | "weight">>;

/**
 * Each scored category's share of the score, in percent — or null when no
 * category has a weight, and the score is simply points. A category left
 * without a weight shares whatever the others leave of 100%.
 */
export function weightsOf(categories: Weighted[]): Map<string, number> | null {
  const scored = categories.filter(isScored);
  if (!scored.some((c) => c.weight != null)) return null;
  const given = scored.reduce((n, c) => n + (c.weight ?? 0), 0);
  const rest = scored.filter((c) => c.weight == null).length;
  const each = rest ? Math.max(0, 100 - given) / rest : 0;
  return new Map(scored.map((c) => [c.id, c.weight ?? each]));
}

/** What the weights add up to: 100 when they're as the syllabus has them. */
export function weightTotal(categories: Weighted[]): number {
  const w = weightsOf(categories);
  return w ? Math.round([...w.values()].reduce((a, b) => a + b, 0) * 100) / 100 : 100;
}

/**
 * A weighted percentage: each scored category's score as a share of its 5
 * points, by its weight. A category nobody scored is left out and the rest
 * scaled to fill; weights that don't add up to 100 are scaled the same way.
 */
export function weightedPercent(weights: Map<string, number>, scores: ReadonlyMap<string, number | null>): number | null {
  let w = 0;
  let got = 0;
  for (const [id, weight] of weights) {
    const s = scores.get(id);
    if (s == null) continue;
    w += weight;
    got += (weight * s) / POINTS_PER_CATEGORY;
  }
  return w > 0 ? (got / w) * 100 : null;
}

/** 72%, 68.5% — at most one place. */
export function fmtPercent(n: number | null): string {
  return n === null ? "—" : `${Math.round(n * 10) / 10}%`;
}

/** The sum of the scores given. */
export function total(scores: Pick<ProjectScore, "score">[]): number {
  return scores.reduce((n, s) => n + (s.score ?? 0), 0);
}

export interface CheckTally {
  met: number;
  notMet: number;
}

export interface TeamResult {
  /** Done gradings, which are the only ones counted. */
  graders: number;
  /** Each scored category's average across them; null when none scored it. */
  byCategory: Map<string, number | null>;
  /** Each measured category's number, averaged across them; null when none typed one. */
  byValue: Map<string, number | null>;
  /** Each check's verdicts across them (0067). */
  checks: Map<string, CheckTally>;
  /** The sum of those averages; null until a grading is done. */
  total: number | null;
  /** The weighted percentage, when the rubric has weights; null otherwise, or until a grading is done. */
  percent: number | null;
}

const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * A team's result: each category averaged over the graders who marked their
 * grading done. Gradings still in progress don't count — half a grading
 * would drag an average about while somebody is still standing at the table.
 */
export function teamResult(
  snap: {
    categories: Weighted[];
    gradings: Pick<ProjectGrading, "team_id" | "slot" | "done_at">[];
    scores: (Pick<ProjectScore, "team_id" | "slot" | "category_id" | "score" | "value"> &
      Partial<Pick<ProjectScore, "met">>)[];
  },
  teamId: string,
): TeamResult {
  const done = snap.gradings.filter((g) => g.team_id === teamId && g.done_at);
  const slots = new Set(done.map((g) => g.slot));
  const theirs = snap.scores.filter((s) => s.team_id === teamId && slots.has(s.slot));
  const counted = theirs.filter((s) => s.score !== null);
  const byCategory = new Map<string, number | null>();
  const byValue = new Map<string, number | null>();
  const checks = new Map<string, CheckTally>();
  for (const c of snap.categories) {
    if (isCheck(c)) {
      const mine = theirs.filter((s) => s.category_id === c.id);
      checks.set(c.id, {
        met: mine.filter((s) => s.met === true).length,
        notMet: mine.filter((s) => s.met === false).length,
      });
      continue;
    }
    if (!isScored(c)) continue;
    byCategory.set(c.id, mean(counted.filter((s) => s.category_id === c.id).map((s) => s.score as number)));
    if (isMeasured(c)) {
      const values = theirs.filter((s) => s.category_id === c.id && s.value != null).map((s) => s.value as number);
      byValue.set(c.id, mean(values));
    }
  }
  const avgs = [...byCategory.values()].filter((v): v is number => v !== null);
  const weights = weightsOf(snap.categories);
  return {
    graders: done.length,
    byCategory,
    byValue,
    checks,
    total: done.length ? avgs.reduce((a, b) => a + b, 0) : null,
    percent: done.length && weights ? weightedPercent(weights, byCategory) : null,
  };
}

/** "Met by 2 of 3" — how a check came out across the done gradings. */
export function fmtTally(t: CheckTally | undefined): string {
  const n = (t?.met ?? 0) + (t?.notMet ?? 0);
  if (!t || n === 0) return "—";
  if (t.notMet === 0) return n === 1 ? "Met" : `Met (all ${n})`;
  if (t.met === 0) return n === 1 ? "Not met" : `Not met (all ${n})`;
  return `Met by ${t.met} of ${n}`;
}

/** 17.5, 18, 3.33 — at most two places, none when they'd be zeros. */
export function fmt(n: number | null): string {
  if (n === null) return "—";
  return String(Math.round(n * 100) / 100);
}

/** A measurement rounded for show: at most three places, as an average of 18.4 and 18.45 needs. */
export const roundValue = (n: number): number => Math.round(n * 1000) / 1000;

/** A unit that's a sign hugs its number (45%); a word gets a space (18.4 seconds). */
export const unitHugs = (unit: string): boolean => /^[%°′″'"]/.test(unit.trim());

/** 18.4 seconds, 45%, 12 — a measurement with its unit; "—" when there's none. */
export function fmtMeasure(n: number | null | undefined, unit: string): string {
  if (n == null) return "—";
  const u = unit.trim();
  const v = String(roundValue(n));
  if (!u) return v;
  return unitHugs(u) ? `${v}${u}` : `${v} ${u}`;
}

/** A measured category's column heading: "Run duration (seconds)". */
export const measureHeading = (c: Pick<ProjectCategory, "name" | "unit">): string =>
  `${c.name} (${c.unit.trim() || "measured"})`;

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export interface EarlierReason {
  reason: string;
  /** The score it was given with. */
  score: number | null;
  /** Given by a grader with the same name as this one. */
  mine: boolean;
}

/**
 * Reasons already given in this category on this project, for the grader to
 * use again: their own first, then ones given with the score they've picked,
 * then the newest. The grading being written is left out, and so is whatever
 * its box says now.
 */
export function earlierReasons(
  scores: ProjectScore[],
  gradings: Pick<ProjectGrading, "team_id" | "slot" | "grader_name">[],
  opts: {
    categoryId: string;
    teamId: string;
    slot: number;
    graderName: string;
    score: number | null;
    current: string;
    limit?: number;
  },
): EarlierReason[] {
  const me = norm(opts.graderName);
  const seen = new Map<string, EarlierReason & { at: string }>();
  for (const s of scores) {
    if (s.category_id !== opts.categoryId) continue;
    if (s.team_id === opts.teamId && s.slot === opts.slot) continue;
    const key = norm(s.reason);
    if (!key || key === norm(opts.current)) continue;
    const by = gradingOf(gradings, s.team_id, s.slot);
    const mine = Boolean(me) && norm(by?.grader_name ?? "") === me;
    const was = seen.get(key);
    if (!was || s.updated_at > was.at) {
      seen.set(key, { reason: s.reason.trim(), score: s.score, mine: mine || Boolean(was?.mine), at: s.updated_at });
    } else if (mine) {
      was.mine = true;
    }
  }
  const rank = (r: EarlierReason) => (r.mine ? 0 : 2) + (opts.score !== null && r.score === opts.score ? 0 : 1);
  return [...seen.values()]
    .sort((a, b) => rank(a) - rank(b) || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, opts.limit ?? 6)
    .map(({ reason, score, mine }) => ({ reason, score, mine }));
}

export interface Progress {
  /** Gradings marked done. */
  done: number;
  /** Gradings started and not yet done. */
  started: number;
  /** Teams with at least as many done gradings as the project asks for. */
  teamsComplete: number;
}

/** How far along a project is, over the given teams. */
export function progressOf(
  gradings: Pick<ProjectGrading, "project_id" | "team_id" | "done_at">[],
  project: Pick<Project, "id" | "graders_per_team">,
  teamIds: string[],
): Progress {
  const teams = new Set(teamIds);
  const mine = gradings.filter((g) => g.project_id === project.id && teams.has(g.team_id));
  const doneBy = new Map<string, number>();
  for (const g of mine) if (g.done_at) doneBy.set(g.team_id, (doneBy.get(g.team_id) ?? 0) + 1);
  return {
    done: mine.filter((g) => g.done_at).length,
    started: mine.filter((g) => !g.done_at).length,
    teamsComplete: [...doneBy.values()].filter((n) => n >= project.graders_per_team).length,
  };
}

/**
 * The results as spreadsheet rows: one per team, each category averaged over
 * the done gradings — a measured one's number too, in a column of its own
 * beside its score — and every done grader's reasons so the numbers can be
 * explained later. A check (0067) gets a column saying how it came out; a
 * note none, its words going in with the reasons. A weighted rubric has its
 * percentage after the total.
 */
export function resultsRows(
  snap: ProjectSnapshot,
  teams: { id: string; name: string; members: { name: string }[] }[],
): (string | number | null)[][] {
  const cats = snap.categories;
  const weighted = weightsOf(cats) !== null;
  const columns = (c: ProjectCategory): string[] =>
    isMeasured(c) ? [c.name, measureHeading(c)] : isNote(c) ? [] : [c.name];
  const head = [
    "Team",
    "Members",
    "Graded by",
    ...cats.flatMap(columns),
    "Total",
    "Out of",
    ...(weighted ? ["Weighted %"] : []),
    "Reasons",
  ];
  const rows = teams.map((t) => {
    const r = teamResult(snap, t.id);
    const done = snap.gradings
      .filter((g) => g.team_id === t.id && g.done_at)
      .sort((a, b) => a.slot - b.slot);
    const reasons = done.map((g) => {
      const mine = scoresOf(snap.scores, t.id, g.slot);
      const each = cats.flatMap((c) => {
        const s = mine.find((x) => x.category_id === c.id);
        const said = s?.reason.trim() || "—";
        if (isNote(c)) return s?.reason.trim() ? [`${c.name}: ${s.reason.trim()}`] : [];
        if (isCheck(c)) {
          const verdict = s?.met === true ? "met" : s?.met === false ? "not met" : "—";
          return [s?.reason.trim() ? `${c.name} ${verdict}: ${said}` : `${c.name} ${verdict}`];
        }
        const measured = isMeasured(c) ? ` (${fmtMeasure(s?.value, c.unit)})` : "";
        return [`${c.name} ${s?.score ?? "—"}${measured}: ${said}`];
      });
      return `${graderLabel(g, g.slot)} — ${each.join("; ")}`;
    });
    const round = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
    const value = (n: number | null | undefined) => (n == null ? null : roundValue(n));
    return [
      t.name,
      t.members.map((m) => m.name).join("; "),
      done.map((g) => graderLabel(g, g.slot)).join("; "),
      ...cats.flatMap((c): (string | number | null)[] => {
        if (isNote(c)) return [];
        if (isCheck(c)) return [r.graders ? fmtTally(r.checks.get(c.id)) : null];
        const score = round(r.byCategory.get(c.id) ?? null);
        return isMeasured(c) ? [score, value(r.byValue.get(c.id))] : [score];
      }),
      round(r.total),
      outOf(cats),
      ...(weighted ? [r.percent === null ? null : Math.round(r.percent * 10) / 10] : []),
      reasons.join(" | "),
    ];
  });
  return [head, ...rows];
}

/**
 * A spreadsheet reads a cell starting with = + - @ as a formula, and "-3 for
 * wobbling" is an ordinary reason. Those get a leading apostrophe; a plain
 * number is left alone so it stays a number.
 */
function cell(v: string | number | null): string {
  const s = v === null ? "" : String(v);
  const formula = /^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s));
  const safe = formula ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Rows as CSV text: CRLF, a trailing newline. */
export function toProjectCsv(rows: (string | number | null)[][]): string {
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

// ------------------------------------------------------------ leaderboard

/** Where a team is on a leaderboard: ranked by its number, scored without one, or yet to go. */
export type BoardState = "ranked" | "dnf" | "waiting";

export interface BoardRow {
  teamId: string;
  state: BoardState;
  /** The average of its graders' numbers, at the board's places; null unless ranked. */
  value: number | null;
  /** 1 for the highest. Equal numbers share a place (1, 2, 2, 4). Null unless ranked. */
  rank: number | null;
}

const placesOf = (n: number): number => {
  const m = /\.(\d+)/.exec(String(n));
  return m ? m[1].length : 0;
};

/**
 * How many decimal places a measured category's board shows: as many as the
 * most precise number typed in it, up to three. A run timed to 18.42 shows
 * every time on the board to two places, so the column lines up.
 */
export function boardPlaces(scores: Pick<ProjectScore, "category_id" | "value">[], categoryId: string): number {
  let most = 0;
  for (const s of scores) {
    if (s.category_id === categoryId && s.value != null) most = Math.max(most, placesOf(s.value));
  }
  return Math.min(most, 3);
}

/**
 * A measured category as a leaderboard, for the screen at the front of the
 * room: every team, highest number first.
 *
 * A team's number is the average of every one its graders have typed so far,
 * done or not. That's unlike its score (teamResult), which waits for a grading
 * to be done — but a time is one number, typed once, and the board is there to
 * show it the moment it's in. Averages are rounded to the places the board
 * shows (boardPlaces) before they're compared, so two times that read the same
 * share a place.
 *
 * Below the ranked teams: those a grader marked done with no number — their
 * run didn't finish, and the reason says so (0062) — then everyone yet to go,
 * each in the order the teams come in.
 */
export function leaderboard(
  snap: Pick<ProjectSnapshot, "gradings" | "scores">,
  teamIds: string[],
  categoryId: string,
): BoardRow[] {
  const places = boardPlaces(snap.scores, categoryId);
  // Through the decimal string, so an average that's 18.425 on paper and
  // 18.424999… in binary still rounds up, as anyone checking it by hand would.
  const round = (n: number) => Number(`${Math.round(Number(`${Number(n.toPrecision(12))}e${places}`))}e-${places}`);
  const typed = new Map<string, number[]>();
  for (const s of snap.scores) {
    if (s.category_id !== categoryId || s.value == null) continue;
    typed.set(s.team_id, [...(typed.get(s.team_id) ?? []), s.value]);
  }
  const ranked: BoardRow[] = [];
  const dnf: BoardRow[] = [];
  const waiting: BoardRow[] = [];
  for (const teamId of teamIds) {
    const avg = mean(typed.get(teamId) ?? []);
    if (avg !== null) ranked.push({ teamId, state: "ranked", value: round(avg), rank: null });
    else if (snap.gradings.some((g) => g.team_id === teamId && g.done_at)) {
      dnf.push({ teamId, state: "dnf", value: null, rank: null });
    } else waiting.push({ teamId, state: "waiting", value: null, rank: null });
  }
  // Stable, so a tie keeps the teams' own order.
  ranked.sort((a, b) => (b.value as number) - (a.value as number));
  ranked.forEach((r, i) => {
    r.rank = i > 0 && ranked[i - 1].value === r.value ? (ranked[i - 1].rank as number) : i + 1;
  });
  return [...ranked, ...dnf, ...waiting];
}

// ------------------------------------------------------------ for students

/** One category of a team's released results, as its students see it. */
export interface ReleasedCategory {
  category: ProjectCategory;
  /** The average score across the done graders; null when none scored it, and for a check or a note. */
  average: number | null;
  /** A check's verdicts; null for anything else (0067). */
  tally: CheckTally | null;
  /** Its share of a weighted score, in percent; null when the score isn't weighted, or it isn't scored. */
  weight: number | null;
  /** A measured category's number, averaged; null when there isn't one. */
  valueAverage: number | null;
  /** Each grader's score, number and reason, Grader 1 first. */
  entries: ReleasedScore[];
}

export interface ReleasedResult {
  /** Done gradings: the only ones a student is shown. */
  graders: number;
  /** The sum of the category averages; null until a grading is done. */
  total: number | null;
  outOf: number;
  /** The weighted percentage, for a weighted rubric; null otherwise (0067). */
  percent: number | null;
  categories: ReleasedCategory[];
}

/**
 * A team's released results (project_results, 0063) worked out exactly as the
 * staff's team page works them out: each category averaged over the done
 * gradings, the total their sum. Graders come numbered, not named.
 */
export function releasedResult(
  categories: ProjectCategory[],
  released: { graders: number; scores: ReleasedScore[] },
): ReleasedResult {
  // teamResult's shape, for one team: a done grading per grader number.
  const team = "team";
  const gradings = Array.from({ length: released.graders }, (_, i) => ({
    team_id: team,
    slot: i + 1,
    done_at: "done",
  }));
  const scores = released.scores.map((s) => ({ ...s, team_id: team, slot: s.grader }));
  // The database never sends a staff-only category; nor would this show one.
  const shown = categories.filter((c) => !c.staff_only);
  const r = teamResult({ categories: shown, gradings, scores }, team);
  const weights = weightsOf(shown);
  return {
    graders: r.graders,
    total: r.total,
    outOf: outOf(shown),
    percent: r.percent,
    categories: shown.map((category) => ({
      category,
      average: r.byCategory.get(category.id) ?? null,
      tally: r.checks.get(category.id) ?? null,
      weight: weights?.get(category.id) ?? null,
      valueAverage: r.byValue.get(category.id) ?? null,
      entries: released.scores
        .filter((s) => s.category_id === category.id)
        .sort((a, b) => a.grader - b.grader),
    })),
  };
}
