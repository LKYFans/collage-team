// @vitest-environment node
// (Node's own Blob: the handler reads the video's first bytes with arrayBuffer(), as the route does.)
//
// The project-video review route, minus the network. Every gate is pinned in
// the order it runs: each stops somebody spending a whole video's worth of
// model time who should not, and the download is made with the caller's
// sign-in, so it must come after the check that they may grade. What it keeps
// is pinned too — a draft, and only a draft — and that the whole request runs
// to one clock, so the host never cuts it off mid-review.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectCategory } from "@/projects/types";
import { MAX_REVIEW_SECONDS, MAX_VIDEO_BYTES, type ProjectAiReview } from "@/projects/video";
import type { VideoModel } from "./geminiVideo";
import { ModelError } from "./model";
import {
  DOWNLOAD_MS,
  draftsOnUpload,
  handleProjectReview,
  looksLikeVideo,
  parseProjectReviewRequest,
  reviewsOn,
  type ProjectReviewDeps,
  type ReviewContext,
} from "./projectReviewHandle";

const projectId = "60000000-0000-4000-8000-0000000000f1";
const teamId = "40000000-0000-4000-8000-0000000000e1";
const path = `${projectId}/${teamId}/1760000000000-demo.mp4`;
const body = { projectId, teamId };

/** The first bytes of an MP4: a box size, then "ftyp". */
const mp4 = (extra = 0) =>
  new Blob([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]), new Uint8Array(extra)], {
    type: "video/mp4",
  });

const category = (id: string, name: string): ProjectCategory => ({
  id,
  project_id: projectId,
  position: 0,
  name,
  levels: ["1", "2", "3", "4", "5"],
  kind: "scale",
  unit: "",
  created_at: "",
});

const context = (over: Partial<Extract<ReviewContext, { ok: true }>> = {}): ReviewContext => ({
  ok: true,
  userId: "u1",
  by: "grader",
  email: "will@x.edu",
  categories: [category("rob", "Robustness")],
  video: { path, mime: "video/mp4", size_bytes: 12, duration_s: 120 },
  ...over,
});

const drafted = {
  text: "",
  toolCalls: [
    {
      name: "draft_review",
      input: {
        transcript: [{ t: "00:05", text: "This is our arm." }],
        moments: [{ start: "00:30", end: "00:40", kind: "demo", weighs: "for", label: "Arm lifts", why: "Lifts it.", categories: ["C1"] }],
        categories: [{ category: "C1", score: 4, reason: "Lifts the load.", moments: [0] }],
      },
    },
  ],
};

function deps(over: Partial<ProjectReviewDeps> = {}): ProjectReviewDeps {
  return {
    model: vi.fn<VideoModel>(async () => drafted),
    modelName: "a-video-model",
    context: vi.fn(async () => context()),
    allowed: vi.fn(() => true),
    limiter: { take: vi.fn(() => ({ ok: true as const })) },
    teamLimiter: { take: vi.fn(() => ({ ok: true as const })) },
    download: vi.fn(async () => ({ ok: true as const, file: mp4() })),
    kept: vi.fn(async () => null),
    save: vi.fn(
      async (_token, row): Promise<ProjectAiReview> => ({
        project_id: row.projectId,
        team_id: row.teamId,
        video_path: row.video_path,
        model: row.model,
        transcript: row.transcript,
        moments: row.moments,
        suggestions: row.suggestions,
        notes: row.notes,
        created_at: "2026-12-19T12:00:00Z",
      }),
    ),
    log: vi.fn(),
    ...over,
  };
}

const call = (d: ProjectReviewDeps, auth: string | null = "Bearer tok", b: unknown = body) =>
  handleProjectReview({ authorization: auth, body: b }, d);

/** Nothing that costs money or leaves a trace happened. */
function untouched(d: ProjectReviewDeps) {
  expect(d.model).not.toHaveBeenCalled();
  expect(d.save).not.toHaveBeenCalled();
}

describe("handleProjectReview", () => {
  it("has the model watch the team's video and keeps the draft", async () => {
    const d = deps();
    const out = await call(d);
    expect(out.status).toBe(200);
    if (!out.body.ok) throw new Error(out.body.error);
    expect(out.body.review).toMatchObject({
      project_id: projectId,
      team_id: teamId,
      video_path: path,
      model: "a-video-model",
      transcript: [{ t: 5, text: "This is our arm." }],
      suggestions: [{ category_id: "rob", score: 4, reason: "Lifts the load.", moments: [0] }],
    });
    // Fetched and kept with the grader's own token, never another.
    expect(d.download).toHaveBeenCalledWith("tok", path);
    expect(vi.mocked(d.save).mock.calls[0][0]).toBe("tok");
    const sent = vi.mocked(d.model as VideoModel).mock.calls[0][0];
    expect(sent.tool.name).toBe("draft_review");
    expect(sent.mimeType).toBe("video/mp4");
    expect(sent.text).toContain("C1 — Robustness");
    // What the provider is told the file is called says nothing about whose it is.
    expect(sent.displayName).toBe("project-60000000-team-40000000");
  });

  it("is off without a model", async () => {
    const d = deps({ model: null });
    expect((await call(d)).status).toBe(503);
    expect(d.context).not.toHaveBeenCalled();
  });

  it("needs a sign-in and a request it can read, before anything is looked up", async () => {
    const d = deps();
    expect((await call(d, null)).status).toBe(401);
    expect((await call(d, "Basic abc")).status).toBe(401);
    expect((await call(d, "Bearer tok", { projectId, teamId: "../x" })).status).toBe(400);
    expect((await call(d, "Bearer tok", "hello")).status).toBe(400);
    expect(d.context).not.toHaveBeenCalled();
    untouched(d);
  });

  it("passes on why the person can't have a draft: not signed in, not staff, no video", async () => {
    for (const refusal of [
      { ok: false as const, status: 401 as const, error: "Your sign-in has expired." },
      { ok: false as const, status: 403 as const, error: "Only staff who can grade this course can ask for an AI draft." },
      { ok: false as const, status: 404 as const, error: "That team hasn't handed in a video." },
    ]) {
      const d = deps({ context: vi.fn(async () => refusal) });
      expect(await call(d)).toEqual({ status: refusal.status, body: { ok: false, error: refusal.error } });
      expect(d.download).not.toHaveBeenCalled();
      untouched(d);
    }
  });

  it("says so when the sign-in couldn't be checked", async () => {
    const d = deps({
      context: vi.fn(async () => {
        throw new Error("network");
      }),
    });
    expect((await call(d)).status).toBe(502);
    untouched(d);
  });

  it("refuses an account that isn't allowed to spend the key, before touching the video", async () => {
    const d = deps({ allowed: vi.fn(() => false) });
    expect((await call(d)).status).toBe(403);
    expect(d.allowed).toHaveBeenCalledWith("will@x.edu");
    expect(d.limiter.take).not.toHaveBeenCalled();
    expect(d.download).not.toHaveBeenCalled();
    untouched(d);
  });

  it("has nothing to draft against without a rubric", async () => {
    const d = deps({ context: vi.fn(async () => context({ categories: [] })) });
    expect((await call(d)).status).toBe(409);
    expect(d.download).not.toHaveBeenCalled();
    untouched(d);
  });

  it("only fetches a path the upload could have made for this project and team", async () => {
    for (const bad of [
      `${projectId}/40000000-0000-4000-8000-0000000000e2/1-demo.mp4`,
      `${projectId}/${teamId}/../../imports/key.pdf`,
      "somewhere/else.mp4",
    ]) {
      const d = deps({ context: vi.fn(async () => context({ video: { path: bad, mime: "video/mp4", size_bytes: 12, duration_s: null } })) });
      expect((await call(d)).status).toBe(404);
      expect(d.download).not.toHaveBeenCalled();
      untouched(d);
    }
  });

  it("refuses the wrong type and an oversized video from the row, before a byte moves", async () => {
    const notVideo = deps({
      context: vi.fn(async () => context({ video: { path, mime: "application/zip" as never, size_bytes: 12, duration_s: null } })),
    });
    expect((await call(notVideo)).status).toBe(415);
    expect(notVideo.download).not.toHaveBeenCalled();

    const huge = deps({
      context: vi.fn(async () => context({ video: { path, mime: "video/mp4", size_bytes: MAX_VIDEO_BYTES + 1, duration_s: null } })),
    });
    expect((await call(huge)).status).toBe(413);
    expect(huge.download).not.toHaveBeenCalled();
    expect(huge.limiter.take).not.toHaveBeenCalled();
  });

  it("refuses a video too long to draft, from the row, and tries one whose length is unknown", async () => {
    const at = (duration_s: number | null) =>
      deps({ context: vi.fn(async () => context({ video: { path, mime: "video/mp4", size_bytes: 12, duration_s } })) });

    const long = at(MAX_REVIEW_SECONDS + 60);
    const res = await call(long);
    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      ok: false,
      error: "AI drafts cover videos up to 45 minutes, and this one is 46. Grade it by hand, or ask the team for a shorter cut.",
    });
    expect(long.download).not.toHaveBeenCalled();
    expect(long.limiter.take).not.toHaveBeenCalled();

    for (const ok of [at(MAX_REVIEW_SECONDS), at(null)]) {
      expect((await call(ok)).status).toBe(200);
      expect(ok.model).toHaveBeenCalledTimes(1);
    }
  });

  it("slows down someone asking too often", async () => {
    const d = deps({ limiter: { take: vi.fn(() => ({ ok: false as const, retryAfterSec: 90 })) } });
    const out = await call(d);
    expect(out.status).toBe(429);
    expect(out.body).toEqual({ ok: false, error: "That is a lot of AI drafts in a short time. Try again in 2 minutes." });
    expect(d.download).not.toHaveBeenCalled();
    untouched(d);
  });

  it("says when the video can't be found or fetched", async () => {
    const gone = deps({ download: vi.fn(async () => ({ ok: false as const, missing: true, message: "Object not found" })) });
    expect((await call(gone)).status).toBe(404);
    const down = deps({
      download: vi.fn(async () => {
        throw new Error("socket hang up");
      }),
    });
    expect((await call(down)).status).toBe(502);
    untouched(gone);
    untouched(down);
  });

  it("checks the bytes themselves: a renamed file is not a video, whatever the row says", async () => {
    const zip = new Blob([new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0])]);
    const d = deps({ download: vi.fn(async () => ({ ok: true as const, file: zip })) });
    expect((await call(d)).status).toBe(415);
    untouched(d);
  });

  it("turns a provider failure into a sentence, and keeps nothing", async () => {
    for (const [kind, status] of [
      ["auth", 503],
      ["busy", 503],
      ["other", 502],
    ] as const) {
      const d = deps({
        model: vi.fn<VideoModel>(async () => {
          throw new ModelError(kind, "nope");
        }),
      });
      const out = await call(d);
      expect(out.status).toBe(status);
      expect(out.body.ok).toBe(false);
      expect(d.save).not.toHaveBeenCalled();
    }
  });

  it("keeps nothing from an answer that was cut off, had no draft, or couldn't be read", async () => {
    const cut = deps({ model: vi.fn<VideoModel>(async () => ({ ...drafted, truncated: true })) });
    expect((await call(cut)).status).toBe(422);
    const chatty = deps({ model: vi.fn<VideoModel>(async () => ({ text: "A solid 5!", toolCalls: [] })) });
    expect((await call(chatty)).status).toBe(422);
    const empty = deps({
      model: vi.fn<VideoModel>(async () => ({ text: "", toolCalls: [{ name: "draft_review", input: { transcript: [], moments: [], categories: [] } }] })),
    });
    expect((await call(empty)).status).toBe(502);
    for (const d of [cut, chatty, empty]) expect(d.save).not.toHaveBeenCalled();
  });

  it("says so when the draft was made but couldn't be kept", async () => {
    const d = deps({
      save: vi.fn(async () => {
        throw new Error("new row violates row-level security policy");
      }),
    });
    const out = await call(d);
    expect(out).toEqual({ status: 502, body: { ok: false, error: "The draft was made but could not be saved. Try again." } });
  });
});

describe("a draft that is already kept", () => {
  const kept = (video_path: string): ProjectAiReview => ({
    project_id: projectId,
    team_id: teamId,
    video_path,
    model: "a-video-model",
    transcript: [],
    moments: [],
    suggestions: [{ category_id: "rob", score: 3, reason: "Another grader's draft.", moments: [] }],
    notes: "",
    created_at: "2026-12-19T11:00:00Z",
  });

  it("is handed back for the same video, with nothing fetched, sent or spent", async () => {
    const d = deps({ kept: vi.fn(async () => kept(path)) });
    expect(await call(d)).toEqual({ status: 200, body: { ok: true, review: kept(path) } });
    expect(d.kept).toHaveBeenCalledWith("tok", body, "grader");
    expect(d.limiter.take).not.toHaveBeenCalled();
    expect(d.download).not.toHaveBeenCalled();
    untouched(d);
  });

  it("is not handed back for a video the team has since replaced: that one is drafted", async () => {
    const d = deps({ kept: vi.fn(async () => kept(`${projectId}/${teamId}/1700000000000-old.mp4`)) });
    const out = await call(d);
    expect(out.status).toBe(200);
    expect(d.model).toHaveBeenCalledTimes(1);
    expect(d.save).toHaveBeenCalledTimes(1);
  });

  it("is only looked for once the person may grade and the video is one to draft", async () => {
    const d = deps({ allowed: vi.fn(() => false) });
    expect((await call(d)).status).toBe(403);
    expect(d.kept).not.toHaveBeenCalled();
  });

  it("doesn't stop a draft when it can't be read", async () => {
    const d = deps({
      kept: vi.fn(async () => {
        throw new Error("network");
      }),
    });
    expect((await call(d)).status).toBe(200);
    expect(d.model).toHaveBeenCalledTimes(1);
  });
});

describe("one clock for the whole request", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives the model a deadline counted from the start, with time after it to save and answer", async () => {
    vi.useFakeTimers();
    const t0 = Date.now();
    // The download takes 40 s: that comes off the model's time, not on top of it.
    const d = deps({
      download: vi.fn(
        () => new Promise<{ ok: true; file: Blob }>((resolve) => setTimeout(() => resolve({ ok: true, file: mp4() }), 40_000)),
      ),
    });
    const out = call(d);
    await vi.advanceTimersByTimeAsync(40_000);
    expect((await out).status).toBe(200);
    const { deadline } = vi.mocked(d.model as VideoModel).mock.calls[0][0];
    // The host stops the route at 300 s; the draft is saved and answered in what's left.
    expect(deadline - t0).toBeLessThanOrEqual(300_000 - 30_000);
    expect(deadline - t0).toBeGreaterThan(200_000);
  });

  it("refuses a download that doesn't finish, in the usual words, and sends nothing", async () => {
    vi.useFakeTimers();
    const d = deps({ download: vi.fn(() => new Promise<never>(() => undefined)) });
    let settled = false;
    const out = call(d).finally(() => (settled = true));
    await vi.advanceTimersByTimeAsync(DOWNLOAD_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await out).toEqual({ status: 502, body: { ok: false, error: "That video could not be fetched just now. Try again." } });
    untouched(d);
  });
});

describe("parseProjectReviewRequest", () => {
  it("wants two ids and nothing clever", () => {
    expect(parseProjectReviewRequest(body)).toEqual({ ok: true, request: body });
    expect(parseProjectReviewRequest({ projectId })).toEqual({ ok: false, error: "no team" });
    expect(parseProjectReviewRequest({ projectId: "1 or 1=1", teamId })).toEqual({ ok: false, error: "no project" });
    expect(parseProjectReviewRequest(null)).toEqual({ ok: false, error: "it is not an object" });
  });
});

describe("looksLikeVideo", () => {
  it("knows an MP4 or QuickTime by its ftyp box and a WebM by its EBML header", () => {
    expect(looksLikeVideo(new Uint8Array([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20]))).toBe(true);
    expect(looksLikeVideo(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 0, 0, 0, 0, 0, 0, 0]))).toBe(true);
    expect(looksLikeVideo(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]))).toBe(false);
    expect(looksLikeVideo(new Uint8Array([]))).toBe(false);
  });
});

describe("reviewsOn", () => {
  it("is on with a Gemini key and a list of who may use it", () => {
    expect(reviewsOn({ GEMINI_API_KEY: "k", ASSISTANT_ALLOWED_EMAILS: "will@x.edu", NODE_ENV: "production" })).toBe(true);
    expect(reviewsOn({ GEMINI_API_KEY: "k", ASSISTANT_ALLOWED_EMAILS: "*", NODE_ENV: "production" })).toBe(true);
  });

  it("is off without a key, whatever else is set", () => {
    expect(reviewsOn({ ASSISTANT_ALLOWED_EMAILS: "*", NODE_ENV: "production" })).toBe(false);
    expect(reviewsOn({ GEMINI_API_KEY: "  ", ASSISTANT_ALLOWED_EMAILS: "*", NODE_ENV: "development" })).toBe(false);
  });

  it("is off in production with no list, and on locally, as the assistant is", () => {
    expect(reviewsOn({ GEMINI_API_KEY: "k", NODE_ENV: "production" })).toBe(false);
    expect(reviewsOn({ GEMINI_API_KEY: "k", NODE_ENV: "development" })).toBe(true);
  });
});

describe("a draft a team's own upload sets going", () => {
  const asTeam = (over: Partial<ProjectReviewDeps> = {}) =>
    deps({ context: vi.fn(async () => context({ by: "team", userId: "student", email: "owner@x.edu" })), ...over });

  it("is drafted and kept with the site's key, and none of it goes back to the student", async () => {
    const d = asTeam();
    const out = await call(d);
    expect(out).toEqual({ status: 200, body: { ok: true, review: null } });
    expect(d.model).toHaveBeenCalledTimes(1);
    // The video is still fetched as the student: only their own team's can be.
    expect(d.download).toHaveBeenCalledWith("tok", path);
    expect(vi.mocked(d.kept).mock.calls[0][2]).toBe("team");
    expect(vi.mocked(d.save).mock.calls[0][2]).toBe("team");
  });

  it("spends the key on the course owner's say-so, not the student's", async () => {
    const allowed = vi.fn((email: string | null) => email === "owner@x.edu");
    expect((await call(asTeam({ allowed }))).status).toBe(200);
    expect(allowed).toHaveBeenCalledWith("owner@x.edu");

    const d = asTeam({ allowed: vi.fn(() => false) });
    expect((await call(d)).status).toBe(403);
    untouched(d);
  });

  it("is counted per team, apart from the graders' own drafts", async () => {
    const d = asTeam({ teamLimiter: { take: vi.fn(() => ({ ok: false as const, retryAfterSec: 60 })) } });
    expect((await call(d)).status).toBe(429);
    expect(d.teamLimiter.take).toHaveBeenCalledWith(teamId);
    expect(d.limiter.take).not.toHaveBeenCalled();
    untouched(d);
  });

  it("asks no model for a video already drafted, and still sends nothing back", async () => {
    const kept = { video_path: path } as ProjectAiReview;
    const d = asTeam({ kept: vi.fn(async () => kept) });
    expect(await call(d)).toEqual({ status: 200, body: { ok: true, review: null } });
    untouched(d);
  });

  it("is on only with drafts on and a site key", () => {
    const on = { GEMINI_API_KEY: "k", ASSISTANT_ALLOWED_EMAILS: "*" };
    expect(draftsOnUpload(on)).toBe(false);
    expect(draftsOnUpload({ ...on, SUPABASE_SERVICE_ROLE_KEY: " " })).toBe(false);
    expect(draftsOnUpload({ ...on, SUPABASE_SERVICE_ROLE_KEY: "s" })).toBe(true);
    expect(draftsOnUpload({ SUPABASE_SERVICE_ROLE_KEY: "s", NODE_ENV: "production" })).toBe(false);
  });
});
