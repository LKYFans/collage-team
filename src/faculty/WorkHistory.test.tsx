// How students worked, as staff read it: every student on the roster with
// what they kept, then one student's drafts on a slider (starting at the
// last) with the notes they wrote beside them.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Student } from "@/checkins/types";

const work = vi.hoisted(() => ({
  loadWorkSummary: vi.fn(),
  loadDraftList: vi.fn(),
  loadDraftBody: vi.fn(),
  loadNotes: vi.fn(),
}));
vi.mock("@/work/data", () => work);

const tutor = vi.hoisted(() => ({
  loadTutorSummary: vi.fn(),
  loadTutorMessages: vi.fn(),
}));
vi.mock("@/work/tutor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/work/tutor")>()),
  ...tutor,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { WorkHistoryCard } = await import("./WorkHistory");
type TutorSwitch = import("./WorkHistory").TutorSwitch;

const T0 = Date.UTC(2026, 11, 14, 15, 0);
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const roster = [
  { id: "s1", name: "Ada" },
  { id: "s2", name: "Grace" },
] as unknown as Student[];
const bodies = ["One", "One two", "One two three"];

let host: HTMLDivElement;
let root: Root;

const button = (text: string) =>
  Array.from(host.querySelectorAll("button")).filter(
    (b) => b.textContent?.trim() === text,
  );
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  work.loadWorkSummary.mockResolvedValue([
    { student_id: "s1", drafts: 3, notes: 1, first_at: at(0), last_at: at(40) },
  ]);
  work.loadDraftList.mockResolvedValue([
    { n: 1, created_at: at(0), words: 1 },
    { n: 2, created_at: at(5), words: 2 },
    { n: 3, created_at: at(40), words: 3 },
  ]);
  work.loadDraftBody.mockImplementation(
    async (_a: string, _s: string, n: number) => bodies[n - 1],
  );
  tutor.loadTutorSummary.mockResolvedValue([
    { student_id: "s1", questions: 2, last_at: at(30) },
    { student_id: "s2", questions: 1, last_at: at(31) },
  ]);
  tutor.loadTutorMessages.mockResolvedValue([
    {
      id: "q1",
      role: "student",
      body: "Where do I start?",
      question_id: null,
      draft_n: null,
      created_at: at(0),
    },
    {
      id: "t1",
      role: "tutor",
      body: "What do you know?",
      question_id: "q1",
      draft_n: null,
      created_at: at(0),
    },
    {
      id: "q2",
      role: "student",
      body: "Is two right?",
      question_id: null,
      draft_n: 2,
      created_at: at(6),
    },
  ]);
  work.loadNotes.mockResolvedValue([
    {
      id: "n1",
      activity_id: "a1",
      student_id: "s1",
      body: "Try smaller steps",
      color: "green",
      draft_n: 1,
      created_at: at(1),
    },
  ]);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function show(withTutor: TutorSwitch | null = null) {
  await act(async () =>
    root.render(
      <WorkHistoryCard activityId="a1" roster={roster} tutor={withTutor} />,
    ),
  );
  await wait(0);
}

const tutorSwitch = (over: Partial<TutorSwitch> = {}): TutorSwitch => ({
  on: true,
  canChange: true,
  onChange: vi.fn(async () => undefined),
  ...over,
});

describe("how students worked", () => {
  it("lists every student on the roster with what they kept", async () => {
    await show();
    expect(work.loadWorkSummary).toHaveBeenCalledWith("a1");
    expect(host.textContent).toContain("1 of 2 have drafts or notes");
    const items = Array.from(host.querySelectorAll("li")).map(
      (li) => li.textContent,
    );
    expect(items[0]).toContain("Ada");
    expect(items[0]).toContain("3 drafts · 1 note");
    expect(items[1]).toContain("Grace");
    expect(items[1]).toContain("Nothing yet");
    expect(button("Open").map((b) => b.disabled)).toEqual([false, true]);
  });

  it("opens one student's drafts at the last, and moves through them", async () => {
    await show();
    await act(async () => button("Open")[0].click());
    await wait(200);
    expect(work.loadDraftList).toHaveBeenCalledWith("a1", "s1");
    expect(host.textContent).toContain("Draft 3 of 3");
    expect(host.textContent).toContain("One two three");
    expect(host.textContent).toContain("3 drafts in 2 sittings · 1 note");

    const slider = host.querySelector<HTMLInputElement>('input[type="range"]')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!;
      set.call(slider, "2");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await wait(200);
    expect(host.textContent).toContain("Draft 2 of 3");
    expect(host.textContent).toContain("2 words (+1 word)");
    expect(work.loadDraftBody).toHaveBeenLastCalledWith("a1", "s1", 2);
  });

  it("jumps to the draft a note was written beside", async () => {
    await show();
    await act(async () => button("Open")[0].click());
    await wait(200);
    const note = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Try smaller steps"),
    )!;
    expect(note.getAttribute("aria-pressed")).toBe("false");
    await act(async () => note.click());
    await wait(200);
    expect(host.textContent).toContain("Draft 1 of 3");
    expect(note.getAttribute("aria-pressed")).toBe("true");
    await act(async () => button("← Everyone")[0].click());
    expect(host.textContent).toContain("1 of 2 have drafts or notes");
  });

  it("reads no tutor questions where the class doesn't have AI for students", async () => {
    await show();
    await act(async () => button("Open")[0].click());
    await wait(200);
    expect(tutor.loadTutorSummary).not.toHaveBeenCalled();
    expect(tutor.loadTutorMessages).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("tutor");
  });

  it("with AI for students, counts each student's questions, and opens a student who only asked", async () => {
    await show(tutorSwitch());
    expect(tutor.loadTutorSummary).toHaveBeenCalledWith("a1");
    expect(host.textContent).toContain(
      "2 of 2 have drafts, notes or questions",
    );
    const items = Array.from(host.querySelectorAll("li")).map(
      (li) => li.textContent,
    );
    expect(items[0]).toContain("3 drafts · 1 note · 2 questions");
    expect(items[1]).toContain("0 drafts · 0 notes · 1 question");
    // The later of the last draft (at 40) and the last question (at 30, 31).
    expect(items[0]).toContain("last Mon, Dec 14 3:40 PM");
    expect(items[1]).toContain("last Mon, Dec 14 3:31 PM");
    expect(button("Open").map((b) => b.disabled)).toEqual([false, false]);
  });

  it("shows a student's questions and answers, each jumping to the draft they were on", async () => {
    await show(tutorSwitch());
    await act(async () => button("Open")[0].click());
    await wait(200);
    expect(tutor.loadTutorMessages).toHaveBeenCalledWith("a1", "s1");
    expect(host.textContent).toContain("1 note · 2 questions");
    expect(host.textContent).toContain("Questions to the tutor");
    const items = Array.from(host.querySelectorAll("ol li")).map(
      (li) => li.textContent,
    );
    expect(items[0]).toContain("Where do I start?");
    expect(items[0]).toContain("Before the first draft");
    expect(items[0]).toContain("What do you know?");
    expect(items[1]).toContain("Is two right?");
    expect(items[1]).toContain("No answer came back.");
    const jump = button("Draft 2")[0];
    expect(jump.getAttribute("aria-pressed")).toBe("false");
    await act(async () => jump.click());
    await wait(200);
    expect(host.textContent).toContain("Draft 2 of 3");
    expect(host.textContent).toContain("1 question to the tutor here");
    expect(jump.getAttribute("aria-pressed")).toBe("true");
  });

  it("turns the tutor off for this assignment, for whoever may change it", async () => {
    const sw = tutorSwitch();
    await show(sw);
    expect(host.textContent).toContain(
      "Students can ask the AI tutor on this assignment.",
    );
    await act(async () => button("Turn it off here")[0].click());
    expect(sw.onChange).toHaveBeenCalledWith(false);

    await show(tutorSwitch({ on: false }));
    expect(host.textContent).toContain(
      "The AI tutor is off for this assignment.",
    );
    expect(button("Turn it on here")).toHaveLength(1);

    await show(tutorSwitch({ canChange: false }));
    expect(button("Turn it off here")).toHaveLength(0);
  });

  it("says when turning it off didn't save", async () => {
    await show(
      tutorSwitch({
        onChange: vi.fn(async () => Promise.reject(new Error("Not yours."))),
      }),
    );
    await act(async () => button("Turn it off here")[0].click());
    await wait(0);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Not yours.",
    );
  });

  it("says when it couldn't read them", async () => {
    work.loadWorkSummary.mockRejectedValueOnce(new Error("Permission denied."));
    await show();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Permission denied.",
    );
  });
});
