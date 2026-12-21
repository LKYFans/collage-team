"use client";

// Every arrangement of teams this course has had, newest first, on one page
// that scrolls: one big box per arrangement, its label on top and all of its
// teams inside. A box opens like a version in a document's history — that
// arrangement alone, with the way back to it ("Use these teams now").
//
// An arrangement is a team set (team_sets). Nothing here writes except the
// switch, which is the same write the builder's "Use these teams now" makes:
// it points the class at a set and moves no student and no mark.

import { useEffect, useMemo, useState } from "react";
import { currentSetOf, listTeamSets, listTeams, setCurrentTeamSet } from "@/checkins/data";
import { teamSectionKeys, teamsIn, type SectionFilter } from "@/checkins/sections";
import {
  activityLabel,
  type Activity,
  type Student,
  type TeamSet,
  type TeamWithMembers,
} from "@/checkins/types";
import { TeamCard } from "./FormTeams";
import { FIcon } from "./icons";

interface Version {
  set: TeamSet;
  teams: TeamWithMembers[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function madeOn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function TeamHistory(props: {
  courseId: string;
  /** The set the class is on, as the host last read it. */
  currentSetId?: string | null;
  roster: Student[];
  activities: Activity[];
  /** The section on screen: only teams with someone in it are listed. */
  section: SectionFilter;
  sectionName?: string;
  knownSections: ReadonlySet<string>;
  sectionNames: ReadonlyMap<string, string>;
  canEdit: boolean;
  onBack: () => void;
  /** Open the builder on this set. */
  onEdit: (setId: string) => void;
  /** The class was switched to another set. */
  onChanged: () => void;
}): JSX.Element {
  const { courseId, roster, activities, section, knownSections, sectionNames, canEdit } = props;
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  /** A switch made here, until the host's next read says the same. */
  const [switchedTo, setSwitchedTo] = useState<string | null>(null);

  useEffect(() => {
    setSwitchedTo(null);
  }, [props.currentSetId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const sets = await listTeamSets(courseId);
      const teams = await Promise.all(sets.map((s) => listTeams(s.id, roster)));
      if (alive) setVersions(sets.map((set, i) => ({ set, teams: teams[i] })));
    })().catch((e: unknown) => {
      if (alive) setProblem(String((e as Error)?.message ?? e));
    });
    return () => {
      alive = false;
    };
  }, [courseId, roster]);

  const inUseId = useMemo(
    () =>
      switchedTo ??
      currentSetOf({ current_team_set_id: props.currentSetId ?? null }, (versions ?? []).map((v) => v.set))?.id ??
      null,
    [switchedTo, props.currentSetId, versions],
  );

  /** In use first, then newest first. A set with no teams was never an arrangement. */
  const shown = useMemo(
    () =>
      (versions ?? [])
        .map((v) => ({ ...v, teams: teamsIn(section, v.teams, knownSections).filter((t) => t.members.length) }))
        .filter((v) => v.teams.length || v.set.id === inUseId)
        .sort(
          (a, b) =>
            Number(b.set.id === inUseId) - Number(a.set.id === inUseId) ||
            b.set.created_at.localeCompare(a.set.created_at),
        ),
    [versions, section, knownSections, inUseId],
  );

  const labelOf = (s: TeamSet): string => {
    if (s.name) return s.name;
    const a = activities.find((x) => x.id === s.activity_id);
    return a ? `Teams for ${activityLabel(a)}` : "Class teams";
  };
  const tagOf = (t: TeamWithMembers) => {
    if (!knownSections.size || section !== "all") return undefined;
    const keys = teamSectionKeys(t, knownSections);
    if (keys.length > 1) return { text: "Mixed sections", warn: true };
    const name = sectionNames.get(keys[0]);
    return name ? { text: name } : undefined;
  };
  const metaOf = (v: Version): string => {
    const people = v.teams.reduce((n, t) => n + t.members.length, 0);
    const made = madeOn(v.set.created_at);
    return [made ? `Made ${made}` : "", plural(v.teams.length, "team", "teams"), plural(people, "student", "students")]
      .filter(Boolean)
      .join(" · ");
  };
  const badges = (v: Version) => (
    <>
      {v.set.id === inUseId ? <span className="fv-badge secondary">In use now</span> : null}
      {v.set.activity_id ? <span className="fv-badge">One activity</span> : null}
    </>
  );

  const open = shown.find((v) => v.set.id === openId) ?? null;
  const inSection = section === "all" ? "" : ` · ${props.sectionName ?? "one section"}`;

  const useThese = async (setId: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await setCurrentTeamSet(courseId, setId);
      setSwitchedTo(setId);
      setConfirming(false);
      props.onChanged();
    } catch (e) {
      setProblem(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const grid = (v: Version) => (
    <div className="fv-tcards wide">
      {v.teams.map((t) => (
        <TeamCard key={t.id} name={t.name} members={t.members} tag={tagOf(t)} />
      ))}
    </div>
  );

  return (
    <div className="fv-panel">
      <div className="fv-topbar">
        <button
          type="button"
          className="fv-back"
          aria-label={open ? "Back to team history" : "Back to roster and teams"}
          onClick={() => {
            if (open) {
              setOpenId(null);
              setConfirming(false);
            } else props.onBack();
          }}
        >
          <FIcon name="chevronLeft" size={18} />
        </button>
        <span className="fv-sub">
          {open ? `Team history · ${labelOf(open.set)}` : `Roster and teams · team history${inSection}`}
        </span>
      </div>
      {problem ? (
        <div className="fv-sub" role="alert" style={{ color: "var(--fv-red, #b3261e)", marginBottom: 10 }}>
          {problem}
        </div>
      ) : null}
      <div className="fv-scroll">
        {versions === null ? (
          problem ? null : <div className="fv-sub">Loading teams…</div>
        ) : open ? (
          <section className="fv-version open" aria-labelledby="fv-version-open-h">
            <div className="fv-version-h">
              <div>
                <h2 className="fv-h2" id="fv-version-open-h">
                  {labelOf(open.set)} {badges(open)}
                </h2>
                <div className="fv-sub">{metaOf(open)}</div>
              </div>
              <div style={{ flex: 1 }} />
              {canEdit ? (
                <div className="fv-headbtns">
                  <button type="button" className="fv-btn outline sm" disabled={busy} onClick={() => props.onEdit(open.set.id)}>
                    <FIcon name="edit" size={15} />
                    Edit these teams
                  </button>
                  {open.set.id !== inUseId && !open.set.activity_id && !confirming ? (
                    <button type="button" className="fv-btn primary sm" disabled={busy} onClick={() => setConfirming(true)}>
                      Use these teams now
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
            {confirming ? (
              <div className="fv-version-confirm" role="group" aria-label="Switch the class to these teams">
                <span>
                  Students will see these teams from now on, and check-ins not yet marked will use them.
                  Check-ins already marked keep the teams they were marked with. The teams in use now stay
                  in this history.
                </span>
                <button type="button" className="fv-btn primary sm" disabled={busy} onClick={() => void useThese(open.set.id)}>
                  Switch the class
                </button>
                <button type="button" className="fv-btn ghost sm" disabled={busy} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            ) : null}
            {open.teams.length ? grid(open) : <div className="fv-emptybox">No teams in this one.</div>}
          </section>
        ) : shown.length === 0 ? (
          <div className="fv-emptybox">No teams have been made yet{inSection ? ` for ${props.sectionName}` : ""}.</div>
        ) : (
          <ol className="fv-versions" aria-label="Team history, newest first">
            {shown.map((v) => (
              <li key={v.set.id} className="fv-version">
                <button
                  type="button"
                  className="fv-version-label"
                  aria-label={`Open ${labelOf(v.set)}`}
                  onClick={() => setOpenId(v.set.id)}
                >
                  <span className="fv-version-name">{labelOf(v.set)}</span>
                  {badges(v)}
                  <span className="fv-version-meta">{metaOf(v)}</span>
                  <FIcon name="chevronRight" size={16} />
                </button>
                {v.teams.length ? grid(v) : <div className="fv-sub">No teams yet.</div>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
