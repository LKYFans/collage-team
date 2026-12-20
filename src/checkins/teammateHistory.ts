export interface TeamStint {
  studentId: string;
  teamId: string;
  teamName: string;
  setId: string;
  setName: string | null;
  joinedAt: Date;
  leftAt: Date | null;
}

export const MIN_TOGETHER_MS = 10 * 60_000;

export type PairKey = string & { readonly __pair: unique symbol };

export function pairKey(a: string, b: string): PairKey {
  return (a < b ? `${a}|${b}` : `${b}|${a}`) as PairKey;
}

export interface PairRecord {
  teamsShared: number;
  lastTogether: Date;
}

export interface LoggedStint {
  stint: TeamStint;
  with: string[];
}

export interface TeammateHistory {
  pairs: Map<PairKey, PairRecord>;
  stintsOf: Map<string, LoggedStint[]>;
}

type Span = [number, number];

function merged(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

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

  const onTeam = new Map<string, Map<string, Span[]>>();
  for (const s of stints) {
    const span: Span = [s.joinedAt.getTime(), endOf(s)];
    if (span[1] <= span[0]) continue;
    const people = onTeam.get(s.teamId) ?? new Map<string, Span[]>();
    onTeam.set(s.teamId, people);
    people.set(s.studentId, [...(people.get(s.studentId) ?? []), span]);
  }

  const pairs = new Map<PairKey, PairRecord>();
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
          teamsShared: (had?.teamsShared ?? 0) + 1,
          lastTogether: new Date(Math.max(had?.lastTogether.getTime() ?? -Infinity, t.last)),
        });
        counted.set(ids[i], (counted.get(ids[i]) ?? new Set()).add(ids[j]));
        counted.set(ids[j], (counted.get(ids[j]) ?? new Set()).add(ids[i]));
      }
    }
  }

  const stintsOf = new Map<string, LoggedStint[]>();
  for (const s of [...stints].sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime())) {
    const span: Span = [s.joinedAt.getTime(), endOf(s)];
    const people = onTeam.get(s.teamId);
    const mates = [...(teammates.get(s.teamId)?.get(s.studentId) ?? [])].filter(
      (id) => together([span], people?.get(id) ?? []).ms > 0,
    );
    if (!mates.length) continue;
    const list = stintsOf.get(s.studentId) ?? [];
    stintsOf.set(s.studentId, list);
    const prev = list[list.length - 1];
    if (prev?.stint.teamId === s.teamId) {
      list[list.length - 1] = {
        stint: { ...s, joinedAt: prev.stint.joinedAt },
        with: [...new Set([...prev.with, ...mates])],
      };
    } else list.push({ stint: s, with: mates });
  }
  for (const list of stintsOf.values()) list.reverse();

  return { pairs, stintsOf };
}

const RECENT_HALF_LIFE_MS = 14 * 24 * 60 * 60_000;

export function pairWeights(history: TeammateHistory, now: Date): Map<PairKey, number> {
  const out = new Map<PairKey, number>();
  for (const [key, p] of history.pairs) {
    const age = Math.max(0, now.getTime() - p.lastTogether.getTime());
    out.set(key, p.teamsShared + 0.5 ** (age / RECENT_HALF_LIFE_MS));
  }
  return out;
}
