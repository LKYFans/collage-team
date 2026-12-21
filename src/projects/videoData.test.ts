// Videos (0065) against the database and the bucket. The row and the object
// are two things kept in step by hand, so what's pinned is the order — the
// file up before the row, the row gone before the file, a replacement's row
// moved before the old file goes — and that a refusal halfway leaves nothing
// behind and takes nothing the team had. Also that a database without 0065 reads as
// "no videos", not as an error on every project page. The Supabase client and
// the storage seam are fakes that record what was asked.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_VIDEO_BYTES } from "./video";

type Answer = { data: unknown; error: { message: string } | null };
let answers: Record<string, Answer>;
/** Every call, in order: ["put", path], ["insert", table], ["delete", table], ["remove", paths], ["rpc", fn]. */
let log: [string, unknown][];
let putFails: string | null;
let removeFails: string | null;

vi.mock("@/lib/supabaseClient", () => ({
  isSupabaseConfigured: true,
  requireSupabase: () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "maybeSingle", "single"]) chain[m] = () => chain;
      chain.insert = (payload: unknown) => {
        log.push(["insert", { table, payload }]);
        return chain;
      };
      chain.delete = () => {
        log.push(["delete", table]);
        return chain;
      };
      chain.then = (ok: (a: Answer) => unknown, bad: (e: unknown) => unknown) =>
        Promise.resolve(answers[table] ?? { data: null, error: null }).then(ok, bad);
      return chain;
    },
    rpc: (fn: string, args: unknown) => {
      log.push(["rpc", { fn, args }]);
      return Promise.resolve(answers[fn] ?? { data: null, error: null });
    },
    auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) },
  }),
}));

vi.mock("@/checkins/storage", () => ({
  put: vi.fn(async (bucket: string, path: string, _body: Blob, type: string) => {
    log.push(["put", { bucket, path, type }]);
    return putFails ? { message: putFails } : null;
  }),
  remove: vi.fn(async (bucket: string, paths: string[]) => {
    log.push(["remove", { bucket, paths }]);
    return removeFails ? { message: removeFails } : null;
  }),
  signedUrl: vi.fn(async () => ({ url: "https://signed.example/x", error: null })),
}));

const {
  ReviewRefused,
  VideosNotInstalledError,
  listDraftPaths,
  listVideoTeams,
  loadReview,
  loadTeamVideo,
  mayReplaceVideo,
  myProjectTeam,
  problemWithVideo,
  purgeProjectVideos,
  removeTeamVideo,
  replaceTeamVideo,
  draftOnUpload,
  requestReview,
  uploadTeamVideo,
} = await import("./videoData");

const projectId = "60000000-0000-4000-8000-0000000000f1";
const teamId = "40000000-0000-4000-8000-0000000000e1";
const file = (name = "demo.mp4", type = "video/mp4", size = 16) => new File([new Uint8Array(size)], name, { type });
const row = (path: string) => ({
  project_id: projectId,
  team_id: teamId,
  path,
  mime: "video/mp4",
  size_bytes: "16",
  duration_s: "61.5",
  uploaded_by: "u1",
  created_at: "2026-12-12T15:00:00Z",
});
const missing = { data: null, error: { message: 'relation "public.project_videos" does not exist' } };
/** What was asked, in order, with each RPC by name. */
const steps = () => log.map(([k, v]) => (k === "rpc" ? `rpc:${(v as { fn: string }).fn}` : k));
const sentPath = () => (log.find((l) => l[0] === "put")?.[1] as { path: string }).path;
const removed = () => log.filter((l) => l[0] === "remove").map((l) => (l[1] as { paths: string[] }).paths);

beforeEach(() => {
  answers = {};
  log = [];
  putFails = null;
  removeFails = null;
});

describe("what can be a team's video", () => {
  it("is an mp4, mov or webm up to the bucket's limit", () => {
    expect(problemWithVideo({ type: "video/mp4", name: "a.mp4", size: 10 })).toBeNull();
    expect(problemWithVideo({ type: "", name: "IMG_1.MOV", size: MAX_VIDEO_BYTES })).toBeNull();
    expect(problemWithVideo({ type: "application/pdf", name: "a.pdf", size: 10 })).toContain("isn't a video");
    expect(problemWithVideo({ type: "video/mp4", name: "a.mp4", size: MAX_VIDEO_BYTES + 1 })).toContain("the most is 200 MB");
    expect(problemWithVideo({ type: "video/mp4", name: "a.mp4", size: 0 })).toBe("That file is empty.");
  });
});

describe("handing a video in", () => {
  it("sends the file first, then the row that names it", async () => {
    answers.project_videos = { data: row("x"), error: null };
    const v = await uploadTeamVideo({ projectId, teamId, file: file("Our demo.mp4") });
    expect(steps()).toEqual(["rpc:project_video_strays", "put", "insert"]);
    const put = log[1][1] as { bucket: string; path: string; type: string };
    expect(put.bucket).toBe("project-videos");
    expect(put.type).toBe("video/mp4");
    expect(put.path).toMatch(new RegExp(`^${projectId}/${teamId}/\\d+-Our-demo\\.mp4$`));
    const insert = log[2][1] as { table: string; payload: Record<string, unknown> };
    expect(insert.table).toBe("project_videos");
    expect(insert.payload).toMatchObject({ project_id: projectId, team_id: teamId, path: put.path, mime: "video/mp4", size_bytes: 16 });
    // Numbers, however PostgREST sent them.
    expect(v.size_bytes).toBe(16);
    expect(v.duration_s).toBe(61.5);
  });

  it("refuses the wrong kind of file before anything is sent", async () => {
    await expect(uploadTeamVideo({ projectId, teamId, file: file("a.pdf", "application/pdf") })).rejects.toThrow(/isn't a video/);
    expect(log).toEqual([]);
  });

  it("takes the file back when the row is refused, so nothing sits in the bucket unnamed", async () => {
    answers.project_videos = { data: null, error: { message: 'duplicate key value violates unique constraint "project_videos_pkey"' } };
    await expect(uploadTeamVideo({ projectId, teamId, file: file() })).rejects.toThrow(/already has a video/);
    expect(steps()).toEqual(["rpc:project_video_strays", "put", "insert", "remove"]);
    expect(removed()).toEqual([[sentPath()]]);
  });

  it("first clears what a hand-in that stopped halfway left in the team's folder, which holds two files at most", async () => {
    const stray = `${projectId}/${teamId}/1-left.mp4`;
    answers.project_video_strays = { data: [stray], error: null };
    answers.project_videos = { data: row("x"), error: null };
    await uploadTeamVideo({ projectId, teamId, file: file() });
    expect(log[0]).toEqual(["rpc", { fn: "project_video_strays", args: { pid: projectId, tid: teamId } }]);
    expect(steps()).toEqual(["rpc:project_video_strays", "remove", "put", "insert"]);
    expect(removed()).toEqual([[stray]]);
  });

  it("passes on what the database said in its own words", async () => {
    answers.project_videos = { data: null, error: { message: "This project doesn't take a video" } };
    await expect(uploadTeamVideo({ projectId, teamId, file: file() })).rejects.toThrow("This project doesn't take a video");
  });

  it("never writes a row for a file that didn't go up", async () => {
    putFails = "new row violates row-level security policy";
    await expect(uploadTeamVideo({ projectId, teamId, file: file() })).rejects.toThrow("You can't add a video for this team.");
    putFails = "The object exceeded the maximum allowed size";
    await expect(uploadTeamVideo({ projectId, teamId, file: file() })).rejects.toThrow(/bigger than this site accepts/);
    expect(steps().filter((k) => k !== "rpc:project_video_strays")).toEqual(["put", "put"]);
  });
});

describe("replacing a video", () => {
  const old = { project_id: projectId, team_id: teamId, path: `${projectId}/${teamId}/1-demo.mp4` };
  const grading = "This video can't be replaced now: grading has started on it. Ask your instructor.";

  it("sends the new file beside the old, moves the row onto it, and only then removes the old file", async () => {
    answers.replace_project_video = { data: row(`${projectId}/${teamId}/2-take2.mp4`), error: null };
    const v = await replaceTeamVideo(old, file("take2.mp4"));
    expect(steps()).toEqual(["rpc:project_video_strays", "put", "rpc:replace_project_video", "remove"]);
    expect(sentPath()).not.toBe(old.path);
    expect(log[2][1]).toEqual({
      fn: "replace_project_video",
      args: {
        pid: projectId,
        tid: teamId,
        old_path: old.path,
        new_path: sentPath(),
        new_mime: "video/mp4",
        new_size: 16,
        new_duration: null,
      },
    });
    expect(removed()).toEqual([[old.path]]);
    expect(v.path).toBe(`${projectId}/${teamId}/2-take2.mp4`);
  });

  it("keeps the old video when the new one doesn't upload", async () => {
    putFails = "The object exceeded the maximum allowed size";
    await expect(replaceTeamVideo(old, file())).rejects.toThrow(/bigger than this site accepts/);
    expect(steps()).toEqual(["rpc:project_video_strays", "put"]);
    expect(removed()).toEqual([]);
  });

  it("keeps the old video and takes the new file back when the move is refused", async () => {
    answers.replace_project_video = { data: null, error: { message: grading } };
    await expect(replaceTeamVideo(old, file())).rejects.toThrow(grading);
    expect(steps()).toEqual(["rpc:project_video_strays", "put", "rpc:replace_project_video", "remove"]);
    expect(removed()).toEqual([[sentPath()]]);
  });

  it("is done once the row has moved, even if the old file won't go", async () => {
    answers.replace_project_video = { data: row(`${projectId}/${teamId}/2-take2.mp4`), error: null };
    removeFails = "storage is down";
    const v = await replaceTeamVideo(old, file());
    expect(v.path).toBe(`${projectId}/${teamId}/2-take2.mp4`);
  });

  it("checks the new file before anything is sent", async () => {
    await expect(replaceTeamVideo(old, file("a.pdf", "application/pdf"))).rejects.toThrow(/isn't a video/);
    expect(log).toEqual([]);
  });
});

describe("taking a video back", () => {
  const video = { project_id: projectId, team_id: teamId, path: `${projectId}/${teamId}/1-demo.mp4` };

  it("removes the row, then the file", async () => {
    answers.project_videos = { data: [{ path: video.path }], error: null };
    await removeTeamVideo(video);
    expect(log.map((l) => l[0])).toEqual(["delete", "remove"]);
    expect(log[1][1]).toEqual({ bucket: "project-videos", paths: [video.path] });
  });

  it("leaves the file alone when the row didn't go: grading has started", async () => {
    answers.project_videos = { data: [], error: null };
    await expect(removeTeamVideo(video)).rejects.toThrow(/grading has started/);
    expect(log.map((l) => l[0])).toEqual(["delete"]);
  });

  it("says so when the row went and the file wouldn't", async () => {
    answers.project_videos = { data: [{ path: video.path }], error: null };
    removeFails = "storage is down";
    await expect(removeTeamVideo(video)).rejects.toThrow(/its file could not be deleted: storage is down/);
  });

  it("clears a project's files, strays too, before the project is deleted, and never stops that from happening", async () => {
    answers.project_videos = { data: [{ path: "a" }, { path: "b" }], error: null };
    answers.project_video_strays = { data: ["s"], error: null };
    await purgeProjectVideos(projectId);
    expect(log).toEqual([
      ["rpc", { fn: "project_video_strays", args: { pid: projectId } }],
      ["remove", { bucket: "project-videos", paths: ["a", "b", "s"] }],
    ]);

    log = [];
    answers.project_videos = missing;
    await expect(purgeProjectVideos(projectId)).resolves.toBeUndefined();
    expect(log).toEqual([]);
  });
});

describe("a database without 0065", () => {
  it("reads as no videos and no drafts, so a project page still opens", async () => {
    answers.project_videos = missing;
    answers.project_ai_reviews = { data: null, error: { message: "Could not find the table 'public.project_ai_reviews' in the schema cache" } };
    expect(await loadTeamVideo(projectId, teamId)).toBeNull();
    expect(await listVideoTeams(projectId)).toEqual(new Map());
    expect(await listDraftPaths(projectId)).toEqual(new Map());
    expect(await loadReview(projectId, teamId)).toBeNull();
  });

  it("names the file to run when someone tries to use one", async () => {
    answers.my_project_team = { data: null, error: { message: "Could not find the function public.my_project_team(pid) in the schema cache" } };
    await expect(myProjectTeam(projectId)).rejects.toBeInstanceOf(VideosNotInstalledError);
    answers.project_videos = missing;
    await expect(uploadTeamVideo({ projectId, teamId, file: file() })).rejects.toThrow(/0065_project_videos\.sql/);
  });
});

describe("a kept draft", () => {
  it("comes back with lists that are lists, whatever the columns hold", async () => {
    answers.project_ai_reviews = {
      data: { project_id: projectId, team_id: teamId, video_path: "v", model: "m", transcript: null, moments: "x", suggestions: [{ category_id: "c" }], notes: null, created_at: "t" },
      error: null,
    };
    expect(await loadReview(projectId, teamId)).toEqual({
      project_id: projectId,
      team_id: teamId,
      video_path: "v",
      model: "m",
      transcript: [],
      moments: [],
      suggestions: [{ category_id: "c" }],
      notes: "",
      created_at: "t",
    });
  });
});

describe("what the team list reads", () => {
  it("knows each team's video by its path and length", async () => {
    answers.project_videos = {
      data: [
        { team_id: "t1", path: "p/t1/1-a.mp4", duration_s: "185.5" },
        { team_id: "t2", path: "p/t2/1-b.mp4", duration_s: null },
      ],
      error: null,
    };
    expect(await listVideoTeams(projectId)).toEqual(
      new Map([
        ["t1", { path: "p/t1/1-a.mp4", duration_s: 185.5 }],
        ["t2", { path: "p/t2/1-b.mp4", duration_s: null }],
      ]),
    );
  });

  it("knows which teams have a kept draft, and which video it watched", async () => {
    answers.project_ai_reviews = { data: [{ team_id: "t1", video_path: "p/t1/1-a.mp4" }], error: null };
    expect(await listDraftPaths(projectId)).toEqual(new Map([["t1", "p/t1/1-a.mp4"]]));
  });

  it("passes on any other failure", async () => {
    answers.project_videos = { data: null, error: { message: "the database is down" } };
    answers.project_ai_reviews = { data: null, error: { message: "the database is down" } };
    await expect(listVideoTeams(projectId)).rejects.toThrow("the database is down");
    await expect(listDraftPaths(projectId)).rejects.toThrow("the database is down");
  });
});

describe("whether a video may be replaced", () => {
  it("asks the database, as the person asking", async () => {
    answers.can_remove_project_video = { data: true, error: null };
    expect(await mayReplaceVideo(projectId, teamId)).toBe(true);
    expect(log).toEqual([["rpc", { fn: "can_remove_project_video", args: { pid: projectId, tid: teamId } }]]);
    answers.can_remove_project_video = { data: false, error: null };
    expect(await mayReplaceVideo(projectId, teamId)).toBe(false);
  });

  it("is no when it can't be asked", async () => {
    answers.can_remove_project_video = { data: null, error: { message: "Could not find the function" } };
    expect(await mayReplaceVideo(projectId, teamId)).toBe(false);
  });
});

describe("asking for a draft", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (status: number, body: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })),
    );

  it("says why the route refused, with its status", async () => {
    answer(503, { ok: false, error: "AI drafts from video are not switched on for this site yet." });
    const refused = await requestReview(projectId, teamId).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ReviewRefused);
    expect(refused).toMatchObject({ status: 503, message: "AI drafts from video are not switched on for this site yet." });
  });

  it("is an ordinary error when nothing readable came back", async () => {
    answer(504, "<html>Gateway timeout</html>");
    const failed = await requestReview(projectId, teamId).catch((e: unknown) => e);
    expect(failed).not.toBeInstanceOf(ReviewRefused);
    expect((failed as Error).message).toMatch(/took too long/);
  });

  it("is an ordinary error when a grader is sent no draft back", async () => {
    answer(200, { ok: true, review: null });
    await expect(requestReview(projectId, teamId)).rejects.toThrow(/unreadable/);
  });

  it("sets a team's draft going as them, outliving the page, and never throws", async () => {
    answer(200, { ok: true, review: null });
    await draftOnUpload(projectId, teamId);
    expect(fetch).toHaveBeenCalledWith("/api/project-review", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer tok" },
      body: JSON.stringify({ projectId, teamId }),
      keepalive: true,
    });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    await expect(draftOnUpload(projectId, teamId)).resolves.toBeUndefined();
  });
});
