// What's worked out from a video and its AI draft: where the file goes, how
// times read, where a mark sits on the timeline, and which moments back a
// suggested score. No reads or writes — the database's side is
// supabase/tests/0065_project_videos.sql.

import { describe, expect, it } from "vitest";
import {
  MAX_VIDEO_BYTES,
  categoryRefs,
  evidenceFor,
  fmtClock,
  fmtSize,
  isStale,
  isVideoPath,
  lineAt,
  markerSpan,
  suggestionFor,
  timelineLength,
  videoMimeOf,
  videoPath,
  type AiReview,
  type Moment,
} from "./video";

const project = "60000000-0000-4000-8000-0000000000f1";
const team = "40000000-0000-4000-8000-0000000000e1";
const other = "40000000-0000-4000-8000-0000000000e2";

const moment = (start: number, end: number, over: Partial<Moment> = {}): Moment => ({
  start,
  end,
  kind: "demo",
  weighs: "for",
  label: `at ${start}`,
  why: "",
  categories: [],
  ...over,
});

const review = (over: Partial<AiReview> = {}): AiReview => ({
  transcript: [],
  moments: [],
  suggestions: [],
  notes: "",
  ...over,
});

describe("videoMimeOf", () => {
  it("goes by what the browser says", () => {
    expect(videoMimeOf({ type: "video/mp4", name: "demo.mp4" })).toBe("video/mp4");
    expect(videoMimeOf({ type: "video/quicktime", name: "demo.mov" })).toBe("video/quicktime");
    expect(videoMimeOf({ type: "video/webm;codecs=vp9", name: "demo.webm" })).toBe("video/webm");
  });

  it("goes by the name only when the browser says nothing", () => {
    expect(videoMimeOf({ type: "", name: "IMG_0042.MOV" })).toBe("video/quicktime");
    expect(videoMimeOf({ type: "", name: "clip.m4v" })).toBe("video/mp4");
    expect(videoMimeOf({ type: "", name: "notes.txt" })).toBeNull();
  });

  it("refuses what isn't a video this takes, whatever it's called", () => {
    expect(videoMimeOf({ type: "application/zip", name: "demo.mp4" })).toBeNull();
    expect(videoMimeOf({ type: "video/x-msvideo", name: "demo.avi" })).toBeNull();
    expect(videoMimeOf({ type: "image/svg+xml", name: "demo.mp4" })).toBeNull();
  });
});

describe("videoPath and isVideoPath", () => {
  it("files a video under its project and team, with the type's own extension", () => {
    const p = videoPath(project, team, "Our Demo (final).MOV", "video/quicktime", 1760000000000.7);
    expect(p).toBe(`${project}/${team}/1760000000000-Our-Demo-final.mov`);
    expect(isVideoPath(p, project, team)).toBe(true);
  });

  it("makes a name out of anything", () => {
    expect(videoPath(project, team, "視頻.mp4", "video/mp4", 5)).toBe(`${project}/${team}/5-video.mp4`);
    expect(videoPath(project, team, "../../etc/passwd.mp4", "video/mp4", 5)).toBe(`${project}/${team}/5-etc-passwd.mp4`);
    expect(isVideoPath(videoPath(project, team, "a".repeat(300) + ".webm", "video/webm", 5), project, team)).toBe(true);
  });

  it("is only ever this project's and this team's", () => {
    const p = videoPath(project, team, "demo.mp4", "video/mp4", 5);
    expect(isVideoPath(p, project, other)).toBe(false);
    expect(isVideoPath(p, other, team)).toBe(false);
    expect(isVideoPath(`${project}/${team}/../${other}/5-demo.mp4`, project, team)).toBe(false);
    expect(isVideoPath(`${project}/${team}/5-demo.exe`, project, team)).toBe(false);
    expect(isVideoPath(`${project}/${team}/demo.mp4`, project, team)).toBe(false);
    expect(isVideoPath(`not-a-uuid/${team}/5-demo.mp4`, "not-a-uuid", team)).toBe(false);
  });

  it("allows what the bucket allows", () => {
    expect(MAX_VIDEO_BYTES).toBe(209715200);
  });
});

describe("fmtClock and fmtSize", () => {
  it("reads as a player does", () => {
    expect(fmtClock(0)).toBe("0:00");
    expect(fmtClock(7.9)).toBe("0:07");
    expect(fmtClock(760)).toBe("12:40");
    expect(fmtClock(3723)).toBe("1:02:03");
    expect(fmtClock(-5)).toBe("0:00");
    expect(fmtClock(Number.NaN)).toBe("0:00");
  });

  it("sizes in megabytes", () => {
    expect(fmtSize(184 * 1024 * 1024)).toBe("184 MB");
    expect(fmtSize(3.24 * 1024 * 1024)).toBe("3.2 MB");
    expect(fmtSize(10)).toBe("0.1 MB");
  });
});

describe("isStale", () => {
  it("is a draft about a video the team no longer has", () => {
    expect(isStale({ video_path: "a" }, { path: "a" })).toBe(false);
    expect(isStale({ video_path: "a" }, { path: "b" })).toBe(true);
    expect(isStale({ video_path: "a" }, null)).toBe(true);
    expect(isStale(null, { path: "a" })).toBe(false);
  });
});

describe("the timeline", () => {
  it("is as long as the video, or as the draft's last time when the video hasn't said", () => {
    const r = review({ moments: [moment(10, 95)], transcript: [{ t: 120, text: "Thanks." }] });
    expect(timelineLength(185, r)).toBe(185);
    expect(timelineLength(null, r)).toBe(120);
    expect(timelineLength(Number.NaN, r)).toBe(120);
    expect(timelineLength(null, null)).toBe(0);
  });

  it("places a mark as fractions of that length, never off either end", () => {
    expect(markerSpan({ start: 50, end: 100 }, 200)).toEqual({ left: 0.25, width: 0.25 });
    expect(markerSpan({ start: 190, end: 400 }, 200)).toEqual({ left: 0.95, width: 0.050000000000000044 });
    expect(markerSpan({ start: 250, end: 260 }, 200)).toEqual({ left: 1, width: 0 });
    expect(markerSpan({ start: 10, end: 20 }, 0)).toEqual({ left: 0, width: 0 });
  });

  it("says which line is being said", () => {
    const lines = [
      { t: 2, text: "Hello." },
      { t: 9, text: "This is our arm." },
      { t: 30, text: "It lifts 2 kg." },
    ];
    expect(lineAt(lines, 0)).toBe(-1);
    expect(lineAt(lines, 2)).toBe(0);
    expect(lineAt(lines, 29.9)).toBe(1);
    expect(lineAt(lines, 500)).toBe(2);
    expect(lineAt([], 5)).toBe(-1);
  });
});

describe("a suggestion and its evidence", () => {
  const r = review({
    moments: [moment(40, 50), moment(5, 12), moment(90, 99, { weighs: "against" })],
    suggestions: [
      { category_id: "rob", score: 4, reason: "Held up.", moments: [2, 0, 0, 7, -1, 1.5] },
      { category_id: "time", score: null, reason: "", moments: [] },
    ],
  });

  it("is found by its category", () => {
    expect(suggestionFor(r, "rob")?.score).toBe(4);
    expect(suggestionFor(r, "nope")).toBeNull();
    expect(suggestionFor(null, "rob")).toBeNull();
  });

  it("lists the moments it points at once each, in the order they happen, dropping what isn't there", () => {
    expect(evidenceFor(r, r.suggestions[0]).map((e) => [e.index, e.moment.start])).toEqual([
      [0, 40],
      [2, 90],
    ]);
    expect(evidenceFor(r, r.suggestions[1])).toEqual([]);
  });
});

describe("categoryRefs", () => {
  it("names each category by its place, never its id", () => {
    expect([...categoryRefs([{ id: "rob" }, { id: "time" }])]).toEqual([
      ["C1", "rob"],
      ["C2", "time"],
    ]);
  });
});
