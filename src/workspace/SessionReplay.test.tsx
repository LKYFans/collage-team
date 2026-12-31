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
// The canvas and the doc are the workspace's own, with tests of their own: here
// they only have to be handed the right moment.
vi.mock("./CanvasView", () => ({
  CanvasView: ({ blocks, body, mark, pointer }: { blocks: { id: string; title: string }[]; body: (b: unknown, at: unknown) => React.ReactNode; mark: string | null; pointer?: boolean }) => (
    <div data-canvas data-pointer={pointer ? "" : undefined}>
      {blocks.map((b) => (
        <section key={b.id} aria-label={b.title} aria-current={mark === b.id || undefined}>
          {body(b, { fresh: false, full: false })}
        </section>
      ))}
    </div>
  ),
}));
vi.mock("./DocBody", () => ({ DocRead: ({ body }: { body: string }) => <div data-doc>{body}</div> }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { SessionReplay } = await import("./SessionReplay");

let box: HTMLDivElement;
let root: Root;
const onBack = vi.fn();
const onNext = vi.fn();
beforeEach(async () => {
  vi.useFakeTimers();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () =>
    root.render(
      <SessionReplay projectId="p" studentId="ada" session="s1" name="Ada Lovelace" asker="Ada" place={{ at: 1, of: 3 }} onNext={onNext} onBack={onBack} />,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const press = (name: string) =>
  act(async () => [...box.querySelectorAll("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name)!.click());
const tick = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const slider = () => box.querySelector<HTMLInputElement>('input[type="range"]')!;
const seek = (to: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider(), to);
    slider().dispatchEvent(new Event("input", { bubbles: true }));
  });
const moment = () => ({
  row: box.querySelector('[aria-current="step"] b')?.textContent,
  at: slider().value,
  where: box.querySelector("output")?.textContent,
  doc: box.querySelector("[data-doc]")?.textContent ?? null,
  marked: box.querySelector("[data-canvas] [aria-current]")?.getAttribute("aria-label") ?? null,
});

describe("a recording played back", () => {
  it("says whose it is, what it holds and which of the list it is", () => {
    expect(box.querySelector("h2")?.textContent).toBe("Ada Lovelace");
    expect(box.querySelector(".wk-ti p")?.textContent).toMatch(/\. 1 prompt, 7 actions\.$/);
    expect(box.textContent).toContain("Recording 1 of 3");
    const turn = (name: string) => [...box.querySelectorAll("button")].find((b) => b.textContent === name)!;
    expect(turn("Previous").disabled).toBe(true);
    expect(turn("Next").disabled).toBe(false);
    expect(box.querySelector("[data-canvas]")?.hasAttribute("data-pointer")).toBe(true);
  });

  it("jumps to a row from the list or the slider, to the same moment each way", async () => {
    expect(moment()).toMatchObject({ at: "0", where: "1 of 7", doc: null, marked: null });
    await seek("2");
    expect(moment()).toEqual({ at: "2", where: "3 of 7", doc: "Hello", row: "Edited the doc", marked: "Doc 1" });
    await act(async () => box.querySelectorAll<HTMLButtonElement>("aside li button")[3].click());
    expect(moment()).toMatchObject({ at: "3", doc: "Hello again" });
    await seek("5");
    expect(moment()).toMatchObject({ row: "Sent a prompt", marked: "Claude chat 1" });
  });

  it("marks each prompt above the slider", () => {
    const marks = [...box.querySelectorAll<HTMLElement>(".lg-trk i")];
    expect(marks.map((m) => m.style.getPropertyValue("--p"))).toEqual([String(5 / 6)]);
  });

  it("plays, goes round the speeds, pauses, stops at the end and starts over from there", async () => {
    await press("Play");
    await tick(1000);
    expect(slider().value).toBe("1");
    await press("Playback speed");
    expect(box.querySelector('[aria-label="Playback speed"]')?.textContent).toBe("2×");
    await press("Playback speed");
    await tick(250);
    expect(slider().value).toBe("2");
    await press("Pause");
    await tick(10_000);
    expect(slider().value).toBe("2");
    await press("Play");
    for (let i = 0; i < 4; i++) await tick(250);
    expect(slider().value).toBe("6");
    // Every message there was by then, and the button back to Play.
    expect([...box.querySelectorAll(".wk-msg div, [role=log] article div")].map((d) => d.textContent)).toContain("Yo");
    await press("Play");
    expect(slider().value).toBe("0");
    await press("Playback speed");
    expect(box.querySelector('[aria-label="Playback speed"]')?.textContent).toBe("1×");
  });

  it("goes back, and on to the next recording", async () => {
    await press("Next");
    expect(onNext).toHaveBeenCalled();
    await press("Back to recordings");
    expect(onBack).toHaveBeenCalled();
  });
});
