// Undoing an applied draft: put back exactly what it changed, and nothing it
// did not. Everything here is checked against the class as it is NOW, because
// between Apply and Undo she may have moved people by hand — and an undo that
// dragged them back over her own later change would be a second surprise.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ada, alan, grace, kj, roster, team, team1, team2 } from "@/faculty/assistant/fixtures";

const moveStudents = vi.fn(async () => undefined);
const renameTeam = vi.fn(async () => undefined);
const deleteTeam = vi.fn(async () => undefined);
const countOneTeamResults = vi.fn(async () => 0);
const countOneTeamMarks = vi.fn(async (_teamId: string) => 0);
const deleteTeamSet = vi.fn(async () => undefined);
const setCurrentTeamSet = vi.fn(async () => undefined);
const setActivityTeamSet = vi.fn(async () => undefined);
vi.mock("./data", () => ({
  moveStudents,
  renameTeam,
  deleteTeam,
  deleteTeamSet,
  setCurrentTeamSet,
  setActivityTeamSet,
  countOneTeamResults,
  countOneTeamMarks,
}));
const countResourcesForTeams = vi.fn(async () => 0);
vi.mock("./resources", () => ({ countResourcesForTeams }));
const setProjectTeamSet = vi.fn(async (_projectId: string, _setId: string | null) => undefined);
vi.mock("@/projects/data", () => ({ setProjectTeamSet }));

const countOnTeams = vi.fn(async (_teamIds: string[]) => 0);
const closePicks = vi.fn(async (_setId: string) => undefined);
vi.mock("./picks", () => ({ countOnTeams, closePicks }));

const {
  applyTeamUndo: applyUndo,
  planTeamUndo: planUndo,
  teamUndoText: undoText,
  undoNewSet,
} = await import("./teamUndo");

// After a draft that moved Alan from Team 1 to Team 2, put Katherine (no team
// before) on a new team Helix, and renamed Team 1 to Vesicle.
const helixAfter = team("tm-helix", "Helix", 2, [kj]);
const team1After = { ...team1, name: "Vesicle", members: [ada] };
const team2After = { ...team2, members: [grace, alan] };
const teamsAfter = [team1After, team2After, helixAfter];
const record = {
  moved: [
    { studentId: alan.id, from: [team1.id], to: team2.id },
    { studentId: kj.id, from: [], to: helixAfter.id },
  ],
  created: [{ teamId: helixAfter.id, name: "Helix" }],
  renamed: [{ teamId: team1.id, from: "Team 1", to: "Vesicle" }],
};

beforeEach(() => vi.clearAllMocks());

describe("planUndo", () => {
  it("puts everyone back, renames back, and removes the team it made", () => {
    const p = planUndo(record, roster, teamsAfter);
    expect(p.restore).toEqual([
      { student: alan, to: [team1.id] },
      { student: kj, to: [] },
    ]);
    expect(p.renameBack).toEqual([{ teamId: team1.id, to: "Team 1" }]);
    expect(p.remove).toEqual([{ teamId: helixAfter.id, name: "Helix" }]);
    expect(p.stayed).toEqual([]);
    expect(p.kept).toEqual([]);
  });

  it("leaves a student she has moved since where she put them", () => {
    const moved = [team1After, { ...team2After, members: [grace] }, { ...helixAfter, members: [kj, alan] }];
    const p = planUndo(record, roster, moved);
    expect(p.restore.map((r) => r.student.name)).toEqual(["Katherine Johnson"]);
    expect(p.stayed).toEqual([{ name: "Alan Turing", why: "has been moved since" }]);
    // Alan is on Helix now, by her hand — so Helix is not empty and stays.
    expect(p.remove).toEqual([]);
    expect(p.kept[0].name).toBe("Helix");
  });

  it("skips a student no longer on the roster", () => {
    const p = planUndo(record, [ada, alan, grace], teamsAfter);
    expect(p.stayed).toEqual([{ name: "a student", why: "is no longer on the roster" }]);
  });

  it("leaves a team renamed again since with the name she gave it", () => {
    const p = planUndo(record, roster, [{ ...team1After, name: "Ribosome" }, team2After, helixAfter]);
    expect(p.renameBack).toEqual([]);
    expect(p.kept).toEqual([{ name: "Ribosome", why: "has been renamed again since, so it keeps that name" }]);
  });
});

describe("applyUndo", () => {
  const ids = [team1.id, team2.id, helixAfter.id];

  it("moves everyone back, clearing them out of every team, then removes the empty new team", async () => {
    const out = await applyUndo(planUndo(record, roster, teamsAfter));
    expect(moveStudents).toHaveBeenCalledWith([alan.id], team1.id, ids);
    // On no team before: taken off every team in the set, put on none.
    expect(moveStudents).toHaveBeenCalledWith([kj.id], null, ids);
    expect(renameTeam).toHaveBeenCalledWith(team1.id, "Team 1");
    expect(deleteTeam).toHaveBeenCalledWith(helixAfter.id);
    expect(deleteTeam.mock.invocationCallOrder[0]).toBeGreaterThan(moveStudents.mock.invocationCallOrder[1]);
    expect(out).toEqual({ restored: 2, renamedBack: 1, removed: 1, notes: [] });
    expect(undoText(out)).toBe("Undone — moved 2 students back, renamed 1 team back, removed 1 team it made.");
  });

  it("keeps a new team that has a score, a mark or a photo on it now", async () => {
    for (const counter of [countOneTeamResults, countOneTeamMarks, countResourcesForTeams]) {
      vi.clearAllMocks();
      counter.mockResolvedValueOnce(1);
      const out = await applyUndo(planUndo(record, roster, teamsAfter));
      expect(deleteTeam).not.toHaveBeenCalled();
      expect(out.removed).toBe(0);
      expect(out.notes.join(" ")).toMatch(/Helix.*left in place/);
    }
  });

  it("keeps the team when its work cannot be counted, rather than guessing there is none", async () => {
    countOneTeamMarks.mockRejectedValueOnce(new Error("offline"));
    const out = await applyUndo(planUndo(record, roster, teamsAfter));
    expect(deleteTeam).not.toHaveBeenCalled();
    expect(out.notes.join(" ")).toMatch(/Helix/);
  });
});

describe("planUndo — a second press after an undo that failed part-way", () => {
  it("passes over what is already back, rather than calling it moved since", () => {
    // Alan made it back to Team 1 and the name came back; Katherine did not.
    const half = [{ ...team1, members: [ada, alan] }, { ...team2, members: [grace] }, helixAfter];
    const p = planUndo(record, roster, half);
    expect(p.restore.map((r) => r.student.name)).toEqual(["Katherine Johnson"]);
    expect(p.stayed).toEqual([]);
    expect(p.renameBack).toEqual([]);
    expect(p.kept).toEqual([]);
    expect(p.remove).toEqual([{ teamId: helixAfter.id, name: "Helix" }]);
  });
});


describe("undoNewSet", () => {
  const madeSet = {
    moved: [],
    created: [
      { teamId: "n1", name: "Team 1" },
      { teamId: "n2", name: "Team 2" },
    ],
    renamed: [],
    newSet: {
      setId: "set-new",
      name: "New Set",
      replaced: { kind: "class" as const, courseId: "c1", previousSetId: "set-old" },
    },
  };

  it("moves the class back onto its old set, then removes the new one", async () => {
    const out = await undoNewSet(madeSet);
    expect(setCurrentTeamSet).toHaveBeenCalledWith("c1", "set-old");
    expect(deleteTeamSet).toHaveBeenCalledWith("set-new");
    expect(out).toMatchObject({ switchedBack: true, removed: 2, notes: [] });
  });

  it("keeps the new set, out of use, once anything has been recorded on it", async () => {
    countOneTeamMarks.mockImplementation(async (id: string) => (id === "n2" ? 1 : 0));
    const out = await undoNewSet(madeSet);
    expect(setCurrentTeamSet).toHaveBeenCalledWith("c1", "set-old");
    expect(deleteTeamSet).not.toHaveBeenCalled();
    expect(out.notes[0]).toMatch(/recorded on Team 2/);
  });

  it("keeps a set students have chosen on, closed and out of use", async () => {
    countOneTeamMarks.mockImplementation(async () => 0);
    countOnTeams.mockResolvedValueOnce(3);
    const opened = { ...madeSet, newSet: { ...madeSet.newSet, picks: true as const } };
    const out = await undoNewSet(opened);
    expect(setCurrentTeamSet).toHaveBeenCalledWith("c1", "set-old");
    expect(deleteTeamSet).not.toHaveBeenCalled();
    expect(closePicks).toHaveBeenCalledWith("set-new");
    expect(out.notes[0]).toMatch(/^3 students have chosen a team/);
    // Nobody has: there is nothing to keep.
    await undoNewSet(opened);
    expect(deleteTeamSet).toHaveBeenCalledWith("set-new");
  });

  const forWork = (setId: string, name: string, moves: { kind: "activity" | "project"; id: string; from: string | null }[]) => ({
    ...madeSet,
    newSet: {
      setId,
      name,
      replaced: {
        kind: "own" as const,
        moves: moves.map((m) => ({ work: { kind: m.kind, id: m.id }, from: m.from, to: setId })),
      },
    },
  });

  it("points one activity back at the teams it had, and leaves the class's alone", async () => {
    countOneTeamMarks.mockImplementation(async () => 0);
    setCurrentTeamSet.mockClear();
    const forLab = (from: string | null) => forWork("set-lab", "Lab teams", [{ kind: "activity", id: "a3", from }]);
    const out = await undoNewSet(forLab(null));
    expect(setActivityTeamSet).toHaveBeenCalledWith("a3", null);
    expect(deleteTeamSet).toHaveBeenCalledWith("set-lab");
    expect(out).toMatchObject({ switchedBack: true, removed: 2 });
    await undoNewSet(forLab("set-before"));
    expect(setActivityTeamSet).toHaveBeenLastCalledWith("a3", "set-before");
    expect(setCurrentTeamSet).not.toHaveBeenCalled();
  });

  it("points one project back at the teams it had, and leaves the class's alone", async () => {
    countOneTeamMarks.mockImplementation(async () => 0);
    setCurrentTeamSet.mockClear();
    setActivityTeamSet.mockClear();
    const out = await undoNewSet(forWork("set-fair", "Robot fair teams", [{ kind: "project", id: "p1", from: null }]));
    expect(setProjectTeamSet).toHaveBeenCalledWith("p1", null);
    expect(deleteTeamSet).toHaveBeenCalledWith("set-fair");
    expect(out).toMatchObject({ switchedBack: true, removed: 2 });
    expect(setCurrentTeamSet).not.toHaveBeenCalled();
    expect(setActivityTeamSet).not.toHaveBeenCalled();
  });

  it("points every activity and project that shared the set back where each was", async () => {
    countOneTeamMarks.mockImplementation(async () => 0);
    setActivityTeamSet.mockClear();
    setProjectTeamSet.mockClear();
    deleteTeamSet.mockClear();
    await undoNewSet(
      forWork("set-shared", "Lab, Quiz and Robot fair teams", [
        { kind: "activity", id: "a1", from: null },
        { kind: "activity", id: "a2", from: "set-quiz" },
        { kind: "project", id: "p1", from: "set-fair" },
      ]),
    );
    expect(setProjectTeamSet.mock.calls).toEqual([["p1", "set-fair"]]);
    expect(setActivityTeamSet.mock.calls).toEqual([
      ["a1", null],
      ["a2", "set-quiz"],
    ]);
    expect(deleteTeamSet).toHaveBeenCalledWith("set-shared");
  });

  it("keeps the set, and every pointer, when a project on it has been graded since", async () => {
    deleteTeamSet.mockClear();
    setActivityTeamSet.mockClear();
    setProjectTeamSet.mockRejectedValueOnce(new Error("Teams have been graded on this project, so it keeps the teams it has"));
    const shared = forWork("set-fair", "Lab and Robot fair teams", [
      { kind: "activity", id: "a1", from: null },
      { kind: "project", id: "p1", from: null },
    ]);
    await expect(undoNewSet(shared)).rejects.toThrow(/keeps the teams it has/);
    // The project is asked first, so the lab is never moved off the set the
    // project still grades.
    expect(setActivityTeamSet).not.toHaveBeenCalled();
    expect(deleteTeamSet).not.toHaveBeenCalled();
  });
});
