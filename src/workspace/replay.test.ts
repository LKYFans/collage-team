// A canvas rebuilt from ledger rows: the same place, words and messages at every
// moment as the student had, from nothing but the rows.

import { describe, expect, it } from "vitest";
import { readLedgerRow } from "./ledger";
import { EMPTY, textsToRead, rebuild, replay, stops, waitAfter, type ReplayBlock, type Step } from "./replay";

let clock = 0;
/** The next row, a second after the last. */
function step(kind: string, block: string | null, detail: Record<string, unknown> = {}, over: { text?: string; session?: string; message?: number; title?: string } = {}): Step {
  clock += 1;
  const event = readLedgerRow({
    id: clock, occurred_at: new Date(Date.UTC(2026, 9, 5, 14, 0, clock)).toISOString(), student_id: "ada", team_id: null, team_name: null,
    block_id: block, block_title: over.title ?? block, session_id: over.session ?? "s1", kind, detail, message_id: over.message ?? null,
  });
  return { event, text: over.text ?? null };
}
const added = (id: string, block: string, over = {}) => step("block_added", id, { block, x: 0, y: 0, w: 400, h: 300 }, over);
const wrote = (id: string, text: string, over = {}) => step("doc_edited", id, { delta: 1, chars: text.length }, { text, ...over });
const only = (canvas: ReplayBlock[]) => {
  expect(canvas).toHaveLength(1);
  return canvas[0];
};

describe("a canvas, rebuilt", () => {
  it("puts each block where it was, with its name, its size and its words", () => {
    const doc = only(rebuild(EMPTY, [
      step("session_started", null),
      added("d", "doc", { title: "Doc 1" }),
      wrote("d", "One"),
      step("block_moved", "d", { x: 50, y: -60 }),
      step("block_resized", "d", { w: 500, h: 310 }),
      step("block_renamed", "d", { from: "Doc 1", to: "Report" }),
      wrote("d", "One two"),
    ]));
    expect(doc).toMatchObject({ id: "d", kind: "doc", x: 50, y: -60, w: 500, h: 310, title: "Report", body: "One two", textLost: false });
  });

  it("sets a link and follows a chat a message at a time", () => {
    const canvas = rebuild(EMPTY, [
      added("l", "link"),
      step("link_set", "l", { url: "https://a.test/" }),
      added("c", "chat"),
      step("prompt_sent", "c", { excerpt: "Hi", chars: 2 }, { message: 7 }),
    ]);
    expect(canvas.map((b) => [b.id, b.body, b.messages])).toEqual([["l", "https://a.test/", []], ["c", "", [7]]]);
    const [, chat] = rebuild(canvas, [step("ai_replied", "c", { excerpt: "Yo", chars: 2, model: "m" }, { message: 8 })]);
    expect(chat.messages).toEqual([7, 8]);
  });

  it("puts a copied block on with the words it came with, and whose they were", () => {
    const from = { block: "doc", x: 424, y: 5, w: 300, h: 200, title: "Report", source: "b9", from: "Bo Diaz" };
    const copy = only(rebuild(EMPTY, [step("canvas_shared", null, { student: "cy", name: "Cy" }), step("block_copied", "d", from, { text: "His words" })]));
    expect(copy).toMatchObject({ id: "d", kind: "doc", x: 424, y: 5, w: 300, h: 200, title: "Report", body: "His words", copied_from_name: "Bo Diaz", textLost: false });
    expect(only(rebuild([copy], [wrote("d", "His words, and mine")]))).toMatchObject({ body: "His words, and mine", copied_from_name: "Bo Diaz" });
  });

  it("takes a removed block away, and changes nothing for a row about one that isn't there", () => {
    expect(rebuild(EMPTY, [added("n", "note"), step("block_removed", "n"), step("block_moved", "n", { x: 1, y: 1 })])).toEqual([]);
  });

  it("puts a removed block back as it was, where its row says", () => {
    const doc = only(rebuild(EMPTY, [
      added("d", "doc", { title: "Report" }),
      wrote("d", "Kept"),
      step("block_removed", "d"),
      step("block_restored", "d", { block: "doc", x: 30, y: 40, w: 400, h: 300 }),
    ]));
    expect(doc).toMatchObject({ id: "d", title: "Report", body: "Kept", x: 30, y: 40, textLost: false });
    // Removed before the rows that were read: it is back, but what it said isn't known.
    const late = only(rebuild(EMPTY, [step("block_restored", "n", { block: "note", x: 0, y: 0, w: 200, h: 200 }, { title: "Note" })]));
    expect(late).toMatchObject({ id: "n", kind: "note", title: "Note", textLost: true });
  });

  it("draws a stroke from the line on its own row", () => {
    const ink = only(rebuild(EMPTY, [step("block_added", "i", { block: "ink", x: 5, y: 6, w: 20, h: 9, path: "M0 0 L20 9" }, { title: "Drawing" })]));
    expect(ink).toMatchObject({ kind: "ink", x: 5, y: 6, w: 20, h: 9, body: "M0 0 L20 9" });
  });

  it("puts the block last worked on in front, and leaves it there when a reply lands on another", () => {
    const front = (canvas: ReplayBlock[]) => [...canvas].sort((a, b) => b.z - a.z)[0].id;
    let canvas = rebuild(EMPTY, [added("c", "chat"), added("d", "doc")]);
    expect(front(canvas)).toBe("d");
    canvas = rebuild(canvas, [step("prompt_sent", "c", { excerpt: "", chars: 1 }, { message: 1 })]);
    expect(front(canvas)).toBe("c");
    canvas = rebuild(canvas, [step("block_opened", "d"), step("ai_replied", "c", { excerpt: "", chars: 1, model: "m" }, { message: 2 })]);
    expect(front(canvas)).toBe("d");
  });

  it("says when an edit's words weren't kept, until an edit that has them", () => {
    const unknown = rebuild(EMPTY, [added("d", "doc"), step("doc_edited", "d", { delta: 3, chars: 3 })]);
    expect(only(unknown).textLost).toBe(true);
    expect(only(rebuild(unknown, [wrote("d", "One")]))).toMatchObject({ textLost: false, body: "One" });
    // An emptied doc is a kept text, not a missing one.
    expect(only(rebuild(unknown, [wrote("d", "")])).textLost).toBe(false);
  });

  it("leaves the canvas it started from as it was, so any moment can be gone back to", () => {
    const before = rebuild(EMPTY, [added("d", "doc"), wrote("d", "One")]);
    const kept = structuredClone(before);
    rebuild(before, [wrote("d", "Two"), step("block_removed", "d")]);
    expect(before).toEqual(kept);
  });
});

describe("one session", () => {
  const steps = [
    step("recording_acknowledged", null, {}, { session: "notice" }),
    added("d", "doc"),
    wrote("d", "One"),
    wrote("d", "One two"),
    step("session_started", null, {}, { session: "s2" }),
    wrote("d", "One two three", { session: "s2" }),
    // The first session's tab was still open.
    step("block_moved", "d", { x: 9, y: 9 }),
    step("block_renamed", "d", { from: "d", to: "Report" }, { session: "s2" }),
  ];

  it("starts from what was there, and steps through its own rows only", () => {
    const { rows, canvases } = replay(steps, "s2");
    expect(rows.map((r) => r.kind)).toEqual(["session_started", "doc_edited", "block_renamed"]);
    expect(canvases.map((c) => [only(c).body, only(c).x, only(c).title])).toEqual([
      ["One two", 0, "d"],
      ["One two three", 0, "d"],
      ["One two three", 9, "Report"],
    ]);
    expect(replay(steps, "nobody")).toEqual({ rows: [], canvases: [] });
  });

  it("needs the words of its own edits, and of each block's last one before it", () => {
    const [, , , second, , third] = steps.map((s) => s.event.id);
    expect(textsToRead(steps.map((s) => s.event), "s2")).toEqual([second, third]);
    // A copy never typed in since has its words on the copy's own row.
    const copy = step("block_copied", "e", { block: "note", x: 0, y: 0, w: 300, h: 200, title: "N", source: "b9", from: "Bo" });
    expect(textsToRead([copy, ...steps].map((s) => s.event), "s2")).toEqual([copy.event.id, second, third]);
  });
});

describe("the pictures of a shared tab", () => {
  const at = (s: number) => new Date(Date.UTC(2026, 9, 5, 15, 0, s)).toISOString();
  const row = (s: number) => ({ ...step("share_started", "t", { share: "sh" }).event, at: at(s) });
  const shot = (id: string, s: number) => ({ id, block_id: "t", taken_at: at(s), path: "", width: 1280, height: 720 });

  it("are stops between the rows, each under the last thing done", () => {
    const got = stops([row(10), row(20), row(30)], [shot("before", 5), shot("a", 12), shot("b", 15), shot("c", 20), shot("d", 40)]);
    expect(got.map((s) => [s.row, s.shot?.id ?? null])).toEqual([
      [0, null], [0, "a"], [0, "b"], [1, null], [1, "c"], [2, null], [2, "d"],
    ]);
  });

  it("leave a session without any as its rows", () => {
    expect(stops([row(1), row(1), row(2)], []).map((s) => s.row)).toEqual([0, 1, 2]);
  });
});

describe("how long a row is shown for", () => {
  it("is as long as it took, but never too quick to see or too slow to wait for", () => {
    const at = (ms: number) => ({ at: new Date(ms).toISOString() }) as Step["event"];
    expect(waitAfter(at(0), at(1500))).toBe(1500);
    expect(waitAfter(at(0), at(0))).toBe(400);
    expect(waitAfter(at(0), at(3_600_000))).toBe(3000);
  });
});
