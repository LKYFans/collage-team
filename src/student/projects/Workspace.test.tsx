// A student's workspace: nothing before the recording notice is accepted, then
// their canvas, their ledger, and the canvases of teammates and of classmates
// who shared one, read-only but for copying a block onto their own.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Enrolment } from "@/checkins/studentData";
import type { Block, Classmate, Workspace as Row } from "@/workspace/types";

const block = (id: string, over: Partial<Block>): Block => ({
  id, workspace_id: "w-ada", kind: "doc", x: 0, y: 0, w: 520, h: 560, z: 1, title: "Doc 1", body: "", created_at: "", updated_at: "", ...over,
});

let row: Row | null;
let canvases: Record<string, Block[]>;
const mine = { id: "w-ada", project_id: "p1", student_id: "ada", acknowledged_at: "" };
const acceptRecording = vi.fn(async () => (row = mine));
const addBlock = vi.fn(async (workspace_id: string, _s: string, b: object) => block("new", { workspace_id, ...b }));
const saveBlock = vi.fn(async (id: string, _s: string, patch: object) => ({ ...canvases["w-ada"].find((b) => b.id === id)!, ...patch }));
const removeBlock = vi.fn(async () => undefined);
const logEvent = vi.fn(async (_w: string, _what: string, _s: string, _b?: string) => undefined);
const copyBlock = vi.fn(async (id: string, _s: string) => ({ ...canvases["w-bo"].find((b) => b.id === id)!, id: "copy", workspace_id: "w-ada", x: 2000, copied_from_name: "Bo Diaz" }));
let sharedWithMe: Classmate[];
let heardOfSharing: (() => void) | null = null;
let heard: ((session: string | null) => void) | null = null;

vi.mock("@/workspace/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  loadWorkspace: vi.fn(async (_p: string, student: string) => (student === "ada" ? row : student === "bo" ? { ...mine, id: "w-bo", student_id: "bo" } : student === "di" ? { ...mine, id: "w-di", student_id: "di" } : null)),
  loadBlocks: vi.fn(async (id: string) => structuredClone(canvases[id])),
  watchBlocks: vi.fn((_id: string, cb: (s: string | null) => void) => {
    heard = cb;
    return () => undefined;
  }),
  loadSharedWithMe: vi.fn(async () => sharedWithMe),
  watchSharedWithMe: vi.fn((_id: string, cb: () => void) => {
    heardOfSharing = cb;
    return () => undefined;
  }),
  acceptRecording,
  copyBlock,
  addBlock,
  saveBlock,
  removeBlock,
  logEvent,
  settleLedger: vi.fn(async () => undefined),
  loadMessages: vi.fn(async () => []),
  loadLedger: vi.fn(async () => ({ events: [], older: null })),
}));
vi.mock("@/projects/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  listStudentProjects: vi.fn(async () => [{ project: { id: "p1", title: "Term project" }, categories: [] }]),
}));
vi.mock("@/projects/videoData", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  myProjectTeam: vi.fn(async () => "t1"),
}));
vi.mock("@/lib/supabaseClient", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  requireSupabase: () => ({ auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }) } }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
const { Workspace } = await import("./Workspace");

const people = [{ id: "ada", name: "Ada Lovelace" }, { id: "bo", name: "Bo Diaz" }, { id: "cy", name: "Cy Young" }];
const enrolment = {
  student: people[0], course: { id: "c1" }, team: { id: "t1", name: "Team 1" }, teammates: people, teams: [],
} as unknown as Enrolment;

let box: HTMLDivElement;
let root: Root;
const settle = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const show = async () => {
  await act(async () => root.render(<Workspace enrolment={enrolment} projectId="p1" onBack={() => undefined} />));
  await settle();
};
const button = (name: string) => {
  const b = [...box.querySelectorAll("button")].find((x) => (x.getAttribute("aria-label") ?? x.textContent)?.trim() === name);
  if (!b) throw new Error(`no button “${name}” in: ${box.textContent}`);
  return b;
};
const press = async (name: string) => {
  await act(async () => button(name).click());
  await settle();
};
const type = (el: HTMLTextAreaElement | HTMLInputElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

beforeEach(() => {
  // jsdom lays nothing out; the canvas waits for a size.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1100);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  row = mine;
  sharedWithMe = [];
  canvases = {
    "w-ada": [block("d", { body: "Hello" }), block("l", { kind: "link", title: "Link 1", x: 600, body: "https://docs.google.com/x" })],
    "w-bo": [block("b", { workspace_id: "w-bo", title: "Bo's doc", body: "His words" }), block("c", { workspace_id: "w-bo", kind: "chat", title: "His chat" })],
    "w-di": [block("e", { workspace_id: "w-di", title: "Di's doc", body: "Her words" })],
  };
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.restoreAllMocks();
});

describe("a student's workspace", () => {
  it("opens only once they accept that it is recorded", async () => {
    row = null;
    await show();
    expect(box.textContent).toContain("What you do in this workspace is recorded");
    expect(box.querySelector(".wk-stage")).toBeNull();
    expect(logEvent).not.toHaveBeenCalled();
    await press("Accept and open my workspace");
    expect(acceptRecording).toHaveBeenCalledWith("p1", expect.any(String));
    expect(box.querySelector(".wk-stage")).not.toBeNull();
    expect(logEvent.mock.calls).toEqual([["w-ada", "session_started", expect.any(String)]]);
  });

  it("says they left, after what they typed is saved", async () => {
    await show();
    await type(box.querySelector("textarea")!, "Hello again");
    expect(saveBlock).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    await settle();
    expect(saveBlock).toHaveBeenCalledWith("d", expect.any(String), { body: "Hello again" });
    expect(logEvent).toHaveBeenLastCalledWith("w-ada", "session_ended", expect.any(String));
    expect(saveBlock.mock.invocationCallOrder[0]).toBeLessThan(logEvent.mock.invocationCallOrder.at(-1)!);
    root = createRoot(box);
  });

  it("numbers a new block after the ones there, beside them", async () => {
    await show();
    await press("Doc");
    const [, , added] = addBlock.mock.calls[0] as unknown as [string, string, Block];
    expect(added).toMatchObject({ kind: "doc", title: "Doc 2", w: 520, h: 560 });
    expect(added.x).toBeGreaterThanOrEqual(600 + 520);
  });

  it("asks before removing, then takes it off the canvas", async () => {
    await show();
    await press("Remove Doc 1");
    expect(removeBlock).not.toHaveBeenCalled();
    await press("Remove");
    expect(removeBlock).toHaveBeenCalledWith("d", expect.any(String));
    expect([...box.querySelectorAll(".wk-block")].map((b) => b.getAttribute("aria-label"))).toEqual(["Link 1"]);
  });

  it("reports a block opened full screen and closed, and keeps what is in it", async () => {
    await show();
    const text = box.querySelector("textarea")!;
    await press("Open Doc 1 full screen");
    // The same element: a cursor in it, or a reply on its way, isn't lost.
    expect(box.querySelector(".wk-block.full textarea")).toBe(text);
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })));
    expect(box.querySelector(".wk-block.full")).toBeNull();
    expect(logEvent.mock.calls.slice(1).map((c) => [c[1], c[3]])).toEqual([["block_opened", "d"], ["block_closed", "d"]]);
  });

  it("re-reads when another tab changes the canvas, not when this one does, and keeps unsaved typing", async () => {
    await show();
    const session = logEvent.mock.calls[0][2];
    await type(box.querySelector("textarea")!, "Mine");
    canvases["w-ada"][0] = { ...canvases["w-ada"][0], title: "Renamed elsewhere", body: "Theirs" };
    await act(async () => heard!(session));
    await settle();
    expect(box.textContent).not.toContain("Renamed elsewhere");
    await act(async () => heard!("another sitting"));
    await settle();
    expect(box.textContent).toContain("Renamed elsewhere");
    expect(box.querySelector("textarea")!.value).toBe("Mine");
  });

  it("shows a teammate's canvas with nothing to change, their own still behind it", async () => {
    await show();
    const own = box.querySelector("textarea");
    await press("Bo");
    const pane = [...box.querySelectorAll<HTMLElement>(".wk-pane")].find((p) => !p.hidden)!;
    expect(pane.querySelector("textarea")!.value).toBe("His words");
    expect(pane.querySelector("textarea")!.readOnly).toBe(true);
    expect([...pane.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "Open Bo's doc full screen", "Copy to my canvas", "Open His chat full screen", "Zoom out", "Zoom in", "Fit all",
    ]);
    await press("Cy");
    expect(box.textContent).toContain("Cy hasn’t opened a workspace yet.");
    await press("My canvas");
    expect(box.querySelector("textarea")).toBe(own);
  });

  it("copies a teammate's block onto their own canvas, says so, and goes to it", async () => {
    await show();
    await press("Bo");
    await press("Copy to my canvas");
    expect(copyBlock).toHaveBeenCalledWith("b", logEvent.mock.calls[0][2]);
    expect(box.querySelector('[role="status"]')!.textContent).toContain("“Bo's doc” is now on your canvas");
    await press("Go to my canvas");
    const pane = [...box.querySelectorAll<HTMLElement>(".wk-pane")].find((p) => !p.hidden)!;
    const copy = pane.querySelector<HTMLElement>('[aria-label="Bo\'s doc"]')!;
    expect(copy.textContent).toContain("Copied from Bo Diaz");
    expect(copy.querySelector("textarea")!.readOnly).toBe(false);
    expect(box.querySelector('[role="status"]')).toBeNull();
  });

  it("says why a copy didn't work, and leaves the canvas as it was", async () => {
    copyBlock.mockRejectedValueOnce(new Error("That block was removed"));
    await show();
    await press("Bo");
    await press("Copy to my canvas");
    expect(box.querySelector('[role="alert"]')!.textContent).toContain("That block was removed");
    await press("My canvas");
    expect([...box.querySelectorAll(".wk-block")].map((b) => b.getAttribute("aria-label"))).toEqual(["Doc 1", "Link 1"]);
  });

  it("gives a classmate's canvas a tab while it is shared, after the teammates', and goes back when it is taken away", async () => {
    await show();
    const tabs = () => [...box.querySelectorAll(".wk-mates button")].map((b) => b.textContent);
    expect(tabs()).toEqual(["My canvas", "Bo", "Cy"]);
    // Bo is on the team already, however it came to be shared with both ways.
    sharedWithMe = [{ id: "di", name: "Di Prince" }, { id: "bo", name: "Bo Diaz" }];
    await act(async () => heardOfSharing!());
    await settle();
    expect(tabs()).toEqual(["My canvas", "Bo", "Cy", "Di Prince"]);
    await press("Di Prince");
    expect(box.textContent).toContain("Di's doc");
    sharedWithMe = [];
    await act(async () => heardOfSharing!());
    await settle();
    expect(tabs()).toEqual(["My canvas", "Bo", "Cy"]);
    expect(box.textContent).not.toContain("Di's doc");
    expect(button("My canvas").getAttribute("aria-pressed")).toBe("true");
  });
});
