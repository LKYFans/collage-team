// Opening the hand-in screen makes the student's result row if there is none,
// and opening it is not allowed to fail because the row is already there.
//
// It did. The screen makes the row from a mount effect, React runs mount
// effects twice in development, both runs read "no row" and both inserted; the
// second hit the unique index and the student read "That already exists." over
// a hand-in that had just been made for them.
//
// The data layer is the real one. Only the table under it is replaced, by one
// that answers after a tick (so two calls really do overlap) and refuses a
// second row for the same student and check-in, the way uniq_result_student
// (0001) does.

import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Assignment, Enrolment } from "@/checkins/studentData";
import type { Activity, CheckIn } from "@/checkins/types";

interface Row {
  [col: string]: unknown;
}

let results: Row[] = [];
let inserts = 0;
/** Runs once, just before the next insert lands: another tab getting there first. */
let beforeInsert: (() => void) | null = null;

const DUPLICATE = {
  message: 'duplicate key value violates unique constraint "uniq_result_student"',
};

/** Just enough of a PostgREST builder for findMyResult, ensureMyResult and listMyQuestions. */
function from(table: string) {
  const filters: [string, unknown][] = [];
  let payload: Row | null = null;
  const run = () => {
    if (table !== "check_in_results") return { data: [], error: null };
    if (!payload) {
      return { data: results.filter((r) => filters.every(([c, v]) => r[c] === v)), error: null };
    }
    inserts += 1;
    const first = beforeInsert;
    beforeInsert = null;
    first?.();
    const taken = results.some(
      (r) => r.check_in_id === payload!.check_in_id && r.student_id === payload!.student_id,
    );
    if (taken) return { data: null, error: DUPLICATE };
    const row = { id: `r${results.length + 1}`, ...payload };
    results.push(row);
    return { data: [row], error: null };
  };
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (filters.push([c, v]), q),
    limit: () => q,
    order: () => q,
    insert: (row: Row) => ((payload = row), q),
    then: (ok: (r: unknown) => unknown, no?: (e: unknown) => unknown) =>
      new Promise((r) => setTimeout(r, 0)).then(run).then(ok, no),
  };
  return q;
}

vi.mock("@/lib/supabaseClient", () => ({ requireSupabase: () => ({ from }) }));
vi.mock("@/checkins/submissions", () => ({
  getSubmissionFile: vi.fn(async () => null),
  listSubmissionPages: vi.fn(async () => []),
  markSubmitted: vi.fn(async () => undefined),
}));
// The hand-in below the header says which result row it was given.
vi.mock("./FileSubmit", () => ({
  FileSubmit: (p: { resultId: string | null }) => <div data-testid="file" data-result={p.resultId ?? ""} />,
}));
vi.mock("./PdfSubmit", () => ({ PdfSubmit: () => <div data-testid="pdf" /> }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { SubmitScreen } = await import("./SubmitScreen");

const assignment = {
  activity: {
    id: "a1",
    course_id: "c1",
    week: 1,
    title: "Essay 1",
    type: "upload",
    stage: 1,
    due_at: null,
    individual_due_at: null,
    team_due_at: null,
    files: [],
    position: 1,
  } as unknown as Activity,
  indivCheckIn: { id: "ci1", activity_id: "a1", kind: "individual" } as CheckIn,
  teamCheckIn: null,
  // New to the student: the list behind this screen read no row for it.
  myResult: null,
  teamResult: null,
  teamId: null,
  status: "Not started",
  grade: "—",
  teamGrade: "—",
  submitted: null,
  reopened: false,
} as Assignment;

const enrolment = {
  student: { id: "s1", name: "Ada Lovelace" },
  course: { id: "c1", name: "Writing 10" },
  team: null,
  teammates: [],
  teams: [],
} as unknown as Enrolment;

let host: HTMLDivElement;
let root: Root;

/** Mounted the way next dev mounts it: every mount effect runs twice. */
async function open(): Promise<void> {
  await act(async () => {
    root.render(
      <StrictMode>
        <SubmitScreen assignment={assignment} enrolment={enrolment} onBack={() => undefined} onChanged={() => undefined} />
      </StrictMode>,
    );
  });
  await vi.waitFor(() => expect(host.querySelector('[data-testid="file"]')).toBeTruthy());
  // Both runs of the effect have settled, not only the first.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

beforeEach(() => {
  results = [];
  inserts = 0;
  beforeInsert = null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("opening the hand-in screen", () => {
  it("makes one row and shows no error when the screen asks for it twice at once", async () => {
    await open();

    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).not.toContain("already exists");
    expect(results).toHaveLength(1);
    // One request, not two with the second refused: a refused one is the 409
    // in the browser's console.
    expect(inserts).toBe(1);
    expect(host.querySelector('[data-testid="file"]')?.getAttribute("data-result")).toBe("r1");
  });

  it("takes the row that is there when the create is refused as a duplicate", async () => {
    // The same student in another tab, between this tab's read and its write.
    beforeInsert = () => {
      results.push({ id: "r-other-tab", check_in_id: "ci1", student_id: "s1", status: "draft" });
    };

    await open();

    expect(inserts).toBe(1);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).not.toContain("already exists");
    expect(results).toHaveLength(1);
    expect(host.querySelector('[data-testid="file"]')?.getAttribute("data-result")).toBe("r-other-tab");
  });
});

describe("ensureMyResult", () => {
  it("gives two callers at once the same row", async () => {
    const { ensureMyResult } = await import("@/checkins/studentData");
    const [a, b] = await Promise.all([ensureMyResult("ci1", "s1"), ensureMyResult("ci1", "s1")]);
    expect(a).toBe("r1");
    expect(b).toBe("r1");
    expect(results).toHaveLength(1);
  });

  it("still reports a failure that is not a duplicate", async () => {
    const { ensureMyResult } = await import("@/checkins/studentData");
    beforeInsert = () => {
      throw new Error("network down");
    };
    await expect(ensureMyResult("ci1", "s1")).rejects.toThrow("network down");
    // And the failure is not remembered: the next open tries again.
    await expect(ensureMyResult("ci1", "s1")).resolves.toBe("r1");
  });
});
