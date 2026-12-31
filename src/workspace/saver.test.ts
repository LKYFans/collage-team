import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlockSaver } from "./saver";
import type { Block, BlockPatch } from "./types";

const block: Block = {
  id: "b1", workspace_id: "w1", kind: "doc", x: 0, y: 0, w: 400, h: 300, z: 1,
  title: "Doc 1", body: "", created_at: "", updated_at: "",
};

/** A database that answers when told to. */
function rig() {
  const sent: { patch: BlockPatch; land: () => void; lose: () => void; refuse: () => void }[] = [];
  const saved: Block[] = [];
  const refused: string[] = [];
  let row = block;
  const saver = new BlockSaver({
    send: (_id, patch) =>
      new Promise((resolve, reject) => {
        sent.push({
          patch,
          land: () => resolve((row = { ...row, ...patch })),
          lose: () => reject(new Error("offline")),
          refuse: () => reject(new Error("no")),
        });
      }),
    isRefusal: (e) => (e as Error).message === "no",
    saved: (r) => saved.push(r),
    refused: (id) => refused.push(id),
    changed: () => undefined,
  });
  return { saver, sent, saved, refused };
}
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("saving a block", () => {
  it("saves someone who never stops typing every second, in one write each", async () => {
    const { saver, sent } = rig();
    for (let i = 1; i <= 15; i++) {
      saver.edit("b1", { body: "x".repeat(i) }, 1000);
      await tick(100);
      sent.forEach((s) => s.land());
    }
    expect(sent.map((s) => s.patch)).toEqual([{ body: "x".repeat(10) }]);
    await tick(1000);
    expect(sent[1].patch).toEqual({ body: "x".repeat(15) });
  });

  it("shows what was typed while a write is out, and sends it after", async () => {
    const { saver, sent } = rig();
    saver.edit("b1", { body: "one" }, 0);
    await tick(0);
    saver.edit("b1", { body: "one two", x: 9 }, 0);
    await tick(0);
    expect(sent).toHaveLength(1);
    expect(saver.patched(block)).toMatchObject({ body: "one two", x: 9 });
    sent[0].land();
    await tick(0);
    expect(sent[1].patch).toEqual({ body: "one two", x: 9 });
    sent[1].land();
    await tick(0);
    expect(saver.unsaved()).toEqual([]);
  });

  it("sends again what didn't get through, with what was typed since, and says so meanwhile", async () => {
    const { saver, sent, saved } = rig();
    saver.edit("b1", { title: "Report", body: "a" }, 0);
    await tick(0);
    sent[0].lose();
    await tick(0);
    expect(saver.trouble).toBe(true);
    saver.edit("b1", { body: "ab" }, 0);
    expect(saver.unsaved()).toEqual([["b1", { title: "Report", body: "ab" }]]);
    await tick(1000);
    expect(sent[1].patch).toEqual({ title: "Report", body: "ab" });
    sent[1].land();
    await tick(0);
    expect(saver.trouble).toBe(false);
    expect(saved).toHaveLength(1);
  });

  it("drops what the database refused, and keeps what came after it", async () => {
    const { saver, sent, refused } = rig();
    saver.edit("b1", { title: "" }, 0);
    await tick(0);
    saver.edit("b1", { x: 5 }, 0);
    sent[0].refuse();
    await tick(0);
    expect(refused).toEqual(["b1"]);
    expect(saver.patched(block)).toEqual({ ...block, x: 5 });
    expect(sent[1].patch).toEqual({ x: 5 });
  });

  it("flushes everything waiting, after the write that is already out", async () => {
    const { saver, sent } = rig();
    saver.edit("b1", { x: 1 }, 0);
    saver.edit("b2", { x: 2 }, 5000);
    await tick(0);
    saver.edit("b1", { body: "late" }, 5000);
    let done = false;
    void saver.flush().then(() => (done = true));
    await tick(0);
    expect(sent.map((s) => s.patch)).toEqual([{ x: 1 }, { x: 2 }]);
    sent[0].land();
    sent[1].land();
    await tick(0);
    expect(done).toBe(false);
    expect(sent[2].patch).toEqual({ body: "late" });
    sent[2].land();
    await tick(0);
    expect(done).toBe(true);
  });
});
