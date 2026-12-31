// What the ledger's screens show, worked out from its rows: one row for a
// prompt and its reply, one for a shared tab, a count for the same thing done
// again, and an export a spreadsheet can't be made to run.

import { describe, expect, it } from "vitest";
import { readLedgerRow, type LedgerEvent } from "./ledger";
import {
  buildRows,
  csvCell,
  csvName,
  exportRows,
  holds,
  minutes,
  nextAfter,
  recordings,
  recordingsShown,
  said,
  sayAct,
  sayDayHead,
  sayExport,
  sayRecordings,
  saySpan,
  saySummary,
  stamp,
  summarise,
  tableRows,
  toCsv,
} from "./ledgerView";
import type { AiMessage } from "./types";

/** Local time, so a day is a day wherever the tests run. */
const at = (day: number, hour: number, minute = 0, second = 0) => new Date(2026, 11, day, hour, minute, second).toISOString();
const NOW = new Date(2026, 11, 31, 18).getTime();

let next = 0;
function ev(kind: string, when: string, over: { student?: string; block?: string | null; title?: string; session?: string; detail?: Record<string, unknown>; message?: number } = {}): LedgerEvent {
  next += 1;
  const block = over.block === undefined ? "b1" : over.block;
  return readLedgerRow({
    id: next, occurred_at: when, student_id: over.student ?? "ada", team_id: "t1", team_name: "Team 1", block_id: block,
    block_title: block === null ? null : (over.title ?? "Essay"), session_id: over.session ?? "s1", kind, detail: over.detail ?? {}, message_id: over.message ?? null,
  });
}
const prompt = (when: string, text: string, over = {}) => ev("prompt_sent", when, { block: "c1", title: "Claude", detail: { excerpt: text, chars: text.length }, ...over });
const reply = (when: string, text: string, over = {}) => ev("ai_replied", when, { block: "c1", title: "Claude", detail: { excerpt: text, chars: text.length, model: "m" }, ...over });
const moved = (when: string, over = {}) => ev("block_moved", when, { detail: { x: 1, y: 2 }, ...over });
const names = (id: string) => ({ ada: "Ada Lovelace", bo: "Bo Diaz" })[id] ?? "";
const all = { find: "", aiOnly: false, nameOf: names };

describe("the ledger's rows", () => {
  it("puts a prompt and its reply in one row, with the whole of each when it is known", () => {
    const events = [prompt(at(31, 14), "What is a lev", { message: 7 }), reply(at(31, 14, 0, 5), "A rigid bar")];
    const messages = new Map([[7, { id: 7, content: "What is a lever, in full?" } as AiMessage]]);
    const rows = buildRows(events, messages);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ k: "prompt", say: "Sent a prompt", prompt: "What is a lever, in full?", reply: "A rigid bar", item: "Claude" });
  });

  it("keeps a prompt that has no reply yet, and a reply whose prompt wasn't read", () => {
    const rows = buildRows([reply(at(31, 9), "Orphan"), prompt(at(31, 10), "Still waiting")]);
    expect(rows.map((r) => r.k)).toEqual(["reply", "prompt"]);
    expect(rows[1]).toMatchObject({ reply: null });
  });

  it("pairs each chat's own prompt and reply when two students ask at once", () => {
    const rows = buildRows([
      prompt(at(31, 10), "Ada asks"),
      prompt(at(31, 10, 0, 1), "Bo asks", { student: "bo" }),
      reply(at(31, 10, 0, 2), "To Bo", { student: "bo" }),
      reply(at(31, 10, 0, 3), "To Ada"),
    ]);
    expect(rows.map((r) => r.k === "prompt" && [r.prompt, r.reply])).toEqual([["Ada asks", "To Ada"], ["Bo asks", "To Bo"]]);
  });

  it("makes one row of a shared tab, from when it started", () => {
    const rows = buildRows([
      ev("share_started", at(31, 11), { block: "t", title: "My Claude tab", detail: { share: "sh" } }),
      ev("share_stopped", at(31, 11, 26), { block: "t", title: "My Claude tab", detail: { share: "sh", pictures: 12, seconds: 1560 } }),
      ev("share_started", at(31, 12), { block: "t", title: "My Claude tab", detail: { share: "sh2" } }),
    ]);
    expect(rows.map((r) => [r.say, said(r)])).toEqual([
      ["Shared a Claude tab", "12 pictures over 26 min"],
      ["Shared a Claude tab", "sharing now"],
    ]);
  });

  it("calls what isn't on a block the workspace's", () => {
    expect(buildRows([ev("session_started", at(31, 9), { block: null })])[0]).toMatchObject({ item: "Workspace", say: "Opened the workspace" });
  });
});

describe("the table", () => {
  it("lists the newest day first, and within a day the oldest row first", () => {
    const rows = buildRows([moved(at(30, 9), { title: "A" }), moved(at(31, 9), { title: "B" }), moved(at(31, 10), { title: "C" })]);
    expect(tableRows(rows, all).map((r) => r.item)).toEqual(["B", "C", "A"]);
  });

  it("counts the same action on the same thing, straight after, as one row", () => {
    const rows = buildRows([
      moved(at(31, 9)), moved(at(31, 9, 1)), moved(at(31, 9, 2)),
      moved(at(31, 9, 3), { student: "bo" }),
      moved(at(31, 9, 4), { title: "Other" }),
      prompt(at(31, 9, 5), "One"), prompt(at(31, 9, 6), "Two"),
    ]);
    const table = tableRows(rows, all);
    expect(table.map(sayAct)).toEqual(["Moved on canvas, 3 times", "Moved on canvas", "Moved on canvas", "Sent a prompt", "Sent a prompt"]);
    // The rows themselves aren't touched: asking twice gives the same answer.
    expect(tableRows(rows, all).map(sayAct)[0]).toBe("Moved on canvas, 3 times");
  });

  it("doesn't count across midnight", () => {
    const rows = buildRows([moved(at(30, 23, 59)), moved(at(31, 0, 1))]);
    expect(tableRows(rows, all)).toHaveLength(2);
  });

  it("shows only AI use when asked: prompts, replies and shared tabs", () => {
    const rows = buildRows([moved(at(31, 9)), prompt(at(31, 10), "Hi"), ev("share_started", at(31, 11), { detail: { share: "s" } })]);
    expect(tableRows(rows, { ...all, aiOnly: true }).map((r) => r.k)).toEqual(["prompt", "tab"]);
  });

  it("searches the action, the prompt, the reply, the item and the student's name", () => {
    const rows = buildRows([
      moved(at(31, 9), { title: "Budget" }),
      prompt(at(31, 10), "Explain levers"), reply(at(31, 10, 1), "A fulcrum helps"),
      moved(at(31, 11), { student: "bo", title: "Plan" }),
    ]);
    const hits = (find: string) => tableRows(rows, { ...all, find }).map((r) => r.item);
    expect(hits("budget")).toEqual(["Budget"]);
    expect(hits("LEVERS")).toEqual(["Claude"]);
    expect(hits("fulcrum")).toEqual(["Claude"]);
    expect(hits("diaz")).toEqual(["Plan"]);
    expect(hits("moved")).toEqual(["Budget", "Plan"]);
    expect(hits("nothing like it")).toEqual([]);
  });

  it("heads a day with what it is called and its date", () => {
    expect(sayDayHead(at(31, 9), NOW)).toBe("Today, Dec 31, 2026");
    expect(sayDayHead(at(30, 9), NOW)).toBe("Yesterday, Dec 30, 2026");
    expect(sayDayHead(at(12, 9), NOW)).toBe("Dec 12, 2026");
  });
});

describe("the summary", () => {
  it("says how much AI was used, on how many days, and when they were last here", () => {
    const events = [prompt(at(29, 10), "a"), prompt(at(31, 10), "b"), prompt(at(31, 11), "c"), ev("share_started", at(31, 12), { detail: { share: "s" } }), moved(at(31, 15, 4))];
    expect(summarise(events)).toMatchObject({ prompts: 3, days: 2, tabs: 1 });
    expect(saySummary(summarise(events), NOW).map((p) => p.text).join("")).toBe("3 prompts on 2 days and 1 shared tab. Last active today, 3:04 PM.");
    expect(saySummary(summarise(events), NOW).filter((p) => p.bold).map((p) => p.text)).toEqual(["3 prompts", "1 shared tab"]);
  });

  it("says so when there are no prompts, or nothing at all", () => {
    expect(saySummary(summarise([moved(at(30, 9))]), NOW).map((p) => p.text).join("")).toBe("No prompts yet. Last active yesterday, 9:00 AM.");
    expect(saySummary(summarise([]), NOW)).toEqual([{ bold: false, text: "Nothing recorded yet." }]);
  });
});

describe("recordings", () => {
  const events = [
    ev("session_started", at(30, 9), { block: null, session: "s1" }),
    moved(at(30, 9, 10), { session: "s1", block: "d", title: "Draft" }),
    ev("block_renamed", at(30, 9, 20), { session: "s1", block: "d", title: "Draft", detail: { from: "Draft", to: "Essay" } }),
    prompt(at(30, 9, 41), "Help me", { session: "s1" }),
    ev("session_started", at(31, 14), { block: null, session: "s2", student: "bo" }),
    moved(at(31, 14, 0, 20), { session: "s2", student: "bo", title: "Plan" }),
  ];

  it("are one per session, the newest first, with what was worked on by its latest name", () => {
    const recs = recordings(events);
    expect(recs.map((r) => [r.id, r.studentId, r.items, r.prompts])).toEqual([
      ["s2", "bo", ["Plan"], 0],
      ["s1", "ada", ["Essay", "Claude"], 1],
    ]);
    expect(minutes(recs[1])).toBe(41);
    // Under a minute is still a minute.
    expect(minutes(recs[0])).toBe(1);
    expect(holds(recs[1])).toBe("1 prompt, 4 actions");
    expect(holds(recs[0])).toBe("No prompts, 2 actions");
    expect(sayRecordings(recs).map((p) => p.text).join("")).toBe("2 recordings, 42 min in total.");
    expect(sayRecordings([])[0].text).toBe("No recordings yet.");
  });

  it("don't count accepting the notice as a sitting", () => {
    const first = [ev("recording_acknowledged", at(30, 8), { block: null, session: "s0" }), ...events];
    expect(recordings(first).map((r) => r.id)).toEqual(["s2", "s1"]);
  });

  it("can be narrowed to those with a prompt, or with what was searched for", () => {
    const recs = recordings(events);
    expect(recordingsShown(recs, { ...all, aiOnly: true }).map((r) => r.id)).toEqual(["s1"]);
    expect(recordingsShown(recs, { ...all, find: "plan" }).map((r) => r.id)).toEqual(["s2"]);
    expect(recordingsShown(recs, { ...all, find: "help me" }).map((r) => r.id)).toEqual(["s1"]);
  });

  it("say when they ran without repeating AM or PM", () => {
    expect(saySpan(at(31, 14, 10), at(31, 15, 4))).toBe("2:10 to 3:04 PM");
    expect(saySpan(at(31, 11, 50), at(31, 12, 10))).toBe("11:50 AM to 12:10 PM");
    expect(saySpan(at(31, 9, 0, 1), at(31, 9, 0, 40))).toBe("9:00 AM");
  });
});

describe("what happened after a prompt", () => {
  it("is the student's next three rows that day, the same thing done again counted once", () => {
    const rows = buildRows([
      moved(at(31, 8)),
      prompt(at(31, 9), "Why?"), reply(at(31, 9, 0, 5), "Because"),
      moved(at(31, 9, 1), { student: "bo" }),
      ev("doc_edited", at(31, 9, 2), { detail: { delta: 1, chars: 1 } }),
      ev("doc_edited", at(31, 9, 3), { detail: { delta: 1, chars: 2 } }),
      moved(at(31, 9, 4)),
      prompt(at(31, 9, 5), "And then?"),
      moved(at(31, 9, 6)),
    ]);
    const asked = rows.find((r) => r.k === "prompt")!;
    expect(nextAfter(rows, asked).map(sayAct)).toEqual(["Edited the doc, 2 times", "Moved on canvas", "Sent a prompt"]);
  });

  it("is nothing when the day ended there", () => {
    const rows = buildRows([prompt(at(30, 23), "Last thing"), moved(at(31, 8))]);
    expect(nextAfter(rows, rows[0])).toEqual([]);
  });
});

describe("an export", () => {
  const events = [
    moved(at(20, 9)),
    prompt(at(25, 9), "Old"), reply(at(25, 9, 1), "Older reply"),
    prompt(at(31, 9), "=SUM(A1)"), reply(at(31, 9, 1), "Short", { message: 9 }),
    ev("share_started", at(31, 10), { block: "t", title: "My Claude tab", detail: { share: "s" } }),
    ev("share_stopped", at(31, 10, 5), { block: "t", title: "My Claude tab", detail: { share: "s", pictures: 4, seconds: 300 } }),
    moved(at(31, 11), { student: "bo" }),
  ];
  const rows = buildRows(events);

  it("holds AI use only unless everything is asked for, over the days asked for", () => {
    expect(exportRows(rows, { all: false, days: 0 }, NOW).map((r) => r.k)).toEqual(["prompt", "prompt", "tab"]);
    expect(exportRows(rows, { all: true, days: 0 }, NOW)).toHaveLength(5);
    expect(exportRows(rows, { all: true, days: 1 }, NOW).map((r) => r.k)).toEqual(["prompt", "tab", "act"]);
    expect(exportRows(rows, { all: false, days: 7 }, NOW)).toHaveLength(3);
    expect(exportRows(rows, { all: false, days: 6 }, NOW)).toHaveLength(2);
  });

  it("says what it is about to hold", () => {
    expect(sayExport(exportRows(rows, { all: true, days: 0 }, NOW))).toEqual({ what: "2 prompts, 1 shared tab, 2 other actions", students: 2 });
    expect(sayExport(exportRows(rows, { all: false, days: 1 }, NOW))).toEqual({ what: "1 prompt, 1 shared tab", students: 1 });
  });

  it("is a spreadsheet file with one line a row, the prompt beside its reply", () => {
    const whole = buildRows(events, new Map([[9, { id: 9, content: "Said \"no\",\nthen yes" } as AiMessage]]));
    const csv = toCsv(exportRows(whole, { all: false, days: 1 }, NOW), names);
    expect(csv.startsWith("\ufeffDate,Time,Team,Student,Action,Item,Prompt,Claude’s reply,Pictures\r\n")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[1]).toBe(`2026-12-31,09:00,Team 1,Ada Lovelace,Sent a prompt,Claude,'=SUM(A1),"Said ""no"",\nthen yes",`);
    expect(lines[2]).toBe("2026-12-31,10:00,Team 1,Ada Lovelace,Shared a Claude tab,My Claude tab,,,4");
  });

  it("never lets what a student wrote run as a formula", () => {
    for (const bad of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"]) expect(csvCell(bad).replace(/^"/, "").startsWith("'")).toBe(true);
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('a "quoted", thing')).toBe('"a ""quoted"", thing"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(12)).toBe("12");
  });

  it("is named for what it holds, whose it is and the day it was made", () => {
    expect(stamp(NOW)).toEqual(["2026-12-31", "18:00"]);
    expect(csvName(false, "Team 2", NOW)).toBe("AI use - Team 2 - 2026-12-31.csv");
    expect(csvName(true, "Whole class", NOW)).toBe("Ledger - Whole class - 2026-12-31.csv");
    expect(csvName(false, 'A/B: "C"', NOW)).toBe("AI use - A B C - 2026-12-31.csv");
  });
});
