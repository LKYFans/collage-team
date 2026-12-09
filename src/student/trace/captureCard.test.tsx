// Collage Capture on the Add chats screen, with a stand-in for the extension
// answering on the page's "collage-capture" message channel (as its bridge
// does) and the fixture record. Linking, reviewing what it found, and what
// saving records and tells it.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseClaudeExport, type CaptureLink, type CaptureLinkStatus, type ExtensionStatus, type NormalizedConversation } from "@/trace";
import { fixtureStore } from "@/trace/fixture";
import { createFixtureTraceData } from "@/trace/fixtureAdapter";
import { createFixtureCapture } from "@/trace/fixtureCapture";
import { DEMO, DEMO_EXPORT_FILE_NAME, DEMO_TEAM_PROJECT, demoExportZip } from "./testing/demoExport";
import { TraceImport } from "./TraceImport";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BILAL = { role: "student" as const, personId: "ba" };
const ACCOUNT = "auth-user-ba";
const CHANNEL = "collage-capture";
const demo = () => parseClaudeExport(demoExportZip(), DEMO_EXPORT_FILE_NAME).conversations;
const pick = (...ids: string[]) => demo().filter((c) => ids.includes(c.claude_conversation_id));

let host: HTMLDivElement;
let root: Root;
let stopExtension: (() => void) | null = null;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  stopExtension?.();
  stopExtension = null;
  vi.restoreAllMocks();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  });
const text = () => host.textContent ?? "";
const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const button = (label: string | RegExp) => {
  const b = [...host.querySelectorAll("button")].find((x) => (typeof label === "string" ? x.textContent?.trim() === label : label.test(x.textContent ?? "")));
  expect(b, `button ${label}`).toBeTruthy();
  return b!;
};
async function click(el: Element) {
  await act(async () => (el as HTMLElement).click());
  await settle();
}
const box = (title: string) => host.querySelector<HTMLInputElement>(`input[aria-label="Include “${title}”"]`)!;

/** The extension's bridge, as the page sees it. */
function fakeExtension(opts: { userId: string; email?: string; waiting: NormalizedConversation[] }) {
  const waiting = new Map(opts.waiting.map((c) => [c.claude_conversation_id, c]));
  const decided: string[][] = [];
  const asked: { type: string; payload: unknown }[] = [];
  const status = (): ExtensionStatus => ({
    version: "0.1.0",
    linked: true,
    userId: opts.userId,
    email: opts.email ?? "ba@example.ac.uk",
    lastScan: { at: "2026-12-08T10:00:00Z", trigger: "Every few hours", counts: { chats_seen: 12, waiting: waiting.size }, problem: null },
    scanning: false,
    waitingCount: waiting.size,
    heldPersonal: 0,
    nextScanAt: null,
    settings: { auto_include_project: false, claude_project_id: DEMO_TEAM_PROJECT, claude_project_name: "MG486 Group 4" },
  });
  const answer = (id: string, a: unknown) =>
    window.dispatchEvent(new MessageEvent("message", { data: { channel: CHANNEL, direction: "to-page", id, answer: a }, origin: window.location.origin, source: window }));
  const onMessage = (event: MessageEvent) => {
    const msg = event.data as { channel?: string; direction?: string; id: string; type: string; payload: { user_id?: string; ids?: string[] } } | null;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== "to-extension") return;
    asked.push({ type: msg.type, payload: msg.payload });
    if (msg.type === "status" || msg.type === "scan") return answer(msg.id, { ok: true, data: status() });
    if (msg.type === "waiting") {
      if (msg.payload.user_id !== opts.userId) return answer(msg.id, { ok: false, error: "Collage Capture is linked to another account." });
      return answer(msg.id, {
        ok: true,
        data: {
          user_id: opts.userId,
          conversations: [...waiting.values()].map((conversation) => ({ conversation, held_personal: false, needs_check: null, found_at: "2026-12-08T10:00:00Z" })),
          projects: [{ claude_project_id: DEMO_TEAM_PROJECT, name: "MG486 Group 4" }],
          claude_project_id: DEMO_TEAM_PROJECT,
        },
      });
    }
    if (msg.type === "decided") {
      decided.push([...(msg.payload.ids ?? [])].sort());
      for (const id of msg.payload.ids ?? []) waiting.delete(id);
      return answer(msg.id, { ok: true, data: status() });
    }
  };
  window.addEventListener("message", onMessage);
  stopExtension = () => window.removeEventListener("message", onMessage);
  return { decided, asked };
}

function fakeLink(status: CaptureLinkStatus | null = null): CaptureLink {
  return {
    accountId: vi.fn(async () => ACCOUNT),
    statusOf: vi.fn(async () => (status ? [status] : [])),
    newLinkCode: vi.fn(async () => ({ code: "K7QP-M2XD", expiresAt: "2026-12-08T10:10:00Z" })),
    requestScan: vi.fn(async () => "2026-12-08T10:01:00Z"),
    unlink: vi.fn(async () => undefined),
  };
}

async function screen(capture = createFixtureCapture(BILAL), link = fakeLink()) {
  await act(async () => root.render(<TraceImport capture={capture} link={link} studentId="ba" onOpenChats={vi.fn()} onBack={vi.fn()} />));
  // detectExtension waits up to 1.2 s for an answer when there is no extension.
  await act(async () => new Promise((r) => setTimeout(r, 1300)));
  await settle();
}

describe("[A7-ui] Collage Capture on Add chats", () => {
  it("not linked: says how, and gives a one-time link code with this Collage's address", async () => {
    const link = fakeLink();
    await screen(undefined, link);
    expect(text()).toContain("Nothing it finds goes on your record until you tick it here.");
    expect(byTestId("capture-origin")?.textContent).toBe(window.location.origin);
    await click(button("Get a link code"));
    expect(link.newLinkCode).toHaveBeenCalledTimes(1);
    expect(byTestId("capture-code")?.textContent).toBe("K7QP-M2XD");
    expect(text()).toContain("It works once, for 10 minutes.");
  });

  it("reviews the chats it found like an export: only ticked chats are recorded, and the extension is told they are decided", async () => {
    const store = fixtureStore();
    const capture = createFixtureCapture(BILAL, { store });
    const include = vi.spyOn(capture, "includeChats");
    const ext = fakeExtension({ userId: ACCOUNT, waiting: pick(DEMO.zendesk, DEMO.visa, DEMO.whiteboard) });
    await screen(capture);

    expect(byTestId("capture-linked")?.textContent).toContain("Linked in this browser.");
    expect(byTestId("capture-linked")?.textContent).toContain("12 chats checked, 3 waiting for a decision");
    await click(button("Review 3 waiting chats"));
    expect(ext.asked.find((a) => a.type === "waiting")?.payload).toEqual({ user_id: ACCOUNT });
    expect(byTestId("import-summary")?.textContent).toBe("3 chats waiting from Collage Capture: 2 new chats, 1 that needs a look.");
    expect(box("Zendesk: seat vs resolution pricing").checked).toBe(true);
    expect(box("Letter for my visa appointment").checked).toBe(false);
    expect(include).not.toHaveBeenCalled();

    await click(button("Save my choices"));
    expect(include).toHaveBeenCalledTimes(1);
    expect(include.mock.calls[0][0]).toBe("capture_extension");
    expect(include.mock.calls[0][1].map((c) => c.claudeConversationId)).toEqual([DEMO.zendesk]);
    expect(ext.decided).toEqual([[DEMO.zendesk, DEMO.visa, DEMO.whiteboard].sort()]);
    expect(byTestId("import-result")?.textContent).toContain("Added 1 chat to your record.");
    expect(byTestId("capture-none-waiting")).toBeTruthy();

    const chats = await createFixtureTraceData(BILAL, { store }).studentChats();
    expect(chats.map((c) => c.title)).toContain("Zendesk: seat vs resolution pricing");
    expect(chats.map((c) => c.title)).not.toContain("Letter for my visa appointment");
    expect(JSON.stringify(store)).not.toContain("student visa appointment");
    expect((await capture.captureState()).excluded).toEqual([DEMO.visa]);
  });

  it("an extension linked to another Collage account gets nothing, and the student is told", async () => {
    const ext = fakeExtension({ userId: "someone-else", email: "other@example.ac.uk", waiting: pick(DEMO.zendesk) });
    await screen();
    expect(byTestId("capture-other-account")?.textContent).toContain("other@example.ac.uk");
    expect(host.querySelector('[data-testid="capture-review"]')).toBeNull();
    expect(ext.asked.some((a) => a.type === "waiting")).toBe(false);
  });

  it("linked in another browser: Scan now asks it through Collage, and Unlink stops it", async () => {
    const link = fakeLink({
      studentId: "ba",
      linked: true,
      linkedAt: "2026-12-01T09:00:00Z",
      extensionVersion: "0.1.0",
      autoIncludeProject: true,
      claudeProjectName: "MG486 Group 4",
      scanRequestedAt: null,
      lastScanAt: "2026-12-08T10:00:00Z",
      lastScan: { counts: { chats_seen: 4, auto_recorded: 1 }, problem: null },
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await screen(undefined, link);
    expect(byTestId("capture-linked-elsewhere")?.textContent).toContain("4 chats checked, 1 recorded on their own");
    expect(text()).toContain("Chats in “MG486 Group 4” are recorded on their own, unless they look personal.");
    await click(button("Scan now"));
    expect(link.requestScan).toHaveBeenCalledWith("ba");
    expect(text()).toContain("Asked Collage Capture to scan.");
    await click(button("Unlink"));
    expect(link.unlink).toHaveBeenCalledTimes(1);
  });
});
