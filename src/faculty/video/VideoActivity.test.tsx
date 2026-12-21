// A video activity in the faculty app, the way a teacher meets it: made from
// "+ Activity" in a week, landing on its Rubric page; opened on its team list,
// which says when students can't see it yet; released and hidden with the one
// switch, by whoever may release; graded by one grader per team; edited as an
// activity; deleted with its videos; duplicated with its rubric. The data
// layer is mocked; what's pinned is what the teacher sees and what gets
// written, in what order.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HIDDEN_INSTANT, type Activity } from "@/checkins/types";
import type { ProjectSnapshot } from "@/projects/types";
import type { CategoryDraft } from "@/projects/defaults";

let course: Record<string, unknown>;
let activities: Activity[];
/** Each video activity's project, by activity id: what the database links to it. */
let projects: Map<string, ProjectSnapshot>;
/** Which teams have handed in a video, on any project. */
let videos: Map<string, { path: string; duration_s: number | null }>;
/** Writes that have to happen in order, as they happened. */
let calls: string[];
let made = 0;

const blankActivity = (over: Partial<Activity>): Activity =>
  ({
    id: "x",
    course_id: "c1",
    week: 1,
    title: "Untitled",
    type: "combo",
    stage: 0,
    position: 0,
    completion: null,
    question_count: 0,
    points_total: 0,
    points_per_question: 0,
    due_at: null,
    individual_due_at: null,
    team_due_at: null,
    opens_at: null,
    source_text: null,
    files: [],
    resubmit_mode: "team",
    posted: false,
    created_at: "",
    ...over,
  }) as Activity;

const projectFor = (activityId: string, over: Partial<ProjectSnapshot> = {}): ProjectSnapshot => ({
  project: {
    id: `p-${activityId}`,
    course_id: "c1",
    title: activities.find((a) => a.id === activityId)?.title ?? "Video",
    graders_per_team: 1,
    team_set_id: null,
    position: 0,
    released_at: null,
    takes_video: true,
    activity_id: activityId,
    individual: false,
    created_at: "",
    updated_at: "",
  },
  categories: [],
  gradings: [],
  scores: [],
  ...over,
});

const category = (id: string, projectId: string, name: string) => ({
  id,
  project_id: projectId,
  position: 0,
  name,
  levels: [`${name} 1`, `${name} 2`, `${name} 3`, `${name} 4`, `${name} 5`],
  kind: "scale" as const,
  unit: "",
  created_at: "",
});

// Reads this file doesn't steer (a duplicate's questions and criteria) find
// nothing: every query answers no rows.
vi.mock("@/lib/supabaseClient", async (orig) => {
  const none: unknown = new Proxy(() => undefined, {
    get: (_t, key) =>
      key === "then" ? (done: (r: unknown) => void) => done({ data: [], error: null, count: 0 }) : () => none,
  });
  return {
    ...(await orig<Record<string, unknown>>()),
    isSupabaseConfigured: true,
    requireSupabase: () => ({ from: () => none, rpc: () => none }),
  };
});

const createActivity = vi.fn(async (input: { courseId: string; week: number; title: string; opensAt?: string }) => {
  const a = blankActivity({ id: `new${++made}`, week: input.week, title: input.title, opens_at: input.opensAt ?? null });
  activities.push(a);
  return a;
});
const updateActivity = vi.fn(async (id: string, patch: Partial<Activity>) => {
  const a = activities.find((x) => x.id === id);
  if (!a) throw new Error(`no activity ${id}`);
  Object.assign(a, patch);
  // The database makes a video activity's project when its type is set (0066).
  if (patch.type === "video" && !projects.has(id)) projects.set(id, projectFor(id));
  // ...and its project's title follows the activity's.
  const p = projects.get(id);
  if (p && patch.title !== undefined) projects.set(id, { ...p, project: { ...p.project, title: patch.title } });
});
const deleteActivity = vi.fn(async (id: string) => {
  calls.push(`deleteActivity ${id}`);
  activities = activities.filter((a) => a.id !== id);
});
vi.mock("@/checkins/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  countStudents: vi.fn(async () => new Map()),
  listCourses: vi.fn(async () => [course]),
  listStudents: vi.fn(async () => []),
  listActivities: vi.fn(async () => activities.map((a) => ({ ...a }))),
  listTeamSets: vi.fn(async () => [
    { id: "set1", course_id: "c1", activity_id: null, name: null, team_size: null, locked: false, created_at: "" },
  ]),
  listCheckIns: vi.fn(async () => []),
  listResults: vi.fn(async () => []),
  listTeams: vi.fn(async () => [
    { id: "t1", team_set_id: "set1", name: "Team 1", position: 0, created_at: "", members: [] },
    { id: "t2", team_set_id: "set1", name: "Team 2", position: 1, created_at: "", members: [] },
  ]),
  createActivity,
  updateActivity,
  deleteActivity,
}));
vi.mock("@/checkins/rosters", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  listRosters: vi.fn(async () => []),
  listTeamsByIds: vi.fn(async () => []),
}));
vi.mock("@/checkins/audio", () => ({
  deleteActivityRecordings: vi.fn(async (id: string) => void calls.push(`deleteActivityRecordings ${id}`)),
}));
vi.mock("@/checkins/purge", () => ({
  purgeActivityStorage: vi.fn(async (id: string) => void calls.push(`purgeActivityStorage ${id}`)),
}));
vi.mock("@/faculty/facultyData", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  // As the real lookup answers: the course is on the TF list of anyone but
  // its owner who is signed in here.
  myTFCourses: vi.fn(async () => (signedIn === course.owner_id ? [] : [course])),
  listWeeks: vi.fn(async () => [{ id: "w1", course_id: "c1", week: 1, title: null, dates_label: null }]),
  listTFs: vi.fn(async () => []),
  canWriteRubric: vi.fn(async () => true),
  getInstructorName: vi.fn(async () => "Kelly"),
  listQuestionsFor: vi.fn(async () => []),
  listQuestions: vi.fn(async () => []),
  listRubric: vi.fn(async () => []),
}));

const loadVideoProject = vi.fn(async (activityId: string) => {
  const s = projects.get(activityId);
  return s ? structuredClone(s) : null;
});
const releaseVideo = vi.fn(async (activityId: string, on: boolean) => {
  const s = projects.get(activityId)!;
  s.project.released_at = on ? "2026-12-20T10:00:00Z" : null;
});
const saveCategories = vi.fn(async (projectId: string, drafts: CategoryDraft[], _existing: unknown[]) => {
  const s = [...projects.values()].find((p) => p.project.id === projectId)!;
  s.categories = drafts.map((d, position) => ({ ...category(d.id, projectId, d.name), levels: d.levels, position }));
});
const updateProject = vi.fn(async () => undefined);
const setVideoIndividual = vi.fn(async (activityId: string, on: boolean) => {
  projects.get(activityId)!.project.individual = on;
});
vi.mock("@/projects/data", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  loadVideoProject,
  releaseVideo,
  saveCategories,
  updateProject,
  setVideoIndividual,
  loadProject: vi.fn(async () => null),
  watchProject: vi.fn(() => () => undefined),
}));

const purgeProjectVideos = vi.fn(async (projectId: string) => void calls.push(`purgeProjectVideos ${projectId}`));
vi.mock("@/projects/videoData", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  purgeProjectVideos,
  listVideoTeams: vi.fn(async () => new Map(videos)),
  listDraftPaths: vi.fn(async () => new Map()),
  loadTeamVideo: vi.fn(async (_p: string, t: string) => videos.get(t) ?? null),
  loadReview: vi.fn(async () => null),
  mayReplaceVideo: vi.fn(async () => true),
  videoUrl: vi.fn(async (path: string) => `https://signed.example/${path}`),
}));
vi.mock("@/faculty/assistant/AssistantPanel", () => ({ AssistantPanel: () => null, SHEET_QUERY: "(max-width: 1px)" }));
vi.mock("@/faculty/assistant/AssistantLauncher", () => ({ AssistantLauncher: () => null }));
vi.stubGlobal(
  "fetch",
  vi.fn(async () => ({ ok: true, json: async () => ({ on: false }) })),
);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { FacultyApp } = await import("../FacultyApp");
const { resetDraftsForTests } = await import("@/projects/drafts");
const { purgeActivityStorage } = await import("@/checkins/purge");

let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  });
const buttons = () => [...host.querySelectorAll("button")];
const button = (text: string | RegExp) => {
  const b = buttons().find((x) =>
    typeof text === "string" ? x.textContent?.trim() === text : text.test(x.textContent ?? ""),
  );
  if (!b) throw new Error(`No button ${text}: ${buttons().map((x) => x.textContent?.trim()).join(" | ")}`);
  return b;
};
const named = (label: string) => {
  const b = host.querySelector(`[aria-label="${label}"]`);
  if (!b) throw new Error(`Nothing labelled ${label}`);
  return b;
};
const has = (text: string | RegExp) =>
  buttons().some((b) => (typeof text === "string" ? b.textContent?.trim() === text : text.test(b.textContent ?? "")));
const click = async (el: Element) => {
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const typeInto = async (el: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const dialog = () => host.querySelector('[role="alertdialog"]') as HTMLElement | null;
const inDialog = (text: string) => [...dialog()!.querySelectorAll("button")].find((b) => b.textContent === text)!;
const query = () => new URLSearchParams(window.location.search);
const teamNames = () => [...host.querySelectorAll(".pj-tt-name")].map((n) => n.textContent);

/** The app at this URL, signed in as `uid` (the course's owner is "owner").
 *  A bare /ck is the Courses page, so the default opens the course. */
let signedIn = "owner";
async function mount(url = "/ck?c=c1", uid = "owner") {
  signedIn = uid;
  window.history.replaceState(null, "", url);
  await act(async () => root.render(<FacultyApp uid={uid} mode="owner" />));
  await settle();
}

/** A video activity in week 1 with a rubric of two categories. */
function aVideoActivity(over: Partial<Activity> = {}): Activity {
  const a = blankActivity({ id: "v1", type: "video", title: "Bridge video", points_total: 10, ...over });
  activities.push(a);
  projects.set(
    a.id,
    projectFor(a.id, { categories: [category("k1", "p-v1", "Clarity"), category("k2", "p-v1", "Physics")] }),
  );
  return a;
}

beforeEach(() => {
  course = {
    id: "c1",
    owner_id: "owner",
    name: "ES 55",
    code: "ES55",
    term: "Fall",
    live_week: null,
    tf_can_grade: true,
    tf_can_checkin: true,
    tf_can_release: false,
    current_team_set_id: "set1",
    created_at: "",
  };
  activities = [];
  projects = new Map();
  videos = new Map();
  calls = [];
  made = 0;
  vi.clearAllMocks();
  resetDraftsForTests();
  window.sessionStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("making a video activity", () => {
  it("is on + Activity, makes a hidden activity of type video, and asks its name before its rubric", async () => {
    await mount();
    await click(button("Activity"));
    await click(button(/Video submission/));

    expect(createActivity).toHaveBeenCalledWith({ courseId: "c1", week: 1, title: "Untitled", opensAt: HIDDEN_INSTANT });
    const id = activities[0].id;
    expect(updateActivity).toHaveBeenCalledWith(id, { type: "video", question_count: 0, points_total: 0 });

    // It opens on its settings, with the title to type.
    expect([query().get("s"), query().get("a"), query().get("edit")]).toEqual(["detail", id, "edit"]);
    const title = named("Activity title") as HTMLInputElement;
    expect(title.value).toBe("");
    expect(host.textContent).not.toContain("Upload your rubric");
    expect(host.querySelector('.fv-steps [aria-current="step"]')?.textContent).toBe("Activity");
    await typeInto(title, "Bridge video");
    await click(button("Save and continue"));

    // Named, it goes on to its Rubric page.
    expect(updateActivity).toHaveBeenCalledWith(id, expect.objectContaining({ title: "Bridge video" }));
    expect(host.querySelector(".rb-h1")?.textContent).toBe("Rubric");
    expect(host.textContent).toContain("Upload your rubric");
    expect(query().get("edit")).toBe("rubric");
    expect(host.querySelector('.fv-steps [aria-current="step"]')?.textContent).toBe("Rubric");

    // Back from the rubric is the activity's team list.
    await click(named("Back to Bridge video"));
    expect(query().get("edit")).toBeNull();
    expect(teamNames()).toEqual(["Team 1", "Team 2"]);

    // With no rubric yet, the page lists what it still needs, each with its way on.
    const setup = () => [...host.querySelectorAll(".pj-setuprow")].map((r) => [
      r.querySelector(".pj-setuplabel")?.textContent,
      r.querySelector(".pj-setupmark")?.getAttribute("aria-label"),
    ]);
    expect(setup()).toEqual([["Rubric", "To do"], ["Teams", "Done"], ["Students", "To do"]]);
    await click(button("Open to students"));
    expect(updateActivity).toHaveBeenCalledWith(id, { opens_at: null });
    expect(setup()).toEqual([["Rubric", "To do"], ["Teams", "Done"], ["Students", "Done"]]);
    await click(button("Add rubric"));
    expect(query().get("edit")).toBe("rubric");
  });

  it("shows in the week as Video, and as the team's", async () => {
    aVideoActivity();
    await mount();
    const row = [...host.querySelectorAll(".fv-row")].find((r) => r.textContent?.includes("Bridge video"))!;
    expect(row.querySelector(".fv-type")?.textContent).toBe("Video");
    expect(row.querySelector(".fv-badge")?.textContent).toBe("Team");
  });
});

describe("a video activity's page", () => {
  it("lists its teams, says when students can't see it, and opens it to them", async () => {
    aVideoActivity({ opens_at: HIDDEN_INSTANT });
    await mount("/ck?s=detail&a=v1&c=c1");
    expect(host.querySelector("h1")?.textContent).toBe("Bridge video");
    expect(teamNames()).toEqual(["Team 1", "Team 2"]);
    expect(host.textContent).toContain("Hidden from students.");

    await click(button(/Open to students/));
    expect(updateActivity).toHaveBeenCalledWith("v1", { opens_at: null });
    expect(host.textContent).not.toContain("Hidden from students.");
  });

  it("says nothing about being hidden once students can see it", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1");
    expect(teamNames()).toEqual(["Team 1", "Team 2"]);
    expect(host.textContent).not.toContain("Hidden from students");
  });

  it("goes back to Activities", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1");
    await click(named("Back to Activities"));
    expect(query().get("s")).toBeNull();
    expect(host.querySelector(".fv-h1")?.textContent).toBe("Activities");
  });

  it("is where a rubric or grading link to it goes", async () => {
    for (const s of ["rubric", "grade"]) {
      activities = [];
      aVideoActivity();
      await mount(`/ck?s=${s}&a=v1&c=c1`);
      expect(teamNames()).toEqual(["Team 1", "Team 2"]);
      expect(query().get("s")).toBe("detail");
      act(() => root.unmount());
      root = createRoot(host);
    }
  });

  it("keeps the team or sheet it's on across a reload", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1&team=t2");
    expect(host.querySelector("h1")?.textContent).toBe("Team 2");
    expect(query().get("team")).toBe("t2");
  });
});

describe("releasing a video activity's results", () => {
  it("releases with release_video, says it posts the gradebook grade, and hides with it too", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1");
    await click(button("Release results"));
    expect(releaseVideo).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain("in the gradebook");
    expect(dialog()?.textContent).toContain("out of 10");

    await click(inDialog("Release results"));
    expect(releaseVideo).toHaveBeenCalledWith("v1", true);
    expect(host.textContent).toContain("Results released to students");

    await click(button("Hide results"));
    expect(releaseVideo).toHaveBeenLastCalledWith("v1", false);
    expect(host.textContent).toContain("Results not released to students");
  });

  it("is a TF's button only when the course lets TFs release", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1", "tf1");
    expect(teamNames()).toEqual(["Team 1", "Team 2"]);
    expect(has(/Release results|Hide results/)).toBe(false);

    act(() => root.unmount());
    root = createRoot(host);
    course.tf_can_release = true;
    await mount("/ck?s=detail&a=v1&c=c1", "tf1");
    expect(has("Release results")).toBe(true);
  });
});

describe("grading a video activity", () => {
  it("gives each team one grader, with no way to add another", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1&team=t1");
    expect([...host.querySelectorAll(".pj-grader")].map((g) => g.querySelector(".pj-slot")?.textContent)).toEqual([
      "Grader 1",
    ]);
    expect(has(/Add a grader/)).toBe(false);
  });

  it("opens Grader 1 from a link to any other slot", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1&team=t1&slot=2");
    expect(query().get("slot")).toBe("1");
    expect(host.textContent).toContain("grading as Kelly");
    expect(host.textContent).not.toContain("Grader 2");
  });
});

describe("a video activity's settings", () => {
  it("opens from Edit and saves to the activity, never to its project or its points", async () => {
    aVideoActivity({ source_text: "Film the bridge test." });
    await mount("/ck?s=detail&a=v1&c=c1");
    await click(button(/Edit/));
    expect(query().get("edit")).toBe("edit");
    const title = named("Activity title") as HTMLInputElement;
    expect(title.value).toBe("Bridge video");

    await typeInto(title, "Bridge test video");
    await click(button("Save"));
    expect(updateActivity).toHaveBeenCalledWith("v1", { title: "Bridge test video", source_text: "Film the bridge test." });
    expect(updateProject).not.toHaveBeenCalled();
    expect(updateActivity.mock.calls.some(([, patch]) => "points_total" in patch)).toBe(false);
    // Back on the team list.
    await settle();
    expect(query().get("edit")).toBeNull();
    expect(teamNames()).toEqual(["Team 1", "Team 2"]);
  });

  it("is handed in by each team until Edit says each student, and then says Students", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1");
    await click(button(/Edit/));
    const by = [...host.querySelectorAll("select")].find((s) => s.closest("label")?.textContent?.includes("Handed in by"))!;
    expect(by.value).toBe("team");

    await act(async () => {
      by.value = "student";
      by.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(button("Save"));
    expect(setVideoIndividual).toHaveBeenCalledWith("v1", true);
    await settle();
    expect(host.querySelector("th")?.textContent).toBe("Student");
  });

  it("leaves who hands in alone on a save that didn't change it", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1");
    await click(button(/Edit/));
    await click(button("Save"));
    expect(setVideoIndividual).not.toHaveBeenCalled();
  });

  it("hides it from students from the switch, there and then", async () => {
    aVideoActivity();
    await mount("/ck?s=detail&a=v1&c=c1&edit=edit");
    await click(named("Open to students"));
    expect(updateActivity).toHaveBeenCalledWith("v1", { opens_at: HIDDEN_INSTANT });
    expect(host.textContent).toContain("Hidden from students");
  });
});

describe("deleting and duplicating", () => {
  it("deletes one with its teams' videos taken out of storage just before the activity", async () => {
    aVideoActivity();
    videos.set("t1", { path: "p-v1/t1/1-a.mp4", duration_s: 60 });
    await mount();
    await click(named("Delete Bridge video"));
    expect(dialog()?.textContent).toContain("1 video will be deleted with it.");

    await click(inDialog("Delete activity"));
    expect(calls).toEqual([
      "deleteActivityRecordings v1",
      "purgeActivityStorage v1",
      "purgeProjectVideos p-v1",
      "deleteActivity v1",
    ]);
  });

  it("keeps the teams' videos when an earlier step of the delete fails", async () => {
    aVideoActivity();
    videos.set("t1", { path: "p-v1/t1/1-a.mp4", duration_s: 60 });
    await mount();
    vi.mocked(purgeActivityStorage).mockRejectedValueOnce(new Error("network down"));
    await click(named("Delete Bridge video"));
    await click(inDialog("Delete activity"));
    expect(calls).toEqual(["deleteActivityRecordings v1"]);
    expect(purgeProjectVideos).not.toHaveBeenCalled();
    expect(deleteActivity).not.toHaveBeenCalled();
  });

  it("duplicates one with its rubric, into the copy's own project", async () => {
    aVideoActivity();
    await mount();
    await click(named("Duplicate Bridge video"));

    const copy = activities.find((a) => a.id !== "v1")!;
    expect(copy.type).toBe("video");
    // Its points are the database's, from the rubric.
    expect(updateActivity).toHaveBeenCalledWith(copy.id, { type: "video", question_count: 0 });
    expect(saveCategories).toHaveBeenCalledTimes(1);
    const [projectId, drafts, existing] = saveCategories.mock.calls[0];
    expect(projectId).toBe(`p-${copy.id}`);
    expect(existing).toEqual([]);
    expect(drafts.map((d) => [d.name, d.levels])).toEqual([
      ["Clarity", ["Clarity 1", "Clarity 2", "Clarity 3", "Clarity 4", "Clarity 5"]],
      ["Physics", ["Physics 1", "Physics 2", "Physics 3", "Physics 4", "Physics 5"]],
    ]);
    // New rows, never the source's.
    expect(drafts.some((d) => d.id === "k1" || d.id === "k2")).toBe(false);
    // The original keeps its own.
    expect(projects.get("v1")!.categories.map((c) => c.id)).toEqual(["k1", "k2"]);
  });
});
