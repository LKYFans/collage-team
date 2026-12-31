// Sharing a tab in a block: what is let through, what is sent, and every way it ends.
// The journey `shared-tab` does it with a real tab; here are the turns it can't
// take, such as a laptop that slept.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Drawn } from "./types";

let shares = 0;
const api = {
  startShare: vi.fn(async (_block: string, _session: string) => ({ id: `share${++shares}`, course_id: "c", workspace_id: "w" })),
  keepShot: vi.fn(async (_share: { id: string }, _blob: Blob, _size: object) => undefined),
  touchShare: vi.fn(async (_share: { id: string }): Promise<string> => "open"),
  stopShare: vi.fn(async (_share: { id: string }) => undefined),
  refuseShare: vi.fn(async (_block: string, _session: string, _picked: string) => undefined),
  loadLatestShot: vi.fn(async () => null),
  watchShots: vi.fn(() => () => undefined),
};
vi.mock("./tabShots", () => api);
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { MyTab } = await import("./TabBody");

/** What the tab looks like now: one shade all over. */
let shade: number;
let track: EventTarget & { readyState: string; stop: () => void; getSettings: () => object };
const getDisplayMedia = vi.fn();
const picks = (displaySurface: string) => {
  track = Object.assign(new EventTarget(), {
    readyState: "live",
    stop: vi.fn(() => void (track.readyState = "ended")),
    getSettings: () => ({ displaySurface }),
  });
  getDisplayMedia.mockImplementation(async () => ({ getTracks: () => [track], getVideoTracks: () => [track] }));
};

let box: HTMLDivElement;
let root: Root;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const show = () => act(async () => root.render(<MyTab block={{ id: "b", kind: "tab", title: "Shared tab 1" } as Drawn} session={() => "sitting"} />));
const press = async (name: string) => {
  const b = [...box.querySelectorAll("button")].find((x) => x.textContent?.trim() === name);
  if (!b) throw new Error(`no “${name}” in: ${box.textContent}`);
  await act(async () => b.click());
};
const ids = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.map((c) => (c[0] as { id: string }).id);

beforeEach(() => {
  vi.useFakeTimers();
  shares = 0;
  shade = 200;
  const media = HTMLMediaElement.prototype;
  vi.spyOn(media, "play").mockResolvedValue(undefined);
  Object.defineProperty(media, "srcObject", { configurable: true, writable: true, value: null });
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(2560);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(1440);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({
    drawImage: () => undefined,
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(shade) }),
  })) as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => cb(new Blob(["x"], { type: "image/webp" })));
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getDisplayMedia } });
  picks("browser");
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

describe("before a tab is shared", () => {
  it("says so where the browser can't share one", async () => {
    Reflect.deleteProperty(navigator, "mediaDevices");
    await show();
    expect(box.textContent).toContain("This browser can’t share a tab");
    expect(box.querySelector("button")).toBeNull();
  });

  it("says pictures are kept and who sees them, beside the button", async () => {
    await show();
    expect(box.textContent).toContain("Pictures of the tab are kept while you share it. Your team, your instructor and anyone you share your workspace with can see them.");
  });

  it("lets go of a window at once, logs it and says to pick a tab", async () => {
    picks("window");
    await show();
    await press("Share my Claude tab");
    expect(track.stop).toHaveBeenCalled();
    expect(api.refuseShare).toHaveBeenCalledWith("b", "sitting", "window");
    expect(box.querySelector("[role=alert]")!.textContent).toContain("You picked a whole window.");
    await wait(10_000);
    expect(api.startShare).not.toHaveBeenCalled();
    expect(api.keepShot).not.toHaveBeenCalled();
  });

  it("does nothing when the browser's list is closed without picking", async () => {
    getDisplayMedia.mockRejectedValue(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    await show();
    await press("Share my Claude tab");
    expect(box.querySelector("[role=alert]")).toBeNull();
    expect(api.refuseShare).not.toHaveBeenCalled();
  });
});

describe("while a tab is shared", () => {
  beforeEach(async () => {
    await show();
    await press("Share my Claude tab");
  });

  it("keeps a picture when it changes, 1280 wide, never two within 3 seconds", async () => {
    await wait(1000);
    expect(api.keepShot).toHaveBeenCalledTimes(1);
    expect(api.keepShot.mock.calls[0][2]).toEqual({ w: 1280, h: 720 });
    await wait(20_000);
    expect(api.keepShot).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 9; i++) {
      shade = i % 2 ? 200 : 100;
      await wait(1000);
    }
    expect(api.keepShot.mock.calls.length).toBeLessThanOrEqual(4);
    expect(api.keepShot.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(box.textContent).toContain(`${api.keepShot.mock.calls.length} pictures`);
  });

  it("is heard from while nothing changes", async () => {
    await wait(95_000);
    expect(api.touchShare.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("says when pictures aren't getting through, and sends the same one again", async () => {
    api.keepShot.mockRejectedValueOnce(new Error("Failed to fetch"));
    await wait(1000);
    expect(box.querySelector("[role=alert]")!.textContent).toContain("Trying again");
    await wait(1000);
    expect(api.keepShot).toHaveBeenCalledTimes(2);
    expect(box.querySelector("[role=alert]")).toBeNull();
    expect(box.textContent).toContain("1 picture");
  });

  it("starts a new share when the last one was closed while the laptop slept", async () => {
    await wait(1000);
    api.touchShare.mockResolvedValueOnce("ended");
    await wait(32_000);
    expect(api.startShare).toHaveBeenCalledTimes(2);
    expect(ids(api.keepShot)).toEqual(["share1", "share2"]);
    expect(box.textContent).toContain("Sharing");
  });

  it("stops when the block is shared from somewhere else, and doesn't take it back", async () => {
    api.touchShare.mockResolvedValueOnce("replaced");
    await wait(32_000);
    expect(track.stop).toHaveBeenCalled();
    expect(api.startShare).toHaveBeenCalledTimes(1);
    expect(box.textContent).toContain("This tab is now shared from another window.");
  });

  it.each([
    ["Stop sharing is pressed", () => press("Stop sharing")],
    ["the browser ends it", () => act(async () => void track.dispatchEvent(new Event("ended")))],
    ["the block goes", () => act(async () => root.render(null))],
  ])("lets the tab go and says so once when %s", async (_what, end) => {
    await wait(1000);
    await end();
    await wait(10_000);
    expect(track.stop).toHaveBeenCalled();
    expect(ids(api.stopShare)).toEqual(["share1"]);
    expect(api.keepShot).toHaveBeenCalledTimes(1);
  });

  it("waits for a picture on its way before it says it stopped", async () => {
    let land!: () => void;
    api.keepShot.mockImplementationOnce(() => new Promise<undefined>((r) => (land = () => r(undefined))));
    await wait(1000);
    await press("Stop sharing");
    expect(api.stopShare).not.toHaveBeenCalled();
    await act(async () => land());
    expect(api.stopShare).toHaveBeenCalledTimes(1);
  });
});
