// The tutor as a student uses it: their earlier questions read in, the draft
// in the box saved before each question, a question and its answer shown
// once both are kept, a question kept without an answer shown as such, and
// nothing to ask once the work is graded.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TutorMessage } from "@/assistant/studentAi";

const tutor = vi.hoisted(() => ({
  askTutor: vi.fn(),
  loadTutorMessages: vi.fn(),
}));
vi.mock("@/work/tutor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/work/tutor")>()),
  ...tutor,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { Tutor } = await import("./Tutor");

const T0 = Date.UTC(2026, 11, 14, 15, 0);
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const msg = (over: Partial<TutorMessage>): TutorMessage => ({
  id: "m",
  role: "student",
  body: "",
  question_id: null,
  draft_n: null,
  created_at: at(0),
  ...over,
});

let host: HTMLDivElement;
let root: Root;
let flush: ReturnType<typeof vi.fn>;

async function show(closed: string | null = null) {
  await act(async () => {
    root.render(
      <Tutor activityId="a1" studentId="s1" flush={flush} closed={closed} />,
    );
  });
  await act(async () => undefined);
}

const box = () => host.querySelector<HTMLTextAreaElement>("#sv-tutor-q");
const askButton = () =>
  Array.from(host.querySelectorAll("button")).find((b) =>
    /^Ask/.test(b.textContent?.trim() ?? ""),
  );
const lines = () =>
  Array.from(host.querySelectorAll(".sv-tutor-msg, .sv-tutor-missing")).map(
    (e) => e.textContent,
  );

function type(text: string) {
  const el = box()!;
  const set = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!;
  act(() => {
    set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function ask() {
  await act(async () => {
    askButton()!.click();
  });
  await act(async () => undefined);
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  flush = vi.fn(async () => undefined);
  tutor.loadTutorMessages.mockResolvedValue([
    msg({ id: "q1", body: "Where do I start?", created_at: at(0) }),
    msg({
      id: "t1",
      role: "tutor",
      body: "What do you know already?",
      question_id: "q1",
      created_at: at(1),
    }),
    msg({ id: "q2", body: "Is this right?", draft_n: 4, created_at: at(10) }),
  ]);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe("Tutor", () => {
  it("says the instructor reads it and that it won't write the answer, and shows the conversation so far", async () => {
    await show();
    expect(tutor.loadTutorMessages).toHaveBeenCalledWith("a1", "s1");
    expect(host.textContent).toContain(
      "Your instructor can read this conversation.",
    );
    expect(host.textContent).toContain("It won't write your answer.");
    const shown = lines();
    expect(shown[0]).toMatch(/^Where do I start\?You · /);
    expect(shown[1]).toMatch(/^What do you know already\?Tutor · /);
    expect(shown[2]).toMatch(/^Is this right\?You · .* · at draft 4$/);
    expect(shown[3]).toBe("No answer came back for this one.");
  });

  it("saves the draft first, then asks, and shows the question and answer once both are kept", async () => {
    tutor.askTutor.mockResolvedValue({
      ok: true,
      question: msg({
        id: "q3",
        body: "Why mass?",
        draft_n: 5,
        created_at: at(20),
      }),
      answer: msg({
        id: "t3",
        role: "tutor",
        body: "What does the cart resist?",
        question_id: "q3",
        created_at: at(21),
      }),
    });
    await show();
    type("  Why mass?  ");
    await ask();
    expect(flush).toHaveBeenCalledTimes(1);
    expect(tutor.askTutor).toHaveBeenCalledWith("a1", "Why mass?");
    expect(flush.mock.invocationCallOrder[0]).toBeLessThan(
      tutor.askTutor.mock.invocationCallOrder[0],
    );
    expect(lines().slice(-2)).toEqual([
      expect.stringMatching(/^Why mass\?You · .* · at draft 5$/),
      expect.stringMatching(/^What does the cart resist\?Tutor/),
    ]);
    expect(box()!.value).toBe("");
  });

  it("asks anyway when the draft couldn't be saved", async () => {
    flush.mockRejectedValue(new Error("offline"));
    tutor.askTutor.mockResolvedValue({ ok: false, error: "Nope." });
    await show();
    type("Help");
    await ask();
    expect(tutor.askTutor).toHaveBeenCalled();
  });

  it("shows a question that was kept without an answer as such, with why, and leaves it in the box", async () => {
    tutor.askTutor.mockResolvedValue({
      ok: false,
      error: "The tutor is busy right now. Ask again in a minute.",
      question: msg({ id: "q3", body: "Why mass?", created_at: at(20) }),
    });
    await show();
    type("Why mass?");
    await ask();
    expect(lines().slice(-2)).toEqual([
      expect.stringMatching(/^Why mass\?You/),
      "No answer came back for this one.",
    ]);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "The tutor is busy right now. Ask again in a minute.",
    );
    expect(box()!.value).toBe("Why mass?");
  });

  it("adds nothing to the conversation when the question wasn't kept", async () => {
    tutor.askTutor.mockResolvedValue({
      ok: false,
      error: "The AI tutor is switched off for this class.",
    });
    await show();
    const before = lines().length;
    type("Why mass?");
    await ask();
    expect(lines()).toHaveLength(before);
    expect(host.textContent).toContain(
      "The AI tutor is switched off for this class.",
    );
  });

  it("asks nothing empty or over 2,000 characters, and counts as the limit nears", async () => {
    await show();
    expect(askButton()!.disabled).toBe(true);
    type("   ");
    expect(askButton()!.disabled).toBe(true);
    type("x".repeat(1_900));
    expect(askButton()!.disabled).toBe(false);
    expect(host.textContent).toContain("1,900 / 2,000 characters");
    type("x".repeat(2_001));
    expect(askButton()!.disabled).toBe(true);
    await ask();
    expect(tutor.askTutor).not.toHaveBeenCalled();
  });

  it("asks once at a time", async () => {
    let answer: (v: unknown) => void = () => undefined;
    tutor.askTutor.mockReturnValue(new Promise((r) => (answer = r)));
    await show();
    type("One");
    await ask();
    expect(askButton()!.textContent).toBe("Asking…");
    expect(askButton()!.disabled).toBe(true);
    expect(host.textContent).toContain("The tutor is thinking…");
    await act(async () => answer({ ok: false, error: "x" }));
    expect(tutor.askTutor).toHaveBeenCalledTimes(1);
  });

  it("is closed once graded, with the conversation still there", async () => {
    await show("Graded · the tutor is closed for this assignment.");
    expect(box()).toBeNull();
    expect(askButton()).toBeUndefined();
    expect(host.textContent).toContain(
      "Graded · the tutor is closed for this assignment.",
    );
    expect(lines()[0]).toMatch(/^Where do I start\?/);
  });

  it("still lets them ask when their earlier questions couldn't be read", async () => {
    tutor.loadTutorMessages.mockRejectedValue(new Error("down"));
    await show();
    expect(host.textContent).toContain(
      "Your earlier questions couldn't be read just now.",
    );
    type("Help");
    expect(askButton()!.disabled).toBe(false);
  });
});
