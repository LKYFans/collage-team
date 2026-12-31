import { describe, expect, it } from "vitest";
import { History, type Change } from "./history";

const move = (id: string, from: number, to: number): Change => ({
  undo: [{ do: "patch", id, to: { x: from } }],
  redo: [{ do: "patch", id, to: { x: to } }],
});

describe("History", () => {
  it("takes the last change back, then makes it again", () => {
    const h = new History();
    h.push(move("a", 0, 10));
    h.push(move("a", 10, 20));
    expect(h.undo()).toEqual([{ do: "patch", id: "a", to: { x: 10 } }]);
    expect(h.undo()).toEqual([{ do: "patch", id: "a", to: { x: 0 } }]);
    expect(h.undo()).toBeNull();
    expect(h.canUndo).toBe(false);
    expect(h.redo()).toEqual([{ do: "patch", id: "a", to: { x: 10 } }]);
    expect(h.canRedo).toBe(true);
  });

  it("can't redo once something new is done", () => {
    const h = new History();
    h.push(move("a", 0, 10));
    h.undo();
    h.push(move("a", 0, 5));
    expect(h.canRedo).toBe(false);
    expect(h.redo()).toBeNull();
  });

  it("keeps the last fifty", () => {
    const h = new History();
    for (let i = 0; i < 60; i++) h.push(move("a", i, i + 1));
    let n = 0;
    while (h.undo()) n++;
    expect(n).toBe(50);
  });

  it("forgets a block that is gone", () => {
    const h = new History();
    h.push(move("a", 0, 10));
    h.push({ undo: [{ do: "remove", id: "b" }], redo: [{ do: "restore", id: "b" }] });
    h.forget("b");
    expect(h.undo()).toEqual([{ do: "patch", id: "a", to: { x: 0 } }]);
  });
});
