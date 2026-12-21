export interface TeamStint {
  studentId: string;
  teamId: string;
  teamName: string;
  setId: string;
  setName: string | null;
  joinedAt: Date;
  leftAt: Date | null;
}

/**
 * One team that counts whole, without time on it: as it was frozen for one
 * activity (0045), or a team a project grades in a set of its own (0073).
 * Everyone on it worked together on that work, however briefly they shared
 * the team otherwise: no ten-minute rule, and it counts from `frozenAt`.
 */
export interface FrozenTeam {
  /** The activity it was frozen for, or the project's set. */
  forId: string;
  /** "Week 3 · Lab", or the set's name, "Robot fair teams", as the log names it. */
  forName: string;
  teamId: string;
  teamName: string;
  studentIds: string[];
  /** When it began to count: frozen, or the project's set made (Apply). */
  frozenAt: Date;
}

/**
 * Everything the log reads: time on teams (0067), the teams activities were
 * recorded with, and the teams projects grade in sets of their own.
 */
export interface TeamLog {
  stints: TeamStint[];
  frozen: FrozenTeam[];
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

/** A line of a student's log: a stretch on a team, or a frozen team they have no stretch on. */
export type LoggedStint =
  | { kind: "stint"; stint: TeamStint; with: string[] }
  | { kind: "frozen"; frozen: FrozenTeam; with: string[] };

const startOf = (l: LoggedStint) => (l.kind === "stint" ? l.stint.joinedAt : l.frozen.frozenAt).getTime();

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

export function teammateHistory(log: TeamLog, now: Date): TeammateHistory {
  const { stints, frozen } = log;
  const endOf = (s: TeamStint) => (s.leftAt ?? now).getTime();

  const onTeam = new Map<string, Map<string, Span[]>>();
  for (const s of stints) {
    const span: Span = [s.joinedAt.getTime(), endOf(s)];
    if (span[1] <= span[0]) continue;
    const people = onTeam.get(s.teamId) ?? new Map<string, Span[]>();
    onTeam.set(s.teamId, people);
    people.set(s.studentId, [...(people.get(s.studentId) ?? []), span]);
  }

  // Per team, each pair once and when they were last on it together: from
  // the stretches, then from every activity frozen with it. A class team
  // frozen for three activities is still one team shared.
  const onTeamPairs = new Map<string, Map<PairKey, number>>();
  const meet = (teamId: string, a: string, b: string, last: number) => {
    const team = onTeamPairs.get(teamId) ?? new Map<PairKey, number>();
    onTeamPairs.set(teamId, team);
    const key = pairKey(a, b);
    team.set(key, Math.max(team.get(key) ?? -Infinity, last));
  };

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
        meet(teamId, ids[i], ids[j], t.last);
        counted.set(ids[i], (counted.get(ids[i]) ?? new Set()).add(ids[j]));
        counted.set(ids[j], (counted.get(ids[j]) ?? new Set()).add(ids[i]));
      }
    }
  }
  for (const f of frozen) {
    const ids = [...new Set(f.studentIds)];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) meet(f.teamId, ids[i], ids[j], f.frozenAt.getTime());
    }
  }

  const pairs = new Map<PairKey, PairRecord>();
  for (const team of onTeamPairs.values()) {
    for (const [key, last] of team) {
      const had = pairs.get(key);
      pairs.set(key, {
        teamsShared: (had?.teamsShared ?? 0) + 1,
        lastTogether: new Date(Math.max(had?.lastTogether.getTime() ?? -Infinity, last)),
      });
    }
  }

  const stintsOf = new Map<string, LoggedStint[]>();
  const listOf = (id: string) => {
    const list = stintsOf.get(id) ?? [];
    stintsOf.set(id, list);
    return list;
  };
  for (const s of [...stints].sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime())) {
    const span: Span = [s.joinedAt.getTime(), endOf(s)];
    const people = onTeam.get(s.teamId);
    const mates = [...(teammates.get(s.teamId)?.get(s.studentId) ?? [])].filter(
      (id) => together([span], people?.get(id) ?? []).ms > 0,
    );
    if (!mates.length) continue;
    const list = listOf(s.studentId);
    const prev = list[list.length - 1];
    if (prev?.kind === "stint" && prev.stint.teamId === s.teamId) {
      list[list.length - 1] = {
        kind: "stint",
        stint: { ...s, joinedAt: prev.stint.joinedAt },
        with: [...new Set([...prev.with, ...mates])],
      };
    } else list.push({ kind: "stint", stint: s, with: mates });
  }
  // A frozen team is a line of its own only for someone with no stretch on
  // it — a team made for chosen work, which nobody has a stretch on. One line
  // per team, however much work it counts for (a set shared by two
  // activities and a project): named and dated by the first, with everyone
  // any of them counted on it.
  const hadStint = new Set(stints.map((s) => `${s.studentId}|${s.teamId}`));
  const byTeam = new Map<string, { first: FrozenTeam; ids: Set<string> }>();
  for (const f of frozen) {
    const had = byTeam.get(f.teamId);
    if (!had) byTeam.set(f.teamId, { first: f, ids: new Set(f.studentIds) });
    else {
      if (f.frozenAt < had.first.frozenAt) had.first = f;
      for (const id of f.studentIds) had.ids.add(id);
    }
  }
  for (const { first, ids } of byTeam.values()) {
    for (const id of ids) {
      if (hadStint.has(`${id}|${first.teamId}`)) continue;
      const mates = [...ids].filter((m) => m !== id);
      if (mates.length) listOf(id).push({ kind: "frozen", frozen: first, with: mates });
    }
  }
  for (const list of stintsOf.values()) list.reverse().sort((a, b) => startOf(b) - startOf(a));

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
