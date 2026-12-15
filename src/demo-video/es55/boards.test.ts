// The ES 55 video's sprint, played the way the recorder plays it: Table 3's
// four each end Analyze with twelve notes (48, as the syllabus has it), Define
// leaves twelve in play, and Select ranks the plug-in heat pump first.

import { describe, expect, it } from "vitest";
import { fold, IDEAS, PARKED, ranks, votesLeft } from "../../workspace/board";
import { es55Board, LATE_ANALYZE, LIVE_ANALYZE, LIVE_DEFINE, LIVE_IDEATE, LIVE_SELECT, MAYA, staffBoard, studentBoard } from "./boards";

const board = async () => fold((await staffBoard.teamBoard("t3")).steps);

describe("the ES 55 video's design sprint on Table 3's board", () => {
  it("plays out as the syllabus describes", async () => {
    // Analyze: teammates' notes land while Maya types hers.
    for (const [by, e] of LIVE_ANALYZE) await es55Board.step(by, e);
    for (const [i, text] of MAYA.analyze.entries()) await studentBoard.add("t3", { kind: "add", note: `maya-${i}`, col: IDEAS, text });
    for (const [at, by, e] of LATE_ANALYZE) await es55Board.step(by, e, at);

    let b = await board();
    const notes = Object.values(b.notes);
    expect(notes).toHaveLength(48);
    for (const who of ["mr", "jp", "ps", "lw"]) expect(notes.filter((n) => n.by === who)).toHaveLength(12);

    // Define: everything but twelve is parked; Maya parks the last one.
    for (const [by, e] of LIVE_DEFINE) await es55Board.step(by, e);
    const last = Object.values((await board()).notes).find((n) => n.text === MAYA.park)!;
    await studentBoard.add("t3", { kind: "move", note: last.id, col: PARKED, index: 0 });
    await studentBoard.add("t3", { kind: "why", note: last.id, text: MAYA.why });

    b = await board();
    const inPlay = Object.fromEntries(b.columns.map((c) => [c.name, c.notes.length]));
    expect(inPlay).toEqual({ Problems: 5, "Users & stakeholders": 4, Opportunities: 3, Parked: 36 });
    expect(b.notes[last.id].why).toBe(MAYA.why);

    // Ideate: Maya's column, her idea and the table's.
    await studentBoard.add("t3", { kind: "column", col: "c-int", name: MAYA.column });
    for (const [by, text] of LIVE_IDEATE) await es55Board.addTo(by, MAYA.column, text);
    await studentBoard.add("t3", { kind: "add", note: "maya-idea", col: "c-int", text: MAYA.idea });

    // Select: twelve votes, three each.
    for (const [by, start] of LIVE_SELECT) await es55Board.voteFor(by, start);
    b = await board();
    for (const start of MAYA.votes) {
      const n = Object.values(b.notes).find((x) => x.text.startsWith(start))!;
      await studentBoard.add("t3", { kind: "vote", note: n.id, on: true });
    }

    b = await board();
    for (const who of ["mr", "jp", "ps", "lw"]) expect(votesLeft(b, who)).toBe(0);
    const top = [...ranks(b)].sort((x, y) => x[1] - y[1]).map(([id]) => b.notes[id].text);
    expect(top).toEqual([MAYA.idea, LIVE_IDEATE[2][1], LIVE_IDEATE[0][1]]);
  });
});
