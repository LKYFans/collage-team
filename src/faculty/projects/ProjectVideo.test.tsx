// A project that takes a video (0065), walked the way a grader would: a
// team's page with its video, then the one screen that grades a team from it.
// The data layer and the route are mocked; what's pinned is what's shown,
// what's asked for, and above all that nothing reaches a sheet unless its
// grader picked it.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamWithMembers } from "@/checkins/types";
import type { GradingKey, ProjectGrading, ProjectScore, ProjectSnapshot, ProjectsOverview } from "@/projects/types";
import type { ProjectAiReview, ProjectVideo } from "@/projects/video";
import type { FacultyData } from "../FacultyApp";

let snapshot: ProjectSnapshot;
/** Each team's video, and each team's kept draft, as the database has them. */
let videos: Map<string, ProjectVideo>;
let reviews: Map<string, ProjectAiReview>;
/** What GET /api/project-review says. */
let aiOn: boolean;

const listProjects = vi.fn(
  async (): Promise<ProjectsOverview> => ({
    projects: [snapshot.project],
    categoryCount: new Map([["p1", snapshot.categories.length]]),
    gradings: snapshot.gradings,
  }),
);
const loadProject = vi.fn(async (): Promise<ProjectSnapshot | null> => structuredClone(snapshot));
const grading = (k: GradingKey, over: Partial<ProjectGrading> = {}): ProjectGrading => ({
  project_id: k.projectId,
  team_id: k.teamId,
  slot: k.slot,
  grader_name: "Will",
  done_at: null,
  updated_by: "u1",
  updated_at: "2026-12-01T10:00:00Z",
  ...over,
});
const saveGraderName = vi.fn(async (k: GradingKey, name: string) => grading(k, { grader_name: name }));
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
const setGradingDone = vi.fn(async (k: GradingKey, done: boolean) =>
  grading(k, { done_at: done ? "2026-12-20T10:00:00Z" : null }),
);

vi.mock("@/projects/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/data")>();
  return {
    ...real,
    listProjects,
    loadProject,
    saveGraderName,
    saveScore,
    setGradingDone,
    watchProject: vi.fn(() => () => undefined),
    releaseGrading: vi.fn(async () => true),
  };
});

const loadTeamVideo = vi.fn(async (_p: string, t: string) => videos.get(t) ?? null);
const loadReview = vi.fn(async (_p: string, t: string) => reviews.get(t) ?? null);
const requestReview = vi.fn(async (_p: string, t: string): Promise<ProjectAiReview> => drafted({ team_id: t }));
const uploadTeamVideo = vi.fn(async (_o: { projectId: string; teamId: string; file: File }) => theVideo());
const removeTeamVideo = vi.fn(async (_v: unknown) => undefined);
const listVideoTeams = vi.fn(async (_p: string) => new Map([...videos].map(([t, v]) => [t, v])));
const listDraftPaths = vi.fn(async (_p: string) => new Map([...reviews].map(([t, r]) => [t, r.video_path])));

// drafts.ts asks for a draft through this module too: one mock answers both.
vi.mock("@/projects/videoData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/videoData")>();
  return {
    ...real,
    loadTeamVideo,
    loadReview,
    requestReview,
    uploadTeamVideo,
    removeTeamVideo,
    listVideoTeams,
    listDraftPaths,
    videoUrl: vi.fn(async (path: string) => `https://signed.example/${path}`),
  };
});

const fetchMock = vi.fn(async (_url: string, _init?: unknown) => ({ ok: true, json: async () => ({ on: aiOn }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProjectsScreen } = await import("./ProjectsScreen");
const { resetDraftsForTests } = await import("@/projects/drafts");
const { ReviewRefused } = await import("@/projects/videoData");

const PATH = "p1/t1/1-demo.mp4";
const ROB_REASON = "Lifts the full load once, then drops it on the second run.";
const PHYS_REASON = "The physics is named but never tied to the build.";

function theVideo(path = PATH, teamId = "t1"): ProjectVideo {
  return {
    project_id: "p1",
    team_id: teamId,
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
      { category_id: "rob", score: 4, reason: ROB_REASON, moments: [1, 2] },
      { category_id: "phys", score: null, reason: PHYS_REASON, moments: [0] },
    ],
    notes: "The last ten seconds have no sound.",
    ...over,
  };
}

const member = (id: string, name: string) =>
  ({ id, name, avatar_tint: null, course_id: "c1", position: 0, email: null }) as never;
const teams: TeamWithMembers[] = [
  { id: "t1", team_set_id: "set1", name: "Team 1", position: 0, created_at: "", members: [member("s1", "Ada"), member("s2", "Bo")] },
  { id: "t2", team_set_id: "set1", name: "Team 2", position: 1, created_at: "", members: [member("s3", "Cy")] },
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
      activity_id: null,
      individual: false,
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
/** Opens the page fresh, as following a link to it would. */
async function mount(where: string, data = facultyData()) {
  act(() => root.unmount());
  root = createRoot(host);
  window.history.replaceState(null, "", `/ck?s=projects&proj=p1&${where}`);
  await act(async () => {
    root.render(<ProjectsScreen data={data} me="Will" home={0} onError={onError} />);
  });
  await settle();
}
const buttons = (within: ParentNode = host) => [...within.querySelectorAll("button")];
const button = (text: string | RegExp, within: ParentNode = host) => {
  const b = buttons(within).find((x) =>
    typeof text === "string" ? x.textContent?.trim() === text : text.test(x.textContent ?? ""),
  );
  if (!b) throw new Error(`No button ${text}: ${buttons(within).map((x) => x.textContent?.trim()).join(" | ")}`);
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
const player = () => host.querySelector("video.pj-player") as HTMLVideoElement | null;
const marks = () => [...host.querySelectorAll(".gv-mark")] as HTMLElement[];
const section = (name: string) => host.querySelector(`section[aria-label="${name}"]`) as HTMLElement;
const cells = (name: string) => [...section(name).querySelectorAll('[role="radio"]')] as HTMLButtonElement[];
const cell = (name: string, n: number) => cells(name).find((c) => c.textContent?.startsWith(String(n))) as HTMLButtonElement;
/** The cells that carry the AI's number, by what they say to a screen reader. */
const aiCells = (name: string) => cells(name).filter((c) => /AI suggests/.test(c.getAttribute("aria-label") ?? ""));
const aiNote = (name: string) => section(name).querySelector(".gv-ainote")?.textContent ?? null;
const why = (name: string) => section(name).querySelector("textarea") as HTMLTextAreaElement | null;
const chips = (name: string) => [...section(name).querySelectorAll(".gv-chip")] as HTMLElement[];
const KEY = { projectId: "p1", teamId: "t1", slot: 1 };

// jsdom has no media playback: what's pinned is where the player was sent.
const play = vi.fn(async () => undefined);

beforeEach(() => {
  snapshot = freshSnapshot();
  videos = new Map([
    ["t1", theVideo()],
    ["t2", theVideo("p1/t2/1-team2.mp4", "t2")],
  ]);
  reviews = new Map([["t1", drafted()]]);
  aiOn = true;
  vi.stubGlobal("fetch", fetchMock);
  resetDraftsForTests();
  window.localStorage.clear();
  Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: play });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

describe("a team's page", () => {
  it("has the video to watch, and nothing about AI", async () => {
    await mount("team=t1");
    expect(player()?.getAttribute("src")).toBe(`https://signed.example/${PATH}`);
    expect(host.textContent).toContain("3:20 · 84 MB · handed in");
    expect(has("Remove video")).toBe(true);
    // The draft is on the grading screen, not here: not read, not drawn.
    expect(loadReview).not.toHaveBeenCalled();
    expect(marks()).toEqual([]);
    expect(host.textContent).not.toContain("What was said");
    expect(host.textContent).not.toMatch(/\bAI\b/);
    // The team's slots are still where a grading starts.
    expect(has(/Grader 1/)).toBe(true);
  });

  it("with no video yet, lets someone who can grade add the file a team sent them", async () => {
    videos.delete("t1");
    await mount("team=t1");
    expect(host.textContent).toContain("Team 1 hasn’t handed in a video yet.");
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
    videos.delete("t1");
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
    expect(has("Remove video")).toBe(false);
  });
});

describe("grading a team from its video", () => {
  it("shows the AI's number dashed with its reason, and saves nothing until a pick", async () => {
    await mount("team=t1&slot=1");
    expect(player()).not.toBeNull();
    expect(host.querySelector("h1")?.textContent).toBe("Team 1");
    expect(host.textContent).toContain("Team 1 of 2");
    expect(host.textContent).toContain("grading as Will");

    // Robustness: the AI suggests 4. That cell says so; nothing is picked.
    expect(aiCells("Robustness").map((c) => c.textContent)).toEqual(["4AI"]);
    expect(cells("Robustness").map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "false", "false", "false", "false"]);
    expect(section("Robustness").textContent).toContain("4: Robust 4");
    // Its reason is read, not written in: no box until a pick.
    expect(aiNote("Robustness")).toBe(ROB_REASON);
    expect(why("Robustness")).toBeNull();

    // Physics: the AI couldn't judge, so no cell is dashed; its note still shows.
    expect(aiCells("Physics")).toEqual([]);
    expect(section("Physics").textContent).toContain("Pick a score.");
    expect(aiNote("Physics")).toBe(PHYS_REASON);

    // Opening a sheet with a draft on it graded nothing.
    expect(saveScore).not.toHaveBeenCalled();
    expect(saveGraderName).not.toHaveBeenCalled();
    expect(host.textContent).toContain("2 left to score");
  });

  it("puts the for and against moments on the bar, each named in words, and no neutral one", async () => {
    await mount("team=t1&slot=1");
    expect(marks().map((m) => [m.getAttribute("aria-label"), m.style.left])).toEqual([
      ["1:10, helps: Arm lifts the full load", "35%"],
      ["2:40, counts against: Drops the load", "80%"],
    ]);
    expect(host.textContent).toContain("Green marks help the team. Orange marks count against it.");
    // Each category's evidence, the neutral moment included.
    expect(chips("Robustness").map((c) => c.getAttribute("aria-label"))).toEqual([
      "1:10, helps: Arm lifts the full load",
      "2:40, counts against: Drops the load",
    ]);
    expect(chips("Physics").map((c) => c.textContent)).toEqual(["0:20How the gearing works"]);
  });

  it("takes the AI's reason into the empty box when its number is picked, and saves them together", async () => {
    await mount("team=t1&slot=1");
    await click(cell("Robustness", 4));

    expect(saveScore).toHaveBeenCalledTimes(1);
    expect(saveScore).toHaveBeenCalledWith(KEY, "rob", { score: 4, reason: ROB_REASON });
    expect(cell("Robustness", 4).getAttribute("aria-checked")).toBe("true");
    expect(why("Robustness")?.value).toBe(ROB_REASON);
    // Picked: the dashed cell and the read-only note are gone.
    expect(aiCells("Robustness")).toEqual([]);
    expect(aiNote("Robustness")).toBeNull();

    // A different number: the AI's untouched reason goes with it, and the box asks why.
    await click(cell("Robustness", 3));
    expect(saveScore).toHaveBeenLastCalledWith(KEY, "rob", { score: 3, reason: "" });
    expect(why("Robustness")?.value).toBe("");
    expect(why("Robustness")?.placeholder).toBe("AI suggested 4. Why a 3?");
    expect(section("Robustness").textContent).toContain("3: Robust 3");
  });

  it("never writes over a reason the grader typed", async () => {
    await mount("team=t1&slot=1");
    await click(cell("Robustness", 2));
    await typeInto(why("Robustness")!, "Fell over when I nudged the table.");

    // Picking the AI's number now keeps their reason.
    await click(cell("Robustness", 4));
    expect(saveScore).toHaveBeenLastCalledWith(KEY, "rob", { score: 4, reason: "Fell over when I nudged the table." });
    expect(why("Robustness")?.value).toBe("Fell over when I nudged the table.");

    // And moving off it again does too.
    await click(cell("Robustness", 5));
    expect(saveScore).toHaveBeenLastCalledWith(KEY, "rob", { score: 5, reason: "Fell over when I nudged the table." });

    // Unpicked, their reason is still on screen, not hidden behind the AI's.
    await click(cell("Robustness", 5));
    expect(why("Robustness")?.value).toBe("Fell over when I nudged the table.");
  });

  it("a chip plays the video from its moment and shows what happens there", async () => {
    await mount("team=t1&slot=1");
    await click(chips("Robustness")[1]);
    expect(player()?.currentTime).toBe(160);
    expect(play).toHaveBeenCalled();
    // Its mark is the selected one, and the caption says what it is.
    expect(marks().map((m) => m.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    const caption = host.querySelector(".gv-caption")?.textContent;
    expect(caption).toContain("− 2:40");
    expect(caption).toContain("Drops the load");
    expect(caption).toContain("The second run fails.");
  });

  it("a mark plays from its start", async () => {
    await mount("team=t1&slot=1");
    await click(marks()[0]);
    expect(player()?.currentTime).toBe(70);
    expect(host.querySelector(".gv-caption")?.textContent).toContain("+ 1:10");
  });

  it("keeps what was said behind one link, and each time in it plays from there", async () => {
    await mount("team=t1&slot=1");
    expect(host.textContent).not.toContain("Speaker 2: It lifts two kilos.");
    await click(button("What was said"));
    expect(host.textContent).toContain("Speaker 2: It lifts two kilos.");
    expect(has("Hide what was said")).toBe(true);
    await click(host.querySelector('button[aria-label="Play from 1:10"]') as Element);
    expect(player()?.currentTime).toBe(70);
    await click(button("Hide what was said"));
    expect(host.textContent).not.toContain("Speaker 2: It lifts two kilos.");
  });

  it("starts the draft for a team with a video and none about it, and grading doesn't wait", async () => {
    reviews.clear();
    let land!: (r: ProjectAiReview) => void;
    requestReview.mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    await mount("team=t1&slot=1");

    expect(requestReview).toHaveBeenCalledTimes(1);
    expect(requestReview.mock.calls[0].slice(0, 2)).toEqual(["p1", "t1"]);
    expect(host.textContent).toContain("AI is watching, about 3 min");
    expect(aiCells("Robustness")).toEqual([]);
    expect(marks()).toEqual([]);

    // The grader scores meanwhile.
    await click(cell("Physics", 3));
    expect(saveScore).toHaveBeenLastCalledWith(KEY, "phys", { score: 3, reason: "" });

    await act(async () => land(drafted()));
    await settle();
    expect(host.textContent).not.toContain("AI is watching");
    expect(aiCells("Robustness").map((c) => c.textContent)).toEqual(["4AI"]);
    expect(marks()).toHaveLength(2);
    // The draft landing picked nothing for them.
    expect(saveScore).toHaveBeenCalledTimes(1);
    expect(cell("Physics", 3).getAttribute("aria-checked")).toBe("true");
  });

  it("doesn't draft a team that has a draft about its video", async () => {
    await mount("team=t1&slot=1");
    expect(requestReview).not.toHaveBeenCalled();
  });

  it("drafts again for a video the team replaced, and shows nothing from the old draft", async () => {
    videos.set("t1", theVideo("p1/t1/2-retake.mp4"));
    requestReview.mockImplementationOnce(() => new Promise(() => undefined));
    await mount("team=t1&slot=1");
    expect(requestReview).toHaveBeenCalledTimes(1);
    expect(aiCells("Robustness")).toEqual([]);
    expect(aiNote("Robustness")).toBeNull();
    expect(marks()).toEqual([]);
  });

  it("doesn't send a video the route refused again when the team is opened later, but sends its replacement", async () => {
    reviews.clear();
    requestReview.mockRejectedValueOnce(new ReviewRefused("That video is too long to review in one go.", 422));
    await mount("team=t1&slot=1");
    expect(requestReview).toHaveBeenCalledTimes(1);

    // A later visit, in a fresh page load.
    resetDraftsForTests();
    await mount("team=t1&slot=1");
    expect(requestReview).toHaveBeenCalledTimes(1);

    videos.set("t1", theVideo("p1/t1/2-shorter.mp4"));
    requestReview.mockImplementationOnce(() => new Promise(() => undefined));
    resetDraftsForTests();
    await mount("team=t1&slot=1");
    expect(requestReview).toHaveBeenCalledTimes(2);
  });

  it("leaves the rows plain and gradable when a draft fails", async () => {
    reviews.clear();
    requestReview.mockRejectedValueOnce(new Error("The review could not be reached."));
    await mount("team=t1&slot=1");
    expect(requestReview).toHaveBeenCalledTimes(1);

    expect(host.textContent).not.toContain("AI is watching");
    expect(aiCells("Robustness")).toEqual([]);
    expect(aiNote("Robustness")).toBeNull();
    expect(why("Robustness")?.placeholder).toBe("Why?");
    expect(chips("Robustness")).toEqual([]);
    expect(marks()).toEqual([]);
    expect(host.textContent).not.toContain("Green marks");

    await click(cell("Robustness", 3));
    expect(saveScore).toHaveBeenLastCalledWith(KEY, "rob", { score: 3, reason: "" });
    expect(why("Robustness")?.placeholder).toBe("Why a 3?");
    // Not the grader's problem: nothing to dismiss.
    expect(onError).not.toHaveBeenCalled();
  });

  it("shows nothing about AI, not even a kept draft, and drafts nothing, with the AI off for the site", async () => {
    aiOn = false;
    await mount("team=t1&slot=1");
    expect(requestReview).not.toHaveBeenCalled();
    expect(host.textContent).not.toMatch(/\bAI\b/);
    expect(marks()).toEqual([]);
    expect(has("What was said")).toBe(false);
  });

  it("Save and next marks the sheet done, then opens the next team", async () => {
    await mount("team=t1&slot=1");

    // Too early: nothing is marked, and the sheet says what's left.
    await click(button("Save and next: Team 2"));
    expect(setGradingDone).not.toHaveBeenCalled();
    expect(host.querySelector(".gv-left")?.textContent).toBe("2 left to score");

    await click(cell("Robustness", 4));
    await click(cell("Physics", 3));
    expect(host.querySelector(".gv-left")?.textContent).toBe("1 needs a reason");
    await typeInto(why("Physics")!, "Named, not tied to the build.");
    expect(host.querySelector(".gv-total")?.textContent).toBe("7 / 10");

    await click(button("Save and next: Team 2"));
    expect(saveScore).toHaveBeenLastCalledWith(KEY, "phys", { score: 3, reason: "Named, not tied to the build." });
    expect(setGradingDone).toHaveBeenCalledWith(KEY, true);
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t2&slot=1");
    expect(host.querySelector("h1")?.textContent).toBe("Team 2");
    expect(onError).not.toHaveBeenCalled();
  });

  it("stays on the team when marking it done fails", async () => {
    snapshot.scores = [
      { project_id: "p1", team_id: "t1", slot: 1, category_id: "rob", score: 4, reason: "Fine.", value: null, updated_at: "" },
      { project_id: "p1", team_id: "t1", slot: 1, category_id: "phys", score: 3, reason: "Fine.", value: null, updated_at: "" },
    ];
    snapshot.gradings = [grading(KEY)];
    setGradingDone.mockRejectedValueOnce(new Error("Couldn't mark it done."));
    await mount("team=t1&slot=1");
    await click(button("Save and next: Team 2"));
    expect(setGradingDone).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t1&slot=1");
    expect(onError).toHaveBeenCalled();
  });

  it("says Save with no team left to grade", async () => {
    videos.delete("t2");
    await mount("team=t1&slot=1");
    expect(has("Save")).toBe(true);
    expect(has(/Save and next/)).toBe(false);
  });

  it("leaves a done sheet as its grader left it, with Edit to reopen and Next to go on", async () => {
    snapshot.gradings = [grading(KEY, { done_at: "2026-12-18T09:00:00Z" })];
    snapshot.scores = [
      { project_id: "p1", team_id: "t1", slot: 1, category_id: "rob", score: 2, reason: "Broke twice.", value: null, updated_at: "" },
      { project_id: "p1", team_id: "t1", slot: 1, category_id: "phys", score: 3, reason: "Fine.", value: null, updated_at: "" },
    ];
    await mount("team=t1&slot=1");
    expect(host.textContent).toContain("graded by Will");
    expect(section("Robustness").textContent).toContain("Broke twice.");
    expect(aiCells("Robustness")).toEqual([]);
    expect(aiNote("Robustness")).toBeNull();
    expect(cell("Robustness", 5).disabled).toBe(true);

    await click(button("Edit"));
    expect(setGradingDone).toHaveBeenCalledWith(KEY, false);

    snapshot.gradings = [grading(KEY, { done_at: "2026-12-18T09:00:00Z" })];
    await mount("team=t1&slot=1");
    await click(button("Next: Team 2"));
    expect(window.location.search).toBe("?s=projects&proj=p1&team=t2&slot=1");
  });

  it("keeps the grader's name behind Change, and Remove grader on a sheet with something on it", async () => {
    snapshot.gradings = [grading(KEY)];
    snapshot.scores = [
      { project_id: "p1", team_id: "t1", slot: 1, category_id: "rob", score: 2, reason: "", value: null, updated_at: "" },
    ];
    await mount("team=t1&slot=1");
    expect(host.querySelector("#pj-name")).toBeNull();
    await click(button("Change"));
    const input = host.querySelector("#pj-name") as HTMLInputElement;
    expect(input.value).toBe("Will");
    expect(has("Remove grader")).toBe(true);
  });

  it("is read-only for a TF who may not grade, and starts no draft", async () => {
    reviews.clear();
    await mount("team=t1&slot=1", facultyData(false));
    expect(host.textContent).toContain("read-only");
    expect(host.querySelector("textarea")).toBeNull();
    expect(requestReview).not.toHaveBeenCalled();
    expect(has(/^Save/)).toBe(false);
  });

  it("on a phone, shows one category at a time with only its marks, and the last one saves", async () => {
    window.matchMedia = vi.fn((q: string) => ({
      matches: q === "(max-width: 760px)",
      media: q,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    await mount("team=t1&slot=1");

    expect(host.querySelector(".gv-stepof")?.textContent).toBe("1 of 2");
    expect(section("Robustness")).not.toBeNull();
    expect(section("Physics")).toBeNull();
    expect(marks()).toHaveLength(2);

    await click(button("Next: Physics"));
    expect(host.querySelector(".gv-stepof")?.textContent).toBe("2 of 2");
    expect(section("Robustness")).toBeNull();
    // Physics rests only on a neutral moment, which isn't drawn.
    expect(marks()).toEqual([]);
    expect(has("Save and next: Team 2")).toBe(true);

    await click(button("Back"));
    expect(host.querySelector(".gv-stepof")?.textContent).toBe("1 of 2");
    // On the first category, Back goes to the project.
    await click(button("Back"));
    expect(window.location.search).toBe("?s=projects&proj=p1");
  });
});

describe("a project that takes no video", () => {
  it("makes no video reads and asks the route nothing, on the team's page or its sheet", async () => {
    snapshot = freshSnapshot(false);
    await mount("team=t1");
    expect(host.textContent).toContain("Grader 1");
    expect(host.querySelector(".pj-video")).toBeNull();

    await mount("team=t1&slot=1");
    // Today's sheet: the rubric row as on paper, and Mark done.
    expect(host.querySelector(".pj-opt")?.textContent).toBe("5Robust 5");
    expect(has(/Mark done/)).toBe(true);
    expect(player()).toBeNull();

    for (const read of [loadTeamVideo, loadReview, listVideoTeams, listDraftPaths, requestReview]) {
      expect(read).not.toHaveBeenCalled();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
