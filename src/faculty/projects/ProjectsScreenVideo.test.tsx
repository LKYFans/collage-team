// What the Projects tab reads and hands down for a project that takes a video
// (0065), and that a project without one reads nothing new. The pages under
// it are stand-ins that keep the props they were given, so what's pinned is
// the screen's side: when the videos and drafts are read, which slot "grade
// this team" opens, which team "Save and next" goes to, and the Rubric page's
// place on the URL.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamWithMembers } from "@/checkins/types";
import type { ProjectGrading, ProjectSnapshot } from "@/projects/types";
import type { DraftIndex, ProjectAiReview, VideoIndex } from "@/projects/video";
import type { FacultyData } from "../FacultyApp";

let snapshot: ProjectSnapshot;

vi.mock("@/projects/data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/projects/data")>()),
  listProjects: vi.fn(async () => ({ projects: [snapshot.project], categoryCount: new Map(), gradings: [] })),
  loadProject: vi.fn(async () => structuredClone(snapshot)),
  watchProject: vi.fn(() => () => undefined),
}));

const listVideoTeams = vi.fn(
  async (_p: string): Promise<VideoIndex> =>
    new Map([
      ["t1", { path: "p1/t1/1-a.mp4", duration_s: 120 }],
      ["t2", { path: "p1/t2/1-b.mp4", duration_s: 90 }],
      ["t4", { path: "p1/t4/1-d.mp4", duration_s: null }],
    ]),
);
const listDraftPaths = vi.fn(async (_p: string): Promise<DraftIndex> => new Map([["t1", "p1/t1/1-a.mp4"]]));
vi.mock("@/projects/videoData", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/projects/videoData")>()),
  listVideoTeams,
  listDraftPaths,
}));

/** The props each page was last rendered with. */
const seen: Record<string, Record<string, unknown> | undefined> = {};
const standIn = (name: string) => (props: Record<string, unknown>) => {
  seen[name] = props;
  return <div data-page={name} />;
};
vi.mock("./ProjectPage", () => ({ ProjectPage: standIn("ProjectPage") }));
vi.mock("./GradingSheet", () => ({ GradingSheet: standIn("GradingSheet") }));
vi.mock("./TeamPage", () => ({ TeamPage: standIn("TeamPage") }));
vi.mock("./ProjectEditor", () => ({ ProjectEditor: standIn("ProjectEditor") }));
vi.mock("./RubricPage", () => ({ RubricPage: standIn("RubricPage") }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProjectsScreen } = await import("./ProjectsScreen");

const member = (id: string, name: string) =>
  ({ id, name, avatar_tint: null, course_id: "c1", position: 0, email: null }) as never;
const teams: TeamWithMembers[] = ["t1", "t2", "t3", "t4"].map((id, i) => ({
  id,
  team_set_id: "set1",
  name: `Team ${i + 1}`,
  position: i,
  created_at: "",
  members: [member(`s${i}`, `Student ${i}`)],
}));

const grading = (team: string, slot: number, name: string, done: boolean): ProjectGrading => ({
  project_id: "p1",
  team_id: team,
  slot,
  grader_name: name,
  done_at: done ? "2026-12-01T10:00:00Z" : null,
  updated_by: null,
  updated_at: "",
});

function freshSnapshot(takesVideo: boolean): ProjectSnapshot {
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
      { id: "rob", project_id: "p1", position: 0, name: "Robustness", levels: ["", "", "", "", ""], kind: "scale", unit: "", created_at: "" },
    ],
    // Team 2: I'm done. Team 3: both slots are someone else's.
    gradings: [grading("t2", 2, "Will", true), grading("t3", 1, "Kelly", false), grading("t3", 2, "Ian", false)],
    scores: [],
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
    can: { isOwner: author, author, grade: true, release: author, rubric: author, runCheckIns: true, manageRoster: author, manageTFs: author },
  } as unknown as FacultyData;
}

let host: HTMLDivElement;
let root: Root;
const onError = vi.fn();
const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });
/** A page load at this URL. */
async function mount(query: string, data = facultyData()) {
  act(() => root.unmount());
  root = createRoot(host);
  for (const k of Object.keys(seen)) delete seen[k];
  window.history.replaceState(null, "", `/ck?s=projects&${query}`);
  await act(async () => {
    root.render(<ProjectsScreen data={data} me="Will" home={0} onError={onError} />);
  });
  await settle();
}
const shown = () => host.querySelector("[data-page]")?.getAttribute("data-page");
const props = (page: string) => {
  const p = seen[page];
  if (!p) throw new Error(`${page} was not shown`);
  return p;
};
/** Call a callback a page was handed, as pressing its button would. */
const press = async (page: string, prop: string, ...args: unknown[]) => {
  await act(async () => {
    (props(page)[prop] as (...a: unknown[]) => void)(...args);
  });
  await settle();
};
const back = async () => {
  await act(async () => {
    window.history.back();
    await new Promise((r) => setTimeout(r, 20));
  });
  await settle();
};
const search = () => new URLSearchParams(window.location.search);

beforeEach(() => {
  snapshot = freshSnapshot(true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a project that takes no video", () => {
  it.each(["proj=p1", "proj=p1&board=1", "proj=p1&team=t1", "proj=p1&team=t1&slot=1", "proj=p1&edit=rubric"])(
    "reads nothing about videos or drafts (%s)",
    async (query) => {
      snapshot = freshSnapshot(false);
      await mount(query);
      expect(shown()).toBeTruthy();
      expect(listVideoTeams).not.toHaveBeenCalled();
      expect(listDraftPaths).not.toHaveBeenCalled();
    },
  );

  it("hands its team list no videos or drafts", async () => {
    snapshot = freshSnapshot(false);
    await mount("proj=p1");
    expect(props("ProjectPage")).toMatchObject({ videos: null, drafts: null, me: "Will" });
  });
});

describe("a project that takes a video", () => {
  it("reads which teams have a video and a draft when it opens, and hands them to the team list", async () => {
    await mount("proj=p1");
    expect(listVideoTeams).toHaveBeenCalledWith("p1");
    expect(listDraftPaths).toHaveBeenCalledWith("p1");
    expect([...(props("ProjectPage").videos as VideoIndex).keys()]).toEqual(["t1", "t2", "t4"]);
    expect(props("ProjectPage").drafts).toEqual(new Map([["t1", "p1/t1/1-a.mp4"]]));
    expect(onError).not.toHaveBeenCalled();
  });

  it("reads them again each time the grader comes back to the list, and not on the way out", async () => {
    await mount("proj=p1");
    await press("ProjectPage", "onTeam", "t1");
    expect(shown()).toBe("TeamPage");
    expect(listVideoTeams).toHaveBeenCalledTimes(1);
    await back();
    expect(shown()).toBe("ProjectPage");
    expect(listVideoTeams).toHaveBeenCalledTimes(2);
    expect(listDraftPaths).toHaveBeenCalledTimes(2);
  });

  it("keeps a draft that lands in what the list is handed", async () => {
    await mount("proj=p1");
    await press("ProjectPage", "onDrafted", "t4", { video_path: "p1/t4/1-d.mp4" } as ProjectAiReview);
    expect(props("ProjectPage").drafts).toEqual(
      new Map([
        ["t1", "p1/t1/1-a.mp4"],
        ["t4", "p1/t4/1-d.mp4"],
      ]),
    );
  });

  it("says so when the videos can't be read", async () => {
    listVideoTeams.mockRejectedValueOnce(new Error("The server took too long to answer."));
    await mount("proj=p1");
    expect(onError).toHaveBeenCalledWith(new Error("The server took too long to answer."));
  });

  it("grades a team in this grader's slot, or opens the team when every slot is someone else's", async () => {
    await mount("proj=p1");
    await press("ProjectPage", "onGradeTeam", "t1");
    expect(shown()).toBe("GradingSheet");
    expect([search().get("team"), search().get("slot")]).toEqual(["t1", "1"]);

    await mount("proj=p1");
    await press("ProjectPage", "onGradeTeam", "t2");
    expect([search().get("team"), search().get("slot")]).toEqual(["t2", "2"]);

    await mount("proj=p1");
    await press("ProjectPage", "onGradeTeam", "t3");
    expect(shown()).toBe("TeamPage");
    expect([search().get("team"), search().get("slot")]).toEqual(["t3", null]);
  });

  it("tells a sheet where its team is in the list and which team is next to grade", async () => {
    await mount("proj=p1&team=t4&slot=1");
    // Opened from a link: read once, for "Save and next".
    expect(listVideoTeams).toHaveBeenCalledTimes(1);
    // Team 2 is graded and Team 3 has no video (and no slot for me): Team 1 is next, round the end.
    expect(props("GradingSheet")).toMatchObject({
      position: { index: 4, count: 4 },
      next: { teamId: "t1", slot: 1, name: "Team 1" },
    });
    await press("GradingSheet", "onNext", props("GradingSheet").next);
    expect([search().get("team"), search().get("slot")]).toEqual(["t1", "1"]);
    expect(props("GradingSheet")).toMatchObject({ position: { index: 1, count: 4 }, next: { teamId: "t4", slot: 1 } });

    await press("GradingSheet", "onProject");
    expect(shown()).toBe("ProjectPage");
    expect(search().get("team")).toBeNull();
  });

  it("has no next team once there's nothing left to grade", async () => {
    snapshot.gradings.push(grading("t1", 1, "Will", true), grading("t4", 1, "Will", true));
    await mount("proj=p1&team=t4&slot=1");
    expect(props("GradingSheet").next).toBeNull();
  });
});

describe("the Rubric page", () => {
  it("opens from the team list on its own URL, and Back returns to the list", async () => {
    await mount("proj=p1");
    await press("ProjectPage", "onRubric");
    expect(shown()).toBe("RubricPage");
    expect(search().get("edit")).toBe("rubric");
    await press("RubricPage", "onBack");
    expect(shown()).toBe("ProjectPage");
  });

  it("is where a new project that takes a video goes once it's made", async () => {
    await mount("edit=new");
    await press("ProjectEditor", "onSaved", "p1", "rubric");
    expect(shown()).toBe("RubricPage");
    expect([search().get("proj"), search().get("edit")]).toEqual(["p1", "rubric"]);
  });

  it("is the instructor's: a TF on its link sees the project instead", async () => {
    await mount("proj=p1&edit=rubric", facultyData(false));
    expect(shown()).toBe("ProjectPage");
    expect(search().get("edit")).toBeNull();
  });
});
