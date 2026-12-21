// A name on the activity page opens that student's work.
//
// The list on the right was read-only: to reach one student's submission,
// faculty pressed Grade now and stepped through the roster until they found
// them. Now a handed-in row (to grade, in review or released) hands its
// student to onGrade, and the grading page lands there. Not submitted has
// nothing behind it, so its rows stay plain text; a TF who cannot grade gets
// plain text everywhere.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity } from "@/checkins/types";
import type { FacultyData } from "./FacultyApp";

vi.mock("@/checkins/data", () => ({
  deleteActivity: vi.fn(async () => undefined),
  tintFor: () => null,
  updateActivity: vi.fn(async () => undefined),
}));
vi.mock("@/checkins/audio", () => ({ deleteActivityRecordings: vi.fn(async () => undefined) }));
vi.mock("@/checkins/purge", () => ({ purgeActivityStorage: vi.fn(async () => undefined) }));
vi.mock("./useSignedActivityFiles", () => ({
  useSignedActivityFiles: () => ({ urls: new Map(), refresh: vi.fn() }),
}));
vi.mock("./FacultyApp", () => ({
  linkToActivity: () => "https://example.test/a",
}));
vi.mock("./ActivityTeamPanel", () => ({ ActivityTeamPanel: () => null }));
// Who a hand-in was reopened for (0044). `reopens` is what the database holds.
const reopens = { value: [] as string[] };
const reopenHandIn = vi.fn(async () => undefined);
const closeHandIn = vi.fn(async () => undefined);
// Which result rows have a PDF on them, and when it was uploaded.
const uploads = { value: new Map<string, string>() };
const listUploads = vi.fn(async (ids: string[]) =>
  new Map([...uploads.value].filter(([id]) => ids.includes(id))),
);
const handInUpload = vi.fn(async () => undefined);
vi.mock("./facultyData", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listReopens: vi.fn(async () => reopens.value),
  reopenHandIn,
  closeHandIn,
  listUploads,
  handInUpload,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ActivityDetail } = await import("./ActivityDetail");

const combo = {
  id: "combo", course_id: "c1", week: 1, title: "Combo 1", type: "combo",
  stage: 2, position: 0, completion: false, question_count: 6, points_total: 20,
  files: [], visible_to_students: true,
} as unknown as Activity;

function data(over: Partial<FacultyData> = {}): FacultyData {
  return {
    activities: [combo],
    weeks: [],
    roster: [
      { id: "s1", name: "Ada Lovelace", avatar_tint: null },
      { id: "s2", name: "Ben Bo", avatar_tint: null },
      { id: "s3", name: "Cy Ng", avatar_tint: null },
      { id: "s4", name: "Di Ott", avatar_tint: null },
    ],
    teams: [],
    questions: [],
    checkIns: [{ id: "ci", activity_id: "combo", kind: "individual", max_points: 20 }],
    results: [
      { id: "r1", check_in_id: "ci", student_id: "s1", team_id: null, status: "scored", score: 18, is_ci: false, submitted_at: "2026-09-13T10:00:00Z" },
      { id: "r2", check_in_id: "ci", student_id: "s2", team_id: null, status: "needs_review", score: 14, is_ci: false, submitted_at: "2026-09-13T10:00:00Z" },
      { id: "r3", check_in_id: "ci", student_id: "s3", team_id: null, status: "submitted", score: null, is_ci: false, submitted_at: "2026-09-13T10:00:00Z" },
    ],
    stats: new Map(),
    can: { grade: true, author: true, rubric: true, release: true, runCheckIns: true },
    ...over,
  } as unknown as FacultyData;
}

let host: HTMLDivElement;
let root: Root;
const onGrade = vi.fn();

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

async function mount(d: FacultyData = data(), activity: Activity = combo) {
  await act(async () => {
    root.render(
      <ActivityDetail
        data={d}
        activity={activity}
        onBack={vi.fn()}
        onRubric={vi.fn()}
        onGrade={onGrade}
        onCheckIn={vi.fn()}
        onDuplicate={vi.fn()}
        onChanged={vi.fn()}
        onError={vi.fn()}
      />,
    );
  });
}

const rowFor = (name: string) =>
  [...host.querySelectorAll<HTMLElement>(".fv-hand-row")].find((el) => el.textContent?.includes(name))!;
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
};
/** The handed-in rows, top to bottom, by the name each one is announced with. */
const opened = () =>
  [...host.querySelectorAll("button")]
    .map((b) => b.getAttribute("aria-label"))
    .filter((l) => l?.startsWith("Open "));

describe("opening one student's work from the activity page", () => {
  it("a released, in-review or to-grade row opens that student on the grading page", async () => {
    await mount();
    for (const [name, id] of [["Ada", "s1"], ["Ben", "s2"], ["Cy", "s3"]] as const) {
      const row = rowFor(name);
      expect(row.tagName).toBe("BUTTON");
      await click(row);
      expect(onGrade).toHaveBeenLastCalledWith({ subjectId: id, kind: "individual" });
    }
  });

  it("a not-submitted row has nothing to open", async () => {
    await mount();
    // That group starts folded.
    await click([...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Not submitted"))!);
    expect(rowFor("Di").tagName).toBe("DIV");
  });

  it("Grade now still opens at the top, with no focus", async () => {
    await mount();
    const btn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Grade now")!;
    await click(btn);
    expect(onGrade).toHaveBeenLastCalledWith();
  });

  it("a TF who cannot grade gets plain rows", async () => {
    await mount(data({ can: { grade: false, author: false, rubric: false, release: false, runCheckIns: true } } as Partial<FacultyData>));
    expect(rowFor("Ada").tagName).toBe("DIV");
    expect(rowFor("Cy").tagName).toBe("DIV");
  });
});

// Everyone who handed in is one list. Each row ends with what it waits on or
// what it got: To grade, In review beside a mark the class cannot see yet, or
// the released mark alone.
describe("where each handed-in row stands", () => {
  it("lists what waits on a grader first, then in review, then released", async () => {
    await mount();
    expect(opened()).toEqual(["Open Cy Ng's work", "Open Ben Bo's work", "Open Ada Lovelace's work"]);
  });

  it("a to-grade row says To grade and has no mark", async () => {
    await mount();
    expect(rowFor("Cy").textContent).toContain("To grade");
    expect(rowFor("Cy").textContent).not.toContain("/ 20");
  });

  it("an in-review row says In review beside its mark", async () => {
    await mount();
    expect(rowFor("Ben").textContent).toContain("In review");
    expect(rowFor("Ben").textContent).toContain("14 / 20");
  });

  it("a released row shows its mark and nothing waiting", async () => {
    await mount();
    expect(rowFor("Ada").textContent).toContain("18 / 20");
    expect(rowFor("Ada").textContent).not.toMatch(/To grade|In review/);
  });
});

// Sections (0069). A chip per section narrows the lists to its students; the
// count and the bar stay course-wide, and the line under Grade now speaks for
// the section on screen. A TF who leads one section opens on it.
describe("the section chips over the list", () => {
  const sectioned = (over: Partial<FacultyData> = {}) => {
    const d = data(over);
    const inSection: Record<string, string> = { s1: "sec1", s2: "sec1", s3: "sec2", s4: "sec2" };
    return {
      ...d,
      roster: d.roster.map((st) => ({ ...st, section_id: inSection[st.id] })),
      sections: [
        { id: "sec1", course_id: "c1", name: "Section 1", position: 0 },
        { id: "sec2", course_id: "c1", name: "Section 2", position: 1 },
      ],
      tfs: [{ id: "tf1", name: "Hannah Liu", section_ids: ["sec1"] }],
      mySectionIds: [],
      ...over,
    } as unknown as FacultyData;
  };
  const chips = () => [
    ...host.querySelectorAll<HTMLElement>('[role="radiogroup"][aria-label="Section"] [role="radio"]'),
  ];
  const chip = (label: string) => chips().find((c) => c.textContent === label)!;
  const hint = () =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Grade now")!.nextElementSibling
      ?.textContent;

  it("shows no chips on a course without sections", async () => {
    await mount();
    expect(chips()).toEqual([]);
  });

  it("names each section with its TFs, and starts on all of them for the owner", async () => {
    await mount(sectioned());
    expect(chips().map((c) => c.textContent)).toEqual([
      "Section 1 · Hannah Liu",
      "Section 2",
      "All sections",
    ]);
    expect(chip("All sections").getAttribute("aria-checked")).toBe("true");
    expect(hint()).toBe("1 of 3 already graded");
  });

  it("picking a section narrows the rows and speaks for it under Grade now", async () => {
    await mount(sectioned());

    await click(chip("Section 2"));
    expect(chip("Section 2").getAttribute("aria-checked")).toBe("true");
    expect(opened()).toEqual(["Open Cy Ng's work"]);
    expect(hint()).toBe("0 of 1 graded in this section");

    await click(chip("Section 1 · Hannah Liu"));
    expect(opened()).toEqual(["Open Ben Bo's work", "Open Ada Lovelace's work"]);
    expect(hint()).toBe("1 of 2 graded in this section");
    await click([...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Not submitted"))!);
    expect(host.textContent).toContain("Everyone is in.");
    expect(rowFor("Di")).toBeUndefined();

    await click(chip("All sections"));
    expect(opened()).toHaveLength(3);
    expect(rowFor("Di")).toBeDefined();
    expect(hint()).toBe("1 of 3 already graded");
  });

  it("says so when nothing from the section is in yet", async () => {
    const d = sectioned();
    d.results = d.results.filter((r) => r.student_id !== "s3");
    await mount(d);
    await click(chip("Section 2"));
    expect(opened()).toEqual([]);
    expect(host.textContent).toContain("Nothing handed in from this section yet.");
    expect(hint()).toBe("Nothing handed in from this section yet");
  });

  it("a TF who leads one section opens on it", async () => {
    await mount(sectioned({ mySectionIds: ["sec2"] } as Partial<FacultyData>));
    expect(chip("Section 2").getAttribute("aria-checked")).toBe("true");
    expect(opened()).toEqual(["Open Cy Ng's work"]);
  });
});

// What the activity is out of used to live only in the editor, which a TF who
// cannot author never opens. It is a fact about the assignment, not a setting,
// so the read-only header states it for everyone.
describe("what the activity is out of, on the read-only header", () => {
  const tf = () =>
    data({ can: { grade: false, author: false, rubric: false, release: false, runCheckIns: true } } as Partial<FacultyData>);
  const headerLine = () => host.querySelector("h1.fv-display")?.nextElementSibling?.textContent ?? "";

  it("a TF sees the total under the title", async () => {
    await mount(tf());
    expect(headerLine()).toContain("out of 20 pts");
  });

  it("a completion activity says so instead of a number", async () => {
    const d = tf();
    d.activities = [{ ...combo, completion: true } as Activity];
    await act(async () => {
      root.render(
        <ActivityDetail
          data={d}
          activity={d.activities[0]}
          onBack={vi.fn()}
          onRubric={vi.fn()}
          onGrade={onGrade}
          onCheckIn={vi.fn()}
          onDuplicate={vi.fn()}
          onChanged={vi.fn()}
          onError={vi.fn()}
        />,
      );
    });
    expect(headerLine()).toContain("Marked for completion");
    expect(headerLine()).not.toContain("out of");
  });
});

// A student's hand-in closes at the deadline (0044). The instructor reopens it
// for one student at a time from Not submitted, and closes it again from
// Reopened — which lists every reopen that stands, including a student who has
// since handed in and left Not submitted.
describe("reopening a hand-in for one student", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const dueIn = (ms: number) =>
    ({ ...combo, due_at: new Date(Date.now() + ms).toISOString() }) as Activity;
  const owner = () =>
    data({ can: { isOwner: true, grade: true, author: true, rubric: true, release: true, runCheckIns: true } } as Partial<FacultyData>);
  const tf = () =>
    data({ can: { isOwner: false, grade: true, author: false, rubric: true, release: false, runCheckIns: true } } as Partial<FacultyData>);
  const buttonIn = (el: HTMLElement | undefined, text: string) =>
    [...(el?.querySelectorAll("button") ?? [])].find((b) => b.textContent?.trim() === text);
  const openNotSubmitted = () =>
    click([...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Not submitted"))!);
  const group = (label: string) =>
    [...host.querySelectorAll<HTMLElement>(".fv-hand-group")].find((b) => b.textContent?.includes(label));

  beforeEach(() => {
    reopens.value = [];
  });

  it("offers Reopen on a missing student once the deadline has passed", async () => {
    await mount(owner(), dueIn(-DAY));
    await openNotSubmitted();

    const reopen = buttonIn(rowFor("Di"), "Reopen");
    expect(reopen).toBeTruthy();
    await click(reopen!);

    expect(reopenHandIn).toHaveBeenCalledWith("combo", "s4");
    expect(rowFor("Di").textContent).toContain("Reopened");
    expect(buttonIn(rowFor("Di"), "Reopen")).toBeFalsy();
    expect(group("Reopened")?.textContent).toContain("1");
  });

  it("closes it again from Reopened", async () => {
    reopens.value = ["s4"];
    await mount(owner(), dueIn(-DAY));

    const rows = [...host.querySelectorAll<HTMLElement>(".fv-hand-row")].filter((el) =>
      el.textContent?.includes("Di Ott"),
    );
    const close = rows.map((r) => buttonIn(r, "Close")).find(Boolean);
    expect(close).toBeTruthy();
    await click(close!);

    expect(closeHandIn).toHaveBeenCalledWith("combo", "s4");
    expect(group("Reopened")).toBeFalsy();
  });

  it("lists a reopened student who has since handed in, so it can still be closed", async () => {
    // Cy (s3) has handed in, so their row there is a button and the Close lives here.
    reopens.value = ["s3"];
    await mount(owner(), dueIn(-DAY));
    expect(group("Reopened")).toBeTruthy();
    const closes = [...host.querySelectorAll<HTMLElement>(".fv-hand-row")]
      .filter((el) => el.tagName === "DIV" && el.textContent?.includes("Cy Ng"))
      .map((r) => buttonIn(r, "Close"));
    expect(closes.some(Boolean)).toBe(true);
  });

  it("offers nothing to reopen before the deadline, when nothing is closed", async () => {
    await mount(owner(), dueIn(DAY));
    await openNotSubmitted();
    expect(buttonIn(rowFor("Di"), "Reopen")).toBeFalsy();
  });

  it("offers nothing to reopen on an activity with no due date", async () => {
    await mount(owner(), combo);
    await openNotSubmitted();
    expect(buttonIn(rowFor("Di"), "Reopen")).toBeFalsy();
  });

  // 0055: a TF who grades reopens and closes, as the owner does.
  it("a grading TF can reopen and close", async () => {
    await mount(tf(), dueIn(-DAY));
    await openNotSubmitted();

    await click(buttonIn(rowFor("Di"), "Reopen")!);
    expect(reopenHandIn).toHaveBeenCalledWith("combo", "s4");
    expect([...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Close")).toBe(true);
  });

  // A reopened student who uploaded and never pressed Submit has a draft row,
  // which no list counted as handed in. They sat under Reopened with nothing to
  // press, and the grading page never listed them.
  describe("what a reopened student has handed in", () => {
    const UPLOADED = "2026-09-14T08:30:00Z";
    const withDraft = (d: FacultyData) => ({
      ...d,
      results: [
        ...d.results,
        { id: "r4", check_in_id: "ci", student_id: "s4", team_id: null, status: "draft", score: null, is_ci: false, submitted_at: null },
      ],
    }) as unknown as FacultyData;
    // Reopened is the last group, so its rows are the ones after its header.
    const reopenedRow = (name: string) => {
      const head = group("Reopened");
      return [...host.querySelectorAll<HTMLElement>(".fv-hand-row")].find(
        (el) =>
          head !== undefined &&
          Boolean(head.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          el.textContent?.includes(name),
      );
    };

    beforeEach(() => {
      uploads.value = new Map();
    });

    it("says a draft with a PDF was uploaded, and Grade hands it in and opens it", async () => {
      reopens.value = ["s4"];
      uploads.value = new Map([["r4", UPLOADED]]);
      const onChanged = vi.fn();
      await act(async () => {
        root.render(
          <ActivityDetail
            data={withDraft(owner())}
            activity={dueIn(-DAY)}
            onBack={vi.fn()}
            onRubric={vi.fn()}
            onGrade={onGrade}
            onCheckIn={vi.fn()}
            onDuplicate={vi.fn()}
            onChanged={onChanged}
            onError={vi.fn()}
          />,
        );
      });

      const row = reopenedRow("Di Ott");
      expect(row?.textContent).toContain("PDF uploaded");
      await click(buttonIn(row, "Grade")!);

      expect(handInUpload).toHaveBeenCalledWith("r4", UPLOADED);
      expect(onChanged).toHaveBeenCalled();
      expect(onGrade).toHaveBeenLastCalledWith({ subjectId: "s4", kind: "individual" });
    });

    it("says nothing is in yet when there is no PDF, and offers no Grade", async () => {
      reopens.value = ["s4"];
      await mount(withDraft(owner()), dueIn(-DAY));
      const row = reopenedRow("Di Ott");
      expect(row?.textContent).toContain("Nothing yet");
      expect(buttonIn(row, "Grade")).toBeFalsy();
    });

    it("says handed in for a reopened student who pressed Submit", async () => {
      reopens.value = ["s3"];
      await mount(owner(), dueIn(-DAY));
      expect(reopenedRow("Cy Ng")?.textContent).toContain("Handed in");
    });

    it("offers no Grade to a TF who cannot grade", async () => {
      reopens.value = ["s4"];
      uploads.value = new Map([["r4", UPLOADED]]);
      await mount(
        withDraft(data({ can: { isOwner: false, grade: false, author: false, rubric: false, release: false, runCheckIns: true } } as Partial<FacultyData>)),
        dueIn(-DAY),
      );
      const row = reopenedRow("Di Ott");
      expect(row?.textContent).toContain("PDF uploaded");
      expect(buttonIn(row, "Grade")).toBeFalsy();
    });
  });

  // With grading off for TFs, a TF reads who was let in late and presses nothing.
  it("a TF who cannot grade sees who it was reopened for, and can neither reopen nor close", async () => {
    reopens.value = ["s4"];
    await mount(
      data({ can: { isOwner: false, grade: false, author: false, rubric: false, release: false, runCheckIns: true } } as Partial<FacultyData>),
      dueIn(-DAY),
    );
    await openNotSubmitted();

    expect(group("Reopened")).toBeTruthy();
    expect([...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Reopen")).toBe(false);
    expect([...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Close")).toBe(false);
  });
});

// Live questions, a team evaluation and a video submission are made from
// "+ Activity" and graded on their own pages. Turning a rubric-graded activity
// into one would leave it with nothing to grade and no way to write it.
describe("the Type picker", () => {
  it("offers only the rubric-graded types", async () => {
    await mount();
    await click([...host.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.includes("Edit activity"))!);
    const types = [...host.querySelectorAll<HTMLOptionElement>("#fv-ed-type option")].map((o) => o.value);
    expect(types).toEqual(["challenge", "combo", "skills", "amplify", "upload"]);
  });
});
