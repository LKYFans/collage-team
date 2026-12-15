import { describe, expect, it } from "vitest";
import {
  apply,
  bodyOf,
  describe as say,
  effectiveSteps,
  emptyBoard,
  eventOf,
  fold,
  IDEAS,
  PARKED,
  ranks,
  tally,
  votesLeft,
  type BoardEvent,
  type BoardStep,
} from "./board";
import { ALPHA_SEED, createFixtureBoards } from "./fixture";
import { BoardAccessError } from "./data";
import { stepOf } from "./supabase";

let n = 0;
const step = (by: string | null, event: BoardEvent): BoardStep => ({ id: `s${++n}`, seq: n, at: "2027-02-16T10:00:00Z", by, event });
const add = (by: string, note: string, text = note, col = IDEAS) => step(by, { kind: "add", note, col, text });
const move = (by: string, note: string, col: string, index = 0) => step(by, { kind: "move", note, col, index });
const vote = (by: string, note: string, on = true) => step(by, { kind: "vote", note, on });

const where = (steps: BoardStep[]) => Object.fromEntries(fold(steps).columns.map((c) => [c.id, c.notes]));

describe("the idea board, played from its steps", () => {
  it("starts with Ideas and Parked, and a note lands where it was added", () => {
    expect(emptyBoard().columns.map((c) => c.name)).toEqual(["Ideas", "Parked"]);
    const b = fold([add("a", "n1", "  Seats   or resolutions? "), add("b", "n2", "x", "nowhere")]);
    expect(b.columns[0].notes).toEqual(["n1", "n2"]);
    expect(b.notes.n1).toMatchObject({ by: "a", text: "Seats or resolutions?", votes: [] });
  });

  it("puts a new column before Parked, which stays last", () => {
    const b = fold([step("a", { kind: "column", col: "k", name: "Market" }), step("a", { kind: "column", col: "k2", name: "Risks" })]);
    expect(b.columns.map((c) => c.id)).toEqual([IDEAS, "k", "k2", PARKED]);
  });

  it("lets only a note's author reword or take it down", () => {
    const steps = [add("a", "n1", "mine"), step("b", { kind: "edit", note: "n1", text: "theirs" }), step("b", { kind: "remove", note: "n1" })];
    expect(fold(steps).notes.n1.text).toBe("mine");
    const later = [...steps, step("a", { kind: "edit", note: "n1", text: "still mine" })];
    expect(fold(later).notes.n1.text).toBe("still mine");
    expect(fold([...later, step("a", { kind: "remove", note: "n1" })]).notes.n1).toBeUndefined();
  });

  it("moves any note anywhere, at the index asked for, clamped", () => {
    const base = [add("a", "n1"), add("a", "n2"), add("b", "n3"), step("a", { kind: "column", col: "k", name: "K" })];
    expect(where([...base, move("b", "n1", "k", 9)]).k).toEqual(["n1"]);
    expect(where([...base, move("b", "n3", IDEAS, 0)])[IDEAS]).toEqual(["n3", "n1", "n2"]);
    expect(where([...base, move("b", "n3", "nowhere")])[IDEAS]).toEqual(["n1", "n2", "n3"]);
  });

  it("gives each person three votes, one per note, and none on parked notes", () => {
    const base = [add("a", "n1"), add("a", "n2"), add("a", "n3"), add("a", "n4")];
    const voted = [...base, vote("b", "n1"), vote("b", "n1"), vote("b", "n2"), vote("b", "n3"), vote("b", "n4")];
    const b = fold(voted);
    expect(votesLeft(b, "b")).toBe(0);
    expect(b.notes.n4.votes).toEqual([]);
    expect(b.notes.n1.votes).toEqual(["b"]);
    const back = fold([...voted, vote("b", "n1", false), vote("b", "n4")]);
    expect(back.notes.n4.votes).toEqual(["b"]);
    expect(fold([...base, move("a", "n1", PARKED), vote("b", "n1")]).notes.n1.votes).toEqual([]);
  });

  it("hands a parked note's votes back, and keeps why it was parked", () => {
    const steps = [add("a", "n1"), vote("b", "n1"), move("a", "n1", PARKED), step("c", { kind: "why", note: "n1", text: "No access" })];
    const b = fold(steps);
    expect(b.notes.n1.votes).toEqual([]);
    expect(votesLeft(b, "b")).toBe(3);
    expect(b.notes.n1.why).toBe("No access");
    // A why on a note that isn't parked changes nothing.
    expect(fold([add("a", "n2"), step("a", { kind: "why", note: "n2", text: "x" })]).notes.n2.why).toBe("");
  });

  it("ranks the three most-voted notes in play, ties to the higher on the board", () => {
    const steps = [add("a", "n1"), add("a", "n2"), add("a", "n3"), add("a", "n4"), vote("a", "n3"), vote("b", "n3"), vote("a", "n2"), vote("b", "n4"), vote("c", "n1")];
    expect([...ranks(fold(steps))]).toEqual([
      ["n3", 1],
      ["n1", 2],
      ["n2", 3],
    ]);
  });

  it("returns the same board for a step that changes nothing, so a replay can skip it", () => {
    const b = fold([add("a", "n1")]);
    expect(apply(b, step("b", { kind: "edit", note: "n1", text: "x" }))).toBe(b);
    expect(apply(b, step("a", { kind: "rename", col: PARKED, name: "Bin" }))).toBe(b);
    expect(effectiveSteps([add("a", "n1"), vote("a", "n1"), vote("a", "n1")])).toHaveLength(2);
  });

  it("says each step in words for the replay", () => {
    const before = fold([add("a", "n1", "Ask sales"), step("a", { kind: "column", col: "k", name: "Market" })]);
    expect(say({ kind: "move", note: "n1", col: "k", index: 0 }, before)).toBe("moved “Ask sales” to Market");
    expect(say({ kind: "move", note: "n1", col: PARKED, index: 0 }, before)).toBe("parked “Ask sales”");
    expect(say({ kind: "vote", note: "n1", on: true }, before)).toBe("voted for “Ask sales”");
  });

  it("reads back only well-formed recorded steps", () => {
    const e: BoardEvent = { kind: "move", note: "n1", col: "k", index: 2 };
    expect(eventOf(e.kind, bodyOf(e))).toEqual(e);
    expect(eventOf("vote", { note: "n1", on: "yes" })).toBeNull();
    expect(eventOf("delete_everything", {})).toBeNull();
    expect(stepOf({ id: "r", team_id: "t", seq: "7", student_id: "s", at: "2027-02-16T10:00:00+00:00", kind: "add", body: { note: "n", col: IDEAS, text: "hi" } })).toEqual({
      id: "r",
      seq: 7,
      at: "2027-02-16T10:00:00.000Z",
      by: "s",
      event: { kind: "add", note: "n", col: IDEAS, text: "hi" },
    });
  });
});

describe("Team Alpha's demo board", () => {
  const steps = ALPHA_SEED.map(([at, by, event], i) => ({ id: String(i), seq: i, at, by, event }));
  const b = fold(steps);

  it("ends as the prototype did: three columns, one parked note with its reason", () => {
    expect(b.columns.map((c) => c.name)).toEqual(["Ideas", "Evidence gaps", "Definitions", "What the market says", "Parked"]);
    expect(b.columns.find((c) => c.id === PARKED)!.notes).toEqual(["n-j"]);
    expect(b.notes["n-j"].why).toBe("They won’t talk to students");
    expect(ranks(b).get("n-c")).toBe(1);
  });

  it("leaves Bilal his three votes, and counts what each person did", () => {
    expect(votesLeft(b, "ba")).toBe(3);
    expect(tally(steps, "ml")).toEqual({ notes: 3, moves: 3, votes: 3, other: 2 });
    expect(tally(steps, "ba")).toEqual({ notes: 2, moves: 2, votes: 0, other: 2 });
  });
});

describe("the in-memory boards", () => {
  it("lets a student add to their own team's board, and the teaching team read it", async () => {
    let clock = 0;
    const boards = createFixtureBoards({ seed: {}, now: () => `2027-02-24T12:00:0${clock++}Z` });
    const bilal = boards.for({ role: "student", personId: "ba" });
    const staff = boards.for({ role: "staff", personId: "staff1" });
    const mine = await bilal.myBoard();
    expect(mine.team.id).toBe("alpha");
    expect(mine.me).toBe("ba");
    expect(mine.people.map((p) => p.id)).toEqual(["ba", "ml", "so"]);

    let heard = 0;
    let live = 0;
    const off = staff.watch("alpha", () => heard++, () => live++);
    expect(live).toBe(0); // told after watch returns, as a database would
    const s = await bilal.add("alpha", { kind: "add", note: "n1", col: IDEAS, text: "Hello" });
    off();
    expect(live).toBe(1);
    expect(s.by).toBe("ba");
    expect(heard).toBe(1);
    const seen = await staff.teamBoard("alpha");
    expect(seen.me).toBeNull();
    expect(fold(seen.steps).notes.n1.text).toBe("Hello");
    expect(await staff.stepsAfter("alpha", s.seq)).toEqual([]);
  });

  it("refuses another team's board, and a course the staff member doesn't teach", async () => {
    const boards = createFixtureBoards({ seed: {} });
    const bilal = boards.for({ role: "student", personId: "ba" });
    await expect(bilal.add("beta", { kind: "add", note: "n1", col: IDEAS, text: "x" })).rejects.toBeInstanceOf(BoardAccessError);
    await expect(bilal.teamBoard("alpha")).rejects.toBeInstanceOf(BoardAccessError);
    await expect(boards.for({ role: "staff", personId: "staff1" }).teamBoard("gamma")).rejects.toBeInstanceOf(BoardAccessError);
    await expect(boards.for({ role: "student", personId: "nobody" }).myBoard()).rejects.toBeInstanceOf(BoardAccessError);
  });
});
