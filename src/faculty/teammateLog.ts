import { pairKey, type LoggedStint, type TeammateHistory } from "@/checkins/teammateHistory";
import { fmtDay } from "./teameval/format";

const day = (d: Date) => fmtDay(d.toISOString()) ?? "";

export interface Repeat {
  a: string;
  b: string;
  lastTogether: Date;
}

export function repeatsIn(teams: string[][], history: TeammateHistory): Repeat[] {
  const out: Repeat[] = [];
  for (const team of teams) {
    for (let i = 0; i < team.length; i++) {
      for (let j = i + 1; j < team.length; j++) {
        const was = history.pairs.get(pairKey(team[i], team[j]));
        if (was) out.push({ a: team[i], b: team[j], lastTogether: was.lastTogether });
      }
    }
  }
  return out.sort((x, y) => y.lastTogether.getTime() - x.lastTogether.getTime());
}

export function repeatsText(repeats: Repeat[], nameOf: Map<string, string>, opts: { unavoidable: boolean }): string {
  if (!repeats.length) return "Everyone has new teammates.";
  const named = repeats
    .slice(0, 3)
    .map((r) => `${nameOf.get(r.a) ?? "?"} and ${nameOf.get(r.b) ?? "?"} (last ${day(r.lastTogether)})`)
    .join("; ");
  const more = repeats.length > 3 ? `; and ${repeats.length - 3} more` : "";
  return (
    `${repeats.length} ${repeats.length === 1 ? "pair has" : "pairs have"} worked together before: ${named}${more}.` +
    (opts.unavoidable ? " No arrangement at this size avoids them all." : "")
  );
}

export function pairsSoFar(history: TeammateHistory, studentIds: string[]): number {
  let worked = 0;
  for (let i = 0; i < studentIds.length; i++) {
    for (let j = i + 1; j < studentIds.length; j++) {
      if (history.pairs.has(pairKey(studentIds[i], studentIds[j]))) worked++;
    }
  }
  return worked;
}

/**
 * "Team 1 · Week 1 teams · Oct 1 – Oct 3 · with Ben", or for a frozen team
 * "Team 2 · Week 3 · Lab · Oct 3 · with Cat", and for a project's own team
 * "Pair 1 · Robot fair teams · Dec 21 · with Ada".
 */
export function stintText(entry: LoggedStint, nameOf: Map<string, string>): string {
  const names = entry.with.flatMap((id) => nameOf.get(id) ?? []);
  const withWhom = names.length ? `with ${names.join(", ")}` : "";
  if (entry.kind === "frozen") {
    const { frozen } = entry;
    return [frozen.teamName, frozen.forName, day(frozen.frozenAt), withWhom].filter(Boolean).join(" · ");
  }
  const { stint } = entry;
  const from = day(stint.joinedAt);
  const to = stint.leftAt ? day(stint.leftAt) : null;
  const when = to === null ? `since ${from}` : to === from ? from : `${from} – ${to}`;
  return [stint.teamName, stint.setName, when, withWhom].filter(Boolean).join(" · ");
}

/** A line's React key: which team, and since when. */
export function stintKey(entry: LoggedStint): string {
  return entry.kind === "frozen"
    ? `${entry.frozen.forId}-${entry.frozen.teamId}`
    : `${entry.stint.teamId}-${entry.stint.joinedAt.getTime()}`;
}
