import { describe, expect, it } from "vitest";
import { currentSetOf } from "./data";
import {
  allTeamsOf,
  frozenAt,
  projectSetLog,
  frozenLog,
  frozenTeams,
  offerResync,
  RESYNC_WINDOW_MS,
  rosterDrift,
  myTeamIdFor,
  plannedTeamsOf,
  teamIdsOf,
  teamsOf,
  type ActivityRoster,
} from "./rosters";
import type { Student, Team, TeamSet, TeamWithMembers } from "./types";

const student = (n: number): Student => ({
  id: `s${n}`,
  course_id: "c",
  name: `S${n}`,
  email: null,
  avatar_tint: null,
  position: n,
  created_at: "",
});
const team = (id: string, position: number, set = "set1"): Team => ({
  id,
  team_set_id: set,
  name: `Team ${position + 1}`,
  position,
  created_at: "",
});
const withMembers = (t: Team, ids: number[]): TeamWithMembers => ({ ...t, members: ids.map(student) });
const row = (activity: string, teamId: string, n: number, at = "2026-09-01T10:00:00Z"): ActivityRoster => ({
  activity_id: activity,
  team_id: teamId,
  student_id: `s${n}`,
  frozen_at: at,
});

const roster = [1, 2, 3, 4, 5, 6].map(student);
const t1 = team("t1", 0);
const t2 = team("t2", 1);

describe("frozenTeams", () => {
  it("groups each activity's rows into its own teams, members in roster order", () => {
    const rows = [
      row("w1", "t2", 4), row("w1", "t1", 2), row("w1", "t1", 1), row("w1", "t2", 3),
      row("w2", "t1", 3), row("w2", "t2", 1),
    ];
    const out = frozenTeams(rows, [t1, t2], roster);
    expect(out.get("w1")?.map((t) => [t.id, t.members.map((m) => m.id)])).toEqual([
      ["t1", ["s1", "s2"]],
      ["t2", ["s3", "s4"]],
    ]);
    expect(out.get("w2")?.map((t) => [t.id, t.members.map((m) => m.id)])).toEqual([
      ["t1", ["s3"]],
      ["t2", ["s1"]],
    ]);
    expect(out.has("w3")).toBe(false);
  });

  it("keeps a team it cannot name, rather than hiding its marks", () => {
    const out = frozenTeams([row("w1", "gone", 1)], [], roster);
    expect(out.get("w1")?.[0]).toMatchObject({ id: "gone", name: "Team" });
  });

  it("drops a student who has left the roster but keeps their team", () => {
    const out = frozenTeams([row("w1", "t1", 99), row("w1", "t1", 1)], [t1], roster);
    expect(out.get("w1")?.[0].members.map((m) => m.id)).toEqual(["s1"]);
  });
});

describe("frozenLog", () => {
  const activities = [
    { id: "w1", week: 1, title: "Lab" },
    { id: "w2", week: null, title: "Reading" },
  ];

  it("makes one entry per activity and team, named by both, frozen when its first row was", () => {
    const rows = [
      row("w1", "t1", 1, "2026-09-01T10:05:00Z"), row("w1", "t1", 2, "2026-09-01T10:00:00Z"), row("w1", "t2", 3),
      row("w2", "t1", 1),
    ];
    const out = frozenLog(rows, [t1, t2], activities);
    expect(out.map((f) => [f.forName, f.teamName, f.studentIds, f.frozenAt.toISOString()])).toEqual([
      ["Week 1 · Lab", "Team 1", ["s1", "s2"], "2026-09-01T10:00:00.000Z"],
      ["Week 1 · Lab", "Team 2", ["s3"], "2026-09-01T10:00:00.000Z"],
      ["Reading", "Team 1", ["s1"], "2026-09-01T10:00:00.000Z"],
    ]);
  });

  it("keeps a student since removed from the roster: they still worked with the rest", () => {
    const out = frozenLog([row("w1", "t1", 99), row("w1", "t1", 1)], [t1], activities);
    expect(out[0].studentIds).toEqual(["s99", "s1"]);
  });
});

describe("teamsOf", () => {
  const today = [withMembers(t1, [5, 6])];
  const own = [withMembers(team("p1", 0, "lab"), [1, 5])];
  const frozen = new Map([["w1", [withMembers(t1, [1, 2])]]]);
  const data = { teams: today, ownTeams: new Map([["w1", own], ["lab", own]]), frozenTeams: frozen };
  const ids = (ts: TeamWithMembers[]) => ts.map((t) => [t.id, t.members.map((m) => m.id)]);

  it("is the frozen teams when there are any, own teams or not", () => {
    expect(ids(teamsOf(data, "w1"))).toEqual([["t1", ["s1", "s2"]]]);
  });
  it("is the activity's own teams until it is frozen", () => {
    expect(ids(teamsOf(data, "lab"))).toEqual([["p1", ["s1", "s5"]]]);
  });
  it("is the class's teams for an activity with neither", () => {
    expect(ids(teamsOf(data, "w9"))).toEqual([["t1", ["s5", "s6"]]]);
    expect(ids(teamsOf({ teams: today }, "w1"))).toEqual([["t1", ["s5", "s6"]]]);
  });
  it("plans an activity with its own teams, else the class's, whatever is frozen", () => {
    expect(ids(plannedTeamsOf(data, "w1"))).toEqual([["p1", ["s1", "s5"]]]);
    expect(ids(plannedTeamsOf(data, "w9"))).toEqual([["t1", ["s5", "s6"]]]);
  });
});

describe("myTeamIdFor", () => {
  const mine = {
    classTeamId: "t1",
    teams: [team("t1", 0, "class"), team("p2", 1, "lab"), team("old", 0, "set0")],
  };
  it("is the team they were frozen on", () => {
    expect(myTeamIdFor({ team_set_id: "lab" }, "old", mine)).toBe("old");
    expect(myTeamIdFor({ team_set_id: null }, "old", mine)).toBe("old");
  });
  it("is their team in the activity's own set", () => {
    expect(myTeamIdFor({ team_set_id: "lab" }, undefined, mine)).toBe("p2");
  });
  it("is no team when the activity has its own and they are on none, not their class team", () => {
    expect(myTeamIdFor({ team_set_id: "other" }, undefined, mine)).toBeNull();
  });
  it("is their class team otherwise, and on a database without the column", () => {
    expect(myTeamIdFor({ team_set_id: null }, undefined, mine)).toBe("t1");
    expect(myTeamIdFor({}, undefined, mine)).toBe("t1");
  });
});

describe("allTeamsOf", () => {
  it("is the class's teams, then each activity's own, then each earlier team, each once", () => {
    const old = team("old", 0, "set0");
    const pair = team("p1", 0, "lab");
    const frozen = new Map([
      ["w1", [withMembers(old, [1])]],
      ["w2", [withMembers(old, [1]), withMembers(t1, [2]), withMembers(pair, [3])]],
    ]);
    const own = new Map([["w3", [withMembers(pair, [1])]]]);
    expect(
      allTeamsOf({ frozenTeams: frozen, ownTeams: own, teams: [withMembers(t1, [5])] }).map((t) => t.id),
    ).toEqual(["t1", "p1", "old"]);
  });
});

describe("rosterDrift", () => {
  it("names who moved between the same team rows", () => {
    const frozen = [withMembers(t1, [1, 2]), withMembers(t2, [3, 4])];
    const today = [withMembers(t1, [1, 3]), withMembers(t2, [2, 4])];
    const d = rosterDrift(frozen, today);
    expect(d.sameTeams).toBe(true);
    expect(d.moved.map((s) => s.id)).toEqual(["s2", "s3"]);
  });

  it("counts a late arrival and a leaver as moved", () => {
    const d = rosterDrift([withMembers(t1, [1, 2])], [withMembers(t1, [1, 5])]);
    expect(d.moved.map((s) => s.id)).toEqual(["s2", "s5"]);
  });

  it("says when today's teams are a different set altogether", () => {
    const d = rosterDrift([withMembers(t1, [1])], [withMembers(team("n1", 0, "set2"), [1])]);
    expect(d.sameTeams).toBe(false);
  });

  it("finds nothing when nothing moved", () => {
    const teams = [withMembers(t1, [1, 2])];
    expect(rosterDrift(teams, teams).moved).toEqual([]);
  });
});

describe("offerResync", () => {
  const now = new Date("2026-10-09T12:00:00Z");
  it("offers today's teams during the session", () => {
    expect(offerResync("2026-10-09T10:00:00Z", now)).toBe(true);
  });
  it("never offers them on an old sheet — that would hand last week's marks to this week's teams", () => {
    expect(offerResync(new Date(now.getTime() - RESYNC_WINDOW_MS - 1).toISOString(), now)).toBe(false);
    expect(offerResync("2026-10-02T10:00:00Z", now)).toBe(false);
  });
  it("has nothing to offer on a sheet that is not frozen", () => {
    expect(offerResync(null, now)).toBe(false);
    expect(offerResync("not a date", now)).toBe(false);
  });
});

describe("frozenAt and teamIdsOf", () => {
  it("is the earliest freeze for that activity only", () => {
    const rows = [row("w1", "t1", 1, "2026-09-02T00:00:00Z"), row("w1", "t1", 2, "2026-09-01T00:00:00Z"), row("w2", "t1", 1, "2026-08-01T00:00:00Z")];
    expect(frozenAt(rows, "w1")).toBe("2026-09-01T00:00:00Z");
    expect(frozenAt(rows, "w3")).toBeNull();
  });
  it("maps each student to their team", () => {
    expect([...teamIdsOf([withMembers(t1, [1]), withMembers(t2, [2])])]).toEqual([
      ["s1", "t1"],
      ["s2", "t2"],
    ]);
  });
});

describe("currentSetOf", () => {
  const set = (id: string, activity: string | null): TeamSet => ({
    id,
    course_id: "c",
    activity_id: activity,
    name: null,
    team_size: 4,
    locked: false,
    created_at: "",
  });
  // listTeamSets order: oldest first.
  const sets = [set("act", "a1"), set("first", null), set("second", null)];

  it("is the set the course names", () => {
    expect(currentSetOf({ current_team_set_id: "second" }, sets)?.id).toBe("second");
  });
  it("falls back to the pick the app always made: the first whole-session set", () => {
    expect(currentSetOf({ current_team_set_id: null }, sets)?.id).toBe("first");
    expect(currentSetOf({}, sets)?.id).toBe("first");
  });
  it("falls back when the named set has been deleted", () => {
    expect(currentSetOf({ current_team_set_id: "deleted" }, sets)?.id).toBe("first");
  });
  it("is never a set made for one activity, and null when there are none", () => {
    expect(currentSetOf({}, [set("a", "x"), set("b", "y")])).toBeNull();
    expect(currentSetOf({}, [])).toBeNull();
  });
});

describe("projectSetLog", () => {
  const member = (id: string) => ({ id }) as Student;
  const set = (id: string, name: string, over: Partial<TeamSet> = {}) =>
    ({ id, name, created_at: "2026-12-21T09:00:00Z", activity_id: null, own: true, ...over }) as TeamSet;
  const teamsBySet = new Map([
    ["robot", [{ id: "r1", name: "Pair 1", members: [member("s1"), member("s2")] }, { id: "r2", name: "Pair 2", members: [member("s3"), member("s4")] }]],
    ["class", [{ id: "c1", name: "Team 1", members: [member("s1"), member("s3")] }]],
  ]);
  const sets = [set("class", "Whole session", { own: false }), set("robot", "Robot fair and Expo teams")];

  it("counts each team a project grades in a set of its own, from when the set was made, by the set's name", () => {
    const out = projectSetLog([{ team_set_id: "robot" }], sets, teamsBySet);
    expect(out.map((f) => [f.forName, f.teamName, f.studentIds, f.frozenAt.toISOString()])).toEqual([
      ["Robot fair and Expo teams", "Pair 1", ["s1", "s2"], "2026-12-21T09:00:00.000Z"],
      ["Robot fair and Expo teams", "Pair 2", ["s3", "s4"], "2026-12-21T09:00:00.000Z"],
    ]);
  });

  it("counts a set two projects share once", () => {
    expect(projectSetLog([{ team_set_id: "robot" }, { team_set_id: "robot" }], sets, teamsBySet)).toHaveLength(2);
  });

  it("adds nothing for a project on the class's teams, or one pointed back at them", () => {
    expect(projectSetLog([{ team_set_id: "class" }, { team_set_id: null }], sets, teamsBySet)).toEqual([]);
  });
});
