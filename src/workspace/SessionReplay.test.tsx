// A session played back: the canvas, the highlighted row and the slider are
// always the same moment, however it was reached.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLedgerRow } from "./ledger";
import type { Step } from "./replay";
import type { AiMessage } from "./types";

const row = (id: number, block: "d" | "c" | null, kind: string, detail: Record<string, unknown> = {}, over: { text?: string; message?: number } = {}): Step => ({
  event: readLedgerRow({
    id, occurred_at: `2026-10-05T14:00:0${id}Z`, student_id: "ada", team_id: null, team_name: null, block_id: block,
    block_title: block && { d: "Doc 1", c: "Claude chat 1" }[block], session_id: "s1", kind, detail, message_id: over.message ?? null,
  }),
  text: over.text ?? null,
});
const said = (id: number, role: "user" | "assistant", content: string) => [id, { id, role, content } as AiMessage] as const;
const loadSession = vi.fn(async () => ({
  steps: [
    row(1, null, "session_started"),
    row(2, "d", "block_added", { block: "doc", x: 0, y: 0, w: 400, h: 300 }),
    row(3, "d", "doc_edited", { delta: 5, chars: 5 }, { text: "Hello" }),
    row(4, "d", "doc_edited", { delta: 6, chars: 11 }, { text: "Hello again" }),
    row(5, "c", "block_added", { block: "chat", x: 500, y: 0, w: 400, h: 300 }),
    row(6, "c", "prompt_sent", { excerpt: "Hi", chars: 2 }, { message: 7 }),
    row(7, "c", "ai_replied", { excerpt: "Yo", chars: 2, model: "m" }, { message: 8 }),
  ],
  messages: new Map([said(7, "user", "Hi"), said(8, "assistant", "Yo")]),
  shots: [],
}));
vi.mock("./data", () => ({ loadSession }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
const { SessionReplay } = await import("./SessionReplay");

let box: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  vi.useFakeTimers();
  // The canvas draws nothing until it has a size, and a test page has none.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () =>
    root.render(<SessionReplay projectId="p" studentId="ada" session="s1" title="Ada" asker="Ada" button="b" onBack={() => undefined} />),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const press = (name: string) =>
  act(async () => [...box.querySelectorAll("button")].find((b) => b.textContent === name)!.click());
const tick = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const slider = () => box.querySelector<HTMLInputElement>('input[type="range"]')!;
const moment = () => ({
  row: box.querySelector('[aria-current="step"]')?.textContent?.replace(/^.*[AP]M/, ""),
  at: slider().value,
  doc: box.querySelector("textarea")?.value ?? null,
});

describe("a session played back", () => {
  it("steps, and jumps to a row from the list or the slider, to the same moment each way", async () => {
    expect(moment()).toMatchObject({ at: "0", doc: null });
    await press("Next");
    await press("Next");
    expect(moment()).toEqual({ at: "2", doc: "Hello", row: "Doc 1Edited the doc: 5 characters added, 5 in all" });
    await press("Previous");
    expect(moment()).toMatchObject({ at: "1", doc: "" });
    await act(async () => box.querySelectorAll<HTMLButtonElement>(".wk-rows button")[3].click());
    expect(moment()).toMatchObject({ at: "3", doc: "Hello again" });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider(), "2");
      slider().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(moment()).toMatchObject({ at: "2", doc: "Hello" });
  });

  it("plays at the speed picked, pauses, stops at the end and starts over from there", async () => {
    await press("Play");
    await tick(1000);
    expect(slider().value).toBe("1");
    await press("4×");
    await tick(250);
    expect(slider().value).toBe("2");
    await press("Pause");
    await tick(10_000);
    expect(slider().value).toBe("2");
    await press("Play");
    for (let i = 0; i < 4; i++) await tick(250);
    expect(slider().value).toBe("6");
    // Every message there was by then, and the button back to Play.
    expect([...box.querySelectorAll(".wk-msg div")].map((d) => d.textContent)).toEqual(["Hi", "Yo"]);
    await press("Play");
    expect(slider().value).toBe("0");
  });

  it("changes nothing on the canvas it shows", () => {
    expect(box.querySelector('[aria-label="Add to the canvas"]')).toBeNull();
    expect([...box.querySelectorAll("textarea")].every((t) => t.readOnly)).toBe(true);
  });
});
