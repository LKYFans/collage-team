// Which hand-in a student gets is HAND_IN's call (types.ts), not the screen's:
// a Challenge is a PDF with its pages filed under questions, a Combo a PDF
// read whole, an Assignment any file at all. And the sentences around the
// hand-in name what is being handed in — a student with a .docx is not told
// to upload a PDF.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import type { Activity, ActivityType, CheckIn, CheckInResult } from "@/checkins/types";

const hasFile = { value: false };

vi.mock("@/checkins/studentData", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ensureMyResult: vi.fn(async () => "r1"),
  findMyResult: vi.fn(async () => "r1"),
  listMyQuestions: vi.fn(async () => [{ id: "q1", activity_id: "a1", label: "1", position: 1 }]),
}));
vi.mock("@/checkins/submissions", () => ({
  getSubmissionFile: vi.fn(async () => (hasFile.value ? { id: "f1", path: "x" } : null)),
  listSubmissionPages: vi.fn(async () => []),
  markSubmitted: vi.fn(async () => undefined),
}));
// Each hand-in has its own tests. Here they only have to say which one rendered.
vi.mock("./PdfSubmit", () => ({
  PdfSubmit: (p: { mapPages?: boolean }) => (
    <div data-testid="pdf" data-map-pages={String(p.mapPages)} />
  ),
}));
vi.mock("./FileSubmit", () => ({
  FileSubmit: (p: { locked: boolean }) => <div data-testid="file" data-locked={String(p.locked)} />,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { SubmitScreen } = await import("./SubmitScreen");

const DAY = 24 * 60 * 60 * 1000;

function assignment(type: ActivityType, due: string | null = null): Assignment {
  const activity = {
    id: "a1",
    course_id: "c1",
    week: 2,
    title: "Week 2",
    type,
    stage: 1,
    due_at: due,
    individual_due_at: null,
    team_due_at: null,
    files: [],
    position: 1,
  } as unknown as Activity;
  return {
    activity,
    indivCheckIn: { id: "ci1", activity_id: "a1", kind: "individual" } as CheckIn,
    teamCheckIn: null,
    myResult: { id: "r1", check_in_id: "ci1", student_id: "s1", status: "draft" } as CheckInResult,
    teamResult: null,
    teamId: null,
    status: "Not started",
    grade: "—",
    teamGrade: "—",
    submitted: null,
    reopened: false,
  };
}

const enrolment = {
  student: { id: "s1", name: "Ada Lovelace" },
  course: { id: "c1", name: "Writing 10" },
  team: null,
  teammates: [],
  teams: [],
} as unknown as Enrolment;

let host: HTMLDivElement;
let root: Root;

async function show(a: Assignment): Promise<void> {
  await act(async () => {
    root.render(
      <SubmitScreen assignment={a} enrolment={enrolment} onBack={() => undefined} onChanged={() => undefined} />,
    );
  });
}

const submit = () =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Submit");

beforeEach(() => {
  hasFile.value = false;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("SubmitScreen picks the hand-in from HAND_IN", () => {
  it("gives an Assignment the any-file hand-in", async () => {
    await show(assignment("upload"));
    expect(host.querySelector('[data-testid="file"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="pdf"]')).toBeNull();
  });

  it("gives a Challenge a PDF with its pages filed under questions", async () => {
    await show(assignment("challenge"));
    expect(host.querySelector('[data-testid="pdf"]')?.getAttribute("data-map-pages")).toBe("true");
    expect(host.querySelector('[data-testid="file"]')).toBeNull();
  });

  it("gives a Combo a PDF read whole", async () => {
    await show(assignment("combo"));
    expect(host.querySelector('[data-testid="pdf"]')?.getAttribute("data-map-pages")).toBe("false");
  });
});

describe("the words around the hand-in name what is handed in", () => {
  it("asks for a file first on an Assignment, and a PDF on a Challenge", async () => {
    await show(assignment("upload"));
    expect(submit()?.disabled).toBe(true);
    expect(submit()?.title).toBe("Upload a file first");

    await show(assignment("challenge"));
    expect(submit()?.title).toBe("Upload a PDF first");
  });

  it("says the file was never submitted once an Assignment closes", async () => {
    hasFile.value = true;
    await show(assignment("upload", new Date(Date.now() - DAY).toISOString()));
    expect(host.textContent).toContain("Your file was never submitted");
    expect(host.textContent).not.toContain("PDF");
    expect(host.querySelector('[data-testid="file"]')?.getAttribute("data-locked")).toBe("true");
  });

  it("still says PDF for a Combo", async () => {
    hasFile.value = true;
    await show(assignment("combo", new Date(Date.now() - DAY).toISOString()));
    expect(host.textContent).toContain("Your PDF was never submitted");
  });
});
