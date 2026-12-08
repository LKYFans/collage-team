// Progress and the chat reader in the student app (0064): switched off unless
// NEXT_PUBLIC_PROGRESS_TAB is "1", and when on, a chat's owner — and nobody
// else — can redact a message in it, after saying yes to what that means.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Enrolment } from "@/checkins/studentData";
import { DEMO_CHATS } from "@/progress/demo";
import { demoTrail } from "@/progress/demoTrail";
import type { ChatTranscript, Message } from "@/progress/types";

const WEEK1 = "2026-10-26";

// Ada (a1) on Team Alpha, with Bea (a2) beside her: the demo's own ids.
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
  return {
    ...real,
    getEnrolment: vi.fn(async () => enrolment),
    listAssignments: vi.fn(async () => []),
  };
});

function transcript(chatId: string): ChatTranscript {
  const trail = demoTrail(WEEK1);
  const demo = DEMO_CHATS.find((c) => c.key === chatId)!;
  const texts = demo.uploads.flatMap((u) => u.messages);
  return {
    chat: trail.chats.find((c) => c.id === chatId)!,
    uploads: trail.uploads.filter((u) => u.chat_id === chatId),
    messages: trail.messages
      .filter((m) => m.chat_id === chatId)
      .map((m, i): Message => ({ ...m, body: m.redacted_at ? null : texts[i].text ?? "" })),
  };
}

const loadTrail = vi.fn(async () => demoTrail(WEEK1));
const loadTranscript = vi.fn(async (id: string) => transcript(id));
const redactMessage = vi.fn(async () => "2026-12-08T18:00:00.000Z");
vi.mock("@/progress/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/progress/data")>();
  return { ...real, loadTrail, loadTranscript, redactMessage };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
const click = async (el: Element | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
const button = (text: string | RegExp) =>
  [...host.querySelectorAll("button")].find((b) =>
    typeof text === "string" ? b.textContent?.trim() === text : text.test(b.textContent ?? ""),
  );

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/ck");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function mountApp(flag: string | undefined) {
  if (flag !== undefined) vi.stubEnv("NEXT_PUBLIC_PROGRESS_TAB", flag);
  vi.resetModules();
  const { StudentApp } = await import("./StudentApp");
  await act(async () => {
    root.render(<StudentApp account="ada@example.edu" onSignOut={async () => undefined} />);
  });
  await settle();
}

describe("the Progress tab", () => {
  it("is not there unless the flag is on, and a link to it lands on the assignments", async () => {
    window.history.replaceState(null, "", "/ck?s=progress");
    await mountApp(undefined);
    const labels = [...host.querySelectorAll(".sv-navbtn")].map((b) => b.textContent);
    expect(labels.some((l) => l?.includes("Progress"))).toBe(false);
    expect(loadTrail).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="progress-timeline"]')).toBeNull();
  });

  it("with the flag on, opens the timeline and puts itself on the URL", async () => {
    await mountApp("1");
    const nav = [...host.querySelectorAll(".sv-navbtn")].find((b) => b.textContent?.includes("Progress"));
    await click(nav);
    expect(window.location.search).toContain("s=progress");
    expect(host.querySelector('[data-testid="progress-timeline"]')).toBeTruthy();
    expect(loadTrail).toHaveBeenCalledWith("course", "alpha");
    const groups = [...host.querySelectorAll(".sv-pg-group h2")].map((h) => h.textContent);
    expect(groups[0]).toBe("Coming up");
  });
});

describe("the chat reader", () => {
  it("lets Ada redact in her own chat, only after she confirms", async () => {
    window.history.replaceState(null, "", "/ck?s=chats&chat=c1");
    await mountApp("1");
    expect(loadTranscript).toHaveBeenCalledWith("c1");
    const first = host.querySelector('[data-testid="chat-message"]')!;
    expect(first.textContent).toContain("Zendesk’s pricing");

    await click(first.querySelector("button"));
    expect(host.textContent).toContain("You can’t undo this.");
    expect(redactMessage).not.toHaveBeenCalled();

    await click(button("Keep it"));
    expect(host.textContent).not.toContain("You can’t undo this.");

    await click(host.querySelector('[data-testid="chat-message"] button'));
    const confirm = host.querySelector('[aria-label="Confirm redaction"]')!;
    await click([...confirm.querySelectorAll("button")].find((b) => b.textContent === "Redact"));
    expect(redactMessage).toHaveBeenCalledWith("c1-m1");
    const gone = host.querySelector('[data-redacted="true"]')!;
    expect(gone.textContent).toContain("Redacted by you on");
    expect(host.textContent).not.toContain("Zendesk’s pricing");
  });

  it("shows a teammate's chat with no way to redact or open it in claude.ai", async () => {
    window.history.replaceState(null, "", "/ck?s=chats&chat=c3");
    await mountApp("1");
    expect(host.textContent).toContain("Bea’s chat");
    expect(host.querySelectorAll('[data-testid="chat-message"]').length).toBe(4);
    expect(button(/^Redact/)).toBeUndefined();
    expect(host.textContent).not.toContain("Open in claude.ai");
  });

  it("says who redacted a message in a teammate's chat, and not what it said", async () => {
    // c2 is Ada's; seen from Bea's side its redaction is Ada's.
    const asBea = {
      ...enrolment,
      student: { ...enrolment.student, id: "a2", name: "Bea Moreau" },
    } as unknown as Enrolment;
    const data = await import("@/checkins/studentData");
    vi.mocked(data.getEnrolment).mockResolvedValueOnce(asBea);
    window.history.replaceState(null, "", "/ck?s=chats&chat=c2");
    await mountApp("1");
    const gone = host.querySelector('[data-redacted="true"]')!;
    expect(gone.textContent).toContain("Redacted by Ada on");
    expect(button(/^Redact/)).toBeUndefined();
  });
});
