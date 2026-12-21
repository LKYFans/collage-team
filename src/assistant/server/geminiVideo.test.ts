// @vitest-environment node
//
// The four steps of having Gemini watch a video — upload, wait, ask, delete —
// against a fetch that plays Google's part. What's pinned is the order, that
// the key only ever travels in a header, that the video is deleted from
// Google's side however the call ends, and that a stalled Google can't keep
// the call past its deadline.

import { afterEach, describe, expect, it, vi } from "vitest";
import { DELETE_MS, geminiVideoModel, readFile, videoRequest, type VideoCall } from "./geminiVideo";
import { ModelError } from "./model";

const tool = {
  name: "draft_review",
  description: "Hand back the draft.",
  schema: { type: "object" as const, properties: { notes: { type: "string" } }, required: [] },
};

const video = new Blob([new Uint8Array(64)], { type: "video/mp4" });
const call: VideoCall = {
  system: "You help grade.",
  text: "Draft a review.",
  tool,
  video,
  mimeType: "video/mp4",
  displayName: "project-6-team-4",
  // Far off: these tests are about the steps, the deadline has its own.
  deadline: Date.now() + 3_600_000,
};

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

const answer = {
  candidates: [
    { content: { parts: [{ functionCall: { name: "draft_review", args: { notes: "ok" } } }] }, finishReason: "STOP" },
  ],
};

type Step = (url: string, init: RequestInit) => Response | Promise<Response>;

/** A fetch that answers each request in turn, and remembers what it was asked. */
function google(steps: Step[]) {
  const seen: { url: string; init: RequestInit; at: number }[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    seen.push({ url, init, at: Date.now() });
    const step = steps[seen.length - 1];
    if (!step) throw new Error(`unexpected request ${seen.length}: ${init.method ?? "GET"} ${url}`);
    return step(url, init);
  }) as unknown as typeof fetch;
  return { fetchImpl, seen };
}

const start: Step = () => new Response(null, { status: 200, headers: { "x-goog-upload-url": "https://upload.example/session-1" } });
const uploaded = (state: string): Step => () => json({ file: { name: "files/abc", uri: "https://files.example/abc", state } });
const polled = (state: string): Step => () => json({ name: "files/abc", uri: "https://files.example/abc", state });
const deleted: Step = () => json({});
/** Google never answers; the request only ends when it is called off. */
const stalled: Step = (_url, init) =>
  new Promise((_, reject) =>
    init.signal?.addEventListener("abort", () => reject(new DOMException("This operation was aborted", "AbortError"))),
  );

const model = (fetchImpl: typeof fetch) =>
  geminiVideoModel({ apiKey: "KEY", model: "gemini-test", fetchImpl, pollMs: 1, processingMs: 200 });

const header = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

describe("geminiVideoModel", () => {
  it("uploads, waits until Google has processed the file, asks about it, then deletes it", async () => {
    const { fetchImpl, seen } = google([
      start,
      uploaded("PROCESSING"),
      polled("PROCESSING"),
      polled("ACTIVE"),
      () => json(answer),
      deleted,
    ]);
    const out = await model(fetchImpl)(call);
    expect(out).toEqual({ text: "", toolCalls: [{ name: "draft_review", input: { notes: "ok" } }], truncated: false });

    expect(seen.map((s) => `${s.init.method ?? "GET"} ${s.url}`)).toEqual([
      "POST https://generativelanguage.googleapis.com/upload/v1beta/files",
      "POST https://upload.example/session-1",
      "GET https://generativelanguage.googleapis.com/v1beta/files/abc",
      "GET https://generativelanguage.googleapis.com/v1beta/files/abc",
      "POST https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent",
      "DELETE https://generativelanguage.googleapis.com/v1beta/files/abc",
    ]);

    // The start of a resumable upload says how big and what; the bytes follow in one piece.
    expect(header(seen[0].init, "X-Goog-Upload-Protocol")).toBe("resumable");
    expect(header(seen[0].init, "X-Goog-Upload-Command")).toBe("start");
    expect(header(seen[0].init, "X-Goog-Upload-Header-Content-Length")).toBe("64");
    expect(header(seen[0].init, "X-Goog-Upload-Header-Content-Type")).toBe("video/mp4");
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ file: { display_name: "project-6-team-4" } });
    expect(header(seen[1].init, "X-Goog-Upload-Command")).toBe("upload, finalize");
    expect(header(seen[1].init, "X-Goog-Upload-Offset")).toBe("0");
    expect(seen[1].init.body).toBe(video);

    // The key is a header on every request and in no URL.
    for (const s of seen) {
      expect(header(s.init, "x-goog-api-key")).toBe("KEY");
      expect(s.url).not.toContain("KEY");
    }

    // The question: the file first, then the words, and the tool it has to answer with.
    const asked = JSON.parse(String(seen[4].init.body));
    expect(asked.contents[0].parts).toEqual([
      { fileData: { mimeType: "video/mp4", fileUri: "https://files.example/abc" } },
      { text: "Draft a review." },
    ]);
    expect(asked.toolConfig).toEqual({ functionCallingConfig: { mode: "ANY" } });
    expect(asked.tools[0].functionDeclarations[0].name).toBe("draft_review");
  });

  it("doesn't wait for a file that is ready straight away", async () => {
    const { fetchImpl, seen } = google([start, uploaded("ACTIVE"), () => json(answer), deleted]);
    await model(fetchImpl)(call);
    expect(seen).toHaveLength(4);
  });

  it("deletes the video even when the model call fails", async () => {
    const { fetchImpl, seen } = google([
      start,
      uploaded("ACTIVE"),
      () => json({ error: { message: "quota" } }, { status: 429 }),
      deleted,
    ]);
    await expect(model(fetchImpl)(call)).rejects.toMatchObject({ kind: "busy" });
    expect(seen[3].init.method).toBe("DELETE");
  });

  it("deletes it when Google can't process it, and says so", async () => {
    const { fetchImpl, seen } = google([start, uploaded("PROCESSING"), polled("FAILED"), deleted]);
    const err = await model(fetchImpl)(call).catch((e) => e);
    expect(err).toBeInstanceOf(ModelError);
    expect(err.kind).toBe("other");
    expect(seen.at(-1)?.init.method).toBe("DELETE");
  });

  it("gives up on a file that never finishes processing, as busy, and still deletes it", async () => {
    const forever: Step = () => json({ name: "files/abc", uri: "https://files.example/abc", state: "PROCESSING" });
    const steps: Step[] = [start, uploaded("PROCESSING")];
    const { fetchImpl, seen } = google(steps);
    // However many polls fit in the window, then the delete.
    for (let i = 0; i < 500; i++) steps.push((url, init) => (init.method === "DELETE" ? deleted(url, init) : forever(url, init)));
    await expect(model(fetchImpl)(call)).rejects.toMatchObject({ kind: "busy" });
    expect(seen.at(-1)?.init.method).toBe("DELETE");
  });

  it("a delete that fails is not the grader's problem", async () => {
    const { fetchImpl } = google([start, uploaded("ACTIVE"), () => json(answer), () => json({}, { status: 500 })]);
    await expect(model(fetchImpl)(call)).resolves.toMatchObject({ toolCalls: [{ name: "draft_review" }] });
  });

  it("sorts a refused key from a busy service, and has nothing to delete if the upload never started", async () => {
    const refused = google([() => json({ error: { message: "API key not valid" } }, { status: 400 })]);
    await expect(model(refused.fetchImpl)(call)).rejects.toMatchObject({ kind: "auth" });
    expect(refused.seen).toHaveLength(1);

    const down = google([
      () => {
        throw new Error("fetch failed");
      },
    ]);
    await expect(model(down.fetchImpl)(call)).rejects.toMatchObject({ kind: "busy" });

    const nowhere = google([() => new Response(null, { status: 200 })]);
    await expect(model(nowhere.fetchImpl)(call)).rejects.toMatchObject({ kind: "other" });
  });
});

describe("the deadline", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Runs the call on a fake clock until it settles; when, after `t0`, it did. */
  async function runOut(fetchImpl: typeof fetch, deadlineIn: number, processingMs = 200) {
    vi.useFakeTimers();
    const t0 = Date.now();
    let endedAt = -1;
    const out = geminiVideoModel({ apiKey: "KEY", model: "gemini-test", fetchImpl, pollMs: 2_000, processingMs })({
      ...call,
      deadline: t0 + deadlineIn,
    }).then(
      (r) => ((endedAt = Date.now() - t0), r),
      (e: unknown) => ((endedAt = Date.now() - t0), e),
    );
    await vi.advanceTimersByTimeAsync(deadlineIn + 60_000);
    return { t0, result: await out, endedAt };
  }

  it("calls off a step that stalls, leaving the delete its reserve, and still deletes the video", async () => {
    const { fetchImpl, seen } = google([start, uploaded("ACTIVE"), stalled, deleted]);
    const { t0, result, endedAt } = await runOut(fetchImpl, 60_000);
    expect(result).toBeInstanceOf(ModelError);
    expect((result as ModelError).kind).toBe("busy");
    // The answer gets all that is left, less the delete's reserve.
    expect(seen[3].init.method).toBe("DELETE");
    expect(seen[3].at - t0).toBe(60_000 - DELETE_MS);
    expect(endedAt).toBeLessThanOrEqual(60_000);
  });

  it("lets a slow answer use the rest of the deadline: a long talk takes minutes", async () => {
    // Gemini answers after 3 minutes, which fits in a 4-minute deadline.
    const slow: Step = (_url, init) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(json(answer)), 180_000);
        init.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("This operation was aborted", "AbortError"));
        });
      });
    const { fetchImpl, seen } = google([start, uploaded("ACTIVE"), slow, deleted]);
    const { t0, result } = await runOut(fetchImpl, 240_000);
    expect(result).not.toBeInstanceOf(ModelError);
    expect(seen[3].init.method).toBe("DELETE");
    expect(seen[3].at - t0).toBe(180_000);
  });

  it("ends by the deadline even when the delete stalls too", async () => {
    const { fetchImpl, seen } = google([start, uploaded("ACTIVE"), stalled, stalled]);
    const { result, endedAt } = await runOut(fetchImpl, 60_000);
    expect((result as ModelError).kind).toBe("busy");
    expect(seen.at(-1)?.init.method).toBe("DELETE");
    expect(endedAt).toBe(60_000);
  });

  it("stops waiting on Google's processing at the deadline, and deletes", async () => {
    const forever: Step = (url, init) =>
      init.method === "DELETE" ? deleted(url, init) : polled("PROCESSING")(url, init);
    const steps: Step[] = [start, uploaded("PROCESSING")];
    for (let i = 0; i < 100; i++) steps.push(forever);
    const { fetchImpl, seen } = google(steps);
    // Processing alone may take 75 s; only 30 s are left, 15 of them the delete's.
    const { t0, result, endedAt } = await runOut(fetchImpl, 30_000, 75_000);
    expect((result as ModelError).kind).toBe("busy");
    const polls = seen.filter((s) => (s.init.method ?? "GET") === "GET");
    expect(polls.length).toBeGreaterThan(0);
    for (const p of polls) expect(p.at - t0).toBeLessThan(30_000 - DELETE_MS);
    expect(seen.at(-1)?.init.method).toBe("DELETE");
    expect(endedAt).toBeLessThanOrEqual(30_000);
  });

  it("sends nothing at all with no time left before the delete's reserve", async () => {
    const { fetchImpl, seen } = google([start, uploaded("ACTIVE"), () => json(answer), deleted]);
    const { result } = await runOut(fetchImpl, DELETE_MS);
    expect((result as ModelError).kind).toBe("busy");
    expect(seen).toHaveLength(0);
  });
});

describe("readFile and videoRequest", () => {
  it("reads the file from an upload's answer and from a GET's", () => {
    expect(readFile({ file: { name: "files/a", uri: "u", state: "ACTIVE" } })).toEqual({ name: "files/a", uri: "u", state: "ACTIVE" });
    expect(readFile({ name: "files/a", uri: "u" })).toEqual({ name: "files/a", uri: "u", state: "" });
    expect(readFile({ file: { name: "files/a" } })).toBeNull();
    expect(readFile("nope")).toBeNull();
  });

  it("puts the system prompt where Gemini reads it", () => {
    expect(videoRequest(call, "u").systemInstruction).toEqual({ parts: [{ text: "You help grade." }] });
  });
});
