// A Claude chat on the canvas: the list is what was recorded, and a prompt that
// fails is never lost.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiMessage, Block } from "./types";

const said = (id: number, content: string): AiMessage => ({
  id, block_id: "c1", role: id % 2 ? "user" : "assistant", content, model: id % 2 ? null : "m", created_at: "",
});
let recorded: AiMessage[];
const loadMessages = vi.fn(async (_id: string, after = 0) => recorded.filter((m) => m.id > after));
const sendPrompt = vi.fn<(r: { prompt: string }) => Promise<AiMessage[]>>();
vi.mock("./data", () => ({ loadMessages }));
vi.mock("./chatClient", () => ({ sendPrompt }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { ChatBody } = await import("./ChatBody");

const block = { id: "c1", kind: "chat", title: "Claude chat 1", body: "", updated_at: "1" } as Block;
let box: HTMLDivElement;
let root: Root;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r))));
const show = async (over: Partial<Parameters<typeof ChatBody>[0]> = {}) => {
  await act(async () => root.render(<ChatBody block={block} fresh={false} asker="You" session={() => "sitting"} {...over} />));
  await settle();
};
const list = () => [...box.querySelectorAll(".wk-msg")].map((m) => `${m.querySelector("h3")!.textContent}: ${m.querySelector("div")!.textContent}`);
const field = () => box.querySelector("textarea")!;
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (key: string, over: KeyboardEventInit = {}) =>
  act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...over })));

beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  recorded = [said(1, "Hi"), said(2, "Hello.")];
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

describe("a Claude chat", () => {
  it("sends on Enter, not on Shift+Enter or while a word is being composed", async () => {
    await show();
    let answer!: (m: AiMessage[]) => void;
    sendPrompt.mockReturnValue(new Promise((r) => (answer = r)));
    await type("How long?");
    await press("Enter", { shiftKey: true });
    await press("Enter", { isComposing: true });
    expect(sendPrompt).not.toHaveBeenCalled();
    await press("Enter");
    expect(sendPrompt).toHaveBeenCalledWith({ blockId: "c1", session: "sitting", prompt: "How long?" });
    expect(list()).toEqual(["You: Hi", "Claude: Hello.", "You: How long?"]);
    expect(box.textContent).toContain("Claude is answering…");
    // One at a time: the next prompt can be typed, not sent.
    await type("And?");
    await press("Enter");
    expect(sendPrompt).toHaveBeenCalledTimes(1);
    await act(async () => answer([said(3, "How long?"), said(4, "80 cm.")]));
    expect(list()).toEqual(["You: Hi", "Claude: Hello.", "You: How long?", "Claude: 80 cm."]);
    expect(field().value).toBe("And?");
  });

  it("puts a prompt that failed back in the box, with why", async () => {
    await show();
    sendPrompt.mockRejectedValue(new Error("Claude is busy right now. Try again in a minute."));
    await type("How long?");
    await press("Enter");
    await settle();
    expect(box.querySelector('[role="alert"]')!.textContent).toBe("Claude is busy right now. Try again in a minute.");
    expect(field().value).toBe("How long?");
    expect(list()).toHaveLength(2);
  });

  it("finds the reply when only the connection failed", async () => {
    await show();
    sendPrompt.mockImplementation(async () => {
      recorded.push(said(3, "How long?"), said(4, "80 cm."));
      throw new Error("Couldn't reach the server.");
    });
    await type("How long?");
    await press("Enter");
    await settle();
    expect(list().at(-1)).toBe("Claude: 80 cm.");
    expect(field().value).toBe("");
    expect(box.querySelector('[role="alert"]')).toBeNull();
  });

  it("is only to read on a teammate's canvas, and follows along", async () => {
    await show({ asker: "Ada", session: undefined });
    expect(box.querySelector("textarea, button")).toBeNull();
    recorded.push(said(3, "How long?"), said(4, "80 cm."));
    await show({ asker: "Ada", session: undefined, block: { ...block, updated_at: "2" } });
    expect(list()).toEqual(["Ada: Hi", "Claude: Hello.", "Ada: How long?", "Claude: 80 cm."]);
    expect(loadMessages).toHaveBeenLastCalledWith("c1", 2);
  });
});
