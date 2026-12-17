// What is recorded against some teams, in words.
//
// The counts come from team_recorded_work (0064), which reads every table
// that points at teams from the schema. So a table added later is counted
// without anyone remembering to, and lands here as its table name until it
// gets a proper noun below.

/** One table's worth of what is recorded against some teams. */
export interface TeamWork {
  source: string;
  n: number;
}

// Numbered: "12 check-in marks".
const COUNTED: Record<string, [one: string, many: string]> = {
  check_in_results: ["team score", "team scores"],
  tutorial_marks: ["check-in mark", "check-in marks"],
  tutorial_absences: ["absence", "absences"],
  tutorial_graders: ["grader assignment", "grader assignments"],
  project_gradings: ["project grade", "project grades"],
  team_resources: ["team file", "team files"],
  team_folders: ["team folder", "team folders"],
};

// Not numbered: the counts are rows nobody would recognise (a vote per
// student per question), so they get one phrase each.
const NAMED: Record<string, string> = {
  activity_rosters: "who was on each team for past activities",
  live_votes: "their answers to live questions",
  live_locks: "their answers to live questions",
  live_attempts: "their answers to live questions",
  live_leader_votes: "their answers to live questions",
  live_team_setup: "their answers to live questions",
};

/** Anything at all recorded. */
export function hasWork(work: TeamWork[]): boolean {
  return work.some((w) => w.n > 0);
}

/** The parts, in a steady order: numbered first, then the named ones. */
export function workParts(work: TeamWork[]): string[] {
  const numbered: string[] = [];
  const named: string[] = [];
  for (const w of [...work].sort((a, b) => a.source.localeCompare(b.source))) {
    if (w.n <= 0) continue;
    const nouns = COUNTED[w.source];
    if (nouns) numbered.push(`${w.n} ${w.n === 1 ? nouns[0] : nouns[1]}`);
    else if (NAMED[w.source]) {
      if (!named.includes(NAMED[w.source])) named.push(NAMED[w.source]);
    } else {
      numbered.push(`${w.n} ${w.source.replace(/_/g, " ")} row${w.n === 1 ? "" : "s"}`);
    }
  }
  return [...numbered, ...named];
}

/** "3 team scores, 12 check-in marks and their answers to live questions". */
export function workPhrase(work: TeamWork[]): string {
  const parts = workParts(work);
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
