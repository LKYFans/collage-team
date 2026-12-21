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
  levelLine,
  lineAt,
  markerSpan,
  needsDraft,
  nextToGrade,
  pickWith,
  placeMarks,
  reasonView,
  suggestionFor,
  teamRows,
  timelineLength,
  videoMimeOf,
  videoPath,
  watchingLabel,
  type AiReview,
  type Moment,
  type Suggestion,
  type TeamRow,
  type VideoIndex,
} from "./video";
import type { ProjectGrading, ProjectSnapshot } from "./types";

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

// ------------------------------------------------- the grading screen

const AI_REASON = "Lifts the full load once, then drops it on the second run.";
const ai = (score: number | null, reason = AI_REASON): Suggestion => ({ category_id: "rob", score, reason, moments: [] });

describe("the reason area", () => {
  it("is a plain box where the AI has nothing to say about the category", () => {
    expect(reasonView(null, null)).toEqual({ kind: "plain" });
    expect(reasonView(3, null)).toEqual({ kind: "plain" });
  });

  it("shows the AI's reason, to read, before the grader picks", () => {
    expect(reasonView(null, ai(4))).toEqual({ kind: "ai-note", text: AI_REASON });
    expect(reasonView(null, ai(4, ""))).toEqual({ kind: "ai-note", text: "" });
    // A category it couldn't judge still has its note.
    expect(reasonView(null, ai(null, "Only one voice is heard."))).toEqual({ kind: "ai-note", text: "Only one voice is heard." });
  });

  it("is the grader's box once they pick, asking why when they differ from the AI", () => {
    expect(reasonView(4, ai(4))).toEqual({ kind: "agree" });
    expect(reasonView(5, ai(4))).toEqual({ kind: "differ", placeholder: "AI suggested 4. Why a 5?" });
    expect(reasonView(1, ai(4))).toEqual({ kind: "differ", placeholder: "AI suggested 4. Why a 1?" });
  });

  it("is a plain box once the grader picks a category the AI couldn't judge", () => {
    expect(reasonView(3, ai(null, "Only one voice is heard."))).toEqual({ kind: "plain" });
  });
});

describe("pressing a score", () => {
  it("picks it, and pressing the picked score again clears it", () => {
    expect(pickWith({ score: null, reason: "" }, 3, null)).toEqual({ score: 3, reason: "" });
    expect(pickWith({ score: 3, reason: "" }, 5, null)).toEqual({ score: 5, reason: "" });
    expect(pickWith({ score: 3, reason: "Wobbly." }, 3, null)).toEqual({ score: null, reason: "Wobbly." });
  });

  it("takes the AI's reason with the AI's number, when the grader has written none", () => {
    expect(pickWith({ score: null, reason: "" }, 4, ai(4))).toEqual({ score: 4, reason: AI_REASON });
    expect(pickWith({ score: 2, reason: "  " }, 4, ai(4))).toEqual({ score: 4, reason: AI_REASON });
    // Another number takes nothing.
    expect(pickWith({ score: null, reason: "" }, 3, ai(4))).toEqual({ score: 3, reason: "" });
  });

  it("lets the AI's untouched reason go when the pick moves off its number, or is cleared", () => {
    const agreed = pickWith({ score: null, reason: "" }, 4, ai(4));
    expect(pickWith(agreed, 3, ai(4))).toEqual({ score: 3, reason: "" });
    expect(pickWith(agreed, 4, ai(4))).toEqual({ score: null, reason: "" });
  });

  it("keeps the AI's reason once the grader has changed a letter of it", () => {
    const edited = { score: 4, reason: `${AI_REASON} Twice.` };
    expect(pickWith(edited, 3, ai(4))).toEqual({ score: 3, reason: edited.reason });
    expect(pickWith({ score: 4, reason: AI_REASON.slice(0, -1) }, 4, ai(4))).toEqual({ score: null, reason: AI_REASON.slice(0, -1) });
  });

  it("never touches a reason the grader wrote, whatever they press", () => {
    const mine = "Fell over when I nudged the table.";
    for (const suggestion of [ai(4), ai(null), ai(4, mine), null]) {
      for (const from of [null, 1, 2, 3, 4, 5]) {
        for (const n of [1, 2, 3, 4, 5]) {
          // Even their own words that happen to match the AI's, unless the AI's number put them there.
          if (suggestion?.reason === mine && from === suggestion.score) continue;
          expect(pickWith({ score: from, reason: mine }, n, suggestion).reason).toBe(mine);
        }
      }
    }
  });

  it("never fills a reason from a category the AI couldn't judge", () => {
    expect(pickWith({ score: null, reason: "" }, 3, ai(null, "Only one voice is heard."))).toEqual({ score: 3, reason: "" });
  });

  it("keeps whatever else the sheet holds for the category", () => {
    expect(pickWith({ score: null, reason: "", value: 18.4 }, 4, ai(4))).toEqual({ score: 4, reason: AI_REASON, value: 18.4 });
  });
});

describe("the line under the score row", () => {
  const levels = ["Breaks.", "Works only with help.", "Works, with a failure or two.", "Works reliably.", "Works every time."];

  it("says what the picked score means, else what the AI's means, else to pick", () => {
    expect(levelLine(levels, 3, ai(4))).toBe("3: Works, with a failure or two.");
    expect(levelLine(levels, null, ai(4))).toBe("4: Works reliably.");
    expect(levelLine(levels, null, null)).toBe("Pick a score.");
    expect(levelLine(levels, null, ai(null))).toBe("Pick a score.");
  });

  it("is just the number when the rubric says nothing for it", () => {
    expect(levelLine(["", "", "  ", "", ""], 3, null)).toBe("3");
    expect(levelLine([], 5, null)).toBe("5");
  });
});

describe("marks on the scrubber", () => {
  it("leaves neutral moments off and keeps each mark's place in the draft", () => {
    const moments = [moment(20, 40, { weighs: "neutral" }), moment(70, 90), moment(160, 170, { weighs: "against" })];
    const { marks, lanes } = placeMarks(moments, 200, 0);
    expect(marks.map((m) => [m.index, m.lane])).toEqual([
      [1, 0],
      [2, 0],
    ]);
    expect(marks[0].left).toBeCloseTo(0.35);
    expect(marks[0].width).toBeCloseTo(0.1);
    expect(marks[1].left).toBeCloseTo(0.8);
    expect(marks[1].width).toBeCloseTo(0.05);
    expect(lanes).toBe(1);
  });

  it("stacks a mark that would cover another into the next free lane", () => {
    const { marks, lanes } = placeMarks([moment(0, 50), moment(40, 60), moment(50, 70), moment(65, 80)], 100, 0);
    expect(marks.map((m) => m.lane)).toEqual([0, 1, 0, 1]);
    expect(lanes).toBe(2);
  });

  it("keeps twenty moments pressable and apart, inside the bar", () => {
    const minWidth = 0.04;
    // Bunched up, overlapping, a two-second one, one past the end, one at the very end.
    const moments = Array.from({ length: 20 }, (_, i) =>
      moment(i < 10 ? 30 + i * 2 : 60 + i * 9, i < 10 ? 32 + i * 2 : 70 + i * 11, { weighs: i % 3 ? "for" : "against" }),
    );
    moments.push(moment(250, 260), moment(199, 200, { weighs: "against" }), moment(50, 52, { weighs: "neutral" }));
    const { marks, lanes } = placeMarks(moments, 200, minWidth);

    expect(marks).toHaveLength(22);
    // Bunched up as they are, they can't share one lane.
    expect(lanes).toBeGreaterThan(2);
    expect(marks.some((m) => m.moment.weighs === "neutral")).toBe(false);
    for (const m of marks) {
      expect(m.width).toBeGreaterThanOrEqual(minWidth);
      expect(m.left).toBeGreaterThanOrEqual(0);
      expect(m.left + m.width).toBeLessThanOrEqual(1 + 1e-9);
      expect(m.lane).toBeLessThan(lanes);
    }
    for (let lane = 0; lane < lanes; lane++) {
      const row = marks.filter((m) => m.lane === lane).sort((a, b) => a.left - b.left);
      expect(row.length).toBeGreaterThan(0);
      for (let i = 1; i < row.length; i++) expect(row[i - 1].left + row[i - 1].width).toBeLessThanOrEqual(row[i].left + 1e-9);
    }
  });

  it("has nothing to place before the length is known", () => {
    expect(placeMarks([moment(10, 20)], 0, 0.04)).toEqual({ marks: [], lanes: 0 });
  });
});

describe("while the AI watches", () => {
  it("says roughly how long, from the video's own length", () => {
    expect(watchingLabel(185)).toBe("AI is watching, about 3 min");
    expect(watchingLabel(20)).toBe("AI is watching, about 1 min");
    expect(watchingLabel(null)).toBe("AI is watching");
    expect(watchingLabel(undefined)).toBe("AI is watching");
    expect(watchingLabel(0)).toBe("AI is watching");
  });
});

// ---------------------------------------------------- the team list

describe("which teams need a draft", () => {
  const videos: VideoIndex = new Map([
    ["t1", { path: "v1", duration_s: 60 }],
    ["t2", { path: "v2", duration_s: null }],
  ]);

  it("is a team with a video and no draft of that video", () => {
    expect(needsDraft("t1", videos, new Map())).toBe(true);
    expect(needsDraft("t1", videos, new Map([["t1", "v1"]]))).toBe(false);
    // A draft of footage since replaced.
    expect(needsDraft("t2", videos, new Map([["t2", "old"]]))).toBe(true);
    // No video, nothing to draft.
    expect(needsDraft("t3", videos, new Map())).toBe(false);
  });
});

describe("the team list, as one grader sees it", () => {
  const graded = (team: string, slot: number, name: string, done: boolean): ProjectGrading => ({
    project_id: project,
    team_id: team,
    slot,
    grader_name: name,
    done_at: done ? "2026-12-01T10:00:00Z" : null,
    updated_by: null,
    updated_at: "",
  });
  const snap = (gradings: ProjectGrading[]): Pick<ProjectSnapshot, "project" | "gradings" | "scores"> => ({
    project: {
      id: project,
      course_id: "c1",
      title: "Final project",
      graders_per_team: 2,
      team_set_id: null,
      position: 0,
      released_at: null,
      takes_video: true,
      activity_id: null,
      individual: false,
      created_at: "",
      updated_at: "",
    },
    gradings,
    scores: [],
  });
  const teams = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const videos: VideoIndex = new Map(["a", "b", "c"].map((id) => [id, { path: `${id}.mp4`, duration_s: 120 }]));

  it("says graded, ready, watching or waiting, in that order of precedence", () => {
    const s = snap([
      graded("a", 1, "Will", true),
      graded("d", 2, "will ", true),
      graded("e", 1, "Kelly", true),
      graded("e", 2, "Ian", false),
    ]);
    const rows = teamRows(s, teams, videos, new Set(["a", "b", "d"]), "Will");
    expect(rows).toEqual([
      // My grading done beats a draft running and a video missing.
      { teamId: "a", status: "graded", slot: 1 },
      { teamId: "b", status: "watching", slot: 1 },
      { teamId: "c", status: "ready", slot: 1 },
      { teamId: "d", status: "graded", slot: 2 },
      // Others' done gradings aren't mine; no video beats anything else; every slot is someone else's.
      { teamId: "e", status: "waiting", slot: null },
    ]);
  });

  it("counts only my own grading as done", () => {
    const rows = teamRows(snap([graded("a", 1, "Kelly", true)]), teams, videos, new Set(), "Will");
    expect(rows[0]).toEqual({ teamId: "a", status: "ready", slot: 2 });
  });

  const row = (teamId: string, status: TeamRow["status"], slot: number | null = 1): TeamRow => ({ teamId, status, slot });

  it("finds the next team to grade after this one, wrapping round, skipping what can't be graded", () => {
    const rows = [
      row("a", "ready"),
      row("b", "graded"),
      row("c", "waiting"),
      row("d", "ready", null),
      row("e", "watching"),
      row("f", "ready"),
    ];
    expect(nextToGrade(rows)?.teamId).toBe("a");
    expect(nextToGrade(rows, "a")?.teamId).toBe("e");
    expect(nextToGrade(rows, "e")?.teamId).toBe("f");
    expect(nextToGrade(rows, "f")?.teamId).toBe("a");
    expect(nextToGrade(rows, "b")?.teamId).toBe("e");
  });

  it("never offers this team as the next one, and offers nothing when nothing is left", () => {
    expect(nextToGrade([row("a", "ready"), row("b", "graded")], "a")).toBeNull();
    expect(nextToGrade([row("a", "graded"), row("b", "waiting")])).toBeNull();
    expect(nextToGrade([])).toBeNull();
  });
});
