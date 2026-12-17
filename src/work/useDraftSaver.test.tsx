// The draft saver as the workspace uses it: nothing before the last draft is
// known, a draft once typing pauses or after the longest wait, never the same
// text twice, one save at a time, an error shown and not retried until the
// next change, and what's in the box kept on the way off the page.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_MS, MAX_WAIT_MS, saveLine } from "./model";
import { type DraftSaver, useDraftSaver } from "./useDraftSaver";

let root: Root;
let host: HTMLElement;
let saver: DraftSaver;
let save: ReturnType<typeof vi.fn<(body: string) => Promise<number>>>;
let saved: [number, string][];

function Harness(props: {
  start: { n: number; body: string } | null | undefined;
  enabled?: boolean;
}) {
  saver = useDraftSaver({
    start: props.start,
    enabled: props.enabled ?? true,
    save,
    onSaved: (n, body) => saved.push([n, body]),
    // A new function every render, as a caller might pass: must not matter.
    now: () => Date.now(),
  });
  return <span>{saveLine(saver.state, saver.latest)}</span>;
}

const render = (
  start: { n: number; body: string } | null | undefined,
  enabled = true,
) => act(() => root.render(<Harness start={start} enabled={enabled} />));
const type = (t: string) => act(() => saver.onText(t));
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const line = () => host.textContent;

/** A save the test answers by hand. */
function deferred() {
  const calls: {
    body: string;
    resolve: (n: number) => void;
    reject: (e: Error) => void;
  }[] = [];
  save.mockImplementation(
    (body) =>
      new Promise<number>((resolve, reject) =>
        calls.push({ body, resolve, reject }),
      ),
  );
  return calls;
}

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  saved = [];
  let n = 0;
  save = vi.fn(async () => ++n);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("saving drafts", () => {
  it("saves nothing until the last draft is known", async () => {
    render(undefined);
    type("Hello");
    await wait(MAX_WAIT_MS * 2);
    expect(save).not.toHaveBeenCalled();
    render({ n: 3, body: "Hi" });
    type("Hello!");
    await wait(IDLE_MS);
    expect(save.mock.calls.map((c) => c[0])).toEqual(["Hello!"]);
  });

  it("with drafts, doesn't keep what the box held before they were known until it changes", async () => {
    render(undefined);
    type("");
    render({ n: 3, body: "The real answer" });
    await wait(MAX_WAIT_MS * 2);
    expect(save).not.toHaveBeenCalled();
    type("A");
    await wait(IDLE_MS);
    expect(save.mock.calls.map((c) => c[0])).toEqual(["A"]);
  });

  it("with no drafts yet, keeps what the box held as the first", async () => {
    render(undefined);
    type("Handed in before");
    render(null);
    await wait(IDLE_MS);
    expect(save.mock.calls.map((c) => c[0])).toEqual(["Handed in before"]);
  });

  it("doesn't save the text the last draft already has", async () => {
    render({ n: 3, body: "Same" });
    type("Same");
    await wait(MAX_WAIT_MS * 2);
    expect(save).not.toHaveBeenCalled();
    expect(line()).toBe("Saved · draft 3 · every change is kept");
  });

  it("doesn't keep an empty box as a first draft", async () => {
    render(null);
    type("");
    await wait(MAX_WAIT_MS);
    expect(save).not.toHaveBeenCalled();
    expect(line()).toBe("Every change you make is kept as a draft");
  });

  it("waits for a pause in typing", async () => {
    render(null);
    type("a");
    await wait(IDLE_MS - 100);
    type("ab");
    await wait(IDLE_MS - 100);
    expect(save).not.toHaveBeenCalled();
    expect(line()).toBe("Saving…");
    await wait(100);
    expect(save.mock.calls.map((c) => c[0])).toEqual(["ab"]);
    expect(line()).toBe("Saved · draft 1 · every change is kept");
    expect(saved).toEqual([[1, "ab"]]);
  });

  it("stops waiting when the box is typed back to the last draft", async () => {
    render({ n: 2, body: "kept" });
    type("kept!");
    expect(line()).toBe("Saving…");
    type("kept");
    expect(line()).toBe("Saved · draft 2 · every change is kept");
    await wait(MAX_WAIT_MS * 2);
    expect(save).not.toHaveBeenCalled();
  });

  it("saves after the longest wait however fast the typing, and again after the next", async () => {
    render(null);
    for (let t = 0; t < MAX_WAIT_MS * 2 + 1000; t += 1000) {
      type("x".repeat(t / 1000 + 1));
      await wait(1000);
    }
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("saves one at a time, and keeps typing during a save for the next pause", async () => {
    const calls = deferred();
    render(null);
    type("one");
    await wait(IDLE_MS);
    expect(calls.length).toBe(1);
    type("one two");
    await wait(IDLE_MS * 3);
    expect(calls.length).toBe(1); // still waiting on the first
    await act(async () => calls[0].resolve(1));
    expect(calls.length).toBe(1); // the second waits for a pause...
    await wait(IDLE_MS);
    expect(calls.map((c) => c.body)).toEqual(["one", "one two"]); // ...then goes
    await act(async () => calls[1].resolve(2));
    expect(line()).toBe("Saved · draft 2 · every change is kept");
  });

  it("shows an error and tries again only when the box changes", async () => {
    save.mockRejectedValueOnce(
      new Error("That part of the class is switched off just now."),
    );
    render(null);
    type("text");
    await wait(IDLE_MS);
    expect(line()).toBe(
      "Not saved: That part of the class is switched off just now.",
    );
    await wait(MAX_WAIT_MS * 3);
    expect(save).toHaveBeenCalledTimes(1);
    type("text!");
    await wait(IDLE_MS);
    expect(save).toHaveBeenCalledTimes(2);
    expect(line()).toBe("Saved · draft 1 · every change is kept");
  });

  it("saves nothing while switched off (graded work)", async () => {
    render(null, false);
    type("after grading");
    await wait(MAX_WAIT_MS * 2);
    await act(() => saver.flush());
    expect(save).not.toHaveBeenCalled();
  });

  it("keeps what's in the box at once when asked", async () => {
    render(null);
    type("now");
    await act(() => saver.flush());
    expect(save.mock.calls.map((c) => c[0])).toEqual(["now"]);
    await wait(MAX_WAIT_MS);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("a flush during a save keeps the newest text straight after", async () => {
    const calls = deferred();
    render(null);
    type("first");
    await wait(IDLE_MS);
    type("second");
    let done = false;
    const flushed = saver.flush().then(() => (done = true));
    await act(async () => calls[0].resolve(1));
    expect(calls.map((c) => c.body)).toEqual(["first", "second"]);
    expect(done).toBe(false);
    await act(async () => calls[1].resolve(2));
    await act(() => flushed);
    expect(done).toBe(true);
  });

  it("keeps what's in the box when the screen goes", async () => {
    render(null);
    type("unsaved");
    act(() => root.unmount());
    root = createRoot(host);
    expect(save.mock.calls.map((c) => c[0])).toEqual(["unsaved"]);
  });
});
