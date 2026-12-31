// Who a canvas is shared with: found by name, added, and taken back.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let shared: Set<string>;
const CLASS = [{ id: "cy", name: "Cy Young" }, { id: "di", name: "Di Prince" }, { id: "yo", name: "Young Cho" }];
const shareWorkspace = vi.fn(async (_w: string, id: string, _s: string) => void shared.add(id));
const stopSharingWorkspace = vi.fn(async (_w: string, id: string, _s: string) => void shared.delete(id));
vi.mock("./data", () => ({
  loadClassmates: vi.fn(async () => CLASS.map((p) => ({ ...p, shared: shared.has(p.id) }))),
  shareWorkspace,
  stopSharingWorkspace,
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has the element and not the method.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
const { ShareDialog, findByName } = await import("./ShareDialog");

let box: HTMLDivElement;
let root: Root;
const names = (list: string) => [...box.querySelectorAll(`ul[aria-label="${list}"] li span`)].map((s) => s.textContent);
const press = (label: string) => act(async () => box.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());

beforeEach(async () => {
  shared = new Set();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () => root.render(<ShareDialog workspaceId="w" session={() => "s"} onClose={() => undefined} />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.clearAllMocks();
});

it("moves a classmate to the list it is shared with, and back", async () => {
  expect(box.textContent).toContain("Nobody yet");
  await press("Share with Cy Young");
  expect(shareWorkspace).toHaveBeenCalledWith("w", "cy", "s");
  expect([names("Shared with"), names("Classmates")]).toEqual([["Cy Young"], ["Di Prince", "Young Cho"]]);
  await press("Remove Cy Young");
  expect(stopSharingWorkspace).toHaveBeenCalledWith("w", "cy", "s");
  expect(names("Classmates")).toEqual(["Cy Young", "Di Prince", "Young Cho"]);
});

it("says why when the database refuses", async () => {
  shareWorkspace.mockRejectedValueOnce(new Error("Cy Young is on your team, so they already see your canvas"));
  await press("Share with Cy Young");
  expect(box.querySelector('[role="alert"]')!.textContent).toContain("already see your canvas");
});

it("finds people by any part of their name, in any order", () => {
  const found = (typed: string) => findByName(CLASS, typed).map((p) => p.id);
  expect(found("")).toEqual(["cy", "di", "yo"]);
  expect(found(" young")).toEqual(["cy", "yo"]);
  expect(found("you cy")).toEqual(["cy"]);
  expect(found("zed")).toEqual([]);
});
