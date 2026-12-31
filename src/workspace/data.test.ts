import { beforeEach, describe, expect, it, vi } from "vitest";

// What the data layer asks the database for. A builder that records each call
// and answers with whatever the test queued.
const calls: { table: string; ops: [string, unknown[]][] }[] = [];
const answers: { data?: unknown; error?: { message: string } | null; status?: number }[] = [];

function builder(table: string) {
  const call = { table, ops: [] as [string, unknown[]][] };
  calls.push(call);
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, name: string) {
        if (name === "then") {
          const a = { data: null, error: null, status: 200, ...answers.shift() };
          return (resolve: (v: unknown) => void) => resolve(a);
        }
        return (...args: unknown[]) => {
          call.ops.push([name, args]);
          return proxy;
        };
      },
    },
  );
  return proxy;
}

vi.mock("@/lib/supabaseClient", () => ({
  requireSupabase: () => ({ from: builder, rpc: (name: string, args: unknown) => builder(`${name} ${JSON.stringify(args)}`) }),
  sendOnLeaving: vi.fn(),
}));

import { sendOnLeaving } from "@/lib/supabaseClient";
import { RefusedError, WorkspacesNotInstalledError, loadLedger, loadTurn, loadWorkspace, reportLeaving, saveBlock } from "./data";
import type { LedgerEvent } from "./ledger";

beforeEach(() => {
  calls.length = 0;
  answers.length = 0;
});

const ops = (i = 0) => calls[i].ops.map(([name, args]) => `${name}(${args.map((a) => JSON.stringify(a)).join(",")})`);
const row = (id: number, at: string) => ({
  id, occurred_at: at, student_id: "ada", team_id: null, team_name: null, block_id: null, block_title: null,
  session_id: "s", kind: "session_started", detail: {}, message_id: null,
});

describe("a page of the ledger", () => {
  it("is fifty rows and where to go on from, and nothing when that is all", async () => {
    const at = "2026-10-05T14:01:02.123456+00:00";
    answers.push({ data: Array.from({ length: 51 }, (_, i) => row(100 - i, at)) }, { data: [row(1, at)] });
    const first = await loadLedger("p", { student: "ada" });
    expect(first.events).toHaveLength(50);
    expect(first.older).toEqual({ at, id: 51 });
    const last = await loadLedger("p", { student: "ada" }, first.older);
    expect(last.older).toBeNull();
    // The time goes back exactly as it came: a Date would lose the microseconds,
    // and with them the rows that share this millisecond.
    expect(ops(1)).toContain(`or("occurred_at.lt.\\"${at}\\",and(occurred_at.eq.\\"${at}\\",id.lt.51)")`);
    expect(ops(1).slice(-3)).toEqual(['order("occurred_at",{"ascending":false})', 'order("id",{"ascending":false})', "limit(51)"]);
  });

  it("is a student's, or everything done on a team", async () => {
    answers.push({ data: [] }, { data: [] });
    await loadLedger("p", { student: "ada" });
    await loadLedger("p", { team: "t1" });
    expect(ops(0)).toContain('eq("student_id","ada")');
    expect(ops(1)).toContain('eq("team_id","t1")');
  });
});

describe("the turn behind a row", () => {
  it("is found from either half", async () => {
    const prompt = { id: 7, role: "user" };
    const reply = { id: 8, role: "assistant" };
    answers.push({ data: [prompt, reply] }, { data: [reply, prompt] });
    const from = (kind: string, messageId: number) => loadTurn({ kind, blockId: "b", messageId } as LedgerEvent);
    expect(await from("prompt_sent", 7)).toEqual({ prompt, reply });
    expect(ops(0)).toContain('gte("id",7)');
    expect(await from("ai_replied", 8)).toEqual({ prompt, reply });
    expect(ops(1)).toContain('lte("id",8)');
  });
});

describe("what goes wrong", () => {
  it("tells a write the database refused from one that never arrived", async () => {
    answers.push({ error: { message: "violates check constraint" }, status: 400 }, { error: { message: "Failed to fetch" }, status: 0 });
    await expect(saveBlock("b", "s", { title: "" })).rejects.toBeInstanceOf(RefusedError);
    await expect(saveBlock("b", "s", { x: 1 })).rejects.not.toBeInstanceOf(RefusedError);
  });

  it("says which file to run on a database without 0074", async () => {
    answers.push({ error: { message: "Could not find the table 'public.workspaces' in the schema cache" }, status: 404 });
    await expect(loadWorkspace("p", "ada")).rejects.toBeInstanceOf(WorkspacesNotInstalledError);
  });
});

describe("a page closing", () => {
  it("sends each unsaved block, then that they left", () => {
    reportLeaving("token", "w", "s", [["b1", { body: "last words" }]]);
    expect(vi.mocked(sendOnLeaving).mock.calls).toEqual([
      ["PATCH", "workspace_blocks?id=eq.b1", { body: "last words", session_id: "s" }, "token"],
      ["POST", "rpc/ledger_log", { wid: "w", what: "session_ended", session: "s" }, "token"],
    ]);
  });
});
