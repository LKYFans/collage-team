"use client";

// A project's ledger (0074): what each student did in their workspace, every
// prompt and reply included. Pick a team or a student on the left; a team's
// ledger is the same rows for everybody who was on it at the time, with a
// column of names. A student's can be read as sessions too, one of them
// replayed, which takes the whole page, and their canvas watched as it is now.
// A team that has since been re-formed keeps its rows, so it
// stays on the list, marked earlier, and so does a student taken off the roster,
// marked removed. A deleted project's ledger (0077) is read here too.

import { useEffect, useMemo, useState } from "react";
import type { Student, TeamWithMembers } from "@/checkins/types";
import { LedgerTable } from "@/workspace/LedgerTable";
import { StudentLedger } from "@/workspace/StudentLedger";
import { loadLedgerTallies, type LedgerTally, type LedgerWho } from "@/workspace/data";
import { TopBar } from "./TopBar";
import type { LedgerPick } from "./where";
import "./ledgerPage.css";

interface Choice {
  id: string;
  name: string;
  prompts: number;
}

/**
 * Everyone with a ledger to pick, and how many prompts are in it. The class's
 * teams and roster as they are now, then whoever the ledger has that they
 * don't: a team since re-formed, a student since removed. A deleted project
 * has no teams of its own to compare with, so on one only those who left
 * something are listed, and every team by the name it had.
 */
export function ledgerChoices(
  teams: Pick<TeamWithMembers, "id" | "name">[],
  roster: Pick<Student, "id" | "name">[],
  tallies: LedgerTally[],
  deleted = false,
): { teams: Choice[]; students: Choice[] } {
  const count = (mine: (t: LedgerTally) => boolean) => tallies.reduce((n, t) => n + (mine(t) ? t.prompts : 0), 0);
  const onTeams = new Set(teams.map((t) => t.id));
  const onRoster = new Set(roster.map((s) => s.id));
  const left = new Set(tallies.map((t) => t.student_id));
  const earlier = new Map<string, string>();
  const removed = new Map<string, string>();
  for (const t of tallies) {
    if (t.team_id && !onTeams.has(t.team_id)) earlier.set(t.team_id, `${t.team_name ?? "Team"}${deleted ? "" : " (earlier)"}`);
    if (!onRoster.has(t.student_id)) removed.set(t.student_id, `${t.student_name ?? "Student"} (removed)`);
  }
  return {
    teams: [...teams.map((t) => [t.id, t.name] as const), ...earlier].map(([id, name]) => ({
      id,
      name,
      prompts: count((t) => t.team_id === id),
    })),
    students: [
      ...roster.filter((s) => !deleted || left.has(s.id)).map((s) => [s.id, s.name] as const),
      ...removed,
    ].map(([id, name]) => ({ id, name, prompts: count((t) => t.student_id === id) })),
  };
}

export function LedgerPage({
  project,
  teams,
  roster,
  pick,
  deleted = false,
  onPick,
  onBack,
}: {
  /** With `deleted`, a project that is gone and left only this. */
  project: { id: string; title: string };
  teams: TeamWithMembers[];
  roster: Student[];
  pick: LedgerPick;
  deleted?: boolean;
  onPick: (who: LedgerPick) => void;
  onBack: () => void;
}) {
  const [tallies, setTallies] = useState<LedgerTally[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    let alive = true;
    loadLedgerTallies(project.id).then(
      (t) => {
        if (!alive) return;
        setTallies(t);
        setError(null);
      },
      (e: unknown) => alive && setError(String((e as Error)?.message ?? e)),
    );
    return () => {
      alive = false;
    };
  }, [project.id, reads]);

  const choices = useMemo(() => ledgerChoices(teams, roster, tallies ?? [], deleted), [teams, roster, tallies, deleted]);
  const names = useMemo(
    () => new Map([...(tallies ?? []).map((t) => [t.student_id, t.student_name ?? ""] as const), ...roster.map((s) => [s.id, s.name] as const)]),
    [roster, tallies],
  );

  // The first team until somebody is picked, or the first student on a project
  // with no teams.
  const tab = pick === "first" ? (choices.teams.length ? "teams" : "students") : "team" in pick ? "teams" : "students";
  const list = choices[tab];
  const pickedId = pick === "first" ? null : "team" in pick ? pick.team : pick.student;
  // An earlier team is only known once the counts are in.
  const picked = list.find((c) => c.id === pickedId) ?? (pickedId && !tallies ? null : (list[0] ?? null));
  const whoOf = (id: string): LedgerWho => (tab === "teams" ? { team: id } : { student: id });
  const session = pick !== "first" && "session" in pick ? pick.session : null;

  const top = deleted ? (
    <TopBar onBack={onBack} label="Back to projects" title={`${project.title} (deleted): ledger`} />
  ) : (
    <TopBar onBack={onBack} label={`Back to ${project.title}`} title={`${project.title}: ledger`} />
  );
  if (error) {
    return (
      <div className="fv-panel te-fac pj">
        {top}
        <div role="alert">{error}</div>
        <div>
          <button type="button" className="fv-btn outline sm" onClick={() => setReads((n) => n + 1)}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fv-panel te-fac pj">
      {top}
      <div className={`pj-ledger${session ? " alone" : ""}`}>
        <nav className="pj-ledgerpick" aria-label="Whose ledger" hidden={session !== null}>
          <div className="fv-seg pj-tabseg" role="group" aria-label="Pick from">
            {(["teams", "students"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                className={tab === t ? "on" : ""}
                disabled={choices[t].length === 0}
                onClick={() => {
                  const first = choices[t][0];
                  if (t !== tab && first) onPick(t === "teams" ? { team: first.id } : { student: first.id });
                }}
              >
                {t === "teams" ? "Teams" : "Students"}
              </button>
            ))}
          </div>
          <ul>
            {list.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-current={c.id === picked?.id ? "true" : undefined}
                  className={c.id === picked?.id ? "on" : ""}
                  onClick={() => onPick(whoOf(c.id))}
                >
                  <span>{c.name}</span>
                  {tallies ? <span className="n">{`${c.prompts} ${c.prompts === 1 ? "prompt" : "prompts"}`}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        {picked && tab === "teams" ? (
          <LedgerTable
            projectId={project.id}
            who={{ team: picked.id }}
            title={picked.name}
            nameOf={(id) => names.get(id) ?? ""}
            button="fv-btn outline sm"
            onRefreshed={() => setReads((n) => n + 1)}
          />
        ) : picked ? (
          <StudentLedger
            projectId={project.id}
            studentId={picked.id}
            title={picked.name}
            asker={names.get(picked.id) ?? picked.name}
            button="fv-btn outline sm"
            onRefreshed={() => setReads((n) => n + 1)}
            canvas={!deleted && roster.some((s) => s.id === picked.id)}
            session={session}
            onSession={(s) => onPick(s ? { student: picked.id, session: s } : { student: picked.id })}
          />
        ) : (
          <div>{list.length || !tallies ? "Loading…" : "No students on the roster"}</div>
        )}
      </div>
    </div>
  );
}
