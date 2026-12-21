// A team's video, from the student's side (0065): hand one in, watch it back,
// replace it while that's still theirs to do. The data layer is mocked; what
// the database refuses is in supabase/tests/0065_project_videos.sql. What's
// pinned here is what a student is told — including who and what will watch.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Enrolment } from "@/checkins/studentData";
import type { Project } from "@/projects/types";
import type { ProjectVideo } from "@/projects/video";
import type { ProjectTeam } from "./TeamVideo";

let video: ProjectVideo | null;
let mayReplace: boolean;
let aiOn: boolean;

const loadTeamVideo = vi.fn(async (_p: string, _t: string) => video);
const uploadTeamVideo = vi.fn(async (o: { projectId: string; teamId: string; file: File }) =>
  theVideo({ path: `p1/t1/2-${o.file.name}`, created_at: new Date().toISOString() }),
);
const replaceTeamVideo = vi.fn(async (_old: ProjectVideo, file: File) =>
  theVideo({ path: `p1/t1/2-${file.name}`, created_at: new Date().toISOString() }),
);
const mayReplaceVideo = vi.fn(async (_p: string, _t: string) => mayReplace);
const draftOnUpload = vi.fn(async (_p: string, _t: string) => undefined);

vi.mock("@/projects/videoData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/videoData")>();
  return {
    ...real,
    myProjectTeam: vi.fn(async () => {
      throw new Error("TeamVideo is handed its team");
    }),
    loadTeamVideo,
    uploadTeamVideo,
    replaceTeamVideo,
    mayReplaceVideo,
    draftOnUpload,
    videoUrl: vi.fn(async (path: string) => `https://signed.example/${path}`),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { TeamVideo } = await import("./TeamVideo");
const { resetDraftsForTests } = await import("@/projects/drafts");

/** Cy is signed in; Ada and Bo are on Team 4 with them. */
const enrolment = {
  student: { id: "s3", user_id: "u3", name: "Cy Diaz", course_id: "c1" },
  course: { id: "c1", name: "ES 55" },
  team: { id: "t1", name: "Team 4" },
  teammates: [
    { id: "s1", user_id: "u1", name: "Ada Lovelace" },
    { id: "s2", user_id: "u2", name: "Bo Chen" },
    { id: "s3", user_id: "u3", name: "Cy Diaz" },
  ],
} as unknown as Enrolment;

function theVideo(extra: Partial<ProjectVideo> = {}): ProjectVideo {
  return {
    project_id: "p1",
    team_id: "t1",
    path: "p1/t1/1-demo.mp4",
    mime: "video/mp4",
    size_bytes: 84 * 1024 * 1024,
    duration_s: 185,
    uploaded_by: "u3",
    created_at: "2026-11-16T15:00:00Z",
    ...extra,
  };
}

const project = (released_at: string | null = null): Project => ({
  id: "p1",
  course_id: "c1",
  title: "Final project",
  graders_per_team: 2,
  team_set_id: null,
  position: 0,
  released_at,
  takes_video: true,
  activity_id: null,
  individual: false,
  created_at: "",
  updated_at: "",
});

const onTeam: ProjectTeam = { kind: "ready", teamId: "t1" };

let host: HTMLDivElement;
let root: Root;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function mount(p = project(), team = onTeam) {
  await act(async () => {
    root.render(<TeamVideo project={p} team={team} enrolment={enrolment} />);
  });
  await settle();
}
const buttons = () => [...host.querySelectorAll("button")];
const button = (text: string | RegExp) => {
  const b = buttons().find((x) => (typeof text === "string" ? x.textContent?.trim() === text : text.test(x.textContent ?? "")));
  if (!b) throw new Error(`No button ${text}`);
  return b;
};
const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
/** Presses a button and says whether it opened the file picker. */
async function opensPicker(b: HTMLButtonElement): Promise<boolean> {
  const input = host.querySelector('input[type="file"]') as HTMLInputElement;
  const opened = vi.spyOn(input, "click");
  await click(b);
  return opened.mock.calls.length === 1;
}
async function choose(file: File) {
  const input = host.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}
const mp4 = (name = "take2.mp4") => new File([new Uint8Array(16)], name, { type: "video/mp4" });
const alert = () => host.querySelector('[role="alert"]')?.textContent ?? "";

beforeEach(() => {
  video = null;
  mayReplace = true;
  aiOn = true;
  resetDraftsForTests();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ on: aiOn })),
  );
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("handing in a team's video", () => {
  it("asks each student for their own on an individual one, and says only they and staff can watch", async () => {
    await mount({ ...project(), individual: true });
    expect(button(/Upload your video/)).toBeTruthy();
    expect(host.querySelector("section")?.getAttribute("aria-label")).toBe("Your video");
    expect(host.textContent).toContain("Only you and course staff can watch your video.");
    expect(host.textContent).not.toMatch(/team/i);
  });

  it("asks for one video for the whole team, up to 200 MB, and nothing about categories", async () => {
    await mount();
    expect(loadTeamVideo).toHaveBeenCalledWith("p1", "t1");
    const upload = button(/Upload your team's video/);
    expect(upload.textContent).toContain("Up to 200 MB.");
    expect(await opensPicker(upload)).toBe(true);
    expect(host.querySelector("video")).toBeNull();
    expect(host.textContent).not.toContain("You are graded on");
    expect(mayReplaceVideo).not.toHaveBeenCalled();
  });

  it("says to keep the page open while it uploads, then shows it handed in, by you, just now", async () => {
    let finish: (v: ProjectVideo) => void = () => {};
    uploadTeamVideo.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    await mount();
    const file = mp4("demo.mp4");
    await choose(file);
    expect(uploadTeamVideo).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", file });
    const busy = button(/Uploading… keep this page open/);
    expect(busy.disabled).toBe(true);

    await act(async () => finish(theVideo({ created_at: new Date().toISOString() })));
    await settle();
    expect(host.querySelector("video")?.getAttribute("src")).toBe("https://signed.example/p1/t1/1-demo.mp4");
    expect(host.textContent).toContain("Handed in");
    expect(host.textContent).toContain("3:05 · uploaded by you just now");
    expect(button("Replace")).toBeTruthy();
    expect(host.textContent).not.toContain("You are graded on");
  });

  it("names the teammate who handed it in, and the day", async () => {
    video = theVideo({ uploaded_by: "u2" });
    await mount();
    expect(host.textContent).toMatch(/3:05 · uploaded by Bo on \D*16/);

    // Someone this page can't name: not on the team the student is on now.
    video = theVideo({ uploaded_by: "u9", duration_s: null });
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    expect(host.textContent).toMatch(/uploaded by a teammate on \D*16/);
    expect(host.textContent).not.toContain("·");
  });

  it("refuses a file that isn't a video without sending it", async () => {
    await mount();
    await choose(new File(["x"], "slides.pdf", { type: "application/pdf" }));
    expect(uploadTeamVideo).not.toHaveBeenCalled();
    expect(alert()).toContain("isn't a video this takes");
  });

  it("says what the database said when the upload is refused", async () => {
    uploadTeamVideo.mockRejectedValueOnce(new Error("Your team already has a video handed in. Reload to see it, and replace it if you need to."));
    await mount();
    await choose(mp4("demo.mov"));
    expect(alert()).toContain("already has a video");
  });
});

describe("replacing it", () => {
  it("hands the new one in in the old one's place, and says to keep the page open meanwhile", async () => {
    let finish: (v: ProjectVideo) => void = () => {};
    replaceTeamVideo.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    video = theVideo();
    await mount();
    expect(mayReplaceVideo).toHaveBeenCalledWith("p1", "t1");
    expect(await opensPicker(button("Replace"))).toBe(true);
    const old = video;
    const file = mp4();
    await choose(file);
    expect(replaceTeamVideo).toHaveBeenCalledWith(old, file);
    expect(uploadTeamVideo).not.toHaveBeenCalled();
    // Still handed in, still playing, while the new one goes up.
    expect(host.querySelector("video")?.getAttribute("src")).toBe("https://signed.example/p1/t1/1-demo.mp4");
    expect(button("Replacing…").disabled).toBe(true);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      "Uploading the new video… keep this page open.",
    );

    await act(async () => finish(theVideo({ path: "p1/t1/2-take2.mp4", created_at: new Date().toISOString() })));
    await settle();
    expect(host.querySelector("video")?.getAttribute("src")).toBe("https://signed.example/p1/t1/2-take2.mp4");
    expect(host.textContent).toContain("uploaded by you just now");
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(alert()).toBe("");
  });

  it("checks the new file before sending anything", async () => {
    video = theVideo();
    await mount();
    await choose(new File(["x"], "slides.pdf", { type: "application/pdf" }));
    expect(replaceTeamVideo).not.toHaveBeenCalled();
    expect(host.querySelector("video")).not.toBeNull();
    expect(alert()).toContain("isn't a video this takes");
  });

  it("keeps the old video handed in when the new one doesn't upload", async () => {
    video = theVideo();
    replaceTeamVideo.mockRejectedValueOnce(new Error("The video could not be uploaded: network error"));
    await mount();
    await choose(mp4());
    expect(alert()).toBe("The video could not be uploaded: network error");
    expect(host.querySelector("video")?.getAttribute("src")).toBe("https://signed.example/p1/t1/1-demo.mp4");
    expect(host.textContent).toContain("Handed in");
    expect(button("Replace").disabled).toBe(false);
  });

  it("keeps the old video, and says why, when grading has started", async () => {
    video = theVideo();
    replaceTeamVideo.mockRejectedValueOnce(
      new Error("This video can't be replaced now: grading has started on it. Ask your instructor."),
    );
    await mount();
    await choose(mp4());
    expect(host.querySelector("video")?.getAttribute("src")).toBe("https://signed.example/p1/t1/1-demo.mp4");
    expect(alert()).toContain("grading has started");
  });

  it("offers no Replace once grading has started, and says so in plain words", async () => {
    video = theVideo();
    mayReplace = false;
    await mount();
    expect(host.querySelector("video")).not.toBeNull();
    expect(buttons().map((b) => b.textContent)).toEqual([]);
    expect(host.querySelector('input[type="file"]')).toBeNull();
    expect(host.textContent).toContain(
      "Grading has started, so this video can\u2019t be replaced.",
    );
  });

  it("offers nothing to hand in or replace once results are out, and doesn't ask", async () => {
    video = theVideo();
    await mount(project("2026-12-20T15:00:00Z"));
    expect(host.querySelector("video")).not.toBeNull();
    expect(host.textContent).toContain("Handed in");
    expect(buttons()).toEqual([]);
    expect(host.textContent).not.toContain("Grading has started");
    expect(mayReplaceVideo).not.toHaveBeenCalled();

    video = null;
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount(project("2026-12-20T15:00:00Z"));
    expect(host.textContent).toContain("Your team didn\u2019t hand in a video.");
    expect(host.querySelector('input[type="file"]')).toBeNull();
  });
});

describe("who and what watches it", () => {
  const disclosure = () => [...host.querySelectorAll("p")].map((p) => p.textContent).find((t) => t?.startsWith("Only your team"));

  it("says an AI first pass marks key moments when the site has it on", async () => {
    await mount();
    expect(disclosure()).toBe(
      "Only your team and course staff can watch your video. An AI first pass marks key moments for the grader. " +
        "A person gives every score.",
    );
  });

  it("sets the AI draft going the moment an upload or a replacement lands", async () => {
    await mount();
    await choose(mp4("demo.mp4"));
    await settle();
    expect(draftOnUpload).toHaveBeenCalledTimes(1);
    expect(draftOnUpload).toHaveBeenCalledWith("p1", "t1");
    await choose(mp4("take2.mp4"));
    await settle();
    expect(draftOnUpload).toHaveBeenCalledTimes(2);
  });

  it("sets no draft going when the upload failed, or the site has the AI off", async () => {
    uploadTeamVideo.mockRejectedValueOnce(new Error("no room"));
    await mount();
    await choose(mp4("demo.mp4"));
    await settle();
    expect(draftOnUpload).not.toHaveBeenCalled();

    aiOn = false;
    resetDraftsForTests();
    await mount();
    await choose(mp4("demo.mp4"));
    await settle();
    expect(uploadTeamVideo).toHaveBeenCalledTimes(2);
    expect(draftOnUpload).not.toHaveBeenCalled();
  });

  it("says nothing about AI when the site has it off", async () => {
    aiOn = false;
    video = theVideo();
    await mount();
    expect(disclosure()).toBe("Only your team and course staff can watch your video. A person gives every score.");
    expect(host.textContent).not.toMatch(/\bAI\b/);
  });
});

it("tells a student on no team that there's nothing for them to hand in", async () => {
  await mount(project(), { kind: "ready", teamId: null });
  expect(host.textContent).toContain("You aren\u2019t on a team for this.");
  expect(loadTeamVideo).not.toHaveBeenCalled();
  expect(host.querySelector('input[type="file"]')).toBeNull();
});
