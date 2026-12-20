// The team list of a project that takes a video (0065), as a grader sees it:
// each team graded, ready to grade, being watched by the AI or waiting for its
// video; "Grade next" opening the first team that is ready, in this grader's
// own slot; and the AI drafts the list starts by itself, one at a time, only
// while it is open, only when the site has the AI on, only for a team some
// grader could still use one for, and never for a video the route refused. The data layer and
// the route are mocked, and the pages the list opens are stand-ins, so what's
// pinned is the list: what it shows, what it opens and what it asks for.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamWithMembers } from "@/checkins/types";
import type { ProjectGrading, ProjectScore, ProjectSnapshot } from "@/projects/types";
import type { DraftIndex, ProjectAiReview, VideoIndex } from "@/projects/video";
import type { FacultyData } from "../FacultyApp";

let snapshot: ProjectSnapshot;
let videos: VideoIndex;
let drafts: DraftIndex;
/** What GET /api/project-review says. */
let aiOn: boolean;

vi.mock("@/projects/data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/projects/data")>()),
  listProjects: vi.fn(async () => ({ projects: [snapshot.project], categoryCount: new Map(), gradings: [] })),
  loadProject: vi.fn(async () => structuredClone(snapshot)),
  watchProject: vi.fn(() => () => undefined),
}));

/** Drafts asked for and not yet answered, in the order they were asked. */
let asked: { teamId: string; resolve: (r: ProjectAiReview) => void; reject: (e: unknown) => void }[];
const requestReview = vi.fn(
  (_p: string, teamId: string) =>
    new Promise<ProjectAiReview>((resolve, reject) => {
      asked.push({ teamId, resolve, reject });
    }),
);
const listVideoTeams = vi.fn(async (_p: string): Promise<VideoIndex> => new Map(videos));
const listDraftPaths = vi.fn(async (_p: string): Promise<DraftIndex> => new Map(drafts));
vi.mock("@/projects/videoData", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/projects/videoData")>()),
  listVideoTeams,
  listDraftPaths,
  requestReview,
}));

/** The props each page the list opens was last rendered with. */
const seen: Record<string, Record<string, unknown> | undefined> = {};
const standIn = (name: string) => (props: Record<string, unknown>) => {
  seen[name] = props;
  return <div data-page={name} />;
};
vi.mock("./GradingSheet", () => ({ GradingSheet: standIn("GradingSheet") }));
vi.mock("./TeamPage", () => ({ TeamPage: standIn("TeamPage") }));
vi.mock("./ProjectEditor", () => ({ ProjectEditor: standIn("ProjectEditor") }));
vi.mock("./RubricPage", () => ({ RubricPage: standIn("RubricPage") }));

const fetchMock = vi.fn(async (url: string) => {
  if (url !== "/api/project-review") throw new Error(`unexpected fetch ${url}`);
  return { ok: true, json: async () => ({ on: aiOn }) } as Response;
});
vi.stubGlobal("fetch", fetchMock);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProjectsScreen } = await import("./ProjectsScreen");
const { resetDraftsForTests } = await import("@/projects/drafts");
const { ReviewRefused } = await import("@/projects/videoData");

const member = (id: string, name: string) =>
  ({ id, name, avatar_tint: null, course_id: "c1", position: 0, email: null }) as never;
const teams: TeamWithMembers[] = [1, 2, 3, 4, 5].map((n) => ({
  id: `t${n}`,
  team_set_id: "set1",
  name: `Team ${n}`,
  position: n - 1,
  created_at: "",
  members: [member(`a${n}`, `Ada ${n}`), member(`b${n}`, `Bo ${n}`)],
}));

const path = (team: string) => `p1/${team}/1-video.mp4`;

const grading = (team: string, slot: number, name: string, done: boolean): ProjectGrading => ({
  project_id: "p1",
  team_id: team,
  slot,
  grader_name: name,
  done_at: done ? "2026-12-01T10:00:00Z" : null,
  updated_by: null,
  updated_at: "",
});
const score = (team: string, slot: number, category: string, n: number): ProjectScore => ({
  project_id: "p1",
  team_id: team,
  slot,
  category_id: category,
  score: n,
  reason: "Because.",
  value: null,
  updated_at: "",
});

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
      created_at: "",
      updated_at: "",
    },
    categories: [
      { id: "rob", project_id: "p1", position: 0, name: "Robustness", levels: ["", "", "", "", ""], kind: "scale", unit: "", created_at: "" },
      { id: "phys", project_id: "p1", position: 1, name: "Physics", levels: ["", "", "", "", ""], kind: "scale", unit: "", created_at: "" },
    ],
    // Team 1: Will (me) is done, 4 + 3. Team 2: Kelly has slot 1, so mine is slot 2.
    gradings: [grading("t1", 1, "Will", true), grading("t2", 1, "Kelly", false)],
    scores: [score("t1", 1, "rob", 4), score("t1", 1, "phys", 3), score("t2", 1, "rob", 2)],
  };
}

function facultyData(author = true): FacultyData {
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
    instructor: "Will",
    stats: new Map(),
    can: { isOwner: author, author, grade: author, release: author, rubric: author, runCheckIns: true, manageRoster: author, manageTFs: author },
  } as unknown as FacultyData;
}

/** A draft about the video the team has now. */
const draftOf = (teamId: string): ProjectAiReview => ({
  project_id: "p1",
  team_id: teamId,
  video_path: path(teamId),
  model: "a-video-model",
  created_at: "2026-12-19T12:00:00Z",
  transcript: [],
  moments: [],
  suggestions: [],
  notes: "",
});

let host: HTMLDivElement;
let root: Root;
const onError = vi.fn();
const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });
/** A page load at this URL. */
async function mount(query = "proj=p1", data = facultyData()) {
  act(() => root.unmount());
  root = createRoot(host);
  window.history.replaceState(null, "", `/ck?s=projects&${query}`);
  await act(async () => {
    root.render(<ProjectsScreen data={data} me="Will" home={0} onError={onError} />);
  });
  await settle();
}
const click = async (el: Element | null | undefined) => {
  if (!el) throw new Error("Nothing to click");
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
const buttonNamed = (name: string) =>
  [...host.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name);
/** Each row of the table: team name, video length, status, score. */
const table = () =>
  [...host.querySelectorAll("table tbody tr")].map((tr) => {
    const [team, length, status, total] = [...tr.children];
    return [team.querySelector(".pj-tt-name")?.textContent, length.textContent, status.textContent, total.textContent];
  });
const statusOf = (team: string) => table().find((r) => r[0] === team)?.[2];
const answer = async (i: number, how: (a: (typeof asked)[number]) => void) => {
  await act(async () => {
    how(asked[i]);
  });
  await settle();
};
const askedFor = () => requestReview.mock.calls.map((c) => c[1]);
const reviewGets = () => fetchMock.mock.calls.filter((c) => c[0] === "/api/project-review");

beforeEach(() => {
  resetDraftsForTests();
  window.localStorage.clear();
  snapshot = freshSnapshot();
  // Team 4 has no video. Team 5's length isn't known. Teams 1 and 2 have a
  // draft about their video; team 3 has none; team 5's is about a video it replaced.
  videos = new Map([
    ["t1", { path: path("t1"), duration_s: 242 }],
    ["t2", { path: path("t2"), duration_s: 200 }],
    ["t3", { path: path("t3"), duration_s: 130 }],
    ["t5", { path: path("t5"), duration_s: null }],
  ]);
  drafts = new Map([
    ["t1", path("t1")],
    ["t2", path("t2")],
    ["t5", "p1/t5/0-older.mp4"],
  ]);
  aiOn = true;
  asked = [];
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  for (const k of Object.keys(seen)) delete seen[k];
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the team list of a project that takes a video", () => {
  it("shows each team's status for this grader, in words", async () => {
    await mount();
    expect(table()).toEqual([
      ["Team 1", "4:02", "Graded", "7 / 10"],
      ["Team 2", "3:20", "Ready to grade", ""],
      ["Team 3", "2:10", "AI is watching, about 2 min", ""],
      ["Team 4", "", "Waiting for their video", ""],
      ["Team 5", "", "Ready to grade", ""],
    ]);
    expect(host.textContent).toContain("1 of 5 graded");
    expect(host.textContent).toContain("3 ready · 1 waiting for a video");
    expect(host.textContent).toContain("Each team hands in one video. You grade from it.");
    expect(host.textContent).toContain(
      "An AI first pass watches each video when a grader opens this list, so a team is usually ready by the time you open it.",
    );
    // "Ready to grade" is something to press; the other statuses are not.
    expect(buttonNamed("Ready to grade: Team 2")).toBeTruthy();
    expect(buttonNamed("Ready to grade: Team 5")).toBeTruthy();
    // The team "Grade next" opens is the one marked in the table.
    expect(host.querySelector("tr.next .pj-tt-name")?.textContent).toBe("Team 2");
    expect(onError).not.toHaveBeenCalled();
  });

  it("says it is loading rather than show every team waiting before the videos are read", async () => {
    let read: (v: VideoIndex) => void = () => undefined;
    listVideoTeams.mockImplementationOnce(() => new Promise((r) => (read = r)));
    await mount();
    expect(host.textContent).toContain("Loading videos…");
    expect(host.querySelector("table")).toBeNull();
    expect(buttonNamed("Grade next: Team 2")).toBeUndefined();

    await act(async () => read(new Map(videos)));
    await settle();
    expect(statusOf("Team 2")).toBe("Ready to grade");
  });

  it("opens the first team that is ready, in this grader's own slot, from Grade next", async () => {
    await mount();
    await click(buttonNamed("Grade next: Team 2"));
    expect((seen.GradingSheet?.team as TeamWithMembers).id).toBe("t2");
    // Kelly has slot 1 on Team 2.
    expect(seen.GradingSheet?.slot).toBe(2);
  });

  it("opens a team's sheet from its Ready to grade, and its page from its name", async () => {
    await mount();
    await click(buttonNamed("Ready to grade: Team 5"));
    expect((seen.GradingSheet?.team as TeamWithMembers).id).toBe("t5");
    expect(seen.GradingSheet?.slot).toBe(1);

    await mount();
    await click(host.querySelectorAll(".pj-tt-team")[3]);
    expect((seen.TeamPage?.team as TeamWithMembers).id).toBe("t4");
  });

  it("drafts each team with a video and no draft about it, one at a time, in table order", async () => {
    await mount();
    // Teams 1 and 2 have a draft about their video, team 4 has no video.
    expect(askedFor()).toEqual(["t3"]);

    await answer(0, (a) => a.resolve(draftOf("t3")));
    expect(statusOf("Team 3")).toBe("Ready to grade");
    // Team 5's draft is about the video it replaced.
    expect(askedFor()).toEqual(["t3", "t5"]);
    // Its length isn't known, so no estimate.
    expect(statusOf("Team 5")).toBe("AI is watching");

    await answer(1, (a) => a.resolve(draftOf("t5")));
    expect(statusOf("Team 5")).toBe("Ready to grade");
    expect(askedFor()).toEqual(["t3", "t5"]);
  });

  it("starts no new draft once the grader leaves the list", async () => {
    await mount();
    expect(askedFor()).toEqual(["t3"]);
    await click(buttonNamed("Back to projects"));
    expect(host.querySelector("table")).toBeNull();

    // Team 3's draft still lands (the route keeps it), and team 5's is never asked for.
    await answer(0, (a) => a.resolve(draftOf("t3")));
    expect(askedFor()).toEqual(["t3"]);
  });

  it("leaves a team ready to grade when its draft fails, and drafts the next", async () => {
    await mount();
    await answer(0, (a) => a.reject(new Error("The model gave up.")));
    expect(statusOf("Team 3")).toBe("Ready to grade");
    expect(buttonNamed("Ready to grade: Team 3")).toBeTruthy();
    expect(askedFor()).toEqual(["t3", "t5"]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("leaves a team ready to grade when the route refuses, and asks for no more", async () => {
    await mount();
    await answer(0, (a) => a.reject(new ReviewRefused("AI drafts are off.", 503)));
    expect(statusOf("Team 3")).toBe("Ready to grade");
    expect(askedFor()).toEqual(["t3"]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("drafts no team whose every grading is done", async () => {
    snapshot.gradings.push(grading("t3", 1, "Will", true), grading("t3", 2, "Kelly", true));
    await mount();
    expect(askedFor()).toEqual(["t5"]);
  });

  it("still drafts a team with a grading left to do", async () => {
    snapshot.gradings.push(grading("t3", 1, "Will", true));
    await mount();
    expect(askedFor()).toEqual(["t3"]);
  });

  it("drafts nothing once the results are released", async () => {
    snapshot.project.released_at = "2026-12-18T10:00:00Z";
    await mount();
    expect(requestReview).not.toHaveBeenCalled();
    expect(statusOf("Team 3")).toBe("Ready to grade");
  });

  it("never sends a refused video again on a later visit, and tries the video a team replaces it with", async () => {
    await mount();
    await answer(0, (a) => a.reject(new ReviewRefused("That video is too long to review in one go. Ask the team for a shorter one.", 422)));
    expect(statusOf("Team 3")).toBe("Ready to grade");
    await answer(1, (a) => a.resolve(draftOf("t5")));
    drafts.set("t5", path("t5"));

    // The next grader, or this one tomorrow, in this browser.
    resetDraftsForTests();
    await mount();
    expect(askedFor()).toEqual(["t3", "t5"]);

    videos.set("t3", { path: "p1/t3/2-shorter.mp4", duration_s: 90 });
    resetDraftsForTests();
    await mount();
    expect(askedFor()).toEqual(["t3", "t5", "t3"]);
  });

  it("shows nothing about the AI and drafts nothing when the AI is off", async () => {
    aiOn = false;
    await mount();
    expect(reviewGets()).toHaveLength(1);
    expect(requestReview).not.toHaveBeenCalled();
    expect(statusOf("Team 3")).toBe("Ready to grade");
    expect(host.textContent).not.toMatch(/\bAI\b/);
  });

  it("drafts nothing for someone the list can't tell may grade", async () => {
    await mount("proj=p1", facultyData(false));
    expect(requestReview).not.toHaveBeenCalled();
    expect(buttonNamed("Rubric")).toBeUndefined();
    expect(statusOf("Team 3")).toBe("Ready to grade");
  });

  it("drafts nothing while the project has no rubric", async () => {
    snapshot.categories = [];
    await mount();
    expect(requestReview).not.toHaveBeenCalled();
    expect(host.textContent).toContain("This project has no rubric yet");
  });

  it("opens the Rubric page for the instructor", async () => {
    await mount();
    await click(buttonNamed("Rubric"));
    expect(seen.RubricPage).toBeTruthy();
  });
});

describe("the team list of a project that takes no video", () => {
  it("is today's list, and asks nothing about videos, drafts or the AI", async () => {
    snapshot = freshSnapshot(false);
    await mount();
    expect(host.querySelector("table")).toBeNull();
    expect(host.querySelectorAll(".pj-teamrow")).toHaveLength(5);
    expect(host.textContent).toContain("0 of 5 teams done");
    expect(host.querySelector(".pj-teamrow .pj-chip")?.getAttribute("aria-label")).toBe("Team 1, Will: done");
    expect(buttonNamed("Rubric")).toBeUndefined();
    expect(listVideoTeams).not.toHaveBeenCalled();
    expect(listDraftPaths).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(requestReview).not.toHaveBeenCalled();
  });
});
