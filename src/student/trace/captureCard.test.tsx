// Collage Capture on the Add chats screen, with a stand-in for the extension
// answering on the page's "collage-capture" message channel (as its bridge
// does) and the fixture record. Linking, reviewing what it found, and what
// saving records and tells it.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseClaudeExport,
  type CaptureLink,
  type CaptureLinkStatus,
  type ExtensionStatus,
  type NormalizedConversation,
  type ProjectMatch,
} from "@/trace";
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

/** The extension's bridge, as the page sees it. */
function fakeExtension(opts: {
  userId: string;
  email?: string;
  waiting: NormalizedConversation[];
  settings?: ExtensionStatus["settings"];
  /** Its match with the project text, per chat id; none: it made no match (no project text). */
  about?: Record<string, ProjectMatch>;
}) {
  const waiting = new Map(opts.waiting.map((c) => [c.claude_conversation_id, c]));
  const decided: string[][] = [];
  const asked: { type: string; payload: unknown }[] = [];
  let linked = true;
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
    settings: opts.settings ?? { auto_include_project: false, claude_project_id: DEMO_TEAM_PROJECT, claude_project_name: "MG486 Group 4" },
  });
  const answer = (id: string, a: unknown) =>
    window.dispatchEvent(new MessageEvent("message", { data: { channel: CHANNEL, direction: "to-page", id, answer: a }, origin: window.location.origin, source: window }));
  const onMessage = (event: MessageEvent) => {
    const msg = event.data as { channel?: string; direction?: string; id: string; type: string; payload: { user_id?: string; ids?: string[] } } | null;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== "to-extension") return;
    asked.push({ type: msg.type, payload: msg.payload });
    // Unlinked, the extension refuses everything from this site (as its bridge does once it forgets the link).
    if (!linked) return answer(msg.id, { ok: false, error: "This site is not the Collage address Collage Capture is linked to." });
    if (msg.type === "status" || msg.type === "scan") return answer(msg.id, { ok: true, data: status() });
    if (msg.type === "waiting") {
      if (msg.payload.user_id !== opts.userId) return answer(msg.id, { ok: false, error: "Collage Capture is linked to another account." });
      return answer(msg.id, {
        ok: true,
        data: {
          user_id: opts.userId,
          conversations: [...waiting.values()].map((conversation) => ({
            conversation,
            held_personal: false,
            needs_check: null,
            found_at: "2026-12-08T10:00:00Z",
            about_project: opts.about?.[conversation.claude_conversation_id] ?? null,
          })),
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
  return {
    decided,
    asked,
    /** The extension checks in with Collage, finds itself unlinked and forgets the link. */
    forget: () => {
      linked = false;
    },
  };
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
    expect(text()).toContain("Chats in your team’s Claude Project go on your record on their own, unless they look personal.");
    expect(byTestId("capture-origin")?.textContent).toBe(window.location.origin);
    await click(button("Get a link code"));
    expect(link.newLinkCode).toHaveBeenCalledTimes(1);
    expect(byTestId("capture-code")?.textContent).toBe("K7QP-M2XD");
    expect(text()).toContain("It works once, for 10 minutes.");
    expect(byTestId("capture-install")).toBeNull();
    expect(text()).toContain("your teaching team has it");
  });

  it("not linked: links to where students install it, when this Collage has a store page", async () => {
    vi.stubEnv("NEXT_PUBLIC_CAPTURE_INSTALL_URL", "https://chromewebstore.google.com/detail/collage-capture/abcdefghijklmnopabcdefghijklmnop");
    try {
      await screen();
      const a = byTestId("capture-install") as HTMLAnchorElement | null;
      expect(a?.href).toBe("https://chromewebstore.google.com/detail/collage-capture/abcdefghijklmnopabcdefghijklmnop");
      expect(a?.target).toBe("_blank");
      expect(text()).not.toContain("your teaching team has it");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("adds the chats it found about the project straight away, with nothing to tick, and tells the extension which are decided", async () => {
    const store = fixtureStore();
    const capture = createFixtureCapture(BILAL, { store });
    const include = vi.spyOn(capture, "includeChats");
    const ext = fakeExtension({ userId: ACCOUNT, waiting: pick(DEMO.zendesk, DEMO.visa, DEMO.whiteboard) });
    await screen(capture);

    expect(byTestId("capture-linked")?.textContent).toContain("Linked in this browser.");
    // No click needed: the extension scans by itself and Collage adds what's about the project.
    expect(ext.asked.filter((a) => a.type === "waiting").map((a) => a.payload)).toEqual([{ user_id: ACCOUNT }]);
    expect(host.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(include).toHaveBeenCalledTimes(1);
    expect(include.mock.calls[0][0]).toBe("capture_extension");
    expect(include.mock.calls[0][1].map((c) => c.claudeConversationId)).toEqual([DEMO.zendesk]);
    // The chat that needs a look had nothing saved: it stays with the extension.
    expect(ext.decided).toEqual([[DEMO.zendesk, DEMO.visa].sort()]);
    expect(byTestId("import-result")?.textContent).toContain("Added 1 chat about your group project to your record.");
    expect(byTestId("import-result")?.textContent).toContain("Left out 1 chat: 1 looks personal. It never left your browser.");
    expect(button("Add the 1 chat it found")).toBeTruthy();
    // Adding doesn't reopen the list by itself.
    expect(ext.asked.filter((a) => a.type === "waiting")).toHaveLength(1);

    const chats = await createFixtureTraceData(BILAL, { store }).studentChats();
    expect(chats.map((c) => c.title)).toContain("Zendesk: seat vs resolution pricing");
    expect(chats.map((c) => c.title)).not.toContain("Letter for my visa appointment");
    expect(JSON.stringify(store)).not.toContain("student visa appointment");
    expect((await capture.captureState()).excluded).toEqual([DEMO.visa]);
  });

  it("while it adds the chats it found, the card doesn't say there is nothing new", async () => {
    const store = fixtureStore();
    const capture = createFixtureCapture(BILAL, { store });
    const read = capture.captureState.bind(capture);
    let release = () => {};
    let calls = 0;
    // The record is read once on opening, then again after saving: hold that second read.
    vi.spyOn(capture, "captureState").mockImplementation(async () => {
      calls += 1;
      if (calls === 2) await new Promise<void>((r) => (release = r));
      return read();
    });
    const ext = fakeExtension({ userId: ACCOUNT, waiting: pick(DEMO.zendesk, DEMO.visa) });
    await screen(capture);

    // The extension has let go of both chats; the screen is still adding.
    expect(ext.decided).toEqual([[DEMO.zendesk, DEMO.visa].sort()]);
    expect(text()).toContain("Adding the chats about your project…");
    expect(byTestId("capture-none-waiting")).toBeNull();
    expect(text()).not.toContain("Nothing new to add.");

    await act(async () => release());
    await settle();
    expect(byTestId("import-result")?.textContent).toContain("Added 1 chat about your group project to your record.");
    expect(byTestId("capture-none-waiting")?.textContent).toContain("Nothing new to add.");
  });

  it("adds the chats that match what the instructor wrote (0073), and the student can still add one it left out", async () => {
    const store = fixtureStore();
    const capture = createFixtureCapture(BILAL, { store });
    const include = vi.spyOn(capture, "includeChats");
    const ext = fakeExtension({
      userId: ACCOUNT,
      waiting: pick(DEMO.zendesk, DEMO.interview, DEMO.redteam, DEMO.visa),
      about: {
        [DEMO.zendesk]: { about: true, terms: ["seat", "zendesk"] },
        // No match, but it's in the team's Claude Project: the student put it there.
        [DEMO.interview]: { about: false, terms: [] },
        // Group-project words, but not about this project: the match decides.
        [DEMO.redteam]: { about: false, terms: [] },
        // A match never adds a chat that looks personal.
        [DEMO.visa]: { about: true, terms: ["pricing"] },
      },
    });
    await screen(capture);

    expect(include.mock.calls[0][1].map((c) => c.claudeConversationId).sort()).toEqual([DEMO.zendesk, DEMO.interview].sort());
    expect(byTestId("import-result")?.textContent).toContain(
      "Left out 2 chats: 1 looks personal and 1 isn’t about the project. They never left your browser.",
    );
    expect((await capture.captureState()).excluded.sort()).toEqual([DEMO.redteam, DEMO.visa].sort());
    expect(ext.decided).toEqual([[DEMO.zendesk, DEMO.interview, DEMO.redteam, DEMO.visa].sort()]);

    // Out of the way until asked for, then each with its reason and a way to add it.
    expect(byTestId("import-left-out")?.textContent).not.toContain("Red-team plan for our artifact");
    await click(button("Show the chats left out (2)"));
    const left = byTestId("import-left-out")?.textContent ?? "";
    expect(left).toContain("Red-team plan for our artifact");
    expect(left).toContain("Doesn’t match what your instructor wrote about the project.");
    expect(left).toContain("Looks personal.");

    await click(host.querySelector('button[aria-label="Add “Red-team plan for our artifact” to your record"]')!);
    expect(include).toHaveBeenCalledTimes(2);
    expect(include.mock.calls[1][1].map((c) => c.claudeConversationId)).toEqual([DEMO.redteam]);
    expect(byTestId("import-result")?.textContent).toContain("You added “Red-team plan for our artifact” after all.");
    expect(byTestId("import-left-out")?.textContent).not.toContain("Red-team plan for our artifact");
    expect((await capture.captureState()).excluded).toEqual([DEMO.visa]);
    const chats = await createFixtureTraceData(BILAL, { store }).studentChats();
    expect(chats.map((c) => c.title)).toEqual(
      expect.arrayContaining(["Zendesk: seat vs resolution pricing", "Interview questions for a support lead", "Red-team plan for our artifact"]),
    );
    expect(chats.map((c) => c.title)).not.toContain("Letter for my visa appointment");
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
    expect(byTestId("capture-linked-elsewhere")).toBeNull();
    expect(button("Get a link code")).toBeTruthy();
  });

  it("linked in another browser: the student can link this browser instead, with a new code", async () => {
    const link = fakeLink({
      studentId: "ba",
      linked: true,
      linkedAt: "2026-12-01T09:00:00Z",
      extensionVersion: "0.1.0",
      autoIncludeProject: false,
      claudeProjectName: null,
      scanRequestedAt: null,
      lastScanAt: "2026-12-08T10:00:00Z",
      lastScan: null,
    });
    await screen(undefined, link);
    expect(byTestId("capture-linked-elsewhere")).toBeTruthy();
    await click(button("Use this browser instead"));
    expect(link.newLinkCode).toHaveBeenCalledTimes(1);
    expect(link.unlink).not.toHaveBeenCalled();
    expect(byTestId("capture-linked-elsewhere")).toBeNull();
    expect(byTestId("capture-code")?.textContent).toBe("K7QP-M2XD");
    expect(byTestId("capture-link-here")?.textContent).toContain("unlinks it in the other one");
  });

  it("linked in this browser: says which project is recorded on its own, or that none is chosen yet (0074)", async () => {
    fakeExtension({ userId: ACCOUNT, waiting: [], settings: { auto_include_project: true, claude_project_id: DEMO_TEAM_PROJECT, claude_project_name: "MG486 Group 4" } });
    await screen();
    expect(text()).toContain("Chats in “MG486 Group 4” are recorded on their own, unless they look personal. Change this in the extension.");
    expect(byTestId("capture-no-project")).toBeNull();
    stopExtension?.();
    await act(async () => root.render(<></>));

    fakeExtension({ userId: ACCOUNT, waiting: [], settings: { auto_include_project: false, claude_project_id: null, claude_project_name: null } });
    await screen();
    expect(byTestId("capture-no-project")?.textContent).toContain("No team Claude Project is chosen, so new chats wait for this screen.");
    expect(text()).not.toContain("are recorded on their own");
  });

  it("linked in this browser: Unlink shows it unlinked at once, and the card keeps looking until the extension lets go", async () => {
    let unlinked = false;
    const link = fakeLink();
    link.statusOf = vi.fn(async () => [
      {
        studentId: "ba",
        linked: !unlinked,
        linkedAt: "2026-12-01T09:00:00Z",
        extensionVersion: "0.1.0",
        autoIncludeProject: false,
        claudeProjectName: null,
        scanRequestedAt: null,
        lastScanAt: "2026-12-08T10:00:00Z",
        lastScan: null,
      },
    ]);
    link.unlink = vi.fn(async () => {
      unlinked = true;
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const ext = fakeExtension({ userId: ACCOUNT, waiting: [] });
    await screen(undefined, link);
    expect(byTestId("capture-linked")?.textContent).toContain("Linked in this browser.");

    await click(button("Unlink"));
    expect(link.unlink).toHaveBeenCalledTimes(1);
    // The extension here still holds its link until it checks in, but the card already says unlinked.
    expect(byTestId("capture-linked")).toBeNull();
    expect(byTestId("capture-linked-elsewhere")).toBeNull();
    expect(byTestId("capture-other-account")).toBeNull();
    expect(button("Get a link code")).toBeTruthy();
    expect(text()).toContain("Unlinked. Collage Capture stops the next time it checks in");

    // It looks again every few seconds; once the extension has let go, the card stays unlinked.
    const before = ext.asked.filter((a) => a.type === "status").length;
    ext.forget();
    await act(async () => new Promise((r) => setTimeout(r, 6500)));
    await settle();
    expect(ext.asked.filter((a) => a.type === "status").length).toBeGreaterThan(before);
    expect(byTestId("capture-linked")).toBeNull();
    expect(button("Get a link code")).toBeTruthy();
  }, 15_000);
});
