// Who has worked with whom this term, from the team log (0065).
//
// The database records each stretch a student spent on a team of the set in
// use (team_stints). Here is the one place that decides what the log means:
// two people were teammates on a team when they were on it at the same time
// for MIN_TOGETHER_MS or more in total. Without a floor, an Apply undone a
// minute later, or a student dragged across and back, would make teammates of
// people who never worked together.

export interface TeamStint {
  studentId: string;
  teamId: string;
  /** As it was when they joined. */
  teamName: string;
  setId: string;
  setName: string | null;
  joinedAt: Date;
  /** Null while they are still on the team. */
  leftAt: Date | null;
}

export const MIN_TOGETHER_MS = 10 * 60_000;

/** An unordered pair of students. */
export type PairKey = string & { readonly __pair: unique symbol };

export function pairKey(a: string, b: string): PairKey {
  return (a < b ? `${a}|${b}` : `${b}|${a}`) as PairKey;
}

export interface PairRecord {
  /** Distinct teams the two shared for MIN_TOGETHER_MS or more. */
  times: number;
  /** When they were last together on one of those teams. */
  lastTogether: Date;
}

/** A stint that made its student someone's teammate. */
export interface LoggedStint {
  stint: TeamStint;
  /** Student ids of the teammates on that team who were there during this stint. */
  with: string[];
}

export interface TeammateHistory {
  pairs: Map<PairKey, PairRecord>;
  /** Student id → their stints that counted, newest first. */
  stintsOf: Map<string, LoggedStint[]>;
}

/** [start, end) in ms, start < end. */
type Span = [number, number];

/** Sorted, with overlapping and touching spans joined. */
function merged(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Time two people's spans on one team overlap, and when the last overlap ended. */
function together(x: Span[], y: Span[]): { ms: number; last: number } {
  let ms = 0;
  let last = -Infinity;
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    const from = Math.max(x[i][0], y[j][0]);
    const to = Math.min(x[i][1], y[j][1]);
    if (to > from) {
      ms += to - from;
      last = to;
    }
    if (x[i][1] < y[j][1]) i++;
    else j++;
  }
  return { ms, last };
}

export function teammateHistory(stints: TeamStint[], now: Date): TeammateHistory {
  const endOf = (s: TeamStint) => (s.leftAt ?? now).getTime();

  // Team → student → their time on it. A student can have several stints on
  // one team (moved off and back, or the class switched away and back), and the
  // backfill can overlap two of them; merged, nothing is counted twice.
  const onTeam = new Map<string, Map<string, Span[]>>();
  for (const s of stints) {
    const span: Span = [s.joinedAt.getTime(), endOf(s)];
    if (span[1] <= span[0]) continue;
    const people = onTeam.get(s.teamId) ?? new Map<string, Span[]>();
    onTeam.set(s.teamId, people);
    people.set(s.studentId, [...(people.get(s.studentId) ?? []), span]);
  }

  const pairs = new Map<PairKey, PairRecord>();
  /** Team → student → who counts as their teammate there. */
  const teammates = new Map<string, Map<string, Set<string>>>();
  for (const [teamId, people] of onTeam) {
    for (const [id, spans] of people) people.set(id, merged(spans));
    const ids = [...people.keys()];
    const counted = new Map<string, Set<string>>();
    teammates.set(teamId, counted);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const t = together(people.get(ids[i]) as Span[], people.get(ids[j]) as Span[]);
        if (t.ms < MIN_TOGETHER_MS) continue;
        const key = pairKey(ids[i], ids[j]);
        const had = pairs.get(key);
        pairs.set(key, {
          times: (had?.times ?? 0) + 1,
          lastTogether: new Date(Math.max(had?.lastTogether.getTime() ?? -Infinity, t.last)),
        });
        counted.set(ids[i], (counted.get(ids[i]) ?? new Set()).add(ids[j]));
        counted.set(ids[j], (counted.get(ids[j]) ?? new Set()).add(ids[i]));
      }
    }
  }

  const stintsOf = new Map<string, LoggedStint[]>();
  for (const s of stints) {
    const span: Span = [s.joinedAt.getTime(), endOf(s)];
    const people = onTeam.get(s.teamId);
    const mates = [...(teammates.get(s.teamId)?.get(s.studentId) ?? [])].filter(
      (id) => together([span], people?.get(id) ?? []).ms > 0,
    );
    if (!mates.length) continue;
    stintsOf.set(s.studentId, [...(stintsOf.get(s.studentId) ?? []), { stint: s, with: mates }]);
  }
  for (const list of stintsOf.values()) {
    list.sort((a, b) => b.stint.joinedAt.getTime() - a.stint.joinedAt.getTime());
  }

  return { pairs, stintsOf };
}

/** How long until time together weighs half what it did. */
const RECENT_HALF_LIFE_MS = 14 * 24 * 60 * 60_000;

/**
 * How hard to keep each pair apart when forming teams: 1 for every team they
 * have shared, plus up to 1 more the more recently they were together. Never
 * under 1, so every repeat is a hard rule. Two shared teams always outweigh
 * one, and between equals the more recent weighs more.
 */
export function pairWeights(history: TeammateHistory, now: Date): Map<PairKey, number> {
  const out = new Map<PairKey, number>();
  for (const [key, p] of history.pairs) {
    const age = Math.max(0, now.getTime() - p.lastTogether.getTime());
    out.set(key, p.times + 0.5 ** (age / RECENT_HALF_LIFE_MS));
  }
  return out;
}
