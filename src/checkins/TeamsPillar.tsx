"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  archiveTeam,
  autoFormTeams,
  createTeam,
  createTeamSet,
  currentSetOf,
  deleteTeam,
  deleteTeamSet,
  deleteTeamsOfSet,
  freshSetName,
  listTeamSets,
  listTeams,
  moveStudents,
  renameTeam,
  renameTeamSet,
  setCurrentTeamSet,
  setTeamSetLocked,
  setTeamSetSize,
  StillInUseError,
  teamIdsOfSet,
  teamRecordedWork,
} from "./data";
import { hasWork, workPhrase, type TeamWork } from "./teamWork";
import type { Activity, Student, TeamSet, TeamWithMembers } from "./types";
import { Avatar, EmptyState, ErrorBanner, weekLabel, type PillarProps } from "./ui";

const DEFAULT_SIZE = 4;
const UNASSIGNED = "__un__";

function msg(e: unknown): string {
  return String((e as Error)?.message ?? e);
}

function clampSize(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_SIZE;
  return Math.max(2, Math.min(8, Math.round(n)));
}


/** Label for a team set: its own name, else the activity it belongs to. */
function labelForSet(s: TeamSet, activities: Activity[]): string {
  if (s.name) return s.name;
  const a = activities.find((x) => x.id === s.activity_id);
  return a ? `${weekLabel(a)} · teams` : "All-class teams";
}

/**
 * How a new set starts. Blank by default: a new set is a new arrangement, and
 * starting it as a copy of the old one — which is what it used to look like,
 * auto-formed in roster order — read as editing the old set.
 */
type NewSetStart = "blank" | "copy";

export function TeamsPillar(
  props: PillarProps & {
    /**
     * The set the class is using now (0045), as the host last read it. Absent
     * when the host does not know; the old pick stands in.
     */
    currentSetId?: string | null;
  },
) {
  const { courseId, roster, activities, refresh } = props;

  const [sets, setSets] = useState<TeamSet[]>([]);
  const [activeSetId, setActiveSetId] = useState<string | null>(null);
  const [teams, setTeams] = useState<TeamWithMembers[]>([]);
  const [sel, setSel] = useState<Set<string>>(() => new Set<string>());
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [sizeInput, setSizeInput] = useState(String(DEFAULT_SIZE));
  const [creatingSet, setCreatingSet] = useState(false);
  const [newSetActivity, setNewSetActivity] = useState("");
  const [newSetName, setNewSetName] = useState("");
  const [newSetStart, setNewSetStart] = useState<NewSetStart>("blank");
  /** The set name as typed; saved on blur. */
  const [setNameInput, setSetNameInput] = useState("");
  /** Switching the class onto the open set — asked about before it happens. */
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  /**
   * The switch just made here, until the host's next read says the same. Without
   * it the "in use" mark would sit on the old set until the parent refreshed.
   */
  const [switchedTo, setSwitchedTo] = useState<string | null>(null);
  const [loadingSets, setLoadingSets] = useState(true);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteSet, setConfirmDeleteSet] = useState(false);
  /** Whether the set can be deleted, and why, once we have been and asked. */
  const [setCost, setSetCost] = useState<{ text: string; canDelete: boolean } | null>(null);
  const [armedTeam, setArmedTeam] = useState<string | null>(null);
  /** What the armed ✕ will do: delete a bare team, or archive one with work. */
  const [teamCost, setTeamCost] = useState<{ label: string; title: string; archive: boolean } | null>(null);
  /**
   * A pending re-form of a set that has work recorded on it (or that we
   * couldn't check: work null). It goes into a new set, so nothing is lost.
   */
  const [confirmReform, setConfirmReform] = useState<{ n: number; work: TeamWork[] | null } | null>(null);

  /** Last name we know the DB holds for each team, so blur only writes real edits. */
  const savedNames = useRef<Record<string, string>>({});

  const applyTeams = useCallback((ts: TeamWithMembers[]) => {
    const names: Record<string, string> = {};
    ts.forEach((t) => {
      names[t.id] = t.name;
    });
    savedNames.current = names;
    setTeams(ts);
  }, []);

  // The host's answer has caught up with a switch made here: drop the override.
  useEffect(() => {
    setSwitchedTo(null);
  }, [props.currentSetId]);

  // ---- load team sets for this course ----
  // Again whenever the set in use changes: the assistant makes a new set and
  // moves the class onto it, and this screen should then list it.
  useEffect(() => {
    let alive = true;
    setLoadingSets(true);
    listTeamSets(courseId)
      .then((ss) => {
        if (!alive) return;
        setSets(ss);
        const inUse = currentSetOf({ current_team_set_id: props.currentSetId }, ss);
        setActiveSetId((prev) =>
          prev && ss.some((s) => s.id === prev) ? prev : (inUse?.id ?? ss[0]?.id ?? null),
        );
      })
      .catch((e: unknown) => {
        if (alive) setError(msg(e));
      })
      .finally(() => {
        if (alive) setLoadingSets(false);
      });
    return () => {
      alive = false;
    };
  }, [courseId, props.currentSetId]);

  // ---- load the teams of the working set ----
  useEffect(() => {
    if (!activeSetId) {
      applyTeams([]);
      return;
    }
    let alive = true;
    setLoadingTeams(true);
    listTeams(activeSetId, roster)
      .then((ts) => {
        if (alive) applyTeams(ts);
      })
      .catch((e: unknown) => {
        if (alive) setError(msg(e));
      })
      .finally(() => {
        if (alive) setLoadingTeams(false);
      });
    return () => {
      alive = false;
    };
  }, [activeSetId, roster, applyTeams]);

  const activeSet = useMemo(
    () => sets.find((s) => s.id === activeSetId) ?? null,
    [sets, activeSetId],
  );
  const activeSetKey = activeSet?.id;
  const activeSetSize = activeSet?.team_size ?? DEFAULT_SIZE;
  /** The set students, the check-in sheet and the assistant are on. */
  const inUseId =
    switchedTo ?? currentSetOf({ current_team_set_id: props.currentSetId }, sets)?.id ?? null;
  const inUse = sets.find((s) => s.id === inUseId) ?? null;
  const activeInUse = activeSet !== null && activeSet.id === inUseId;

  // keep the name box in step with the set on screen
  useEffect(() => {
    setSetNameInput(activeSet?.name ?? "");
    setConfirmSwitch(false);
  }, [activeSetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // keep the size box in step with the working set
  useEffect(() => {
    setSizeInput(String(activeSetSize));
  }, [activeSetKey, activeSetSize]);

  const reload = useCallback(
    async (id: string) => {
      applyTeams(await listTeams(id, roster));
    },
    [roster, applyTeams],
  );

  /** Run a mutation: surface failures, then re-read the teams to reconcile. */
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e: unknown) {
      setError(msg(e));
      // Re-read both the teams and the roster: the usual cause of a write
      // failing here is that this page is out of date with the database.
      try {
        if (activeSetId) await reload(activeSetId);
        await refresh();
      } catch {
        // keep the original failure on screen
      }
    } finally {
      setBusy(false);
    }
  };

  const teamIds = useMemo(() => teams.map((t) => t.id), [teams]);
  const assigned = useMemo(() => {
    const ids = new Set<string>();
    teams.forEach((t) => t.members.forEach((m) => ids.add(m.id)));
    return ids;
  }, [teams]);
  const unassigned = useMemo(
    () => roster.filter((s) => !assigned.has(s.id)),
    [roster, assigned],
  );
  const underN = teams.filter((t) => t.members.length < activeSetSize).length;
  const status =
    unassigned.length === 0
      ? underN === 0
        ? `All ${roster.length} students placed`
        : `All placed · ${underN} under target`
      : `${unassigned.length} unassigned · ${underN} under target`;

  // ---------- selection ----------
  const toggleSel = (studentId: string, on: boolean) => {
    setSel((prev) => {
      const next = new Set(prev);
      if (on) next.add(studentId);
      else next.delete(studentId);
      return next;
    });
  };

  /** Optimistic membership move; the DB write follows. */
  const applyMoveLocal = (ids: string[], destTeamId: string | null) => {
    setTeams((prev) => {
      const moving: Student[] = [];
      const stripped = prev.map((t) => {
        const keep: Student[] = [];
        t.members.forEach((m) => {
          if (ids.includes(m.id)) moving.push(m);
          else keep.push(m);
        });
        return { ...t, members: keep };
      });
      if (!destTeamId) return stripped;
      const found = new Set(moving.map((m) => m.id));
      roster.forEach((s) => {
        if (ids.includes(s.id) && !found.has(s.id)) moving.push(s);
      });
      return stripped.map((t) =>
        t.id === destTeamId
          ? { ...t, members: [...t.members, ...moving].sort((a, b) => a.position - b.position) }
          : t,
      );
    });
  };

  const move = async (ids: string[], destTeamId: string | null) => {
    if (!ids.length || !activeSetId) return;
    const setIdNow = activeSetId;
    const idsNow = [...ids];
    applyMoveLocal(idsNow, destTeamId);
    setSel(new Set());
    await run(async () => {
      await moveStudents(idsNow, destTeamId, teamIds);
      await reload(setIdNow);
    });
  };

  // ---------- mutations ----------
  const openNewSet = () => {
    setCreatingSet((v) => !v);
    setNewSetName(freshSetName(sets));
    setNewSetStart("blank");
  };

  /**
   * A new set: blank, or a copy of the set in use. NOT put in use — building
   * the next arrangement must not move the class off this one halfway through.
   * "Use these teams now" does that, when it is ready.
   */
  const onCreateSet = async () => {
    const activityId = newSetActivity || null;
    const name = newSetName.trim() || freshSetName(sets);
    const copyFrom = newSetStart === "copy" ? inUse : null;
    await run(async () => {
      const created = await createTeamSet({
        courseId,
        activityId,
        name,
        teamSize: copyFrom?.team_size ?? DEFAULT_SIZE,
      });
      if (copyFrom) {
        // New team rows with the same names and members — never the old rows.
        // Their history (marks, hand-ins, photos) stays with the set it was
        // recorded on.
        for (const t of await listTeams(copyFrom.id, roster)) {
          const team = await createTeam(created.id, t.name, t.position);
          if (t.members.length) await moveStudents(t.members.map((m) => m.id), team.id, []);
        }
      }
      setSets(await listTeamSets(courseId));
      setCreatingSet(false);
      setNewSetActivity("");
      setSel(new Set());
      setActiveSetId(created.id);
      await reload(created.id);
      // The parent tracks whether any team set exists (setup guide), so a
      // created/deleted set has to be reported upward.
      await refresh();
    });
  };

  /** Rename the set on screen, on blur. */
  const commitSetName = async () => {
    if (!activeSet) return;
    const name = setNameInput.trim();
    if (!name || name === (activeSet.name ?? "")) {
      setSetNameInput(activeSet.name ?? "");
      return;
    }
    const setIdNow = activeSet.id;
    setSets((prev) => prev.map((s) => (s.id === setIdNow ? { ...s, name } : s)));
    await run(async () => {
      await renameTeamSet(setIdNow, name);
    });
  };

  /** Move the class onto the set on screen. */
  const onUseSet = async () => {
    if (!activeSet) return;
    const setIdNow = activeSet.id;
    setConfirmSwitch(false);
    await run(async () => {
      await setCurrentTeamSet(courseId, setIdNow);
      setSwitchedTo(setIdNow);
      await refresh();
    });
  };

  /**
   * Re-forming never deletes anything recorded. A set with nothing recorded
   * against its teams is re-formed in place, as it always was. A set with
   * work on it (or one we couldn't check) keeps its teams, and the new teams
   * go into a new set, which the class moves onto if it was using the old
   * one. Ask first then, and say what the old set keeps.
   */
  const reformOrConfirm = async (n: number) => {
    if (!activeSet) return;
    let work: TeamWork[] | null;
    try {
      work = await teamRecordedWork(teams.map((t) => t.id));
    } catch {
      work = null;
    }
    if (work === null || hasWork(work)) {
      setConfirmReform({ n, work });
      return;
    }
    await doReform(n, false);
  };

  const doReform = async (n: number, intoNewSet: boolean) => {
    if (!activeSet) return;
    const old = activeSet;
    const wasInUse = activeInUse;
    setConfirmReform(null);
    setSel(new Set());
    await run(async () => {
      let newSet = intoNewSet;
      if (!newSet) {
        try {
          await deleteTeamsOfSet(old.id);
        } catch (e) {
          // Something was recorded since we counted: keep it, go to a new set.
          if (!(e instanceof StillInUseError)) throw e;
          newSet = true;
        }
      }
      if (!newSet) {
        if (n !== activeSetSize) {
          setSets((prev) => prev.map((s) => (s.id === old.id ? { ...s, team_size: n } : s)));
          await setTeamSetSize(old.id, n);
        }
        await autoFormTeams(old.id, roster, n);
        await reload(old.id);
        setSets(await listTeamSets(courseId));
        return;
      }
      const made = await createTeamSet({
        courseId,
        activityId: old.activity_id,
        name: freshSetName(sets, old.name?.trim() || "Teams"),
        teamSize: n,
      });
      await autoFormTeams(made.id, roster, n);
      if (wasInUse) {
        await setCurrentTeamSet(courseId, made.id);
        setSwitchedTo(made.id);
      }
      setSets(await listTeamSets(courseId));
      setActiveSetId(made.id);
      await reload(made.id);
      if (wasInUse) await refresh();
    });
  };

  const commitSize = async () => {
    if (!activeSet) return;
    const n = clampSize(Number(sizeInput));
    setSizeInput(String(n));
    if (n === activeSetSize) return;
    await reformOrConfirm(n);
  };


  const onAutoForm = async () => {
    if (!activeSet) return;
    await reformOrConfirm(activeSetSize);
  };

  const onAddTeam = async () => {
    if (!activeSet) return;
    const setIdNow = activeSet.id;
    await run(async () => {
      // Numbered like the auto-formed ones rather than "New team": the number
      // is what gets said out loud in the room, and a set reading Team 1..5 plus
      // a "New team" is one team nobody can refer to.
      await createTeam(setIdNow, `Team ${teams.length + 1}`, teams.length);
      await reload(setIdNow);
    });
  };

  const onPublish = async () => {
    if (!activeSet) return;
    const setIdNow = activeSet.id;
    const next = !activeSet.locked;
    setSets((prev) => prev.map((s) => (s.id === setIdNow ? { ...s, locked: next } : s)));
    await run(async () => {
      await setTeamSetLocked(setIdNow, next);
      setSets(await listTeamSets(courseId));
    });
  };

  /**
   * Deletes a team with nothing recorded against it. One with work is
   * archived: it leaves the list and its students become unassigned, and
   * everything recorded stays. If work turns up between the count and the
   * click, the database refuses the delete and the team is archived instead.
   */
  const onDeleteTeam = async (teamId: string, archive: boolean) => {
    if (!activeSetId) return;
    const setIdNow = activeSetId;
    setTeams((prev) => prev.filter((t) => t.id !== teamId));
    await run(async () => {
      if (archive) {
        await archiveTeam(teamId);
      } else {
        try {
          await deleteTeam(teamId);
        } catch (e) {
          if (!(e instanceof StillInUseError)) throw e;
          await archiveTeam(teamId);
        }
      }
      await reload(setIdNow);
    });
  };

  const onTeamNameChange = (teamId: string, value: string) => {
    setTeams((prev) => prev.map((t) => (t.id === teamId ? { ...t, name: value } : t)));
  };

  const commitTeamName = async (teamId: string) => {
    const t = teams.find((x) => x.id === teamId);
    if (!t) return;
    const name = t.name.trim() || "Untitled team";
    if (name !== t.name) onTeamNameChange(teamId, name);
    if (name === savedNames.current[teamId]) return;
    savedNames.current[teamId] = name;
    await run(async () => {
      await renameTeam(teamId, name);
    });
  };

  /** Arm the set delete, then go and find out what it would actually cost. */
  const armDeleteSet = () => {
    // The set in use goes last. Deleting it would put every student on
    // whichever set is next, unasked; switch the class first, on purpose.
    if (activeInUse && sets.length > 1) {
      setError("This is the set the class is using. Use another set first, then delete this one.");
      return;
    }
    setConfirmDeleteSet(true);
    setSetCost(null);
    if (!activeSet) return;
    // A set whose teams have anything recorded can't be deleted (0064): the
    // database refuses, and this says so before anyone tries. Archived teams
    // count too: they're off the list but still in the set.
    void teamIdsOfSet(activeSet.id)
      .then(teamRecordedWork)
      .then((work) =>
        setSetCost(
          hasWork(work)
            ? {
                text:
                  `Its teams have ${workPhrase(work)} recorded, so this set stays. ` +
                  "Nothing on it is lost by leaving it here.",
                canDelete: false,
              }
            : { text: "Nothing is recorded against them.", canDelete: true },
        ),
      )
      .catch(() =>
        setSetCost({
          text: "We couldn't check what is recorded against its teams, so it can't be deleted right now.",
          canDelete: false,
        }),
      );
  };

  /** Deleting a set with nothing recorded on it: its teams and memberships. */
  const onDeleteSet = async () => {
    if (!activeSetId) return;
    const doomed = activeSetId;
    await run(async () => {
      await deleteTeamSet(doomed);
      const remaining = sets.filter((s) => s.id !== doomed);
      setSets(remaining);
      setConfirmDeleteSet(false);
      setSetCost(null);
      setSel(new Set());
      const next = remaining[0]?.id ?? null;
      setActiveSetId(next);
      if (next) await reload(next);
      else applyTeams([]);
      await refresh();
    });
  };

  // ---------- render ----------
  const header = (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 12,
        flexWrap: "wrap",
        marginBottom: 4,
      }}
    >
      <h1 className="t-h1">Teams</h1>
    </div>
  );

  if (roster.length === 0) {
    return (
      <section>
        {header}
        <ErrorBanner error={error} />
        <div style={{ marginTop: 14 }}>
          <EmptyState
            title="No students to form teams from"
            body="Teams are built from the class roster. Add your students on the Roster screen above, then come back here to form and publish teams."
          />
        </div>
      </section>
    );
  }

  if (loadingSets) {
    return (
      <section>
        {header}
        <ErrorBanner error={error} />
        <div style={{ color: "var(--ink2)", padding: 20 }}>Loading teams…</div>
      </section>
    );
  }

  const setPicker = (
    <label
      className="t-fld"
      style={{ minWidth: 240, textAlign: "left", display: "grid", gap: 4 }}
    >
      Team set for
      <select
        className="t-in"
        value={newSetActivity}
        onChange={(e) => setNewSetActivity(e.target.value)}
      >
        <option value="">Whole session (not tied to an activity)</option>
        {activities.map((a) => (
          <option key={a.id} value={a.id}>
            {weekLabel(a)} · {a.title}
          </option>
        ))}
      </select>
    </label>
  );

  if (sets.length === 0) {
    return (
      <section>
        {header}
        <div style={{ marginTop: 14 }}>
          <ErrorBanner error={error} />
        </div>
        <EmptyState
          title="No team set yet"
          body={`Create the first set, then auto-form teams from your ${roster.length} students or place them yourself. Pick the activity it belongs to, or keep it all-class. Teams are assigned by faculty — self-selection is not offered.`}
          action={
            <div style={{ display: "flex", gap: 9, alignItems: "flex-end", flexWrap: "wrap" }}>
              {setPicker}
              <button className="t-btn primary" onClick={onCreateSet} disabled={busy}>
                {busy ? "Creating…" : "Create team set"}
              </button>
            </div>
          }
        />
      </section>
    );
  }

  const activeActivity = activeSet
    ? (activities.find((a) => a.id === activeSet.activity_id) ?? null)
    : null;
  const selIds = Array.from(sel);

  return (
    <section>
      {header}

      <ErrorBanner error={error} />

      {/* team set selector — sets are per activity */}
      <div
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          alignItems: "center",
          margin: "12px 0",
        }}
      >
        <span className="t-kicker">Team set</span>
        {sets.map((s) => (
          <button
            key={s.id}
            className={"t-pill" + (s.id === activeSetId ? " on" : "")}
            onClick={() => {
              setSel(new Set());
              setActiveSetId(s.id);
            }}
            title={s.id === inUseId ? "The set the class is using now" : undefined}
          >
            {labelForSet(s, activities)}
            {s.id === inUseId ? " · in use" : ""}
          </button>
        ))}
        <button className="t-pill" onClick={openNewSet} title="Create another team set">
          {creatingSet ? "Cancel" : "+ New set"}
        </button>
        <span className="t-spacer" />
        <span style={{ fontSize: 11.5, color: "var(--ink2)" }}>
          {activeActivity
            ? `Used by ${weekLabel(activeActivity)} · ${activeActivity.title}`
            : "Whole-session set — not tied to an activity"}
        </span>
      </div>

      {/* The set on screen: its name, and whether the class is on it. Being able
          to look at — and build — a set that is not in use is the point of
          having more than one; saying which is which is what stops building
          the next one from reading as editing this one. */}
      {activeSet ? (
        <div
          className="t-card"
          style={{ display: "flex", gap: 9, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}
        >
          <label className="t-fld" style={{ display: "grid", gap: 4, minWidth: 220, textAlign: "left" }}>
            Set name
            <input
              className="t-in"
              value={setNameInput}
              placeholder={labelForSet(activeSet, activities)}
              aria-label="Set name"
              disabled={busy}
              onChange={(e) => setSetNameInput(e.target.value)}
              onBlur={() => void commitSetName()}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          </label>
          <span className="t-spacer" />
          {activeInUse ? (
            <span style={{ fontSize: 12, color: "var(--ink2)", maxWidth: 420 }}>
              <strong>In use.</strong> Students see these teams, the assistant changes them, and check-ins
              not yet marked use them.
            </span>
          ) : confirmSwitch ? (
            <>
              <span style={{ fontSize: 12, color: "var(--amber)", maxWidth: 460 }}>
                Students will see these teams from now on, and check-ins not yet marked will use them.
                Check-ins already marked keep the teams they were marked with.
              </span>
              <button className="t-btn primary" onClick={() => void onUseSet()} disabled={busy}>
                Switch the class
              </button>
              <button
                className="t-btn ghost"
                style={{ border: "1px solid var(--line)" }}
                onClick={() => setConfirmSwitch(false)}
                disabled={busy}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <span style={{ fontSize: 12, color: "var(--ink2)", maxWidth: 420 }}>
                Not in use{inUse ? ` — the class is on ${labelForSet(inUse, activities)}` : ""}.
              </span>
              <button className="t-btn line" onClick={() => setConfirmSwitch(true)} disabled={busy}>
                Use these teams now
              </button>
            </>
          )}
        </div>
      ) : null}

      {creatingSet && (
        <div
          className="t-card"
          style={{
            display: "flex",
            gap: 9,
            alignItems: "flex-end",
            flexWrap: "wrap",
            marginBottom: 14,
          }}
        >
          <label className="t-fld" style={{ display: "grid", gap: 4, minWidth: 200, textAlign: "left" }}>
            Name
            <input
              className="t-in"
              value={newSetName}
              aria-label="New set name"
              onChange={(e) => setNewSetName(e.target.value)}
            />
          </label>
          <fieldset
            className="t-fld"
            style={{ border: "none", padding: 0, margin: 0, display: "grid", gap: 4, textAlign: "left" }}
          >
            <legend style={{ padding: 0, marginBottom: 4 }}>Start with</legend>
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5 }}>
              <input
                type="radio"
                name="new-set-start"
                checked={newSetStart === "blank"}
                onChange={() => setNewSetStart("blank")}
              />
              No teams — everyone unassigned
            </label>
            <label
              style={{
                display: "flex",
                gap: 6,
                alignItems: "center",
                fontSize: 12.5,
                color: inUse ? undefined : "var(--ink3)",
              }}
            >
              <input
                type="radio"
                name="new-set-start"
                checked={newSetStart === "copy"}
                disabled={!inUse}
                onChange={() => setNewSetStart("copy")}
              />
              A copy of {inUse ? labelForSet(inUse, activities) : "the set in use"}
            </label>
          </fieldset>
          {setPicker}
          <button className="t-btn primary" onClick={onCreateSet} disabled={busy}>
            {busy ? "Creating…" : "Create set"}
          </button>
          <span style={{ fontSize: 11.5, color: "var(--ink3)", maxWidth: 360 }}>
            The class stays on the set it is using until you choose “Use these teams now”.
          </span>
        </div>
      )}

      {/* The toolbar.
          It used to be one flat row of four equal buttons with a sentence of
          explanation wedged between them, and Delete set — the one action here
          that destroys a term's photographs — sitting at the same weight, and
          directly beside, the one everybody presses. Three groups now, in the
          order the work happens: SHAPE the teams on the left, read where you
          are in the middle, COMMIT on the right. Delete leaves the row of
          buttons entirely.

          Team size and Auto-form are one control, because they are one action:
          both call reformOrConfirm, one at the number in the box and one at the
          number already saved. Sitting together they explain each other, which
          is what retired the sentence — it is the input's tooltip now. */}
      <div className="t-teambar">
        <div className="t-teambar-group">
          <label className="t-teambar-size">
            Team size
            <input
              type="number"
              min={2}
              max={8}
              className="t-in t-num"
              style={{ width: 56, padding: "4px 6px" }}
              value={sizeInput}
              disabled={busy}
              title="Changing the size re-forms the teams for this set. You are asked first."
              onChange={(e) => setSizeInput(e.target.value)}
              onBlur={commitSize}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          </label>
          <button className="t-btn line" onClick={onAutoForm} disabled={busy}>
            Auto-form teams
          </button>
          <button className="t-btn line" onClick={onAddTeam} disabled={busy}>
            + Add team
          </button>
        </div>

        <span className="t-spacer" />

        <span className="t-num" style={{ fontSize: 11.5, color: "var(--ink2)" }}>
          {status}
        </span>
        <button
          className={activeSet?.locked ? "t-btn green" : "t-btn primary"}
          onClick={onPublish}
          disabled={busy}
        >
          {activeSet?.locked ? "✓ Published · Locked" : "Publish teams"}
        </button>
        {/* Reachable, and no longer dressed as a peer of Publish. A link is the
            right shape for it: rare, deliberate, and asked about before it
            happens anyway. */}
        {!confirmDeleteSet && !confirmReform ? (
          <button className="t-textlink danger" onClick={armDeleteSet} disabled={busy}>
            Delete set
          </button>
        ) : null}
      </div>

      {/* The two questions, given their own row.
          Wedged into the toolbar these wrapped into the buttons and were read
          past — which is the one thing a sentence about deleting a term's
          photographs must not be. */}
      {confirmReform ? (
        <div className="t-confirmbar">
          <span style={{ fontSize: 11.5, color: "var(--amber)", flex: 1, minWidth: 240 }}>
            {confirmReform.work
              ? `These teams have ${workPhrase(confirmReform.work)} recorded. `
              : "We couldn't check what is recorded against these teams. "}
            New teams go in a new set
            {activeInUse ? ", and the class moves onto it" : ""}. The current teams stay in “
            {activeSet?.name?.trim() || "this set"}” with everything recorded on them, for the weeks
            they were used.
          </span>
          <button className="t-btn amber" onClick={() => void doReform(confirmReform.n, true)} disabled={busy}>
            Form new teams
          </button>
          <button
            className="t-btn ghost"
            style={{ border: "1px solid var(--line)" }}
            onClick={() => {
              setConfirmReform(null);
              setSizeInput(String(activeSetSize));
            }}
            disabled={busy}
          >
            Cancel
          </button>
        </div>
      ) : confirmDeleteSet ? (
        <div className="t-confirmbar">
          <span style={{ fontSize: 11.5, color: "var(--amber)", flex: 1, minWidth: 240 }}>
            Delete this set and its {teams.length} team{teams.length === 1 ? "" : "s"}.{" "}
            {setCost?.text ?? "Checking what is recorded on them…"} Students stay on the roster.
          </span>
          {/* Disabled until the count lands, and for good when the set has work
              on it: the database would refuse anyway. */}
          <button
            className="t-btn amber"
            onClick={onDeleteSet}
            disabled={busy || setCost === null || !setCost.canDelete}
          >
            {busy ? "Deleting…" : "Delete set"}
          </button>
          <button
            className="t-btn ghost"
            style={{ border: "1px solid var(--line)" }}
            onClick={() => {
              setConfirmDeleteSet(false);
              setSetCost(null);
            }}
            disabled={busy}
          >
            Cancel
          </button>
        </div>
      ) : null}

      {/* bulk move bar */}
      {selIds.length > 0 && (
        <div className="t-movebar">
          <span className="t-num" style={{ fontWeight: 600 }}>
            {selIds.length} selected
          </span>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
              color: "var(--ink2)",
            }}
          >
            Move to
            <select
              className="t-in"
              style={{ padding: "5px 8px" }}
              value=""
              disabled={busy}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                void move(selIds, v === UNASSIGNED ? null : v);
              }}
            >
              <option value="">Choose…</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              <option value={UNASSIGNED}>Unassigned</option>
            </select>
          </label>
          <button
            className="t-btn ghost"
            style={{ border: "1px solid var(--line)" }}
            onClick={() => setSel(new Set())}
          >
            Clear
          </button>
        </div>
      )}

      {/* team cards */}
      {loadingTeams && teams.length === 0 ? (
        <div style={{ color: "var(--ink2)", padding: "10px 2px" }}>Loading teams…</div>
      ) : teams.length === 0 ? (
        <div
          style={{
            border: "1px dashed var(--line)",
            background: "var(--paper2)",
            borderRadius: 10,
            padding: 18,
          }}
        >
          <div style={{ fontFamily: "var(--serif)", fontSize: 16, fontWeight: 700 }}>
            No teams in this set yet
          </div>
          <div style={{ fontSize: 12.5, color: "var(--ink2)", marginTop: 4 }}>
            Auto-form teams of {activeSetSize} from the {roster.length} students on the roster, or
            add an empty team and place students yourself.
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 11, flexWrap: "wrap" }}>
            <button className="t-btn primary" onClick={onAutoForm} disabled={busy}>
              Auto-form teams
            </button>
            <button className="t-btn line" onClick={onAddTeam} disabled={busy}>
              + Add team
            </button>
          </div>
        </div>
      ) : (
        <div className="t-grid t-cards2">
          {teams.map((t) => {
            const under = t.members.length < activeSetSize;
            const q = queries[t.id] ?? "";
            const matches = q.trim()
              ? unassigned
                  .filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()))
                  .slice(0, 4)
              : [];
            // A team below the target size is not a problem to be flagged — a
            // set of two students makes teams of one, and an amber card on
            // every one of them says nothing anyone can act on. An EMPTY team
            // still gets a line, because that one is unfinished work.
            const warn = t.members.length === 0 ? "No students yet" : "";
            return (
              <div className="t-teamcard" key={t.id}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {/* Drawn as the field it is. It used to be transparent on
                      both border and background, which made a renameable name
                      look exactly like a printed heading — the rename worked,
                      nobody could tell it was there. */}
                  <input
                    className="t-in"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 13.5,
                      fontWeight: 600,
                      padding: "2px 6px",
                    }}
                    value={t.name}
                    aria-label="Team name"
                    title="Rename this team"
                    onChange={(e) => onTeamNameChange(t.id, e.target.value)}
                    onBlur={() => void commitTeamName(t.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                  />
                  <span className={"t-chip" + (under ? " amber" : "")}>
                    {t.members.length} / {activeSetSize}
                  </span>
                  {/* Arm first, and say what happens: a team with nothing
                      recorded is deleted; one with work is archived, keeping
                      it all — short on the button, in full on hover. */}
                  {armedTeam === t.id ? (
                    <button
                      className="t-btn sm danger"
                      title={teamCost?.title ?? "Click to delete this team"}
                      onBlur={() => {
                        setArmedTeam(null);
                        setTeamCost(null);
                      }}
                      onClick={() => {
                        const archive = teamCost?.archive ?? true;
                        setArmedTeam(null);
                        setTeamCost(null);
                        void onDeleteTeam(t.id, archive);
                      }}
                    >
                      {teamCost?.label ?? "Delete team?"}
                    </button>
                  ) : (
                    <button
                      className="t-x"
                      title="Delete team"
                      onClick={() => {
                        setArmedTeam(t.id);
                        setTeamCost(null);
                        void teamRecordedWork([t.id])
                          .then((work) =>
                            setTeamCost(
                              hasWork(work)
                                ? {
                                    label: "Archive team?",
                                    title:
                                      `This team has ${workPhrase(work)} recorded, so it is archived ` +
                                      "rather than deleted: it leaves this list, its students become " +
                                      "unassigned, and everything recorded on it stays.",
                                    archive: true,
                                  }
                                : {
                                    label: "Delete team?",
                                    title: "Nothing is recorded against this team.",
                                    archive: false,
                                  },
                            ),
                          )
                          .catch(() =>
                            setTeamCost({
                              label: "Archive team?",
                              title:
                                "We couldn't check what is recorded on this team, so it is archived " +
                                "rather than deleted: nothing on it is lost.",
                              archive: true,
                            }),
                          );
                      }}
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div
                  style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 9 }}
                >
                  {t.members.map((m) => (
                    <div
                      className={"t-memberrow" + (sel.has(m.id) ? " sel" : "")}
                      key={m.id}
                    >
                      <input
                        type="checkbox"
                        className="t-selbox"
                        checked={sel.has(m.id)}
                        aria-label={`Select ${m.name}`}
                        onChange={(e) => toggleSel(m.id, e.target.checked)}
                      />
                      <Avatar name={m.name} tint={m.avatar_tint} size={20} />
                      <span
                        style={{
                          fontSize: 12.5,
                          flex: 1,
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {m.name}
                      </span>
                    </div>
                  ))}
                </div>

                {warn && (
                  <div className="t-warn">
                    <span>⚑</span>
                    <span>{warn}</span>
                  </div>
                )}

                <div style={{ marginTop: 9 }}>
                  <input
                    className="t-in"
                    style={{ width: "100%", padding: "4px 6px", fontSize: 12 }}
                    value={q}
                    placeholder="Add student…"
                    onChange={(e) =>
                      setQueries((prev) => ({ ...prev, [t.id]: e.target.value }))
                    }
                  />
                </div>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 6 }}>
                  {matches.map((s) => (
                    <button
                      key={s.id}
                      className="t-btn ghost"
                      style={{
                        border: "1px dashed var(--line)",
                        fontSize: 11.5,
                        padding: "2px 7px",
                        borderRadius: 12,
                      }}
                      disabled={busy}
                      onClick={() => {
                        setQueries((prev) => ({ ...prev, [t.id]: "" }));
                        void move([s.id], t.id);
                      }}
                    >
                      + {s.name}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* unassigned pool */}
      <div
        style={{
          border: "1px solid var(--line)",
          background: "var(--paper2)",
          borderRadius: 10,
          padding: 11,
          marginTop: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "baseline",
            flexWrap: "wrap",
            marginBottom: 8,
          }}
        >
          <span className="t-kicker">Unassigned roster · select, then move to a team</span>
          <span className="t-num" style={{ fontSize: 11.5, color: "var(--ink2)" }}>
            {unassigned.length} of {roster.length}
          </span>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {unassigned.length ? (
            unassigned.map((s) => (
              <label
                key={s.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  border: `1px solid ${sel.has(s.id) ? "var(--blue)" : "var(--line)"}`,
                  borderRadius: 14,
                  padding: "2px 8px 2px 6px",
                  background: "var(--paper)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  className="t-selbox"
                  checked={sel.has(s.id)}
                  onChange={(e) => toggleSel(s.id, e.target.checked)}
                />
                <Avatar name={s.name} tint={s.avatar_tint} size={18} />
                <span style={{ fontSize: 12 }}>{s.name}</span>
              </label>
            ))
          ) : (
            <span style={{ fontSize: 12, color: "var(--ink3)" }}>Every student is placed.</span>
          )}
        </div>
        <div style={{ marginTop: 9, fontSize: 11.5, color: "var(--ink3)" }}>
          Students are added or removed on the Roster screen — this pool follows the class list.
        </div>
      </div>
    </section>
  );
}
