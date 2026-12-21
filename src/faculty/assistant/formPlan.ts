// From form_teams settings to a draft the app can apply.
//
// Four steps, all in the browser: check every column the model named against
// the real file (it saw only a summary), join the file to the roster, form the
// teams in code (formTeams.ts), and say where each new team lands. The result
// is an ordinary seat draft, so Apply and Undo go through seating.ts and
// teamUndo.ts like every other change — nothing about forming teams needs a
// write path of its own.
//
// WHERE THE NEW TEAMS LAND. In a NEW team set, when the class has teams in use
// (`intoNewSet`): Team 1 to Team N, made fresh, and the class is moved onto
// them by applyNewSet. The old set keeps its rows and members untouched, so
// everything recorded on them stays with the people who were on them. Reusing
// those rows instead — the old behaviour — re-credited every earlier week's
// marks to whoever was moved onto them.
//
// Only when the set in use has nobody on it (a fresh "+ New set", a class not
// yet teamed) do they land in it: on its rows, in order, then on new rows.

import type { FormProposal, SeatProposal } from "@/assistant/types";
import { pairWeights, type TeammateHistory } from "@/checkins/teammateHistory";
import { groupBySection } from "@/checkins/sections";
import type { CourseSection, Student, TeamWithMembers } from "@/checkins/types";
import { repeatsIn, repeatsText } from "../teammateLog";
import { formTeams, layoutTotal, present, type FormResult, type Person } from "./formTeams";
import type { Refs } from "./snapshot";
import { findColumn, findValue, joinRoster, valuesIn, type Table } from "./table";

export interface FormPlan {
  /** Anything that keeps the teams from being formed at all. */
  problems: string[];
  /** What the file and the roster disagree about — formed anyway, said out loud. */
  notes: string[];
  result: FormResult | null;
  /** Where each formed team lands: an existing row, or a new team by name. */
  targets: { name: string; teamId: string | null }[];
  /** The teams go into a new set, which the class is moved onto. */
  intoNewSet: boolean;
  /** The formed teams as a seat draft, refs being row ids (see `refs`). */
  proposal: SeatProposal;
  refs: Refs;
}

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

function preview(names: string[], max = 6): string {
  return names.length > max ? `${names.slice(0, max).join(", ")} and ${names.length - max} more` : names.join(", ");
}

/** Every column the settings name, found in the real file — or why not. */
function resolve(p: FormProposal, table: Table | null) {
  const problems: string[] = [];
  const named = [
    ...p.balance.map((b) => b.column),
    ...p.avoidColumns,
    ...p.noIsolation,
    ...p.atMost.map((c) => c.column),
    ...p.nameColumns,
    ...(p.emailColumn ? [p.emailColumn] : []),
  ];
  if (named.length && !table) {
    return { problems: ["These rules need the class spreadsheet, and none is attached. Attach it and ask again."], cols: null };
  }
  const find = (c: string) => {
    const hit = table ? findColumn(table, c) : null;
    if (!hit) problems.push(`The file has no column called "${c}".`);
    return hit ?? c;
  };
  // Every value a category rule names must be one the column holds. One that
  // is not would be ignored by the team-former while its check still showed a
  // tick — a rule dropped in silence, which this whole path exists to prevent.
  const value = (column: string, wanted: string) => {
    const holds = table ? valuesIn(table, column) : [];
    const hit = findValue(holds, wanted);
    if (!hit && table?.headers.includes(column)) {
      const shown = holds.length > 8 ? `${holds.slice(0, 8).join(", ")}, …` : holds.join(", ");
      problems.push(`The "${column}" column has no value "${wanted}" — it holds ${shown || "nothing"}.`);
    }
    return hit ?? wanted;
  };
  const cols = {
    balance: p.balance.map((b) => {
      const column = find(b.column);
      return { column, kind: b.kind, values: b.kind === "category" ? b.values.map((v) => value(column, v)) : [] };
    }),
    avoid: p.avoidColumns.map(find),
    noLone: p.noIsolation.map(find),
    atMost: p.atMost.map((c) => {
      const column = find(c.column);
      return { column, values: c.values.map((v) => value(column, v)), max: c.max };
    }),
    name: p.nameColumns.map(find),
    email: p.emailColumn ? find(p.emailColumn) : null,
  };
  if (table && named.length && !cols.name.length && !cols.email) {
    problems.push("It is not clear which column of the file holds each student's name or email.");
  }
  return { problems, cols };
}

function repeatsCheck(formed: FormResult, history: TeammateHistory, roster: Student[]): FormResult["checks"][number] {
  const repeats = repeatsIn(formed.teams.map((t) => t.members), history);
  const nameOf = new Map(roster.map((s) => [s.id, s.name]));
  return { ok: repeats.length === 0, text: repeatsText(repeats, nameOf, { unavoidable: true }) };
}

/** Existing rows first, in screen order; then "Team N" names nothing else has. */
function targetsFor(count: number, teams: TeamWithMembers[]): FormPlan["targets"] {
  const existing = [...teams].sort(byPosition);
  const taken = new Set(existing.map((t) => t.name.trim().toLowerCase()));
  let n = existing.length;
  return Array.from({ length: count }, (_, i) => {
    if (existing[i]) return { name: existing[i].name, teamId: existing[i].id };
    do n++;
    while (taken.has(`team ${n}`));
    taken.add(`team ${n}`);
    return { name: `Team ${n}`, teamId: null };
  });
}

export function planForm(
  p: FormProposal,
  table: Table | null,
  roster: Student[],
  teams: TeamWithMembers[],
  seed: number,
  /**
   * May a new set be made? Not on a database without 0045: there is no way to
   * move the class onto it, and the teams would land somewhere nobody looks.
   */
  canMakeSet = false,
  log: { history: TeammateHistory; now: Date } | null = null,
  /**
   * The course's sections (0069). With two or more in use, teams are formed
   * inside each and never across two, like Form teams on Roster and teams.
   */
  sections: CourseSection[] = [],
): FormPlan {
  const intoNewSet = canMakeSet && teams.some((t) => t.members.length > 0);
  const refs: Refs = {
    students: new Map(roster.map((s) => [s.id, s.id])),
    teams: new Map(teams.map((t) => [t.id, t.id])),
    sections: new Map(),
  };
  const empty: SeatProposal = { kind: "seat", summary: p.summary, moves: [], renames: [], unresolved: [] };
  const { problems, cols } = resolve(p, table);
  if (problems.length || !cols) return { problems, notes: [], result: null, targets: [], intoNewSet, proposal: empty, refs };

  const notes: string[] = [];
  if (p.avoidPast && !log) {
    notes.push("Earlier teams could not be read just now, so this draft does not know who has worked together.");
  }
  let people: Person[] = roster.map((s) => ({ id: s.id, values: {} }));
  if (table && (cols.name.length || cols.email)) {
    const j = joinRoster(table, { email: cols.email, name: cols.name }, roster);
    people = j.people;
    if (j.missing.length) {
      notes.push(`${preview(j.missing.map((s) => s.name))} ${j.missing.length === 1 ? "is" : "are"} on the roster but not in the file — placed without their details.`);
    }
    if (j.unmatched.length) {
      notes.push(`${preview(j.unmatched)} ${j.unmatched.length === 1 ? "is" : "are"} in the file but on nobody's roster row — left out. Add them on Roster and teams first.`);
    }
    if (j.ambiguous.length) {
      notes.push(`${preview(j.ambiguous)} could be more than one student — left without details. Add their emails to the file.`);
    }
    // Students in the file with no earlier team — new since the last round.
    // Said, because "free to join anyone" should be a fact she can check.
    const inFile = new Set(roster.filter((s) => !j.missing.includes(s)).map((s) => s.id));
    for (const column of cols.avoid) {
      const fresh = j.people.filter((x) => inFile.has(x.id) && !present(x.values[column]));
      if (!fresh.length) continue;
      const names = fresh.map((x) => roster.find((s) => s.id === x.id)?.name ?? "a student");
      notes.push(
        `${preview(names)} ${fresh.length === 1 ? "has" : "have"} no ${column} in the file — counted as new to the course, free to join anyone.`,
      );
    }
  }

  // A team works inside one section. Every rule is then kept section by
  // section, which a count of teams or a written-out layout cannot be: those
  // describe the class as one room.
  const groups = groupBySection(roster, sections);
  const bySection = groups.length > 1;
  if (bySection && p.layout.length) {
    return {
      problems: [
        `This course has ${groups.length} sections, and teams are formed inside each one, so team sizes written ` +
          "out for the whole class cannot be used. Ask again with one team size.",
      ],
      notes,
      result: null,
      targets: [],
      intoNewSet,
      proposal: empty,
      refs,
    };
  }
  const teamSize =
    bySection && p.teamCount ? Math.max(2, Math.round(people.length / p.teamCount)) : p.teamSize;
  if (bySection && p.teamCount) {
    notes.push(
      `Teams are formed inside each section, so ${p.teamCount} teams for the whole class became teams of about ${teamSize} in each.`,
    );
  }

  // A layout she wrote out has to place exactly the class: the code will not
  // invent a team for the difference, or leave somebody off one to fit.
  if (p.layout.length && layoutTotal(p.layout) !== people.length) {
    const total = layoutTotal(p.layout);
    return {
      problems: [
        `Those team sizes place ${total} students, and the class has ${people.length}. ` +
          `Ask again with sizes that add up to ${people.length}.`,
      ],
      notes,
      result: null,
      targets: [],
      intoNewSet,
      proposal: empty,
      refs,
    };
  }

  const currentTeam = new Map<string, string>();
  for (const t of teams) for (const m of t.members) if (!currentTeam.has(m.id)) currentTeam.set(m.id, t.id);
  const formed = formTeams({
    people,
    currentTeam,
    seed,
    groups: bySection ? groups.map((g) => g.students.map((s) => s.id)) : undefined,
    spec: {
      teamSize,
      leftovers: p.leftovers,
      teamCount: p.teamCount,
      layout: p.layout,
      avoidCurrent: p.avoidCurrent,
      avoidColumns: cols.avoid,
      pastPairs: p.avoidPast && log ? pairWeights(log.history, log.now) : undefined,
      noLone: cols.noLone,
      atMost: cols.atMost,
      balance: cols.balance,
    },
  });
  // Counted from the draft, not assumed: the line is the proof she can check.
  const groupOf = new Map(groups.flatMap((g) => g.students.map((s) => [s.id, g.name] as const)));
  const perSection = groups.map((g) => ({
    name: g.name,
    teams: formed.teams.filter((t) => t.members.some((id) => groupOf.get(id) === g.name)).length,
  }));
  const mixedTeams = formed.teams.filter((t) => new Set(t.members.map((id) => groupOf.get(id))).size > 1).length;
  const sectionCheck = !bySection
    ? []
    : [
        mixedTeams
          ? { ok: false, text: `Sections: ${mixedTeams} ${mixedTeams === 1 ? "team mixes" : "teams mix"} two sections.` }
          : {
              ok: true,
              text: `Sections: every team is inside one section (${perSection.map((x) => `${x.name} ${x.teams}`).join(", ")}). Each rule below is kept within a section and reported against the whole class.`,
            },
      ];
  const result: FormResult = {
    ...formed,
    checks: [
      formed.checks[0],
      ...sectionCheck,
      ...(p.avoidPast && log ? [repeatsCheck(formed, log.history, roster)] : []),
      ...formed.checks.slice(1),
    ],
  };
  const targets = targetsFor(result.teams.length, intoNewSet ? [] : teams);
  const proposal: SeatProposal = {
    ...empty,
    moves: result.teams.flatMap((t, i) =>
      t.members.map((id) => ({
        student: id,
        toTeam: targets[i].teamId,
        toNewTeam: targets[i].teamId ? null : targets[i].name,
      })),
    ),
  };
  return { problems: [], notes, result, targets, intoNewSet, proposal, refs };
}
