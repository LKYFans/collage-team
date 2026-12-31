"use client";

// Choosing a team (0075), from the student's side.
//
// The instructor opens a set of teams; a student sees each team with who is on
// it and the seats left, and joins one, switches, or leaves, until it closes.
// Other students are doing the same, so the list is read again whenever any of
// them moves. A list can still be a moment old when a button is pressed: the
// database decides then, and what it says is shown as it is.

import { useCallback, useEffect, useRef, useState } from "react";
import { joinTeam, leaveTeam, listTeamPicks, watchPicks, whenPast, type PickTeam, type TeamPick } from "@/checkins/picks";
import { initials } from "@/checkins/data";
import { singleFlight, spread } from "@/live/singleFlight";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

export const isOpen = (p: TeamPick) => p.refusal === null;

/** Who is on the student's own teams, to tell when one of them has changed. */
const mineOf = (picks: TeamPick[]) =>
  picks
    .map((p) => p.teams.find((t) => t.id === p.my_team_id))
    .map((t) => (t ? `${t.id}:${t.members.map((m) => m.id).join()}` : ""))
    .join("|");

/**
 * The sets a student chooses on in a course, kept current while any is open or
 * `watching` is on. `onMine` runs when a team they are on has changed, or which
 * one it is: the rest of the app reads that from the enrolment.
 */
export function useTeamPicks(courseId: string | null, watching: boolean, onMine: () => void) {
  const [picks, setPicks] = useState<TeamPick[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mine = useRef<string | null>(null);
  const tellMine = useRef(onMine);
  tellMine.current = onMine;

  const load = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    let alive = true;
    mine.current = null;
    setPicks(null);
    setError(null);
    // One read at a time: a class choosing at once is a burst of events.
    load.current = singleFlight(async () => {
      if (!courseId) return;
      try {
        const next = await listTeamPicks(courseId);
        if (!alive) return;
        setPicks(next);
        setError(null);
        const now = mineOf(next);
        if (mine.current !== null && mine.current !== now) tellMine.current();
        mine.current = now;
      } catch (e) {
        if (alive) setError(messageOf(e));
      }
    });
    void load.current();
    return () => {
      alive = false;
    };
  }, [courseId]);
  const reload = useCallback(() => load.current(), []);

  // A set opened since the page loaded is found when they come back to it.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  const live = Boolean(courseId) && (watching || Boolean(picks?.some(isOpen)));
  useEffect(() => {
    if (!live || !courseId) return;
    let timer: number | undefined;
    const unwatch = watchPicks(courseId, () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void reload(), spread(150, 500));
    });
    return () => {
      window.clearTimeout(timer);
      unwatch();
    };
  }, [live, courseId, reload]);

  // Closing by the clock changes no row, so nothing announces it.
  const closing = picks?.filter(isOpen).map((p) => p.closes_at).filter(Boolean).sort()[0];
  useEffect(() => whenPast(closing, () => void reload()), [closing, reload]);

  return { picks, error, reload };
}

/** What the way in is called: choosing a first team, or changing one. Null when nothing is open. */
export function pickLabel(picks: TeamPick[]): string | null {
  const open = picks.filter(isOpen);
  if (!open.length) return null;
  return open.some((p) => !p.my_team_id) ? "Choose your team" : "Change team";
}

/** "Tue, Jan 5, 5:00 PM". */
const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function TeamPicks({
  picks,
  error,
  studentId,
  reload,
}: {
  /** Null while they are being read. */
  picks: TeamPick[] | null;
  error: string | null;
  studentId: string;
  reload: () => Promise<void>;
}) {
  return (
    <section className="sv-screen">
      <div className="sv-head">
        <h1 className="sv-h1" style={{ marginBottom: 14 }}>
          {picks?.some(isOpen) ? "Choose your team" : "Your team"}
        </h1>
      </div>
      <div className="sv-scroll">
        {error ? <p className="sv-error">{error}</p> : null}
        {!picks && !error ? <p>Loading…</p> : null}
        {picks?.length === 0 ? (
          <div className="sv-card" style={{ padding: "34px 20px", textAlign: "center" }}>
            <div className="sv-h2">No teams to choose from</div>
          </div>
        ) : null}
        {picks?.map((p) => (
          <PickSet key={p.set_id} pick={p} studentId={studentId} reload={reload} />
        ))}
      </div>
    </section>
  );
}

function PickSet({ pick, studentId, reload }: { pick: TeamPick; studentId: string; reload: () => Promise<void> }) {
  /** The team a press is on its way to. */
  const [going, setGoing] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const open = isOpen(pick);
  const title = pick.whole_class ? "Class teams" : (pick.name ?? "Project teams");

  async function press(team: PickTeam, move: (id: string) => Promise<void>) {
    setGoing(team.id);
    setRefused(null);
    try {
      await move(team.id);
    } catch (e) {
      setRefused(messageOf(e));
    }
    // After a refusal too: it says the list on screen was out of date.
    await reload();
    setGoing(null);
  }

  return (
    <section className="sv-pick" aria-label={title}>
      <div className="sv-pickhead">
        <h2 className="sv-h2">{title}</h2>
        {open ? <span className="sv-badge success">Open</span> : null}
        {open && pick.closes_at ? <span>Closes {fmtWhen(pick.closes_at)}</span> : null}
      </div>
      {refused ? (
        <div className="sv-pickrefused" role="alert">
          {refused}
        </div>
      ) : !open ? (
        <p className="sv-pickclosed">{pick.refusal}</p>
      ) : null}
      {!open && !pick.my_team_id ? <p className="sv-pickclosed">You&rsquo;re not on a team. Ask your instructor to add you.</p> : null}
      <ul className="sv-pickgrid">
        {pick.teams.map((t) => {
          const mine = t.id === pick.my_team_id;
          const free = Math.max(pick.team_size - t.members.length, 0);
          return (
            <li key={t.id}>
              <section className={`sv-pickteam${mine ? " mine" : ""}`} aria-label={t.name}>
                <div className="sv-pickteamhead">
                  <h3>{t.name}</h3>
                  <span className="sv-num" aria-label={`${t.members.length} of ${pick.team_size} seats taken`}>
                    {t.members.length} / {pick.team_size}
                  </span>
                </div>
                <ul className="sv-pickseats">
                  {t.members.map((m) => (
                    <li key={m.id}>
                      <span className="sv-avatar" aria-hidden="true">
                        {initials(m.name)}
                      </span>
                      <span className="sv-ellip">{m.name}</span>
                      {m.id === studentId ? <span className="sv-badge secondary">you</span> : null}
                    </li>
                  ))}
                  {open
                    ? Array.from({ length: free }, (_, i) => (
                        <li key={i} className="free">
                          <span className="sv-pickfree" aria-hidden="true" />
                          Open seat
                        </li>
                      ))
                    : null}
                </ul>
                {!open ? null : mine ? (
                  <button
                    type="button"
                    className="sv-btn outline full"
                    disabled={going !== null}
                    onClick={() => void press(t, leaveTeam)}
                  >
                    {going === t.id ? "Leaving…" : "Leave"}
                  </button>
                ) : t.refusal && free === 0 ? (
                  <button type="button" className="sv-btn outline full" disabled>
                    Full
                  </button>
                ) : t.refusal ? (
                  <p className="sv-pickwhy">{t.refusal}</p>
                ) : (
                  <button
                    type="button"
                    className="sv-btn primary full"
                    disabled={going !== null}
                    onClick={() => void press(t, joinTeam)}
                  >
                    {going === t.id ? "Joining…" : pick.my_team_id ? "Switch here" : "Join"}
                  </button>
                )}
              </section>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
