// Videos (0065) against the database and the bucket. The row and the object
// are two things kept in step by hand, so what's pinned is the order — the
// file up before the row, the row gone before the file — and that a refusal
// halfway leaves nothing behind. Also that a database without 0065 reads as
// "no videos", not as an error on every project page. The Supabase client and
// the storage seam are fakes that record what was asked.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_VIDEO_BYTES } from "./video";

type Answer = { data: unknown; error: { message: string } | null };
let answers: Record<string, Answer>;
/** Every call, in order: ["put", path], ["insert", table], ["delete", table], ["remove", paths]. */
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
    rpc: (fn: string) => Promise.resolve(answers[fn] ?? { data: null, error: null }),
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
  VideosNotInstalledError,
  listVideoTeams,
  loadReview,
  loadTeamVideo,
  myProjectTeam,
  problemWithVideo,
  purgeProjectVideos,
  removeTeamVideo,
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
    expect(log.map((l) => l[0])).toEqual(["put", "insert"]);
    const put = log[0][1] as { bucket: string; path: string; type: string };
    expect(put.bucket).toBe("project-videos");
    expect(put.type).toBe("video/mp4");
    expect(put.path).toMatch(new RegExp(`^${projectId}/${teamId}/\\d+-Our-demo\\.mp4$`));
    const insert = log[1][1] as { table: string; payload: Record<string, unknown> };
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
    expect(log.map((l) => l[0])).toEqual(["put", "insert", "remove"]);
    expect((log[2][1] as { paths: string[] }).paths).toEqual([(log[0][1] as { path: string }).path]);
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
    expect(log.map((l) => l[0])).toEqual(["put", "put"]);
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

  it("clears a project's files before the project is deleted, and never stops that from happening", async () => {
    answers.project_videos = { data: [{ path: "a" }, { path: "b" }], error: null };
    await purgeProjectVideos(projectId);
    expect(log).toEqual([["remove", { bucket: "project-videos", paths: ["a", "b"] }]]);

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
    expect(await listVideoTeams(projectId)).toEqual(new Set());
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
