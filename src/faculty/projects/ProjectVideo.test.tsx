// A project that takes a video (0065), walked the way a grader would: open a
// team, watch its video, ask for an AI draft, see the moments it marked, then
// open a sheet where the draft sits beside each category to take or leave.
// The data layer is mocked; what's pinned is what's shown, what's asked for,
// and — above all — that nothing reaches a sheet unless its grader put it
// there.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamWithMembers } from "@/checkins/types";
import type { CategoryDraft } from "@/projects/defaults";
import type { RubricDraft } from "@/projects/rubricDraft";
import type { GradingKey, ProjectGrading, ProjectScore, ProjectSnapshot, ProjectsOverview } from "@/projects/types";
import type { ProjectAiReview, ProjectVideo } from "@/projects/video";
import type { FacultyData } from "../FacultyApp";

let snapshot: ProjectSnapshot;
let video: ProjectVideo | null;
let review: ProjectAiReview | null;

const listProjects = vi.fn(
  async (): Promise<ProjectsOverview> => ({
    projects: [snapshot.project],
    categoryCount: new Map([["p1", snapshot.categories.length]]),
    gradings: snapshot.gradings,
  }),
);
const loadProject = vi.fn(async (): Promise<ProjectSnapshot | null> => structuredClone(snapshot));
const saveGraderName = vi.fn(
  async (k: GradingKey, name: string): Promise<ProjectGrading> => ({
    project_id: k.projectId,
    team_id: k.teamId,
    slot: k.slot,
    grader_name: name,
    done_at: null,
    updated_by: "u1",
    updated_at: "2026-12-01T10:00:00Z",
  }),
);
const saveScore = vi.fn(
  async (k: GradingKey, categoryId: string, v: { score: number | null; reason: string }): Promise<ProjectScore> => ({
    project_id: k.projectId,
    team_id: k.teamId,
    slot: k.slot,
    category_id: categoryId,
    score: v.score,
    reason: v.reason,
    value: null,
    updated_at: "2026-12-01T10:00:00Z",
  }),
);

const updateProject = vi.fn(async (_id: string, _patch: Record<string, unknown>) => undefined);
const saveCategories = vi.fn(async (_p: string, _drafts: CategoryDraft[], _existing: unknown[]) => undefined);
const createProject = vi.fn(async (_input: Record<string, unknown>, _categories: CategoryDraft[]) => snapshot.project);

vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return {
    ...real,
    listProjects,
    loadProject,
    saveGraderName,
    saveScore,
    watchProject: vi.fn(() => () => undefined),
    releaseGrading: vi.fn(async () => true),
    updateProject,
    saveCategories,
    createProject,
  };
});

const importRubricPdf = vi.fn(async (_o: { courseId: string; file: File }, _s?: AbortSignal): Promise<RubricDraft> => ({
  title: "ES 55 final project",
  categories: [
    { name: "Design process", levels: ["No process.", "", "Some iteration.", "", "Iterated with evidence."], kind: "scale", unit: "" },
    { name: "Run time", levels: ["Over 60 s", "", "", "", "Under 20 s"], kind: "measured", unit: "seconds" },
  ],
  notes: ["The PDF's scale had 3 levels; they are at 1, 3 and 5."],
}));
vi.mock("./rubricImportClient", () => ({ importRubricPdf }));

const loadTeamVideo = vi.fn(async (_p: string, _t: string) => video);
const loadReview = vi.fn(async (_p: string, _t: string) => review);
const requestReview = vi.fn(async (_p: string, _t: string, _s?: AbortSignal): Promise<ProjectAiReview> => drafted());
const uploadTeamVideo = vi.fn(async (_o: { projectId: string; teamId: string; file: File }) => theVideo());
const removeTeamVideo = vi.fn(async (_v: unknown) => undefined);

vi.mock("@/projects/videoData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/videoData")>();
  return {
    ...real,
    loadTeamVideo,
    loadReview,
    requestReview,
    uploadTeamVideo,
    removeTeamVideo,
    videoUrl: vi.fn(async (path: string) => `https://signed.example/${path}`),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProjectsScreen } = await import("./ProjectsScreen");

const PATH = "p1/t1/1-demo.mp4";

function theVideo(path = PATH): ProjectVideo {
  return {
    project_id: "p1",
    team_id: "t1",
    path,
    mime: "video/mp4",
    size_bytes: 84 * 1024 * 1024,
    duration_s: 200,
    uploaded_by: "s1",
    created_at: "2026-12-12T15:00:00Z",
  };
}

function drafted(over: Partial<ProjectAiReview> = {}): ProjectAiReview {
  return {
    project_id: "p1",
    team_id: "t1",
    video_path: PATH,
    model: "a-video-model",
    created_at: "2026-12-19T12:00:00Z",
    transcript: [
      { t: 5, text: "This is our arm." },
      { t: 70, text: "Speaker 2: It lifts two kilos." },
    ],
    moments: [
      { start: 20, end: 40, kind: "explanation", weighs: "neutral", label: "How the gearing works", why: "Explains the 5:1 gear train.", categories: ["rob", "phys"] },
      { start: 70, end: 90, kind: "demo", weighs: "for", label: "Arm lifts the full load", why: "Lifts 2 kg cleanly.", categories: ["rob"] },
      { start: 160, end: 170, kind: "problem", weighs: "against", label: "Drops the load", why: "The second run fails.", categories: ["rob"] },
    ],
    suggestions: [
      { category_id: "rob", score: 4, reason: "Lifts the full load once, then drops it on the second run.", moments: [1, 2] },
      { category_id: "phys", score: null, reason: "The physics is named but never tied to the build.", moments: [0] },
    ],
    notes: "The last ten seconds have no sound.",
    ...over,
  };
}

const member = (id: string, name: string) =>
  ({ id, name, avatar_tint: null, course_id: "c1", position: 0, email: null }) as never;
const teams: TeamWithMembers[] = [
  { id: "t1", team_set_id: "set1", name: "Team 1", position: 0, created_at: "", members: [member("s1", "Ada"), member("s2", "Bo")] },
];
const levels = (name: string) => [1, 2, 3, 4, 5].map((n) => `${name} ${n}`);

function freshSnapshot(takesVideo = true): ProjectSnapshot {
  return {
    project: {
      id: "p1",
      course_id: "c1",
      title: "Final project",
      graders_per_team: 2,
      team_set_id: null,
      position: 0,
      released_at: null,
      takes_video: takesVideo,
      created_at: "",
      updated_at: "",
    },
    categories: [
      { id: "rob", project_id: "p1", position: 0, name: "Robustness", levels: levels("Robust"), kind: "scale", unit: "", created_at: "" },
      { id: "phys", project_id: "p1", position: 1, name: "Physics", levels: levels("Physics"), kind: "scale", unit: "", created_at: "" },
    ],
    gradings: [],
    scores: [],
  };
}

function facultyData(grade = true): FacultyData {
  return {
    course: { id: "c1", name: "ES 55", code: "ES55" },
    weeks: [],
    roster: [],
    activities: [],
    questions: [],
    checkIns: [],
    results: [],
    teams,
    teamSetId: "set1",
    tfs: [],
    instructor: "Mark",
    stats: new Map(),
    can: { isOwner: true, author: true, grade, release: true, rubric: true, runCheckIns: true, manageRoster: true, manageTFs: true },
  } as unknown as FacultyData;
}

let host: HTMLDivElement;
let root: Root;
const onError = vi.fn();

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function mount(where: string, data = facultyData()) {
  window.history.replaceState(null, "", `/ck?s=projects&proj=p1&${where}`);
  await act(async () => {
    root.render(<ProjectsScreen data={data} me="Will" home={0} onError={onError} />);
  });
  await settle();
}
const buttons = () => [...host.querySelectorAll("button")];
const button = (text: string | RegExp) => {
  const b = buttons().find((x) =>
    typeof text === "string" ? x.textContent?.trim() === text : text.test(x.textContent ?? ""),
  );
  if (!b) throw new Error(`No button ${text}: ${buttons().map((x) => x.textContent?.trim()).join(" | ")}`);
  return b;
};
const has = (text: string | RegExp) =>
  buttons().some((x) => (typeof text === "string" ? x.textContent?.trim() === text : text.test(x.textContent ?? "")));
const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
const typeInto = async (el: HTMLTextAreaElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const marks = () => [...host.querySelectorAll(".pj-mark")] as HTMLElement[];
const player = () => host.querySelector("video.pj-player") as HTMLVideoElement | null;

// jsdom has no media playback: what's pinned is where the player was sent.
const play = vi.fn(async () => undefined);

beforeEach(() => {
  snapshot = freshSnapshot();
  video = theVideo();
  review = drafted();
  Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: play });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a team's video", () => {
  it("is on the team's page, with the moments the draft marked on its timeline", async () => {
    await mount("team=t1");
    expect(player()?.getAttribute("src")).toBe(`https://signed.example/${PATH}`);
    expect(host.textContent).toContain("3:20 · 84 MB · handed in");

    // One mark per moment, placed along the video's 200 seconds, coloured by which way it counts.
    expect(marks().map((m) => [m.getAttribute("aria-label"), m.className, m.style.left])).toEqual([
      ["0:20 · Explanation: How the gearing works", "pj-mark neutral", "10%"],
      ["1:10 · Demo: Arm lifts the full load", "pj-mark for", "35%"],
      ["2:40 · Problem: Drops the load", "pj-mark against", "80%"],
    ]);
    // And says which categories it bears on.
    expect(marks()[0].title).toBe("0:20 · Explanation: How the gearing works (Robustness, Physics)");
    expect(onError).not.toHaveBeenCalled();
  });

  it("plays from a mark when it's pressed", async () => {
    await mount("team=t1");
    await click(marks()[2]);
    expect(player()?.currentTime).toBe(160);
    expect(play).toHaveBeenCalled();
  });

  it("shows what the draft suggests, as a suggestion, with its evidence and what was said", async () => {
    await mount("team=t1");
    const cats = [...host.querySelectorAll(".pj-aicats > li")].map((li) => li.textContent);
    expect(cats[0]).toContain("Robustness");
    expect(cats[0]).toContain("Suggests 4 / 5");
    expect(cats[0]).toContain("Lifts the full load once, then drops it on the second run.");
    expect(cats[1]).toContain("Can't say from the video");
    // Robustness rests on two moments; pressing one goes there.
    const evidence = [...host.querySelectorAll(".pj-aicats > li")][0].querySelectorAll(".pj-ev");
    expect([...evidence].map((e) => e.textContent)).toEqual(["1:10Arm lifts the full load", "2:40Drops the load"]);
    await click(evidence[0]);
    expect(player()?.currentTime).toBe(70);

    expect(host.textContent).toContain("The last ten seconds have no sound.");
    expect(host.querySelector(".pj-transcript")?.textContent).toContain("Speaker 2: It lifts two kilos.");
    // The team's own score is untouched by any of it.
    expect(host.querySelector(".pj-teamtotal")?.textContent).toContain("No grader is done yet");
  });

  it("asks for a draft when there is none, and shows it when it lands", async () => {
    review = null;
    await mount("team=t1");
    expect(marks()).toEqual([]);
    expect(host.querySelector(".pj-aicats")).toBeNull();

    await click(button("Draft with AI"));
    expect(requestReview).toHaveBeenCalledTimes(1);
    expect(requestReview.mock.calls[0].slice(0, 2)).toEqual(["p1", "t1"]);
    expect(marks()).toHaveLength(3);
    expect(has("Draft again")).toBe(true);
    // Asking for a draft graded nothing.
    expect(saveScore).not.toHaveBeenCalled();
  });

  it("says why when a draft couldn't be made", async () => {
    review = null;
    requestReview.mockRejectedValueOnce(new Error("AI drafts from video are not switched on for this site yet."));
    await mount("team=t1");
    await click(button("Draft with AI"));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("AI drafts from video are not switched on for this site yet.");
    expect(has("Draft with AI")).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });

  it("keeps a draft about footage the team has replaced off the new video", async () => {
    video = theVideo("p1/t1/2-retake.mp4");
    await mount("team=t1");
    expect(host.textContent).toContain("made from a video the team has since replaced");
    expect(marks()).toEqual([]);
    expect(host.querySelector(".pj-aicats")).toBeNull();
    expect(has("Draft again")).toBe(true);
  });

  it("with no video yet, lets someone who can grade add the file a team sent them", async () => {
    video = null;
    review = null;
    await mount("team=t1");
    expect(host.textContent).toContain("Team 1 hasn’t handed in a video yet.");
    expect(has("Add a video")).toBe(true);
    expect(has("Draft with AI")).toBe(false);

    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array(8)], "demo.mp4", { type: "video/mp4" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(uploadTeamVideo).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", file });
    expect(player()).not.toBeNull();
  });

  it("refuses a file that isn't a video before anything is sent", async () => {
    video = null;
    review = null;
    await mount("team=t1");
    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "slides.pdf", { type: "application/pdf" })] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(uploadTeamVideo).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("isn't a video this takes");
  });

  it("is watch-only for a TF who may not grade", async () => {
    await mount("team=t1", facultyData(false));
    expect(player()).not.toBeNull();
    expect(marks()).toHaveLength(3);
    expect(has("Draft again")).toBe(false);
    expect(has("Remove video")).toBe(false);
  });

  it("asks the database nothing about videos on a project that takes none", async () => {
    snapshot = freshSnapshot(false);
    await mount("team=t1");
    expect(host.textContent).toContain("Grader 1");
    expect(loadTeamVideo).not.toHaveBeenCalled();
    expect(loadReview).not.toHaveBeenCalled();
    expect(host.querySelector(".pj-video")).toBeNull();
  });
});

describe("the draft on a grading sheet", () => {
  const section = (name: string) => host.querySelector(`section[aria-label="${name}"]`) as HTMLElement;
  const sug = (name: string) => section(name).querySelector(".pj-aisug") as HTMLElement | null;

  it("sits beside each category as a suggestion, and fills in nothing by itself", async () => {
    await mount("team=t1&slot=1");
    expect(player()).not.toBeNull();
    expect(sug("Robustness")?.textContent).toContain("AI draft");
    expect(sug("Robustness")?.textContent).toContain("Suggests 4");
    expect(sug("Physics")?.textContent).toContain("Can't say from the video");

    // The sheet itself is as empty as any sheet just opened.
    expect(section("Robustness").querySelector('.pj-opt[aria-checked="true"]')).toBeNull();
    expect((section("Robustness").querySelector("textarea") as HTMLTextAreaElement).value).toBe("");
    expect(host.textContent).toContain("0 of 2 categories complete");
    expect(saveScore).not.toHaveBeenCalled();
    expect(saveGraderName).not.toHaveBeenCalled();
  });

  it("copies a suggestion onto the sheet when the grader presses Use, as theirs to change", async () => {
    await mount("team=t1&slot=1");
    await click(sug("Robustness")!.querySelector("button.fv-btn") as Element);

    expect(saveScore).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", slot: 1 }, "rob", {
      score: 4,
      reason: "Lifts the full load once, then drops it on the second run.",
    });
    expect(section("Robustness").querySelector('.pj-opt[aria-checked="true"]')?.textContent).toContain("4");
    const why = section("Robustness").querySelector("textarea") as HTMLTextAreaElement;
    expect(why.value).toBe("Lifts the full load once, then drops it on the second run.");
    // Nothing left for Use to do, so it goes; the suggestion stays to read against.
    expect(sug("Robustness")!.querySelector("button.fv-btn")).toBeNull();
    // Only the category that was pressed.
    expect(saveScore).toHaveBeenCalledTimes(1);

    // And it is an ordinary score now: the grader disagrees, and theirs is what's saved.
    await click(section("Robustness").querySelector(".pj-opt.s3") as Element);
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "rob", expect.objectContaining({ score: 3 }));
  });

  it("never writes over a reason the grader wrote", async () => {
    await mount("team=t1&slot=1");
    const why = section("Robustness").querySelector("textarea") as HTMLTextAreaElement;
    await typeInto(why, "Fell over when I nudged the table.");
    await click(sug("Robustness")!.querySelector("button.fv-btn") as Element);
    expect(saveScore).toHaveBeenLastCalledWith(expect.anything(), "rob", {
      score: 4,
      reason: "Fell over when I nudged the table.",
    });
  });

  it("takes a reason with no score when the draft couldn't score it", async () => {
    await mount("team=t1&slot=1");
    await click(sug("Physics")!.querySelector("button.fv-btn") as Element);
    expect(saveScore).toHaveBeenCalledWith(expect.anything(), "phys", {
      score: null,
      reason: "The physics is named but never tied to the build.",
    });
    expect(host.textContent).toContain("0 of 2 categories complete");
  });

  it("goes to the evidence in the video above the sheet", async () => {
    await mount("team=t1&slot=1");
    await click(sug("Robustness")!.querySelectorAll(".pj-ev")[1]);
    expect(player()?.currentTime).toBe(160);
  });

  it("shows no suggestions from a draft about footage the team replaced", async () => {
    video = theVideo("p1/t1/2-retake.mp4");
    await mount("team=t1&slot=1");
    expect(player()).not.toBeNull();
    expect(sug("Robustness")).toBeNull();
  });

  it("leaves a done sheet as its grader left it", async () => {
    snapshot.gradings = [
      { project_id: "p1", team_id: "t1", slot: 1, grader_name: "Will", done_at: "2026-12-18T09:00:00Z", updated_by: null, updated_at: "" },
    ];
    snapshot.scores = [
      { project_id: "p1", team_id: "t1", slot: 1, category_id: "rob", score: 2, reason: "Broke twice.", value: null, updated_at: "" },
      { project_id: "p1", team_id: "t1", slot: 1, category_id: "phys", score: 3, reason: "Fine.", value: null, updated_at: "" },
    ];
    await mount("team=t1&slot=1");
    expect(section("Robustness").textContent).toContain("Broke twice.");
    expect(sug("Robustness")).toBeNull();
    expect(sug("Physics")).toBeNull();
  });
});

describe("the editor, for a project that takes a video", () => {
  const box = () => host.querySelector('.pj-videoopt input[type="checkbox"]') as HTMLInputElement;

  it("switches videos on with the project's other settings, and says what that means", async () => {
    snapshot = freshSnapshot(false);
    await mount("edit=edit");
    expect(box().checked).toBe(false);
    expect(host.querySelector(".pj-videoopt")?.textContent).toContain("a grader still gives every score");
    await click(box());
    await click(button("Save"));
    expect(updateProject).toHaveBeenCalledWith("p1", { title: "Final project", graders_per_team: 2, takes_video: true });
  });

  it("leaves the setting out of a save that didn't change it, so a project fair saves as it always did", async () => {
    snapshot = freshSnapshot(false);
    await mount("edit=edit");
    await click(button("Save"));
    expect(updateProject).toHaveBeenCalledWith("p1", { title: "Final project", graders_per_team: 2 });
  });

  it("starts the rubric from a PDF: in the editor, unsaved, with what to check", async () => {
    await mount("edit=edit");
    const input = host.querySelector('input[aria-label="Rubric PDF"]') as HTMLInputElement;
    const file = new File(["%PDF-1.7"], "ES55-rubric.pdf", { type: "application/pdf" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();

    expect(importRubricPdf.mock.calls[0][0]).toEqual({ courseId: "c1", file });
    const names = [...host.querySelectorAll("textarea.te-catname")].map((t) => (t as HTMLTextAreaElement).value);
    expect(names).toEqual(["Design process", "Run time"]);
    expect(host.textContent).toContain("Drafted from ES55-rubric.pdf");
    expect(host.textContent).toContain("it is your rubric, and the draft can be wrong");
    expect(host.textContent).toContain("The PDF's scale had 3 levels; they are at 1, 3 and 5.");
    // The project already had a title: the PDF's doesn't replace it.
    expect((host.querySelector('input[aria-label="Project title"]') as HTMLInputElement).value).toBe("Final project");
    // Nothing is saved by importing.
    expect(saveCategories).not.toHaveBeenCalled();

    await click(button("Save"));
    const saved = saveCategories.mock.calls[0][1];
    expect(saved.map((c) => [c.name, c.kind, c.unit, c.levels[4]])).toEqual([
      ["Design process", "scale", "", "Iterated with evidence."],
      ["Run time", "measured", "seconds", "Under 20 s"],
    ]);
  });

  it("says why when the PDF couldn't be read, and leaves the rubric as it was", async () => {
    importRubricPdf.mockRejectedValueOnce(new Error("No rubric was found in that PDF."));
    await mount("edit=edit");
    const input = host.querySelector('input[aria-label="Rubric PDF"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "syllabus.pdf", { type: "application/pdf" })] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("No rubric was found in that PDF.");
    const names = [...host.querySelectorAll("textarea.te-catname")].map((t) => (t as HTMLTextAreaElement).value);
    expect(names).toEqual(["Robustness", "Physics"]);
  });
});
