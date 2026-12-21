// The finish buttons on the grading page.
//
// For the instructor on a combo the total beside them reads out of the week's
// total (Kelly's 30: 20 of its own plus the completions), not the combo's own
// points, and releasing asks first while a completion in the week is still
// unmarked. For a TF nothing releases: the mark goes to the instructor (0038),
// and the buttons say so. "…and next" finishes and moves to the next person,
// but only once the send has landed.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity } from "@/checkins/types";
import type { FacultyData } from "./FacultyApp";

const ladder = [
  { id: "ri1", activity_id: "act1", row_index: 0, description: "Full marks", deduction: 0, is_custom: true, question_label: "Mark-up" },
  { id: "ri2", activity_id: "act1", row_index: 1, description: "Missing markup", deduction: 2, is_custom: true, question_label: "Mark-up" },
];
const releaseMark = vi.fn(async () => undefined);
const sendForReview = vi.fn(async () => undefined);
const setActivityPoints = vi.fn(async () => undefined);
const onChanged = vi.fn();
const onError = vi.fn();

vi.mock("@/checkins/data", () => ({ openResultsFor: vi.fn(async () => 0) }));
vi.mock("./facultyData", () => ({
  addRubricItem: vi.fn(async () => undefined),
  clearMark: vi.fn(async () => undefined),
  ensureRubric: vi.fn(async () => ladder),
  listMarks: vi.fn(async () => []),
  releaseMany: vi.fn(async () => ({ released: 0, failed: [] })),
  releaseMark: (...a: unknown[]) => releaseMark(...(a as [])),
  seedComboIfBlank: vi.fn(async () => false),
  sendForReview: (...a: unknown[]) => sendForReview(...(a as [])),
  sendManyForReview: vi.fn(async () => ({ sent: 0, failed: [] })),
  setActivityPoints: (...a: unknown[]) => setActivityPoints(...(a as [])),
  setFeedback: vi.fn(async () => undefined),
  setMark: vi.fn(async () => undefined),
  updateRubricItem: vi.fn(async () => undefined),
}));
vi.mock("./SubmissionPages", () => ({ SubmissionPages: () => <div>PAGES</div> }));
vi.mock("./ActivityTeamPanel", () => ({ ActivityTeamPanel: () => <div>TEAM PANEL</div> }));

// Images on the comment have their own tests (commentImages.test.tsx).
vi.mock("@/checkins/useFeedbackImages", () => ({
  useFeedbackImages: () => ({
    images: [],
    urls: new Map(),
    uploading: 0,
    unavailable: null,
    loaded: true,
    attach: async () => undefined,
    remove: async () => undefined,
  }),
  imageFilesOf: () => [],
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { GradingScreen } = await import("./GradingScreen");

const combo = {
  id: "act1", course_id: "c1", week: 10, title: "Week 10 Combo", type: "combo",
  stage: 2, position: 1, resubmit_mode: "team", completion: false,
  question_count: 1, points_total: 2, points_per_question: 2,
} as unknown as Activity;
const tutorial = {
  id: "tut", course_id: "c1", week: 10, title: "Tutorial", type: "challenge",
  stage: 2, position: 0, completion: true, question_count: 1, points_total: 5,
} as unknown as Activity;

function facultyData(owner: boolean, tutorialStatus = "submitted"): FacultyData {
  return {
    course: { id: "c1", name: "AP 50", code: "AP50" },
    weeks: [],
    roster: [{ id: "s1", name: "Caleb Han", avatar_tint: null, course_id: "c1", position: 0 }],
    activities: [combo, tutorial],
    questions: [{ id: "q1", activity_id: "act1", label: "Mark-up", position: 0, points: 2 }],
    checkIns: [
      { id: "ci-i", activity_id: "act1", kind: "individual", label: "Individual" },
      { id: "ci-t", activity_id: "tut", kind: "individual", label: "Individual", max_points: null },
    ],
    results: [
      { id: "r1", check_in_id: "ci-i", student_id: "s1", team_id: null, status: "submitted" },
      { id: "r2", check_in_id: "ci-t", student_id: "s1", team_id: null, status: tutorialStatus, is_ci: true, ci_met: true },
    ],
    teams: [],
    tfs: [],
    stats: new Map(),
    can: { isOwner: owner, author: owner, grade: true, rubric: true, release: owner, runCheckIns: true, manageRoster: owner, manageTFs: owner },
  } as unknown as FacultyData;
}

let host: HTMLDivElement;
let root: Root;

async function mount(data: FacultyData): Promise<void> {
  await act(async () => {
    root.render(
      <GradingScreen
        data={data}
        activity={data.activities[0]}
        onBack={() => undefined}
        onOpenCheckIn={() => undefined}
        onChanged={onChanged}
        onError={onError}
      />,
    );
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

/** The button whose whole label is `name`: its aria-label, else its text. */
const button = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
  )!;

/** What the footer total reads, e.g. "2 / 7". */
const total = () => host.textContent?.match(/Total([\d.—]+ \/ [\d.]+)/)?.[1];

/** Whose work is on screen. */
const heading = () => host.querySelector("h1")?.textContent ?? "";

// The rung that awards the question's 2: "Full marks", on the Mark-up ladder.
async function markFull() {
  await act(async () => button("2 points: Full marks").click());
}

describe("the finish button on a combo", () => {
  it("reads out of the week's total, and asks before releasing while the tutorial is unmarked", async () => {
    await mount(facultyData(true));
    await markFull();
    expect(total()).toBe("2 / 7");
    const btn = button("Release");
    expect(btn.disabled).toBe(false);

    await act(async () => btn.click());
    expect(releaseMark).not.toHaveBeenCalled();
    const dialog = host.querySelector('[role="alertdialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain("Tutorial completion");
    expect(dialog?.textContent).toContain("2 / 7 pts");

    await act(async () => button("Release anyway").click());
    expect(releaseMark).toHaveBeenCalledWith("r1", false, true);
    expect(onChanged).toHaveBeenCalled();
  });

  it("Cancel keeps the grade unreleased", async () => {
    await mount(facultyData(true));
    await markFull();
    await act(async () => button("Release").click());
    await act(async () => button("Cancel").click());
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(releaseMark).not.toHaveBeenCalled();
  });

  it("releases straight away once the week is fully marked", async () => {
    await mount(facultyData(true, "scored"));
    await markFull();
    // The released tutorial adds its 5.
    expect(total()).toBe("7 / 7");
    await act(async () => button("Release").click());
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(releaseMark).toHaveBeenCalledWith("r1", false, true);
  });
});

// Two people to mark: Caleb first (the list is by name), then Wei.
function twoStudents(owner: boolean, tutorialStatus = "submitted"): FacultyData {
  const d = facultyData(owner, tutorialStatus);
  return {
    ...d,
    roster: [...d.roster, { id: "s2", name: "Wei Ng", avatar_tint: null, course_id: "c1", position: 1 }],
    results: [...d.results, { id: "r3", check_in_id: "ci-i", student_id: "s2", team_id: null, status: "submitted" }],
  } as unknown as FacultyData;
}

describe("finishing and moving to the next person", () => {
  it("sends, then moves to the next person", async () => {
    await mount(twoStudents(false));
    expect(heading()).toContain("Caleb Han");
    await markFull();

    await act(async () => button("Send for review and next: Wei Ng").click());
    expect(sendForReview).toHaveBeenCalledWith("r1", false, true);
    expect(heading()).toContain("Wei Ng");
    // A fresh person starts unmarked.
    expect(total()).toBe("0 / 7");
  });

  it("stays on this person when the send fails", async () => {
    sendForReview.mockRejectedValueOnce(new Error("offline"));
    await mount(twoStudents(false));
    await markFull();

    await act(async () => button("Send for review and next: Wei Ng").click());
    expect(onError).toHaveBeenCalled();
    expect(heading()).toContain("Caleb Han");
    expect(total()).toBe("2 / 7");
  });

  it("asks the early-release question first, and moves on only once released", async () => {
    await mount(twoStudents(true));
    await markFull();

    await act(async () => button("Release and next: Wei Ng").click());
    expect(host.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(heading()).toContain("Caleb Han");

    await act(async () => button("Release anyway").click());
    expect(releaseMark).toHaveBeenCalledWith("r1", false, true);
    expect(heading()).toContain("Wei Ng");
  });

  it("offers a plain Next while this person cannot be sent yet", async () => {
    await mount(twoStudents(false));
    expect(button("Send for review").disabled).toBe(true);
    expect(button("Send for review and next: Wei Ng")).toBeUndefined();

    await act(async () => button("Next: Wei Ng").click());
    expect(heading()).toContain("Wei Ng");
    expect(sendForReview).not.toHaveBeenCalled();
    expect(releaseMark).not.toHaveBeenCalled();
  });

  it("has no next button on the last person", async () => {
    await mount(twoStudents(false));
    await act(async () => button("Next: Wei Ng").click());
    expect(
      [...host.querySelectorAll("button")].some((b) => /^Next: |and next: /.test(b.textContent ?? "")),
    ).toBe(false);
  });
});

// The Mark-up ladder pays two different rungs the same 2 (comboRubric.ts). A
// mark is the rung, not its value, so each must be pickable on its own and
// the words under the row must say which one it is.
describe("two rungs worth the same", () => {
  const sameTwo = [
    { id: "rA", activity_id: "act1", row_index: 0, description: "Some effort to reflect", deduction: 0, is_custom: true, question_label: "Mark-up" },
    { id: "rB", activity_id: "act1", row_index: 1, description: "All prompts answered", deduction: 0, is_custom: true, question_label: "Mark-up" },
    { id: "rC", activity_id: "act1", row_index: 2, description: "Missing markup", deduction: 2, is_custom: true, question_label: "Mark-up" },
  ];

  it("are picked apart, and the caption tells them apart", async () => {
    const { ensureRubric, setMark, clearMark } = await import("./facultyData");
    vi.mocked(ensureRubric).mockResolvedValueOnce(sameTwo as never);
    await mount(facultyData(false));
    const a = button("2 points: Some effort to reflect");
    const b = button("2 points: All prompts answered");
    expect(a.textContent).toBe("2");
    expect(b.textContent).toBe("2");
    expect(host.textContent).toContain("Not marked yet");

    await act(async () => a.click());
    expect(setMark).toHaveBeenLastCalledWith("r1", 0, "rA", "q1");
    expect(a.getAttribute("aria-pressed")).toBe("true");
    expect(b.getAttribute("aria-pressed")).toBe("false");
    expect(host.textContent).toContain("Some effort to reflect");
    expect(host.textContent).not.toContain("All prompts answered");

    await act(async () => b.click());
    expect(setMark).toHaveBeenLastCalledWith("r1", 0, "rB", "q1");
    expect(a.getAttribute("aria-pressed")).toBe("false");
    expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(host.textContent).toContain("All prompts answered");
    expect(host.textContent).not.toContain("Some effort to reflect");

    // Looking at a rung shows its words without picking it.
    await act(async () => a.focus());
    expect(host.textContent).toContain("Some effort to reflect");
    expect(host.textContent).not.toContain("All prompts answered");
    await act(async () => a.blur());
    expect(host.textContent).toContain("All prompts answered");

    // A second press on the picked rung clears it.
    await act(async () => b.click());
    expect(clearMark).toHaveBeenCalledWith("r1", 0, "q1");
    expect(host.textContent).toContain("Not marked yet");
  });

  it("are listed high to low, ties in the ladder's order", async () => {
    const { ensureRubric } = await import("./facultyData");
    vi.mocked(ensureRubric).mockResolvedValueOnce([sameTwo[2], sameTwo[0], sameTwo[1]] as never);
    await mount(facultyData(false));
    const row = host.querySelector('[role="group"][aria-label="Question Mark-up levels"]')!;
    expect([...row.querySelectorAll("button")].map((x) => x.getAttribute("aria-label"))).toEqual([
      "2 points: Some effort to reflect",
      "2 points: All prompts answered",
      "0 points: Missing markup",
    ]);
  });
});

describe("a combo priced at the week", () => {
  it("says the 30 was typed on the combo, and what to set it to", async () => {
    const data = facultyData(true);
    // Questions add to 2, the tutorial adds 5, and somebody typed 7 on the combo.
    await mount({
      ...data,
      activities: [{ ...combo, points_total: 7, points_per_question: 7 }, tutorial],
    } as FacultyData);
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("set to 7 pts but its questions add up to 2 pts");
    expect(alert?.textContent).toContain("every score reads 5 too high");

    // One press sets it, and the parent re-reads.
    await act(async () => button("Set this combo to 2 pts").click());
    expect(setActivityPoints).toHaveBeenCalledWith("act1", 2);
    expect(onChanged).toHaveBeenCalled();
  });

  it("a TF is told to ask, and gets no button", async () => {
    const data = facultyData(false);
    await mount({
      ...data,
      activities: [{ ...combo, points_total: 7, points_per_question: 7 }, tutorial],
    } as FacultyData);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Ask the instructor to set it to 2 pts",
    );
    expect(button("Set this combo")).toBeUndefined();
  });

  it("says nothing when the combo is priced at its own questions", async () => {
    await mount(facultyData(true));
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});

describe("opening from the Review tab", () => {
  it("lands on the team half when the row was a team's, and stays there", async () => {
    const data = facultyData(true);
    const both = {
      ...data,
      activities: [{ ...combo, type: "challenge", completion: false }, tutorial],
      checkIns: [
        ...data.checkIns,
        { id: "ci-team", activity_id: "act1", kind: "team", label: "Team" },
      ],
      teams: [{ id: "t1", name: "Team 1", members: [] }],
      results: [
        ...data.results,
        { id: "r9", check_in_id: "ci-team", student_id: null, team_id: "t1", status: "needs_review", score: 1 },
      ],
    } as unknown as FacultyData;
    await act(async () => {
      root.render(
        <GradingScreen
          data={both}
          activity={both.activities[0]}
          focus={{ subjectId: "t1", kind: "team" }}
          onBack={() => undefined}
          onOpenCheckIn={() => undefined}
          onChanged={onChanged}
          onError={onError}
        />,
      );
    });
    // The team half is the check-in panel, and the toggle stays on it after
    // the mount effect that used to reset it.
    const teamToggle = [...host.querySelectorAll<HTMLButtonElement>(".fv-seg button")].find(
      (b) => b.textContent === "Team",
    )!;
    expect(teamToggle.className).toContain("on");
    expect(host.textContent).toContain("TEAM PANEL");
  });
});

describe("a TF's finish button", () => {
  it("sends for review instead of releasing, and never asks the combo question", async () => {
    await mount(facultyData(false));
    await markFull();
    expect(total()).toBe("2 / 7");
    const btn = button("Send for review");
    expect(btn.disabled).toBe(false);
    await act(async () => btn.click());
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(releaseMark).not.toHaveBeenCalled();
    expect(sendForReview).toHaveBeenCalledWith("r1", false, true);
    expect(onChanged).toHaveBeenCalled();
  });

  it("reads Sent for review once it has gone, and is done", async () => {
    const data = facultyData(false);
    await mount({
      ...data,
      results: data.results.map((r) => (r.id === "r1" ? { ...r, status: "needs_review", score: 2 } : r)),
    } as FacultyData);
    expect(host.textContent).toContain("Sent for review");
    expect(button("Sent for review").disabled).toBe(true);
    expect(host.textContent).toContain("Send for review");
  });

  it("keeps the completion answer on the radios after sending it", async () => {
    const data = facultyData(false);
    const tut = {
      ...data,
      activities: [tutorial, combo],
      results: data.results.map((r) =>
        r.id === "r2" ? { ...r, status: "needs_review", is_ci: true, ci_met: false } : r,
      ),
    } as FacultyData;
    await mount(tut);
    const notComplete = host.querySelector<HTMLButtonElement>('[role="radio"][aria-checked="true"]');
    expect(notComplete?.textContent).toContain("Not complete");
    expect(button("Send again").disabled).toBe(false);
  });

  it("cannot touch a released row", async () => {
    const data = facultyData(false);
    await mount({
      ...data,
      results: data.results.map((r) => (r.id === "r1" ? { ...r, status: "scored", score: 2 } : r)),
    } as FacultyData);
    const btn = button("Released");
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe("Released by the instructor");
  });
});

// One press puts every question on the line that takes nothing off.
describe("Give full marks", () => {
  const twoQuestions = (): FacultyData => {
    const d = facultyData(false);
    return {
      ...d,
      activities: [{ ...combo, question_count: 2, points_total: 4 } as Activity, tutorial],
      questions: [
        { id: "q1", activity_id: "act1", label: "Mark-up", position: 0, points: 2 },
        { id: "q2", activity_id: "act1", label: "Graph", position: 1, points: 2 },
      ],
    } as unknown as FacultyData;
  };
  const shared = { id: "ri3", activity_id: "act1", row_index: 2, description: "All there", deduction: 0, is_custom: true, question_label: null };

  it("marks every question at full, the question's own line first, then the shared one", async () => {
    const { ensureRubric, setMark } = await import("./facultyData");
    vi.mocked(ensureRubric).mockResolvedValueOnce([...ladder, shared] as never);
    await mount(twoQuestions());

    await act(async () => button("Give full marks").click());

    expect(setMark).toHaveBeenCalledTimes(2);
    expect(setMark).toHaveBeenNthCalledWith(1, "r1", 0, "ri1", "q1");
    expect(setMark).toHaveBeenNthCalledWith(2, "r1", 1, "ri3", "q2");
    expect(onChanged).toHaveBeenCalled();
    expect(button("Full marks given").disabled).toBe(true);
    // Every question has a pick, so the TF can send it on.
    expect(button("Send for review").disabled).toBe(false);
  });

  // A shared line is offered under every question, so with two lists open the
  // same line is on screen twice. Its pencil opens the one it was pressed in.
  it("opens an edit on a shared line under one question only", async () => {
    const { ensureRubric } = await import("./facultyData");
    vi.mocked(ensureRubric).mockResolvedValueOnce([...ladder, shared] as never);
    await mount(twoQuestions());
    const graph = host.querySelector('section[aria-label="Question Graph"]')!;
    for (const s of host.querySelectorAll("section")) {
      const levels = [...s.querySelectorAll("button")].find((b) => b.textContent === "All levels")!;
      await act(async () => levels.click());
    }
    const pencils = [...graph.querySelectorAll<HTMLButtonElement>('[aria-label="Edit this line"]')];
    expect(pencils).toHaveLength(1);
    await act(async () => pencils[0].click());
    const editing = host.querySelectorAll('[aria-label="Stop editing this line"]');
    expect(editing).toHaveLength(1);
    expect(graph.contains(editing[0])).toBe(true);
  });

  it("leaves a question with no zero line alone, and says so", async () => {
    const { setMark } = await import("./facultyData");
    await mount(twoQuestions());

    const give = button("Give full marks");
    expect(give.title).toContain("1 of 2 questions");
    await act(async () => give.click());

    expect(setMark).toHaveBeenCalledTimes(1);
    expect(setMark).toHaveBeenCalledWith("r1", 0, "ri1", "q1");
  });
});
