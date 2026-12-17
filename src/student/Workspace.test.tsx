// The work space as a student uses it: their drafts and notes read in, what
// they type kept as the next draft once they pause, an earlier draft put back
// (what was there kept first), a note added beside the draft they're on, and
// nothing kept once the work is graded. Handing in is MyWork's own.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import type { Activity, CheckIn, CheckInResult } from "@/checkins/types";
import { IDLE_MS } from "@/work/model";
import type { DraftStamp, WorkNote } from "@/work/types";

const store = vi.hoisted(() => ({
  bodies: [] as string[],
  stamps: [] as { n: number; created_at: string; words: number }[],
  notes: [] as unknown[],
  failLoad: false,
}));

const work = vi.hoisted(() => ({
  loadDraftList: vi.fn(),
  loadDraftBody: vi.fn(),
  loadNotes: vi.fn(),
  saveDraft: vi.fn(),
  addNote: vi.fn(),
}));
vi.mock("@/work/data", () => work);

const tutor = vi.hoisted(() => ({
  askTutor: vi.fn(),
  loadTutorMessages: vi.fn(async () => []),
}));
vi.mock("@/work/tutor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/work/tutor")>()),
  ...tutor,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { Workspace } = await import("./Workspace");

const T0 = Date.UTC(2026, 11, 14, 15, 0);

function assignment(result: Partial<CheckInResult> | null = null): Assignment {
  return {
    activity: {
      id: "a1",
      course_id: "c1",
      title: "Essay 1",
      type: "assignment",
      stage: 1,
      files: [],
    } as unknown as Activity,
    indivCheckIn: {
      id: "ci1",
      activity_id: "a1",
      kind: "indiv",
    } as unknown as CheckIn,
    teamCheckIn: null,
    myResult: result
      ? ({
          id: "r1",
          check_in_id: "ci1",
          student_id: "s1",
          text: "",
          updated_at: null,
          ...result,
        } as CheckInResult)
      : null,
    teamResult: null,
    status: "Not started",
    grade: "—",
    teamGrade: "—",
    submitted: null,
  } as unknown as Assignment;
}

const enrolment = {
  student: { id: "s1", name: "Ada" },
  course: { id: "c1", name: "Writing 1" },
  team: null,
  teammates: [],
} as unknown as Enrolment;

let host: HTMLDivElement;
let root: Root;
const submit = vi.fn(async () => undefined);

async function show(a = assignment(), withTutor = false) {
  await act(async () => {
    root.render(
      <Workspace
        assignment={a}
        enrolment={enrolment}
        onBack={() => undefined}
        onSubmit={submit}
        tutor={withTutor}
      />,
    );
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

const box = () =>
  host.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label^="Your written answer"]',
  )!;
const noteBox = () =>
  host.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="New sticky note"]',
  )!;
const button = (text: string) =>
  Array.from(host.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === text,
  );

/** Types as a person does, through React's own change event. */
async function typeInto(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  store.bodies = ["First go", "First go, longer"];
  store.stamps = [
    { n: 1, created_at: new Date(T0 - 3_600_000).toISOString(), words: 2 },
    { n: 2, created_at: new Date(T0 - 3_500_000).toISOString(), words: 3 },
  ];
  store.notes = [
    {
      id: "n1",
      activity_id: "a1",
      student_id: "s1",
      body: "Check the units",
      color: "blue",
      draft_n: 1,
      created_at: new Date(T0 - 3_550_000).toISOString(),
    },
  ];
  store.failLoad = false;
  work.loadDraftList.mockImplementation(async (): Promise<DraftStamp[]> => {
    if (store.failLoad) throw new Error("No network.");
    return [...store.stamps];
  });
  work.loadDraftBody.mockImplementation(
    async (_a: string, _s: string, n: number) => store.bodies[n - 1],
  );
  work.loadNotes.mockImplementation(async () => [...store.notes] as WorkNote[]);
  work.saveDraft.mockImplementation(async (_a: string, body: string) => {
    if (store.bodies[store.bodies.length - 1] === body)
      return store.bodies.length;
    store.bodies.push(body);
    return store.bodies.length;
  });
  work.addNote.mockImplementation(
    async (_a: string, body: string, color: string) => ({
      id: "n" + Math.random(),
      activity_id: "a1",
      student_id: "s1",
      body: body.trim(),
      color,
      draft_n: store.bodies.length,
      created_at: new Date().toISOString(),
    }),
  );
  submit.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("the work space", () => {
  it("reads the student's drafts and notes, and says what is kept and who sees it", async () => {
    await show();
    expect(work.loadDraftList).toHaveBeenCalledWith("a1", "s1");
    expect(host.textContent).toContain(
      "Saved · draft 2 · every change is kept",
    );
    expect(host.textContent).toContain("2 kept");
    expect(host.textContent).toContain("Check the units");
    expect(host.textContent).toContain("Draft 1 ·");
    expect(host.textContent).toContain(
      "Your instructor and TFs can see your drafts and notes",
    );
  });

  it("on a new device, offers the newer last draft rather than keeping the empty box over it", async () => {
    await show();
    await wait(IDLE_MS * 10);
    expect(work.saveDraft).not.toHaveBeenCalled();
    expect(box().value).toBe("");
    expect(host.textContent).toContain("Your last draft (draft 2,");
    await act(async () => button("Put it in the box")!.click());
    expect(box().value).toBe("First go, longer");
    expect(host.textContent).not.toContain("Your last draft (draft 2,");
    await wait(IDLE_MS * 10);
    expect(work.saveDraft).not.toHaveBeenCalled(); // it is the last draft already
  });

  it("doesn't offer it when the answer handed in is newer, or the box already has it", async () => {
    await show(
      assignment({
        status: "submitted",
        text: "Handed in",
        updated_at: new Date(T0 - 60_000).toISOString(),
      }),
    );
    expect(box().value).toBe("Handed in");
    expect(host.textContent).not.toContain("Your last draft");
    await act(async () => root.unmount());
    root = createRoot(host);
    await show(
      assignment({
        status: "submitted",
        text: "First go, longer",
        updated_at: new Date(T0 - 7_200_000).toISOString(),
      }),
    );
    expect(host.textContent).not.toContain("Your last draft");
  });

  it("keeps what is typed as the next draft once the typing pauses", async () => {
    await show();
    await typeInto(box(), "A new answer");
    expect(work.saveDraft).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Saving…");
    await wait(IDLE_MS);
    expect(work.saveDraft).toHaveBeenCalledWith("a1", "A new answer");
    expect(host.textContent).toContain(
      "Saved · draft 3 · every change is kept",
    );
    expect(host.textContent).toContain("3 kept");
  });

  it("puts an earlier draft back, keeping what was in the box first", async () => {
    await show();
    await typeInto(box(), "Something else entirely");
    await act(async () => button("Show")!.click());
    await act(async () => {
      Array.from(host.querySelectorAll("button"))
        .filter((b) => b.textContent === "Use this draft")[0]
        .click();
    });
    await wait(0);
    expect(work.saveDraft).toHaveBeenCalledWith(
      "a1",
      "Something else entirely",
    );
    expect(box().value).toBe("First go");
    // The draft put back is a change like any other, kept in its turn.
    await wait(IDLE_MS);
    expect(work.saveDraft).toHaveBeenLastCalledWith("a1", "First go");
  });

  it("adds a note beside the draft the student is on", async () => {
    await show();
    await typeInto(noteBox(), "  Why does this diverge?  ");
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="pink"]')!.click(),
    );
    await act(async () => button("Add note")!.click());
    expect(work.addNote).toHaveBeenCalledWith(
      "a1",
      "  Why does this diverge?  ",
      "pink",
    );
    expect(host.textContent).toContain("Why does this diverge?");
    expect(noteBox().value).toBe("");
  });

  it("shows why a note wasn't added, and keeps its text", async () => {
    work.addNote.mockRejectedValueOnce(
      new Error("That part of the class is switched off just now."),
    );
    await show();
    await typeInto(noteBox(), "Idea");
    await act(async () => button("Add note")!.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "switched off",
    );
    expect(noteBox().value).toBe("Idea");
  });

  it("keeps nothing once the work is graded", async () => {
    await show(assignment({ status: "scored", text: "Final" }));
    expect(host.textContent).toContain("Graded · drafts are no longer kept");
    await typeInto(box(), "After the grade");
    await wait(IDLE_MS * 10);
    expect(work.saveDraft).not.toHaveBeenCalled();
    expect(button("Add note")!.disabled).toBe(true);
  });

  it("says when the drafts couldn't be read, and keeps none rather than guess", async () => {
    store.failLoad = true;
    await show();
    expect(host.textContent).toContain("Drafts aren't being kept: No network.");
    await typeInto(box(), "Typed anyway");
    await wait(IDLE_MS * 10);
    expect(work.saveDraft).not.toHaveBeenCalled();
  });

  it("keeps the first draft of a fresh assignment from the first word", async () => {
    store.stamps = [];
    store.bodies = [];
    store.notes = [];
    await show();
    expect(host.textContent).toContain(
      "Every change you make is kept as a draft",
    );
    expect(host.textContent).toContain("Start writing");
    await typeInto(box(), "Hello");
    await wait(IDLE_MS);
    expect(work.saveDraft).toHaveBeenCalledWith("a1", "Hello");
    expect(host.textContent).toContain("Saved · draft 1");
  });

  it("shows the tutor only where it's on, and closes it once graded", async () => {
    await show();
    expect(host.textContent).not.toContain("Ask the tutor");
    expect(tutor.loadTutorMessages).not.toHaveBeenCalled();
    await show(assignment(), true);
    expect(host.textContent).toContain("Ask the tutor");
    expect(tutor.loadTutorMessages).toHaveBeenCalledWith("a1", "s1");
    await show(assignment({ status: "scored" }), true);
    expect(host.textContent).toContain(
      "Graded · the tutor is closed for this assignment.",
    );
    expect(host.querySelector("#sv-tutor-q")).toBeNull();
  });

  it("keeps what's in the box as a draft before the tutor is asked, so it sees it", async () => {
    tutor.askTutor.mockResolvedValue({ ok: false, error: "x" });
    await show(assignment(), true);
    await typeInto(box(), "My newest thinking");
    await typeInto(
      host.querySelector<HTMLTextAreaElement>("#sv-tutor-q")!,
      "Is this right?",
    );
    expect(work.saveDraft).not.toHaveBeenCalled();
    await act(async () => button("Ask")!.click());
    await wait(0);
    expect(work.saveDraft).toHaveBeenCalledWith("a1", "My newest thinking");
    expect(tutor.askTutor).toHaveBeenCalledWith("a1", "Is this right?");
    expect(work.saveDraft.mock.invocationCallOrder[0]).toBeLessThan(
      tutor.askTutor.mock.invocationCallOrder[0],
    );
  });
});
