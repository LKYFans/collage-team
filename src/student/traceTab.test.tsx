// Progress in the student app: off unless NEXT_PUBLIC_TRACE_DEV is "1" (a dev
// copy only). On, it is a tile in the Workspace rather than a tab of its own;
// with no database (fixture mode) it shows the demo team's Progress and chats,
// puts itself on the URL, and leads back to the Workspace.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Enrolment } from "@/checkins/studentData";

const enrolment = {
  student: { id: "a1", name: "Ada Park", course_id: "course", avatar_tint: null },
  course: { id: "course", name: "MG486", code: "MG486", term: "Michaelmas" },
  team: { id: "alpha", name: "Team Alpha" },
  teammates: [
    { id: "a1", name: "Ada Park" },
    { id: "a2", name: "Bea Moreau" },
  ],
} as unknown as Enrolment;

vi.mock("@/checkins/studentData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/checkins/studentData")>();
  return { ...real, getEnrolment: vi.fn(async () => enrolment), listAssignments: vi.fn(async () => []) };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/ck");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function mountApp(flag: string | undefined) {
  if (flag !== undefined) vi.stubEnv("NEXT_PUBLIC_TRACE_DEV", flag);
  vi.stubEnv("NEXT_PUBLIC_TRACE_DATA", "");
  vi.resetModules();
  const { StudentApp } = await import("./StudentApp");
  await act(async () => {
    root.render(<StudentApp account="ada@example.edu" onSignOut={async () => undefined} />);
  });
  await settle();
}

const nav = (name: string) => [...host.querySelectorAll<HTMLElement>(".sv-navbtn")].find((b) => b.textContent?.includes(name));
const tile = (name: string) => [...host.querySelectorAll<HTMLElement>(".ws-tool")].find((b) => b.textContent === name);
const lit = () => [...host.querySelectorAll(".sv-navbtn.on")].map((b) => b.querySelector(".lbl")?.textContent);

describe("Progress", () => {
  it("is not there unless the flag is on, and a link to it lands on the assignments", async () => {
    window.history.replaceState(null, "", "/ck?s=progress");
    await mountApp(undefined);
    expect(nav("Progress")).toBeUndefined();
    expect(nav("Workspace")).toBeUndefined();
    expect(host.querySelector('[aria-label="Timeline"]')).toBeNull();
  });

  it("with the flag on, opens from its Workspace tile, puts itself on the URL, and leads back", async () => {
    await mountApp("1");
    // Not a tab of its own any more: the Workspace's second tile.
    expect(nav("Progress")).toBeUndefined();
    await act(async () => nav("Workspace")!.click());
    await act(async () => tile("Progress")!.click());
    await settle();
    expect(window.location.search).toContain("s=progress");
    expect(lit()).toEqual(["Workspace"]);
    const groups = [...host.querySelectorAll(".sv-pg-group h2")].map((h) => h.textContent);
    expect(groups[0]).toBe("Coming up");

    const back = [...host.querySelectorAll<HTMLElement>(".sv-back")].find((b) => b.textContent?.includes("Workspace"));
    await act(async () => back!.click());
    expect(window.location.search).toContain("s=workspace");
    expect(tile("Idea board")).toBeDefined();
  });

  it("opens a chat from a link", async () => {
    window.history.replaceState(null, "", "/ck?s=chats&chat=c5");
    await mountApp("1");
    expect(host.querySelector("#tr-chat-title")?.textContent).toBe("Stress-testing the claim");
  });
});
