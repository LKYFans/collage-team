// Reading a class's work counts (0073): in pages of 1,000, in a fixed order,
// so a big class's counts arrive whole.

import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
  list: [] as string[],
  total: 0,
  fail: false,
}));
vi.mock("@/lib/supabaseClient", () => ({
  requireSupabase: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      const q: string[] = [`${fn}(${JSON.stringify(args)})`];
      const b = {
        order: (col: string) => {
          q.push(`order ${col}`);
          return b;
        },
        range: async (from: number, to: number) => {
          q.push(`range ${from}-${to}`);
          calls.list.push(q.join(" "));
          if (calls.fail)
            return {
              data: null,
              error: { message: "no such function", code: "42883" },
            };
          const n = Math.max(0, Math.min(to + 1, calls.total) - from);
          return {
            data: Array.from({ length: n }, (_, i) => ({
              activity_id: "a",
              student_id: `s${from + i}`,
              drafts: 1,
              notes: 0,
              questions: 0,
            })),
            error: null,
          };
        },
      };
      return b;
    },
  }),
}));

const { loadWorkCounts } = await import("./data");

beforeEach(() => {
  calls.list = [];
  calls.fail = false;
});

describe("loadWorkCounts", () => {
  it("reads one page when there's less than one", async () => {
    calls.total = 3;
    expect(await loadWorkCounts("c1")).toHaveLength(3);
    expect(calls.list).toEqual([
      'class_work_counts({"cid":"c1"}) order activity_id order student_id range 0-999',
    ]);
  });

  it("reads every page of a big class, in order", async () => {
    calls.total = 2500;
    const rows = await loadWorkCounts("c1");
    expect(rows).toHaveLength(2500);
    expect(new Set(rows.map((r) => r.student_id)).size).toBe(2500);
    expect(calls.list.map((c) => c.split(" range ")[1])).toEqual([
      "0-999",
      "1000-1999",
      "2000-2999",
    ]);
  });

  it("an exact multiple of a page asks once more and stops", async () => {
    calls.total = 1000;
    expect(await loadWorkCounts("c1")).toHaveLength(1000);
    expect(calls.list).toHaveLength(2);
  });

  it("passes a failure on", async () => {
    calls.fail = true;
    await expect(loadWorkCounts("c1")).rejects.toThrow();
  });
});
