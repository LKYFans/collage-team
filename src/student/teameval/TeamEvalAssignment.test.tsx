// The student's team evaluation as they meet it: rate everyone on one grid,
// read what a score means there, have it save by itself, hand it in, and find
// it read only afterwards. Only the network is stubbed.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import type { EvalDraft } from "@/teameval/model";
import type { StudentTeamEval, TeamEvalQuestion } from "@/teameval/types";

const loadStudentTeamEval = vi.fn<() => Promise<StudentTeamEval>>();
const saveMyTeamEval = vi.fn<(activity: string, draft: EvalDraft, submit: boolean) => Promise<null>>();
vi.mock("@/teameval/data", () => ({ loadStudentTeamEval, saveMyTeamEval, loadMyTeamEvalResults: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { TeamEvalAssignment } = await import("./TeamEvalAssignment");

const category = (id: string, name: string) => ({
  id,
  name,
  activity_id: "a1",
  position: 0,
  created_at: "",
  levels: [1, 2, 3, 4, 5].map((n) => `${name} sentence ${n}`),
});
const question = (id: string, audience: TeamEvalQuestion["audience"], prompt: string): TeamEvalQuestion => ({
  id,
  audience,
  prompt,
  activity_id: "a1",
  position: 0,
  created_at: "",
});
const rating = (ratee_id: string, category_id: string, score: number) => ({
  activity_id: "a1",
  rater_id: "me",
  ratee_id,
  category_id,
  score,
  updated_at: "",
});
const answer = (subject_id: string, question_id: string, body: string) => ({
  activity_id: "a1",
  author_id: "me",
  subject_id,
  question_id,
  body,
  updated_at: "",
});

const blank: StudentTeamEval = {
  settings: {
    activity_id: "a1",
    peer_comments: true,
    release_comments: true,
    anonymize: true,
    late_points: 2,
    late_on: true,
    released_at: null,
    scored_at: null,
    updated_at: "",
  },
  categories: [category("effort", "Effort"), category("respect", "Respect")],
  questions: [
    question("well", "peer", "One thing they do well"),
    question("reflect", "self", "How did you contribute?"),
    question("note", "instructor", "Anything else?"),
  ],
  team: [
    { student_id: "me", name: "Eve", avatar_tint: null, is_me: true },
    { student_id: "ana", name: "Ana", avatar_tint: null, is_me: false },
    { student_id: "ben", name: "Ben", avatar_tint: null, is_me: false },
  ],
  ratings: [],
  comments: [],
  submission: null,
};
const complete: StudentTeamEval = {
  ...blank,
  ratings: ["ana", "ben", "me"].flatMap((p) => [rating(p, "effort", 4), rating(p, "respect", 3)]),
  comments: [answer("ana", "well", "Plans ahead"), answer("ben", "well", "Listens"), answer("me", "reflect", "I wrote the report")],
};
const submission = { activity_id: "a1", student_id: "me", submitted_at: "2026-09-02T10:00:00Z", late_override: null };

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.scrollIntoView = vi.fn();
  saveMyTeamEval.mockReset().mockResolvedValue(null);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(ev: StudentTeamEval, due_at: string | null = null) {
  loadStudentTeamEval.mockResolvedValue(ev);
  await act(async () => {
    root.render(
      <TeamEvalAssignment
        assignment={{ activity: { id: "a1", title: "Peer evaluation", due_at, individual_due_at: null, source_text: null } } as unknown as Assignment}
        enrolment={{ student: { id: "me" } } as unknown as Enrolment}
        onBack={() => undefined}
      />,
    );
  });
}
const button = (name: string, within: ParentNode = host) => {
  const b = [...within.querySelectorAll("button")].find((x) => x.textContent?.trim() === name);
  if (!b) throw new Error(`No button "${name}" in: ${host.textContent}`);
  return b;
};
const press = async (name: string, within?: ParentNode) => {
  await act(async () => button(name, within).click());
  // Going to a screen, or to one thing on it, lands a frame later.
  await act(async () => vi.advanceTimersByTimeAsync(20));
};
const dialog = () => host.querySelector<HTMLElement>("[role=alertdialog]")!;
const cell = (name: string) => host.querySelector<HTMLElement>(`[role=radiogroup][aria-label="${name}"]`)!;
const score = (name: string, n: number) => cell(name).querySelector<HTMLInputElement>(`[aria-label^="${n}:"]`)!;
const chosen = (name: string) => cell(name).querySelector<HTMLInputElement>("input:checked")?.getAttribute("aria-label") ?? null;
/** The sentences on show under the grid, and the one picked out. */
const key = () => host.querySelector<HTMLElement>("section[aria-label^='What each score means']:not([hidden])");
const pickedOut = () => key()?.querySelector("li.on")?.textContent ?? null;
const settle = () => act(async () => vi.advanceTimersByTimeAsync(1500));

describe("rating the team", () => {
  it("puts everyone and every category on one screen, themselves last", async () => {
    await open(blank);
    expect(host.textContent).toContain("0 of 9 answered");
    await press("Start");
    expect([...host.querySelectorAll("[role=radiogroup]")].map((g) => g.getAttribute("aria-label"))).toEqual([
      "Effort: Ana",
      "Respect: Ana",
      "Effort: Ben",
      "Respect: Ben",
      "Effort: yourself",
      "Respect: yourself",
    ]);
  });

  it("shows what all five scores mean before one is chosen, for the category the keyboard is on", async () => {
    await open(blank);
    await press("Start");
    await act(async () => score("Respect: Ben", 1).focus());
    for (const n of [1, 2, 3, 4, 5]) expect(key()?.textContent).toContain(`Respect sentence ${n}`);
    expect(pickedOut()).toBeNull();
    expect(chosen("Respect: Ben")).toBeNull();
  });

  it("choosing a score picks out its sentence and saves by itself", async () => {
    await open(blank);
    await press("Start");
    await act(async () => {
      score("Effort: Ana", 4).focus();
      score("Effort: Ana", 4).click();
    });
    expect(chosen("Effort: Ana")).toBe("4: Effort sentence 4");
    expect(pickedOut()).toContain("Effort sentence 4");
    expect(host.textContent).toContain("Saving…");
    await settle();
    expect(saveMyTeamEval).toHaveBeenCalledTimes(1);
    expect(saveMyTeamEval).toHaveBeenCalledWith("a1", { ratings: { ana: { effort: 4 } }, comments: {} }, false);
    expect(host.textContent).toContain("Saved");
  });

  it("says when a save didn't go through", async () => {
    saveMyTeamEval.mockRejectedValue(new Error("No connection"));
    await open(blank);
    await press("Start");
    await act(async () => score("Effort: Ana", 2).click());
    await settle();
    expect(host.textContent).toContain("Not saved");
    expect(host.querySelector("[role=alert]")?.textContent).toContain("No connection");
  });

  it("sends a change still waiting when they leave", async () => {
    await open(blank);
    await press("Start");
    await act(async () => score("Effort: Ana", 5).click());
    await act(async () => root.render(null));
    expect(saveMyTeamEval).toHaveBeenCalledWith("a1", { ratings: { ana: { effort: 5 } }, comments: {} }, false);
  });

  it("with no room for the columns, puts the sentence under the row it belongs to", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly cb: (e: { contentRect: { width: number } }[]) => void) {}
        observe() {
          this.cb([{ contentRect: { width: 330 } }]);
        }
        disconnect() {}
      },
    );
    await open(blank);
    await press("Start");
    expect(key()).toBeNull();
    await act(async () => score("Respect: Ben", 2).click());
    const ben = host.querySelector<HTMLElement>("section[aria-label=Ben]")!;
    expect([...ben.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["Respect sentence 2"]);
  });
});

describe("handing it in", () => {
  it("with something missed, says who and goes to it", async () => {
    await open({ ...complete, ratings: complete.ratings.filter((r) => !(r.ratee_id === "ben" && r.category_id === "respect")) });
    await press("Continue");
    await press("Written answers");
    await press("Submit");
    expect(dialog().textContent).toContain("Ben · 1 left");
    expect(dialog().textContent).not.toContain("Ana");
    await press("Go to Ben", dialog());
    expect(cell("Respect: Ben").contains(document.activeElement)).toBe(true);
    expect(saveMyTeamEval).not.toHaveBeenCalled();
  });

  it("goes to an unanswered question once every score is in, and never counts the optional note", async () => {
    await open({ ...complete, comments: complete.comments.filter((c) => c.subject_id !== "me") });
    await press("Continue");
    await press("Submit");
    expect(dialog().textContent).toContain("Yourself · 1 left");
    await press("Go to Yourself", dialog());
    expect(document.activeElement?.closest("label")?.textContent).toContain("How did you contribute?");
  });

  it("asks once, submits, and is then read only", async () => {
    await open(complete);
    await press("Continue");
    await press("Submit");
    expect(saveMyTeamEval).not.toHaveBeenCalled();
    loadStudentTeamEval.mockResolvedValue({ ...complete, submission });
    await press("Submit", dialog());
    expect(saveMyTeamEval.mock.calls.map((c) => c[2])).toEqual([true]);
    expect(host.textContent).toContain("Submitted");

    await press("View");
    expect(host.textContent).toContain("Submitted · read only");
    await act(async () => score("Effort: Ana", 1).click());
    await settle();
    expect(chosen("Effort: Ana")).toBe("4: Effort sentence 4");
    expect(saveMyTeamEval).toHaveBeenCalledTimes(1);
    await act(async () => score("Effort: Ana", 4).focus());
    expect(pickedOut()).toContain("Effort sentence 4");

    await press("Written answers");
    expect([...host.querySelectorAll("textarea")].map((t) => [t.value, t.readOnly])).toEqual([
      ["Plans ahead", true],
      ["Listens", true],
      ["I wrote the report", true],
    ]);
    expect(host.textContent).toContain("Sent anonymously");
    await press("Done");
    expect(button("View")).toBeTruthy();
  });

  it("is the grid alone when nothing is asked in writing", async () => {
    await open({ ...complete, questions: [], comments: [] });
    await press("Continue");
    await press("Submit");
    expect(dialog().textContent).toContain("Submit your evaluation?");
  });

  it("past the due date it is marked late and can still be filled in", async () => {
    await open(blank, "2020-01-01T00:00:00Z");
    expect(host.textContent).toContain("Late");
    await press("Start");
    await act(async () => score("Effort: Ben", 3).click());
    expect(chosen("Effort: Ben")).toBe("3: Effort sentence 3");
  });
});
