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

export function pairsSoFarText(history: TeammateHistory, studentIds: string[]): string {
  let worked = 0;
  for (let i = 0; i < studentIds.length; i++) {
    for (let j = i + 1; j < studentIds.length; j++) {
      if (history.pairs.has(pairKey(studentIds[i], studentIds[j]))) worked++;
    }
  }
  if (!worked) return "Nobody has been on a team together yet.";
  const all = (studentIds.length * (studentIds.length - 1)) / 2;
  return `${worked} of ${all} pairs ${worked === 1 ? "has" : "have"} worked together so far. New teammates where possible.`;
}

export function stintText(entry: LoggedStint, nameOf: Map<string, string>): string {
  const { stint } = entry;
  const from = day(stint.joinedAt);
  const to = stint.leftAt ? day(stint.leftAt) : null;
  const when = to === null ? `since ${from}` : to === from ? from : `${from} – ${to}`;
  const names = entry.with.flatMap((id) => nameOf.get(id) ?? []);
  return [stint.teamName, stint.setName, when, names.length ? `with ${names.join(", ")}` : ""]
    .filter(Boolean)
    .join(" · ");
}
