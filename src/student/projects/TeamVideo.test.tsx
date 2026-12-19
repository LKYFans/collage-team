// A team's video, from the student's side (0065): hand one in, watch it back,
// take it back while that's still theirs to do. The data layer is mocked; what
// the database refuses is in supabase/tests/0065_project_videos.sql. What's
// pinned here is what a student is told — including who and what will watch.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/projects/types";
import type { ProjectVideo } from "@/projects/video";

let team: string | null;
let video: ProjectVideo | null;

const myProjectTeam = vi.fn(async (_p: string) => team);
const loadTeamVideo = vi.fn(async (_p: string, _t: string) => video);
const uploadTeamVideo = vi.fn(async (o: { projectId: string; teamId: string; file: File }) => theVideo(o.file.size));
const removeTeamVideo = vi.fn(async (_v: unknown) => undefined);

vi.mock("@/projects/videoData", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/projects/videoData")>();
  return {
    ...real,
    myProjectTeam,
    loadTeamVideo,
    uploadTeamVideo,
    removeTeamVideo,
    videoUrl: vi.fn(async (path: string) => `https://signed.example/${path}`),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { TeamVideo } = await import("./TeamVideo");

function theVideo(size = 84 * 1024 * 1024): ProjectVideo {
  return {
    project_id: "p1",
    team_id: "t1",
    path: "p1/t1/1-demo.mp4",
    mime: "video/mp4",
    size_bytes: size,
    duration_s: 185,
    uploaded_by: "s1",
    created_at: "2026-12-12T15:00:00Z",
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
  created_at: "",
  updated_at: "",
});

let host: HTMLDivElement;
let root: Root;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function mount(p = project()) {
  await act(async () => {
    root.render(<TeamVideo project={p} />);
  });
  await settle();
}
const button = (text: string | RegExp) => {
  const b = [...host.querySelectorAll("button")].find((x) =>
    typeof text === "string" ? x.textContent?.trim() === text : text.test(x.textContent ?? ""),
  );
  if (!b) throw new Error(`No button ${text}`);
  return b;
};
const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
};
async function choose(file: File) {
  const input = host.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}

beforeEach(() => {
  team = "t1";
  video = null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a team's video, for a student", () => {
  it("asks for one video for the whole team, and says who and what will watch it", async () => {
    await mount();
    expect(host.textContent).toContain("One video for the whole team");
    expect(host.textContent).toContain("up to 200 MB");
    expect(host.textContent).toContain("Your team and the course staff can watch this; nobody else can.");
    expect(host.textContent).toContain("may use an AI model to help them review it. A person gives every score.");
    expect(loadTeamVideo).toHaveBeenCalledWith("p1", "t1");
  });

  it("hands the chosen file in for their own team, then shows it", async () => {
    await mount();
    const file = new File([new Uint8Array(16)], "demo.mp4", { type: "video/mp4" });
    await choose(file);
    expect(uploadTeamVideo).toHaveBeenCalledWith({ projectId: "p1", teamId: "t1", file });
    expect(host.querySelector("video")?.getAttribute("src")).toBe("https://signed.example/p1/t1/1-demo.mp4");
    expect(host.textContent).toContain("Handed in");
    expect(host.textContent).toContain("3:05");
  });

  it("refuses a file that isn't a video without sending it", async () => {
    await mount();
    await choose(new File(["x"], "slides.pdf", { type: "application/pdf" }));
    expect(uploadTeamVideo).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("isn't a video this takes");
  });

  it("says what the database said when the upload is refused", async () => {
    uploadTeamVideo.mockRejectedValueOnce(new Error("Your team already has a video on this project. Remove it first to replace it."));
    await mount();
    await choose(new File([new Uint8Array(16)], "demo.mov", { type: "video/quicktime" }));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("already has a video");
  });

  it("lets the team take its video back, after asking", async () => {
    video = theVideo();
    await mount();
    await click(button("Remove"));
    expect(removeTeamVideo).not.toHaveBeenCalled();
    await click(button("Remove video"));
    expect(removeTeamVideo).toHaveBeenCalledWith(video);
    expect(host.querySelector("video")).toBeNull();
    expect(host.textContent).toContain("One video for the whole team");
  });

  it("keeps the video, and says why, once grading has started on it", async () => {
    video = theVideo();
    removeTeamVideo.mockRejectedValueOnce(
      new Error("This video can't be removed now: grading has started on it. Ask your instructor."),
    );
    await mount();
    await click(button("Remove"));
    await click(button("Remove video"));
    expect(host.querySelector("video")).not.toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("grading has started");
  });

  it("offers nothing to hand in or take back once results are out", async () => {
    video = theVideo();
    await mount(project("2026-12-20T15:00:00Z"));
    expect(host.querySelector("video")).not.toBeNull();
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).toEqual([]);

    video = null;
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount(project("2026-12-20T15:00:00Z"));
    expect(host.textContent).toContain("Your team didn\u2019t hand in a video for this project.");
    expect(host.querySelector('input[type="file"]')).toBeNull();
  });

  it("tells a student on no team that there's nothing for them to hand in", async () => {
    team = null;
    await mount();
    expect(host.textContent).toContain("You aren\u2019t on a team for this project");
    expect(loadTeamVideo).not.toHaveBeenCalled();
    expect(host.querySelector('input[type="file"]')).toBeNull();
  });
});
