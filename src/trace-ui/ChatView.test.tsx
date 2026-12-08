// @vitest-environment jsdom
// The shared chat view (claude.ai style) on its own: who said what, what a
// redacted message shows, and that Redact exists only where the screen allows it.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatThread } from "@/trace";
import { ChatColumn, ChatMessages } from "./ChatView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const thread: ChatThread = {
  id: "c1",
  title: "Red-team prep",
  authorId: "ba",
  startedAt: "2027-02-22T10:14:00Z",
  lastMessageAt: "2027-02-22T10:22:00Z",
  messageCount: 3,
  captureCount: 1,
  redactedCount: 1,
  sourceIds: [],
  integrity: "unchanged",
  parts: [
    {
      capturedAt: "2027-02-22T10:30:00Z",
      via: "export_upload",
      messages: [
        { id: "m1", role: "student", at: "2027-02-22T10:14:00Z", text: "What will they attack?", redactedAt: null },
        { id: "m2", role: "claude", at: "2027-02-22T10:15:00Z", text: "The definition.", redactedAt: null },
        { id: "m3", role: "student", at: "2027-02-22T10:21:00Z", text: null, redactedAt: "2027-02-22T11:00:00Z" },
      ],
    },
  ],
};

async function show(props: Partial<Parameters<typeof ChatMessages>[0]> = {}) {
  await act(async () =>
    root.render(
      <ChatColumn label="Red-team prep">
        <ChatMessages
          thread={thread}
          student={{ name: "Bilal A.", own: false }}
          uploadLabel={(u) => `Upload ${u.index}`}
          redactedText={() => "Redacted by student on Mon 22 Feb."}
          endNote="That’s everything recorded so far."
          {...props}
        />
      </ChatColumn>,
    ),
  );
}
const msgs = () => [...host.querySelectorAll(".tu-msg")];

describe("the shared chat view", () => {
  it("puts the student on the right and Claude as text, and says who said each one", async () => {
    await show();
    expect(host.querySelector("article")?.getAttribute("aria-label")).toBe("Red-team prep");
    const [mine, claude, gone] = msgs();
    expect(mine.className).toContain("you");
    expect(claude.className).toContain("claude");
    expect(mine.textContent).toMatch(/^Bilal A\. said: What will they attack\?/);
    expect(claude.textContent).toMatch(/^Claude said: The definition\./);
    // On a staff screen the student's name is under their message too.
    expect(mine.querySelector(".when")?.textContent).toMatch(/^Bilal A\. · /);
    expect(gone.className).toContain("redacted");
    expect(gone.textContent).toContain("Redacted by student on Mon 22 Feb.");
    expect(host.textContent).toContain("Upload 1");
  });

  it("has no control at all without onRedact (staff), and nothing shaped like a box to type into", async () => {
    // Even handed a claude.ai address, a staff screen gets no link and no message-box bar.
    await show({ continueUrl: "https://claude.ai/chat/x" });
    expect(host.querySelectorAll("button, a, input, textarea, select, [contenteditable], [role=textbox]").length).toBe(0);
    expect(host.querySelector(".tu-replywrap, .tu-reply")).toBeNull();
    // The end note is the chat's last line, as plain text after the last message.
    const end = host.querySelector(".tu-end");
    expect(end?.textContent).toBe("That’s everything recorded so far.");
    expect(host.querySelector(".tu-msgs")?.nextElementSibling).toBe(end);
  });

  it("on the student's own screen, keeps the end note plain when there is no claude.ai link", async () => {
    await show({ student: { name: "You", own: true }, onRedact: vi.fn(async () => true) });
    expect(host.querySelector(".tu-replywrap")).toBeNull();
    expect(host.querySelector(".tu-end")?.textContent).toBe("That’s everything recorded so far.");
  });

  it("redacts only after the student confirms, and only messages that still have text", async () => {
    const onRedact = vi.fn(async () => true);
    await show({ student: { name: "You", own: true }, onRedact, continueUrl: "https://claude.ai/chat/x" });
    const asks = [...host.querySelectorAll<HTMLButtonElement>("button.tu-act")];
    expect(asks.map((b) => b.getAttribute("aria-label"))).toEqual(["Redact your message from 10:14", "Redact Claude’s message from 10:15"]);
    expect(msgs()[0].querySelector(".when")?.textContent).not.toContain("You");
    await act(async () => asks[0].click());
    const confirm = host.querySelector('[aria-label="Confirm redaction"]')!;
    expect(confirm.textContent).toContain("You can’t undo this.");
    expect(onRedact).not.toHaveBeenCalled();
    await act(async () => [...confirm.querySelectorAll("button")].find((b) => b.textContent === "Redact")!.click());
    expect(onRedact).toHaveBeenCalledWith(expect.objectContaining({ id: "m1" }));
    expect(host.querySelector('[aria-label="Confirm redaction"]')).toBeNull();
    // With a link, the bar where claude.ai's message box is says where the chat goes on.
    const bar = host.querySelector(".tu-replywrap .tu-reply");
    expect(bar?.textContent).toContain("That’s everything recorded so far.");
    expect(bar?.querySelector<HTMLAnchorElement>("a.tu-continue")?.href).toBe("https://claude.ai/chat/x");
    expect(bar?.querySelector("input, textarea, [contenteditable], [role=textbox]")).toBeNull();
    expect(host.querySelector(".tu-end")).toBeNull();
  });
});
