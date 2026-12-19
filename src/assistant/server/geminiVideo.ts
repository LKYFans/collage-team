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
// Server only. The key goes in the x-goog-api-key header, never in a URL.

import type { ToolSpec } from "../tools";
import { classify, readGeminiResponse, toGeminiSchema } from "./gemini";
import { ModelError, type ModelResult } from "./model";

const BASE = "https://generativelanguage.googleapis.com";
const UPLOAD = `${BASE}/upload/v1beta/files`;
/** Gemini counts its thinking against this, so it is set well above the longest answer. */
const MAX_OUTPUT_TOKENS = 32_768;

/**
 * The time each step may take. Together they stay inside the route's ceiling
 * (maxDuration, 300 s) with room to delete the file and answer in words — so
 * a slow video ends as a sentence the grader can read, not as the host
 * cutting the function off.
 */
const UPLOAD_MS = 90_000;
const PROCESSING_MS = 75_000;
const ANSWER_MS = 110_000;
const POLL_MS = 2_000;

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

  /** One request, timed, with Google's own words for what went wrong. */
  async function send(url: string, init: RequestInit, ms: number, what: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    let res: Response;
    try {
      res = await doFetch(url, { ...init, signal: controller.signal });
    } catch (e) {
      throw new ModelError("busy", `${what}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      let message = raw;
      try {
        message = (JSON.parse(raw) as { error?: { message?: string } }).error?.message ?? raw;
      } catch {
        // Not JSON: keep the text as it came.
      }
      throw classify(res.status, `${what}: ${res.status} ${message}`.trim());
    }
    return res;
  }

  async function upload(call: VideoCall): Promise<{ name: string; uri: string; state: string }> {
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
      UPLOAD_MS,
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
      UPLOAD_MS,
      "sending the video",
    );
    const file = readFile(await sent.json().catch(() => null));
    if (!file) throw new ModelError("other", "sending the video: Google's answer named no file");
    return file;
  }

  /** Wait until Google has finished with the file. It can't be asked about before. */
  async function ready(file: { name: string; uri: string; state: string }): Promise<void> {
    const until = Date.now() + processingMs;
    let state = file.state;
    while (state !== "ACTIVE") {
      if (state === "FAILED") throw new ModelError("other", "Google could not process that video");
      if (Date.now() >= until) throw new ModelError("busy", "Google is still processing that video");
      await sleep(pollMs);
      const res = await send(`${BASE}/v1beta/${file.name}`, { headers: key }, UPLOAD_MS, "checking on the video");
      state = readFile(await res.json().catch(() => null))?.state ?? state;
    }
  }

  return async (call) => {
    const file = await upload(call);
    try {
      await ready(file);
      const res = await send(
        `${BASE}/v1beta/models/${encodeURIComponent(opts.model)}:generateContent`,
        {
          method: "POST",
          headers: { ...key, "content-type": "application/json" },
          body: JSON.stringify(videoRequest(call, file.uri)),
        },
        ANSWER_MS,
        "asking about the video",
      );
      return readGeminiResponse(await res.json());
    } finally {
      // Whatever happened, the video does not stay with Google. A delete that
      // fails is not the grader's problem: the file expires by itself.
      await send(`${BASE}/v1beta/${file.name}`, { method: "DELETE", headers: key }, 15_000, "deleting the video").catch(
        () => undefined,
      );
    }
  };
}
