// @vitest-environment node
//
// The four steps of having Gemini watch a video — upload, wait, ask, delete —
// against a fetch that plays Google's part. What's pinned is the order, that
// the key only ever travels in a header, and that the video is deleted from
// Google's side however the call ends.

import { describe, expect, it, vi } from "vitest";
import { geminiVideoModel, readFile, videoRequest, type VideoCall } from "./geminiVideo";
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
  const seen: { url: string; init: RequestInit }[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    seen.push({ url, init });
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
