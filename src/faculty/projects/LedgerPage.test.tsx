// A project's ledger, as staff read it: the class to pick from, what picking
// asks for, a prompt opened in full, a recording asked for, and an export.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Student, TeamWithMembers } from "@/checkins/types";
import type { LedgerTally } from "@/workspace/data";
import { readLedgerRow, type LedgerEvent } from "@/workspace/ledger";
import type { Ledger, LedgerScope } from "@/workspace/ledgerData";
import type { LedgerPick } from "./where";

const today = (hour: number, minute = 0) => {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};
let ids = 0;
const event = (kind: string, at: string, over: Record<string, unknown> = {}): LedgerEvent =>
  readLedgerRow({
    id: ++ids, occurred_at: at, student_id: "ada", team_id: "t1", team_name: "Team 1",
    block_id: "b1", block_title: "Essay", session_id: "s1", kind, detail: {}, message_id: null, ...over,
  });

let ledger: Ledger = { events: [], messages: new Map() };
let tallies: LedgerTally[] = [];
const loadLedgerWhole = vi.fn(async (_p: string, _who: LedgerScope) => ledger);
vi.mock("@/workspace/ledgerData", () => ({ loadLedgerWhole, loadShareShots: vi.fn(async () => []) }));
vi.mock("@/workspace/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  loadLedgerTallies: vi.fn(async () => tallies),
}));
vi.mock("@/workspace/SessionReplay", () => ({
  SessionReplay: ({ session, name, place }: { session: string; name: string; place: { at: number; of: number } | null }) => (
    <div data-replay={session}>{`${name} ${place ? `${place.at} of ${place.of}` : ""}`}</div>
  ),
}));
vi.mock("@/workspace/WatchedCanvas", () => ({ WatchedCanvas: ({ name }: { name: string }) => <div data-canvas>{name}</div> }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
  this.dispatchEvent(new Event("close"));
};
const { LedgerPage, ledgerChoices, ledgerGroups } = await import("./LedgerPage");

const ada = { id: "ada", name: "Ada Lovelace" } as Student;
const bo = { id: "bo", name: "Bo Diaz" } as Student;
const cy = { id: "cy", name: "Cy Young" } as Student;
const teams = [{ id: "t1", name: "Team 1", members: [ada, bo] }, { id: "t2", name: "Team 2", members: [] as Student[] }] as TeamWithMembers[];
const roster = [ada, bo, cy];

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
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.trim() === name || x.getAttribute("aria-label") === name);
    if (!b) throw new Error(`no button “${name}” in: ${document.body.textContent}`);
    b.click();
  });
const rows = () => [...box.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => c.textContent).filter(Boolean));
const set = (el: Element, value: string) =>
  act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });

beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  ids = 0;
  ledger = { events: [], messages: new Map() };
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
  document.querySelectorAll("dialog").forEach((d) => d.remove());
});

describe("who can be picked", () => {
  it("is each team with its students under it, then those on no team", () => {
    const groups = ledgerGroups(teams, roster, tallies);
    expect(groups.map((g) => [g.team?.name ?? null, g.students.map((s) => `${s.name} ${s.prompts}`)])).toEqual([
      ["Team 1", ["Ada Lovelace 6", "Bo Diaz 1"]],
      ["Team 2", []],
      // A team since re-formed keeps its rows, and who made them, counted for that team alone.
      ["Red (earlier)", ["Ada Lovelace 4"]],
      [null, ["Cy Young 0"]],
    ]);
  });

  it("on a deleted project is only who left something, by the team they were on", () => {
    const left = [...tallies, { student_id: "zed", student_name: "Zed Ng", team_id: null, team_name: null, actions: 1, prompts: 0 }];
    expect(ledgerGroups([], roster, left, true).map((g) => [g.team?.name ?? null, g.students.map((s) => s.name)])).toEqual([
      ["Team 1", ["Ada Lovelace", "Bo Diaz"]],
      ["Red", ["Ada Lovelace"]],
      [null, ["Zed Ng (removed)"]],
    ]);
    expect(ledgerChoices([], roster, left, true).students.map((s) => s.name)).toEqual(["Ada Lovelace", "Bo Diaz", "Zed Ng (removed)"]);
  });
});

describe("a project's ledger", () => {
  it("opens on the first team, with a name on every row and the prompts counted", async () => {
    ledger.events = [event("block_opened", today(9)), event("block_opened", today(9, 1), { student_id: "bo" })];
    await show("first");
    expect(loadLedgerWhole.mock.calls[0]).toEqual(["p", { team: "t1" }]);
    expect(box.querySelector("h2")?.textContent).toBe("Team 1");
    expect(rows().slice(1)).toEqual([
      ["9:00 AM", "Opened full screen", "Essay", "ALAda"],
      ["9:01 AM", "Opened full screen", "Essay", "BDBo"],
    ]);
    expect(rows()[0][0]).toMatch(/^Today, /);
    expect(picks()).toEqual(["Team 13", "ALAda Lovelace6", "BDBo Diaz1", "Team 2–", "Red (earlier)4", "ALAda Lovelace4", "No team", "CYCy Young–"]);
    expect(box.querySelector('nav [aria-current="true"]')?.textContent).toBe("Team 13");
  });

  it("asks for whoever is pressed, and reads a student's without a column of names", async () => {
    await show("first");
    await press("BDBo Diaz1");
    expect(onPick).toHaveBeenLastCalledWith({ student: "bo" });
    ledger.events = [event("block_opened", today(9), { student_id: "bo" })];
    await show({ student: "bo" });
    expect(loadLedgerWhole).toHaveBeenLastCalledWith("p", { student: "bo" });
    expect([...box.querySelectorAll("thead th")].map((t) => t.textContent)).toEqual(["Time", "Action", "Item", ""]);
    // On a phone the same choice is one list.
    await set(box.querySelector("nav select")!, "teams:t2");
    expect(onPick).toHaveBeenLastCalledWith({ team: "t2" });
  });

  it("says how much AI was used, and opens a prompt in full with what came next", async () => {
    ledger.events = [
      event("prompt_sent", today(9), { block_id: "c", block_title: "Claude", detail: { excerpt: "What is", chars: 30 }, message_id: 7 }),
      event("ai_replied", today(9, 1), { block_id: "c", block_title: "Claude", detail: { excerpt: "A rigid", chars: 40, model: "m" }, message_id: 8 }),
      event("doc_edited", today(9, 2), { detail: { delta: 1, chars: 1 } }),
      event("doc_edited", today(9, 3), { detail: { delta: 1, chars: 2 } }),
      event("prompt_sent", today(9, 4), { block_id: "c", block_title: "Claude", detail: { excerpt: "Second", chars: 6 } }),
    ];
    ledger.messages = new Map([
      [7, { id: 7, role: "user", content: "What is a lever, in full?" }],
      [8, { id: 8, role: "assistant", content: "A rigid bar on a pivot." }],
    ]) as Ledger["messages"];
    await show({ student: "ada" });
    expect(box.querySelector(".wk-ti p")?.textContent).toMatch(/^2 prompts on 1 day\. Last active today, 9:04 AM\.$/);
    expect(rows().slice(1)).toEqual([
      ["9:00 AM", "Sent a prompt What is a lever, in full?Claude replied: A rigid bar on a pivot.", "Claude"],
      ["9:02 AM", "Edited the doc, 2 times", "Essay"],
      ["9:04 AM", "Sent a prompt SecondNo reply yet", "Claude"],
    ]);
    await press("Read in full");
    expect(box.querySelector("nav")?.hidden).toBe(true);
    expect(box.textContent).toContain("Prompt 1 of 2");
    expect([...box.querySelectorAll(".lg-page section")].map((s) => s.textContent)).toEqual([
      "PromptWhat is a lever, in full?",
      "Claude’s replyA rigid bar on a pivot.",
      "What happened next9:02 AMEdited the doc, 2 timesEssay9:04 AMSent a promptSecond",
    ]);
    await press("Next");
    expect(box.textContent).toContain("Prompt 2 of 2");
    expect(box.textContent).toContain("No reply yet.");
    await press("Back to ledger");
    expect(box.querySelector("nav")?.hidden).toBe(false);
    expect(rows()).toHaveLength(4);
  });

  it("narrows to AI use, and to what is searched for", async () => {
    ledger.events = [
      event("block_moved", today(9), { detail: { x: 1, y: 1 } }),
      event("prompt_sent", today(9, 1), { block_id: "c", block_title: "Claude", detail: { excerpt: "Levers", chars: 6 } }),
    ];
    await show({ student: "ada" });
    await set(box.querySelector('select[aria-label="Show"]')!, "1");
    expect(rows().slice(1).map((r) => r[2])).toEqual(["Claude"]);
    await set(box.querySelector('select[aria-label="Show"]')!, "0");
    await set(box.querySelector('input[type="search"]')!, "moved");
    expect(rows().slice(1).map((r) => r[2])).toEqual(["Essay"]);
    await set(box.querySelector('input[type="search"]')!, "zzz");
    expect(box.textContent).toContain("Nothing matches your search.");
  });

  it("lists recordings, plays one, and comes back to the team it was played from", async () => {
    ledger.events = [
      event("session_started", today(9), { block_id: null, block_title: null }),
      event("prompt_sent", today(9, 20), { block_id: "c", block_title: "Claude", detail: { excerpt: "Hi", chars: 2 } }),
      event("session_started", today(11), { block_id: null, block_title: null, student_id: "bo", session_id: "s2" }),
    ];
    await show({ team: "t1" });
    await press("Recordings");
    expect(box.querySelector(".wk-ti p")?.textContent).toBe("2 recordings, 21 min in total.");
    expect(rows().slice(1)).toEqual([
      ["11:00 AM", "WorkspaceNo prompts, 1 action", "1 min", "BDBo"],
      ["9:00 to 9:20 AM", "Claude1 prompt, 2 actions", "20 min", "ALAda"],
    ]);
    await press("Play Ada’s recording, 9:00 to 9:20 AM");
    expect(onPick).toHaveBeenLastCalledWith({ student: "ada", session: "s1" });
    ledger = { events: ledger.events.filter((e) => e.studentId === "ada"), messages: new Map() };
    await show({ student: "ada", session: "s1" });
    expect(box.querySelector("[data-replay]")?.textContent).toBe("Ada Lovelace 1 of 1");
    expect(box.querySelector("nav")?.hidden).toBe(true);
    // The player's own Back is the mock's to press; the page's answer to it goes to the team.
    expect(loadLedgerWhole).toHaveBeenLastCalledWith("p", { student: "ada" });
  });

  it("offers a student's canvas as it is now, but not a team's or a removed student's", async () => {
    await show({ student: "ada" });
    await press("Canvas");
    expect(box.querySelector("[data-canvas]")?.textContent).toBe("Ada Lovelace");
    await show({ team: "t1" });
    expect([...box.querySelectorAll(".wk-pills button")].map((b) => b.textContent)).toEqual(["Ledger", "Recordings"]);
  });

  it("exports whoever is asked for, and says what the file will hold", async () => {
    ledger.events = [
      event("prompt_sent", today(9), { block_id: "c", block_title: "Claude", detail: { excerpt: "Hi", chars: 2 } }),
      event("block_moved", today(9, 1), { detail: { x: 1, y: 1 } }),
    ];
    await show({ student: "ada" });
    await press("Export AI use");
    const dialog = document.querySelector("dialog")!;
    expect((dialog.querySelector("#lg-ex-who") as HTMLSelectElement).value).toBe("students:ada");
    expect(dialog.querySelector('[role="status"]')?.textContent).toBe(
      "1 prompt from 1 student. Each prompt comes with Claude’s full reply. The file has student names, so share it with care.",
    );
    await act(async () => (dialog.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    expect(dialog.querySelector('[role="status"]')?.textContent).toContain("1 prompt, 1 other action from 1 student");
    await set(dialog.querySelector("#lg-ex-who")!, "all");
    expect(loadLedgerWhole).toHaveBeenLastCalledWith("p", "all");
    await set(dialog.querySelector("#lg-ex-when")!, "1");
    expect(dialog.querySelector('[role="status"]')?.textContent).toContain("1 prompt, 1 other action");
  });

  it("says so when a ledger can't be read, and tries again", async () => {
    loadLedgerWhole.mockRejectedValueOnce(new Error("offline"));
    await show({ student: "ada" });
    expect(box.querySelector('[role="alert"]')?.textContent).toContain("offline");
    await press("Try again");
    expect(box.querySelector('[role="alert"]')).toBeNull();
    expect(box.textContent).toContain("Nothing recorded yet.");
  });
});
