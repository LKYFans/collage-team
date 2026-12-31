// A project's ledger, as staff read it: who can be picked, what picking asks
// for, and a prompt opened in full.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Student, TeamWithMembers } from "@/checkins/types";
import { readLedgerRow, type LedgerEvent } from "@/workspace/ledger";
import type { LedgerPage as Page, LedgerTally, LedgerWho } from "@/workspace/data";
import type { LedgerPick } from "./where";

const event = (id: number, over: Record<string, unknown> = {}): LedgerEvent =>
  readLedgerRow({
    id, occurred_at: `2026-10-05T14:00:0${id}.000001+00:00`, student_id: "ada", team_id: "t1", team_name: "Team 1",
    block_id: "b1", block_title: "Claude chat 1", session_id: "s", kind: "block_opened", detail: {}, message_id: null, ...over,
  });

const pages: Page[] = [];
let tallies: LedgerTally[] = [];
const loadLedger = vi.fn(async (_p: string, _who: LedgerWho, _before: unknown) => pages.shift() ?? { events: [], older: null });
const settleLedger = vi.fn(async () => undefined);
vi.mock("@/workspace/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  loadLedger,
  settleLedger,
  loadLedgerTallies: vi.fn(async () => tallies),
  loadTurn: vi.fn(async () => ({
    prompt: { id: 7, role: "user", content: "The whole prompt", created_at: "2026-10-05T14:00:03Z" },
    reply: { id: 8, role: "assistant", content: "The whole reply", created_at: "2026-10-05T14:00:07Z" },
  })),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { LedgerPage } = await import("./LedgerPage");

const teams = [{ id: "t1", name: "Team 1" }, { id: "t2", name: "Team 2" }] as TeamWithMembers[];
const roster = [{ id: "ada", name: "Ada" }, { id: "bo", name: "Bo" }] as Student[];

let box: HTMLDivElement;
let root: Root;
const onPick = vi.fn();
const show = (pick: LedgerPick, on = teams, over: Partial<Parameters<typeof LedgerPage>[0]> = {}) =>
  act(async () =>
    root.render(
      <LedgerPage project={{ id: "p", title: "Term project" }} teams={on} roster={roster} pick={pick} onPick={onPick} onBack={() => undefined} {...over} />,
    ),
  );
const picks = () => [...box.querySelectorAll("nav li")].map((l) => l.textContent);
const press = (name: string) =>
  act(async () => {
    const b = [...box.querySelectorAll("button")].find((x) => x.textContent?.trim() === name);
    if (!b) throw new Error(`no button “${name}” in: ${box.textContent}`);
    b.click();
  });
const rows = () => [...box.querySelectorAll("tbody tr")].map((r) => [...r.children].slice(1).map((c) => c.textContent));

beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  pages.length = 0;
  tallies = [
    { student_id: "ada", team_id: "t1", team_name: "Team 1", actions: 9, prompts: 2 },
    { student_id: "bo", team_id: "t1", team_name: "Team 1", actions: 4, prompts: 1 },
    { student_id: "ada", team_id: "gone", team_name: "Red", actions: 5, prompts: 4 },
  ];
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

describe("a project's ledger", () => {
  it("opens on the first team, with a name on every row and the prompts counted", async () => {
    pages.push({ events: [event(2, { student_id: "bo" }), event(1)], older: null });
    await show("first");
    expect(loadLedger.mock.calls[0].slice(0, 2)).toEqual(["p", { team: "t1" }]);
    expect(settleLedger).toHaveBeenCalledWith("p");
    expect(rows()).toEqual([
      ["Bo", "Opened it full screen", "Claude chat 1"],
      ["Ada", "Opened it full screen", "Claude chat 1"],
    ]);
    // Teams since re-formed stay pickable: their rows still say who was on them.
    expect([...box.querySelectorAll("nav li")].map((l) => l.textContent)).toEqual([
      "Team 13 prompts",
      "Team 20 prompts",
      "Red (earlier)4 prompts",
    ]);
  });

  it("picks an earlier team, a student, and the first of the other list", async () => {
    await show("first");
    await press("Red (earlier)4 prompts");
    expect(onPick).toHaveBeenLastCalledWith({ team: "gone" });
    await press("Students");
    expect(onPick).toHaveBeenLastCalledWith({ student: "ada" });
    pages.push({ events: [event(1)], older: null });
    await show({ student: "ada" });
    // One student's ledger needs no column of names.
    expect(rows()).toEqual([["Opened it full screen", "Claude chat 1"]]);
    expect([...box.querySelectorAll("nav li")].map((l) => l.textContent)).toEqual(["Ada6 prompts", "Bo1 prompt"]);
  });

  it("keeps a student who was taken off the roster, by the name the ledger has, marked removed", async () => {
    tallies.push({ student_id: "cy", student_name: "Cy", team_id: "t1", team_name: "Team 1", actions: 3, prompts: 5 });
    pages.push({ events: [event(1, { student_id: "cy" })], older: null }, { events: [event(1, { student_id: "cy" })], older: null });
    await show("first");
    expect(rows()[0][0]).toBe("Cy");
    await show({ student: "cy" });
    expect(picks()).toEqual(["Ada6 prompts", "Bo1 prompt", "Cy (removed)5 prompts"]);
    expect(loadLedger).toHaveBeenLastCalledWith("p", { student: "cy" }, null);
    expect(box.querySelector("section h2")?.textContent).toBe("Cy (removed)");
  });

  it("reads a deleted project's ledger, with only those who left something in it", async () => {
    tallies = [
      { student_id: "ada", student_name: "Ada", team_id: "t1", team_name: "Team 1", actions: 9, prompts: 2 },
      { student_id: "cy", student_name: "Cy", team_id: "t1", team_name: "Team 1", actions: 3, prompts: 5 },
    ];
    await show("first", [], { deleted: true });
    expect(box.querySelector("h1")?.textContent).toBe("Term project (deleted): ledger");
    expect(picks()).toEqual(["Team 17 prompts"]);
    expect(loadLedger).toHaveBeenLastCalledWith("p", { team: "t1" }, null);
    await show({ student: "cy" }, [], { deleted: true });
    expect(picks()).toEqual(["Ada2 prompts", "Cy (removed)5 prompts"]);
  });

  it("opens a project with no teams on its first student", async () => {
    tallies = [];
    await show("first", []);
    expect(loadLedger.mock.calls[0][1]).toEqual({ student: "ada" });
  });

  it("opens a prompt in full, with its reply, and Escape goes back to the row", async () => {
    pages.push({ events: [event(3, { kind: "prompt_sent", detail: { excerpt: "The whole", chars: 16 }, message_id: 7 })], older: null });
    await show("first");
    await press("Asked Claude “The whole…”");
    expect(box.querySelector("aside")?.textContent).toContain("Ada · Claude chat 1");
    expect(box.querySelector("aside")?.textContent).toContain("The whole prompt");
    expect(box.querySelector("aside")?.textContent).toContain("The whole reply");
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(box.querySelector("aside")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Asked Claude “The whole…”");
  });

  it("goes on from the last row for older ones, and adds them below", async () => {
    pages.push({ events: [event(2)], older: { at: "T2", id: 2 } }, { events: [event(1, { kind: "session_started" })], older: null });
    await show("first");
    await press("Show older");
    expect(loadLedger.mock.calls[1][2]).toEqual({ at: "T2", id: 2 });
    expect(rows().map((r) => r[1])).toEqual(["Opened it full screen", "Opened the workspace"]);
    expect(box.textContent).not.toContain("Show older");
  });
});
