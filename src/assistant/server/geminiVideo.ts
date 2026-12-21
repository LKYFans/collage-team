// A video, watched by Google's Gemini.
//
// The assistant's seam (model.ts) carries words and, at most, a PDF sent
// inline. A video is neither small enough to send inline nor something every
// provider takes — Anthropic's API reads text, images and PDFs, not video or
// audio — so this is its own, narrower seam with one provider behind it.
//
// Four steps, all against Google's REST API with plain fetch, as gemini.ts
// does: hand the bytes to the Files API (a resumable upload, in one piece);
// wait while Google processes them; ask the model about the file; delete the
// file. The delete is in a `finally`: a student's video is not left on someone
// else's servers because the model call failed. (Google also deletes uploaded
// files by itself after two days.)
//
// The caller gives the whole call one deadline. Every step before the delete
// stops in time to leave the delete its reserve, so the call ends, the file
// deleted, by that deadline — not cut off by the host with the file still on
// Google's side.
//
// Server only. The key goes in the x-goog-api-key header, never in a URL.

import type { ToolSpec } from "../tools";
import { classify, readGeminiResponse, toGeminiSchema } from "./gemini";
import { ModelError, type ModelResult } from "./model";

const BASE = "https://generativelanguage.googleapis.com";
const UPLOAD = `${BASE}/upload/v1beta/files`;
/** Gemini counts its thinking against this, so it is set well above the longest answer. */
const MAX_OUTPUT_TOKENS = 32_768;

/**
 * The most each step may take. The call's deadline cuts each shorter when
 * less time is left; running out is "busy", which the route says as a
 * sentence the grader can read. The answer has no limit of its own: it is the
 * step that grows with the video (75 s for a 24-minute talk, measured live),
 * so it gets all that is left.
 */
const UPLOAD_MS = 90_000;
const PROCESSING_MS = 75_000;
const POLL_MS = 2_000;
/** Kept back from the deadline for the delete, which always gets it. */
export const DELETE_MS = 15_000;

export interface VideoCall {
  system: string;
  /** The words that go with the video. */
  text: string;
  /** The one tool the model must answer with. */
  tool: ToolSpec;
  video: Blob;
  mimeType: string;
  /** What Google's file list calls it. Never a student's name. */
  displayName: string;
  /** Epoch ms by which the call has ended and the file is deleted. */
  deadline: number;
}

export type VideoModel = (call: VideoCall) => Promise<ModelResult>;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The request that asks about an uploaded file: the video first, then the words (Google's guidance). */
export function videoRequest(call: Pick<VideoCall, "system" | "text" | "tool" | "mimeType">, fileUri: string) {
  return {
    systemInstruction: { parts: [{ text: call.system }] },
    contents: [
      {
        role: "user",
        parts: [{ fileData: { mimeType: call.mimeType, fileUri } }, { text: call.text }],
      },
    ],
    tools: [
      {
        functionDeclarations: [
          { name: call.tool.name, description: call.tool.description, parameters: toGeminiSchema(call.tool.schema) },
        ],
      },
    ],
    // "ANY" makes Gemini call the tool: the only useful answer is a draft.
    toolConfig: { functionCallingConfig: { mode: "ANY" } },
    generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS },
  };
}

/** The file a Files API answer is about: `{ file: {…} }` from the upload, the bare file from a GET. */
export function readFile(body: unknown): { name: string; uri: string; state: string } | null {
  const b = isObj(body) ? body : {};
  const f = isObj(b.file) ? b.file : b;
  if (typeof f.name !== "string" || typeof f.uri !== "string") return null;
  return { name: f.name, uri: f.uri, state: typeof f.state === "string" ? f.state : "" };
}

export function geminiVideoModel(opts: {
  apiKey: string;
  model: string;
  /** Tests pass their own; the route uses the platform's. */
  fetchImpl?: typeof fetch;
  pollMs?: number;
  processingMs?: number;
}): VideoModel {
  const doFetch = opts.fetchImpl ?? fetch;
  const key = { "x-goog-api-key": opts.apiKey };
  const pollMs = opts.pollMs ?? POLL_MS;
  const processingMs = opts.processingMs ?? PROCESSING_MS;

  /** One request, its answer read within `ms`, with Google's own words for what went wrong. */
  async function send(url: string, init: RequestInit, ms: number, what: string): Promise<{ headers: Headers; body: unknown }> {
    if (ms <= 0) throw new ModelError("busy", `${what}: out of time`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    let res: Response;
    let raw: string;
    try {
      res = await doFetch(url, { ...init, signal: controller.signal });
      raw = res.ok ? await res.text() : await res.text().catch(() => "");
    } catch (e) {
      throw new ModelError("busy", `${what}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      clearTimeout(timer);
    }
    let body: unknown = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      // Not JSON: an error keeps the text as it came.
    }
    if (!res.ok) {
      const error = isObj(body) && isObj(body.error) ? body.error : {};
      const message = typeof error.message === "string" ? error.message : raw;
      throw classify(res.status, `${what}: ${res.status} ${message}`.trim());
    }
    return { headers: res.headers, body };
  }

  async function upload(call: VideoCall, within: (ms: number) => number): Promise<{ name: string; uri: string; state: string }> {
    const start = await send(
      UPLOAD,
      {
        method: "POST",
        headers: {
          ...key,
          "content-type": "application/json",
          "X-Goog-Upload-Protocol": "resumable",
          "X-Goog-Upload-Command": "start",
          "X-Goog-Upload-Header-Content-Length": String(call.video.size),
          "X-Goog-Upload-Header-Content-Type": call.mimeType,
        },
        body: JSON.stringify({ file: { display_name: call.displayName } }),
      },
      within(UPLOAD_MS),
      "starting the upload",
    );
    const to = start.headers.get("x-goog-upload-url");
    if (!to) throw new ModelError("other", "starting the upload: Google gave no address to send the video to");
    const sent = await send(
      to,
      {
        method: "POST",
        headers: { ...key, "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
        body: call.video,
      },
      within(UPLOAD_MS),
      "sending the video",
    );
    const file = readFile(sent.body);
    if (!file) throw new ModelError("other", "sending the video: Google's answer named no file");
    return file;
  }

  /** Wait until Google has finished with the file. It can't be asked about before. */
  async function ready(file: { name: string; uri: string; state: string }, within: (ms: number) => number): Promise<void> {
    const until = Date.now() + within(processingMs);
    let state = file.state;
    while (state !== "ACTIVE") {
      if (state === "FAILED") throw new ModelError("other", "Google could not process that video");
      if (Date.now() >= until) throw new ModelError("busy", "Google is still processing that video");
      await sleep(Math.min(pollMs, until - Date.now()));
      const res = await send(`${BASE}/v1beta/${file.name}`, { headers: key }, within(UPLOAD_MS), "checking on the video");
      state = readFile(res.body)?.state ?? state;
    }
  }

  return async (call) => {
    /** A step's own limit, or less: whatever is left before the deadline, less the delete's reserve. */
    const within = (ms = Infinity) => Math.min(ms, call.deadline - DELETE_MS - Date.now());
    const file = await upload(call, within);
    try {
      await ready(file, within);
      const res = await send(
        `${BASE}/v1beta/models/${encodeURIComponent(opts.model)}:generateContent`,
        {
          method: "POST",
          headers: { ...key, "content-type": "application/json" },
          body: JSON.stringify(videoRequest(call, file.uri)),
        },
        within(),
        "asking about the video",
      );
      return readGeminiResponse(res.body);
    } finally {
      // Whatever happened, the video does not stay with Google, and the
      // delete always has its reserve. One that fails is not the grader's
      // problem: the file expires by itself.
      await send(`${BASE}/v1beta/${file.name}`, { method: "DELETE", headers: key }, DELETE_MS, "deleting the video").catch(
        () => undefined,
      );
    }
  };
}
