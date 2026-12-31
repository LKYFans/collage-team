"use client";

// A project's ledger (0074): what each student did in their workspace, every
// prompt and reply included. The class is on the left, each team with its
// students under it; pick a team for everybody's rows on it, with a column of
// names, or a student for theirs. A prompt, a shared tab's pictures or a
// recording being played takes the whole page. A team that has since been
// re-formed keeps its rows, so it stays on the list, marked earlier, and so does
// a student taken off the roster, marked removed. A deleted project's ledger
// (0077) is read here too.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Student, TeamWithMembers } from "@/checkins/types";
import type { ExportGroup } from "@/workspace/ExportDialog";
import { LedgerView } from "@/workspace/LedgerTable";
import { loadLedgerTallies, type LedgerTally, type LedgerWho } from "@/workspace/data";
import { WIcon } from "@/workspace/icons";
import { Avatar } from "@/workspace/ui";
import { TopBar } from "./TopBar";
import type { LedgerPick } from "./where";
import "@/workspace/wk.css";
import "@/workspace/ledger.css";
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

/** A team with the students under it, or (`team` null) the students on none. */
export interface LedgerGroup {
  team: Choice | null;
  students: Choice[];
}

/**
 * The class as the picker lists it: each team with its students, then those on
 * no team. A team that is still there has who is on it now; an earlier one, or
 * any on a deleted project, has whoever left rows as its member.
 */
export function ledgerGroups(
  teams: (Pick<TeamWithMembers, "id" | "name"> & { members?: Pick<Student, "id">[] })[],
  roster: Pick<Student, "id" | "name">[],
  tallies: LedgerTally[],
  deleted = false,
): LedgerGroup[] {
  const choices = ledgerChoices(teams, roster, tallies, deleted);
  const student = new Map(choices.students.map((s) => [s.id, s]));
  const placed = new Set<string>();
  const groups: LedgerGroup[] = choices.teams.map((team) => {
    const now = teams.find((t) => t.id === team.id)?.members;
    const ids = now ? now.map((m) => m.id) : [...new Set(tallies.filter((t) => t.team_id === team.id).map((t) => t.student_id))];
    const students = ids.flatMap((id) => student.get(id) ?? []);
    // Under a team, a student's count is what they asked while on it.
    const here = (id: string) => tallies.reduce((n, t) => n + (t.team_id === team.id && t.student_id === id ? t.prompts : 0), 0);
    if (now) for (const s of students) placed.add(s.id);
    return { team, students: now ? students : students.map((s) => ({ ...s, prompts: here(s.id) })) };
  });
  // Only who is on a team now is spoken for: somebody whose team was re-formed is still to be found.
  const loose = choices.students.filter((s) => !placed.has(s.id));
  const listed = new Set(groups.flatMap((g) => g.students.map((s) => s.id)));
  const none = deleted ? loose.filter((s) => !listed.has(s.id)) : loose;
  return none.length ? [...groups, { team: null, students: none }] : groups;
}

const keyOf = (who: LedgerWho) => ("team" in who ? `teams:${who.team}` : `students:${who.student}`);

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
  const [alone, setAlone] = useState(false);
  /** The team whose recordings the one being played was picked from. */
  const [from, setFrom] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () =>
      loadLedgerTallies(project.id).then(
        (t) => {
          if (!alive) return;
          setTallies(t);
          setError(null);
        },
        (e: unknown) => alive && setError(String((e as Error)?.message ?? e)),
      );
    void read();
    window.addEventListener("focus", read);
    return () => {
      alive = false;
      window.removeEventListener("focus", read);
    };
  }, [project.id, reads]);

  const groups = useMemo(() => ledgerGroups(teams, roster, tallies ?? [], deleted), [teams, roster, tallies, deleted]);
  const names = useMemo(
    () => new Map([...(tallies ?? []).map((t) => [t.student_id, t.student_name ?? ""] as const), ...roster.map((s) => [s.id, s.name] as const)]),
    [roster, tallies],
  );
  const nameOf = useCallback((id: string) => names.get(id) ?? "", [names]);
  const exportGroups = useMemo<ExportGroup[]>(() => groups.map((g) => ({ team: g.team, students: g.students })), [groups]);

  const session = pick !== "first" && "session" in pick ? pick.session : null;
  // Left by the browser's Back, or by picking someone else: there is no list to go back to.
  useEffect(() => {
    if (!session) setFrom(null);
  }, [session]);
  // The first team until somebody is picked, or the first student on a project with no teams.
  const all = groups.flatMap((g) => [
    ...(g.team ? [{ who: { team: g.team.id } as LedgerWho, name: g.team.name }] : []),
    ...g.students.map((s) => ({ who: { student: s.id } as LedgerWho, name: s.name })),
  ]);
  const asked = pick === "first" ? null : keyOf(pick);
  // An earlier team is only known once the counts are in.
  const picked = all.find((c) => keyOf(c.who) === asked) ?? (asked && !tallies ? null : (all[0] ?? null));
  const pickedKey = picked ? keyOf(picked.who) : "";
  const choose = (key: string) => onPick(key.startsWith("teams:") ? { team: key.slice(6) } : { student: key.slice(9) });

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

  const item = (who: LedgerWho, name: string, prompts: number, avatar: boolean) => {
    const key = keyOf(who);
    return (
      <button type="button" aria-current={key === pickedKey ? "true" : undefined} onClick={() => onPick(who)}>
        {avatar ? <Avatar name={name} /> : null}
        <span>{name}</span>
        {tallies ? <span aria-label={`${prompts} ${prompts === 1 ? "prompt" : "prompts"}`}>{prompts || "–"}</span> : null}
      </button>
    );
  };

  return (
    <div className="fv-panel te-fac pj">
      {top}
      <div className={`wk lg-led${alone || session ? " alone" : ""}`}>
        <nav className="lg-pick" aria-label="Class" hidden={alone || session !== null}>
          <div className="lg-ph">
            <h3>Class</h3>
            <span>Prompts</span>
          </div>
          <ul>
            {groups.flatMap((g) => [
              <li className="tg" key={`g-${g.team?.id ?? "none"}`}>
                {g.team ? item({ team: g.team.id }, g.team.name, g.team.prompts, false) : <b>No team</b>}
              </li>,
              ...g.students.map((s) => <li key={`${g.team?.id ?? "none"}-${s.id}`}>{item({ student: s.id }, s.name, s.prompts, true)}</li>),
            ])}
          </ul>
          <span className="wk-dd">
            <select className="wk-f" aria-label="Team or student" value={pickedKey} onChange={(e) => choose(e.target.value)}>
              {groups.map((g) => (
                <optgroup key={g.team?.id ?? "none"} label={g.team?.name ?? "No team"}>
                  {g.team ? <option value={`teams:${g.team.id}`}>All of {g.team.name}</option> : null}
                  {g.students.map((s) => (
                    <option key={s.id} value={`students:${s.id}`}>
                      {s.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <WIcon name="ExpandMore" />
          </span>
        </nav>
        {picked ? (
          <LedgerView
            projectId={project.id}
            who={picked.who}
            title={picked.name}
            nameOf={nameOf}
            groups={exportGroups}
            canvas={!deleted && "student" in picked.who && roster.some((s) => "student" in picked.who && s.id === picked.who.student)}
            session={session}
            onSession={(play) => {
              if (play) {
                // Played off a team's list: Back goes to that list again.
                if ("team" in picked.who) setFrom(picked.who.team);
                return onPick({ student: play.student, session: play.session });
              }
              onPick(from ? { team: from } : picked.who);
              setFrom(null);
            }}
            onAlone={setAlone}
          />
        ) : (
          <p>{all.length || !tallies ? "Loading…" : "No students on the roster"}</p>
        )}
      </div>
    </div>
  );
}
