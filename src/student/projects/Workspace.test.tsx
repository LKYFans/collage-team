// A student's workspace: nothing before the recording notice is accepted, then
// their canvas with its tools, their ledger, and the workspaces of teammates
// and of classmates who shared one, view only but for copying a block onto
// their own.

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
const restoreBlock = vi.fn(async (id: string, _s: string) => block(id, { title: "Doc 1", body: "Hello" }));
const drawInk = vi.fn(async (workspace_id: string, _s: string, box: object, path: string) => block("ink", { workspace_id, kind: "ink", title: "Drawing", ...box, body: path }));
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
  restoreBlock,
  drawInk,
  logEvent,
  settleLedger: vi.fn(async () => undefined),
  loadMessages: vi.fn(async () => []),
  loadLedger: vi.fn(async () => ({ events: [], older: null })),
}));
vi.mock("@/workspace/StudentLedger", () => ({ MyLedger: () => <h2>My ledger</h2> }));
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
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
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
    "w-ada": [
      block("d", { body: "Hello" }),
      block("l", { kind: "link", title: "Link 1", x: 600, w: 400, h: 210, body: "https://example.org/x" }),
      block("n", { kind: "note", title: "Note", x: 0, y: 700, w: 210, h: 190, body: "Buy glue" }),
    ],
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

const key = (k: string, more: KeyboardEventInit = {}) =>
  act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: k, cancelable: true, bubbles: true, ...more })));
const pane = () => [...box.querySelectorAll<HTMLElement>(".wk-pane")].find((p) => !p.hidden)!;
const labels = () => [...box.querySelectorAll(".wk-block")].map((b) => b.getAttribute("aria-label"));

describe("a student's workspace", () => {
  it("opens only once they accept that it is recorded", async () => {
    row = null;
    await show();
    expect(box.textContent).toContain("Your work here is recorded");
    expect(box.querySelector(".wk-stage")).toBeNull();
    expect(logEvent).not.toHaveBeenCalled();
    await press("Accept and open my workspace");
    expect(acceptRecording).toHaveBeenCalledWith("p1", expect.any(String));
    expect(box.querySelector(".wk-stage")).not.toBeNull();
    expect(logEvent.mock.calls).toEqual([["w-ada", "session_started", expect.any(String)]]);
  });

  it("says they left, after what they typed is saved", async () => {
    await show();
    await type(box.querySelector("textarea.wk-note")!, "Buy glue and tape");
    expect(saveBlock).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    await settle();
    expect(saveBlock).toHaveBeenCalledWith("n", expect.any(String), { body: "Buy glue and tape" });
    expect(logEvent).toHaveBeenLastCalledWith("w-ada", "session_ended", expect.any(String));
    expect(saveBlock.mock.invocationCallOrder[0]).toBeLessThan(logEvent.mock.invocationCallOrder.at(-1)!);
    root = createRoot(box);
  });

  it("adds a block from the rail or its key, clear of the ones there", async () => {
    await show();
    await press("Add a doc");
    await key("n");
    await settle();
    const added = addBlock.mock.calls.map((c) => (c as unknown as [string, string, Block])[2]);
    expect(added.map((b) => [b.kind, b.title, b.w, b.h])).toEqual([
      ["doc", "Untitled doc", 480, 400],
      ["note", "Note", 210, 190],
    ]);
    for (const there of canvases["w-ada"]) {
      const b = added[0];
      expect(b.x >= there.x + there.w || there.x >= b.x + b.w || b.y >= there.y + there.h || there.y >= b.y + b.h).toBe(true);
    }
  });

  it("leaves the keys alone while they are typing", async () => {
    await show();
    const note = box.querySelector<HTMLTextAreaElement>("textarea.wk-note")!;
    await act(async () => void note.dispatchEvent(new KeyboardEvent("keydown", { key: "d", bubbles: true, cancelable: true })));
    await settle();
    expect(addBlock).not.toHaveBeenCalled();
  });

  it("asks for a link's address, and names the box for its site", async () => {
    await show();
    await key("l");
    const field = document.querySelector<HTMLInputElement>("dialog input[name=url]")!;
    await type(field, "glue");
    await press("Add link");
    expect(document.querySelector('dialog [role="alert"]')!.textContent).toBe("Paste a full link, such as https://example.org");
    await type(field, "www.lse.ac.uk/study");
    await press("Add link");
    const [, , added] = addBlock.mock.calls[0] as unknown as [string, string, Block];
    expect(added).toMatchObject({ kind: "link", title: "lse.ac.uk" });
    expect(saveBlock).toHaveBeenCalledWith("new", expect.any(String), { body: "https://www.lse.ac.uk/study" });
  });

  it("removes a block at once, and puts it back when that is undone", async () => {
    await show();
    await press("Remove Doc 1");
    expect(removeBlock).toHaveBeenCalledWith("d", expect.any(String));
    expect(labels()).toEqual(["Link 1", "Note"]);
    expect(box.querySelector('[role="status"]')!.textContent).toContain("Doc 1 removed");
    await press("Undo");
    expect(restoreBlock).toHaveBeenCalledWith("d", expect.any(String));
    expect(labels()).toContain("Doc 1");
    await key("z", { ctrlKey: true, shiftKey: true });
    await settle();
    expect(removeBlock).toHaveBeenCalledTimes(2);
  });

  it("tidies the canvas into rows, and moves everything back with Ctrl Z", async () => {
    await show();
    expect(button("Undo").disabled).toBe(true);
    await press("Tidy up");
    const moved = saveBlock.mock.calls.map((c) => c[0]);
    expect(moved.length).toBeGreaterThan(0);
    expect(box.querySelector('[role="status"]')!.textContent).toContain("Canvas tidied");
    saveBlock.mockClear();
    await key("z", { ctrlKey: true });
    await settle();
    for (const [id, , patch] of saveBlock.mock.calls) {
      const was = canvases["w-ada"].find((b) => b.id === id)!;
      expect(patch).toEqual({ x: was.x, y: was.y });
    }
    expect(saveBlock.mock.calls.map((c) => c[0]).sort()).toEqual([...moved].sort());
    expect(button("Redo").disabled).toBe(false);
  });

  it("reports a block opened full screen and closed, and keeps what is in it", async () => {
    await show();
    const page = box.querySelector(".ProseMirror")!;
    expect(page.textContent).toBe("Hello");
    await press("Open Doc 1 full screen");
    // The same element: a cursor in it, or a reply on its way, isn't lost.
    expect(box.querySelector(".wk-block.full .ProseMirror")).toBe(page);
    expect(box.querySelector('nav[aria-label="Outline"]')).not.toBeNull();
    await key("Escape");
    expect(box.querySelector(".wk-block.full")).toBeNull();
    expect(logEvent.mock.calls.slice(1).map((c) => [c[1], c[3]])).toEqual([["block_opened", "d"], ["block_closed", "d"]]);
    // A site is a card with a button, and a note is a note: neither opens.
    expect(() => button("Open Link 1 full screen")).toThrow();
    expect(() => button("Open Note full screen")).toThrow();
  });

  it("re-reads when another tab changes the canvas, not when this one does, and keeps unsaved typing", async () => {
    await show();
    const session = logEvent.mock.calls[0][2];
    await type(box.querySelector("textarea.wk-note")!, "Mine");
    canvases["w-ada"][0] = { ...canvases["w-ada"][0], title: "Renamed elsewhere" };
    canvases["w-ada"][2] = { ...canvases["w-ada"][2], body: "Theirs" };
    await act(async () => heard!(session));
    await settle();
    expect(box.textContent).not.toContain("Renamed elsewhere");
    await act(async () => heard!("another sitting"));
    await settle();
    expect(box.textContent).toContain("Renamed elsewhere");
    expect(box.querySelector<HTMLTextAreaElement>("textarea.wk-note")!.value).toBe("Mine");
  });

  it("shows a teammate's workspace with nothing to change, their own still behind it", async () => {
    await show();
    const own = box.querySelector("textarea.wk-note");
    await press("Open Bo Diaz’s workspace");
    expect(pane().textContent).toContain("View only");
    expect(pane().querySelector(".ProseMirror")!.textContent).toBe("His words");
    expect(pane().querySelector(".ProseMirror")!.getAttribute("contenteditable")).toBe("false");
    expect(pane().querySelector(".wk-rail")).toBeNull();
    const can = [...pane().querySelectorAll(".wk-block button")].map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(can).toEqual(["Copy Bo's doc to my canvas", "Open Bo's doc full screen", "Open His chat full screen"]);
    await press("Open Cy Young’s workspace");
    expect(box.textContent).toContain("Cy hasn’t opened a workspace yet");
    await press("Back to my workspace");
    expect(pane().querySelector("textarea.wk-note")).toBe(own);
  });

  it("copies a teammate's block onto their own canvas, says so, and goes to it", async () => {
    await show();
    await press("Open Bo Diaz’s workspace");
    await press("Copy Bo's doc to my canvas");
    expect(copyBlock).toHaveBeenCalledWith("b", logEvent.mock.calls[0][2]);
    expect(box.querySelector('[role="status"]')!.textContent).toContain("“Bo's doc” is now on your canvas");
    await press("Go to my workspace");
    const copy = pane().querySelector<HTMLElement>('[aria-label="Bo\'s doc"]')!;
    expect(copy.textContent).toContain("Copied from Bo Diaz");
    expect(copy.querySelector(".ProseMirror")!.getAttribute("contenteditable")).toBe("true");
    expect(box.querySelector('[role="status"]')).toBeNull();
  });

  it("says why a copy didn't work, and leaves the canvas as it was", async () => {
    copyBlock.mockRejectedValueOnce(new Error("That block was removed"));
    await show();
    await press("Open Bo Diaz’s workspace");
    await press("Copy Bo's doc to my canvas");
    expect(box.querySelector('[role="status"]')!.textContent).toContain("That block was removed");
    await press("Back to my workspace");
    expect([...pane().querySelectorAll(".wk-block")].map((b) => b.getAttribute("aria-label"))).toEqual(["Doc 1", "Link 1", "Note"]);
  });

  it("lists a classmate's workspace while it is shared, after the teammates', and goes back when it is taken away", async () => {
    await show();
    const faces = () => [...pane().querySelectorAll(".wk-face")].map((b) => b.getAttribute("aria-label"));
    expect(faces()).toEqual(["Open Bo Diaz’s workspace", "Open Cy Young’s workspace"]);
    // Bo is on the team already, however it came to be shared with both ways.
    sharedWithMe = [{ id: "di", name: "Di Prince" }, { id: "bo", name: "Bo Diaz" }];
    await act(async () => heardOfSharing!());
    await settle();
    expect(faces()).toEqual(["Open Bo Diaz’s workspace", "Open Cy Young’s workspace", "Open Di Prince’s workspace"]);
    await press("My workspace. Change workspace");
    const menu = [...document.querySelectorAll('[role="menu"] > *')].map((el) => el.textContent);
    expect(menu).toEqual(["ALMy workspace", "", "Team 1", "BDBo Diaz", "CYCy Young", "", "Shared with me", "DPDi Prince"]);
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] button')].at(-1)!.click());
    await settle();
    expect(box.textContent).toContain("Di's doc");
    sharedWithMe = [];
    await act(async () => heardOfSharing!());
    await settle();
    expect(faces()).toEqual(["Open Bo Diaz’s workspace", "Open Cy Young’s workspace"]);
    expect(box.textContent).not.toContain("Di's doc");
    expect(button("My workspace. Change workspace")).toBeTruthy();
  });

  it("shows their own ledger in place of the canvas, which stays behind it", async () => {
    await show();
    await press("My ledger");
    expect(pane().textContent).toBe("My ledger");
    await press("Workspace");
    expect(pane().querySelector(".wk-stage")).not.toBeNull();
  });
});
