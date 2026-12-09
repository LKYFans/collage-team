// Collage Capture on the teaching team's Chats view: who has it linked, what
// the last scan found (counts only), and "Scan now", which asks and changes no
// record.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFixtureCaptureLink, type CaptureLink, type CaptureLinkStatus, type Team } from "@/trace";
import { CaptureStatus } from "./CaptureStatus";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEAM: Team = {
  id: "t1",
  name: "Team Alpha",
  project: "Zendesk",
  members: [
    { id: "ba", name: "Bilal A.", initials: "BA" },
    { id: "ml", name: "Maya L.", initials: "ML" },
    { id: "jo", name: "Jonas O.", initials: "JO" },
  ],
};

const status = (studentId: string, over: Partial<CaptureLinkStatus> = {}): CaptureLinkStatus => ({
  studentId,
  linked: true,
  linkedAt: "2026-12-01T09:00:00Z",
  extensionVersion: "0.1.0",
  autoIncludeProject: false,
  claudeProjectName: null,
  scanRequestedAt: null,
  lastScanAt: "2026-12-08T10:00:00Z",
  lastScan: { counts: { chats_seen: 9, waiting: 2 }, problem: null },
  ...over,
});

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
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });

describe("[A7-ui] Collage Capture for the teaching team", () => {
  it("lists linked members with their last scan, and Scan now asks for that student", async () => {
    const link: CaptureLink = {
      ...createFixtureCaptureLink({ role: "staff", personId: "staff1" }),
      statusOf: vi.fn(async () => [status("ba"), status("ml", { linked: false })]),
      requestScan: vi.fn(async () => "2026-12-08T10:01:00Z"),
    };
    await act(async () => root.render(<CaptureStatus link={link} team={TEAM} />));
    await settle();
    expect(link.statusOf).toHaveBeenCalledWith(["ba", "ml", "jo"]);
    const text = host.textContent ?? "";
    expect(text).toContain("Bilal A.");
    expect(text).toContain("9 chats checked, 2 waiting for a decision");
    expect(text).toContain("Maya L.Unlinked");
    expect(text).not.toContain("Jonas O.");
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Scan now"]);
    await act(async () => buttons[0].click());
    await settle();
    expect(link.requestScan).toHaveBeenCalledWith("ba");
    expect(host.textContent).toContain("Asked. It scans within a minute or so");
  });

  it("shows nothing for a team where no one has linked it", async () => {
    await act(async () => root.render(<CaptureStatus link={createFixtureCaptureLink({ role: "staff", personId: "staff1" })} team={TEAM} />));
    await settle();
    expect(host.innerHTML).toBe("");
  });
});
