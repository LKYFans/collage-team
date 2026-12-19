// The rubric PDF import route, with everything that touches the network
// passed in.
//
// The question import's plumbing (liveImportHandle.ts) over again, gate for
// gate: the PDF is uploaded to the private "imports" bucket first and fetched
// here with the instructor's own sign-in, and every refusal that costs nothing
// comes before the model call that costs something. It writes nothing: the
// draft goes back to the project editor, where the instructor edits it and
// saves it herself.

import { isImportPath, MAX_IMPORT_BYTES } from "../liveDraft";
import type { RubricImportRequest, RubricImportResponse } from "@/projects/rubricDraft";
import { bearer, wait, type Verified } from "./handle";
import { looksLikePdf, type Downloaded } from "./liveImportHandle";
import { ModelError, type Model, type ModelResult } from "./model";
import type { RateLimiter } from "./rateLimit";
import { DRAFT_RUBRIC, RUBRIC_IMPORT_PROMPT, parseDraftRubric } from "./rubricImport";

export interface RubricImportDeps {
  /** Null when no provider key is configured — the import is then off. */
  model: Model | null;
  /** Owner only: a project's rubric is the instructor's to write (0059). */
  verify: (token: string, courseId: string) => Promise<Verified>;
  /** Whether this account may spend the key at all — see allowList.ts. */
  allowed: (email: string | null) => boolean;
  limiter: RateLimiter;
  /** Fetch an object from the "imports" bucket as the person whose token this is. */
  download: (token: string, path: string) => Promise<Downloaded>;
  /** Server-side only. Never shown to the instructor. */
  log: (message: string, detail?: unknown) => void;
}

export interface RubricImportResult {
  status: number;
  body: RubricImportResponse;
}

const refuse = (status: number, error: string): RubricImportResult => ({ status, body: { ok: false, error } });

const MB = Math.round(MAX_IMPORT_BYTES / (1024 * 1024));
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseRubricImportRequest(
  body: unknown,
): { ok: true; request: RubricImportRequest } | { ok: false; error: string } {
  if (!isObj(body)) return { ok: false, error: "it is not an object" };
  const { courseId, uploadId, path } = body;
  if (typeof courseId !== "string" || !ID_RE.test(courseId)) return { ok: false, error: "no course" };
  if (typeof uploadId !== "string" || !ID_RE.test(uploadId)) return { ok: false, error: "no upload" };
  // Only a path made for THIS course and upload is fetched: the course is the
  // one the sign-in check below is about, and nothing else in the bucket is
  // this request's business.
  if (typeof path !== "string" || !isImportPath(path, courseId, uploadId)) return { ok: false, error: "no PDF" };
  return { ok: true, request: { courseId, uploadId, path } };
}

function providerFailure(e: unknown, log: RubricImportDeps["log"]): RubricImportResult {
  log("rubric-import: model call failed", e);
  if (e instanceof ModelError && e.kind === "auth") {
    return refuse(503, "The assistant's AI key was refused. Whoever runs this site needs to replace it.");
  }
  if (e instanceof ModelError && e.kind === "busy") {
    return refuse(503, "The assistant is busy right now. Try again in a minute.");
  }
  return refuse(502, "The assistant could not read that PDF just now. Try again.");
}

/** What the model returned, as a draft or a sentence saying why there is none. */
function toDraft(result: ModelResult, log: RubricImportDeps["log"]): RubricImportResult {
  const call = result.toolCalls.find((c) => c.name === DRAFT_RUBRIC.name);
  if (result.truncated) {
    log("rubric-import: answer cut off at the output limit", { drafted: Boolean(call) });
    return refuse(422, "That rubric is too long to draft at once. Import it a page or two at a time.");
  }
  if (!call) {
    log("rubric-import: no draft in the answer", { said: result.text.length, calls: result.toolCalls.map((c) => c.name) });
    return refuse(422, "No rubric was found in that PDF.");
  }
  const parsed = parseDraftRubric(call.input);
  if (!parsed.ok) {
    log("rubric-import: unreadable draft", { error: parsed.error });
    return refuse(502, `The draft could not be read back (${parsed.error}). Try again.`);
  }
  if (!parsed.draft.categories.length) {
    const why = parsed.draft.notes[0];
    return refuse(422, why ? `No rubric was found in that PDF. ${why}` : "No rubric was found in that PDF.");
  }
  return { status: 200, body: { ok: true, draft: parsed.draft } };
}

export async function handleRubricImport(
  req: { authorization: string | null; body: unknown },
  deps: RubricImportDeps,
): Promise<RubricImportResult> {
  if (!deps.model) return refuse(503, "Rubric import is not switched on for this site yet.");

  const token = bearer(req.authorization);
  if (!token) return refuse(401, "Sign in to import a rubric.");

  const parsed = parseRubricImportRequest(req.body);
  if (!parsed.ok) return refuse(400, `That request could not be read: ${parsed.error}.`);
  const { request } = parsed;

  let who: Verified;
  try {
    who = await deps.verify(token, request.courseId);
  } catch (e) {
    deps.log("rubric-import: sign-in check failed", e);
    return refuse(502, "Your sign-in could not be checked just now. Try again.");
  }
  if (!who.ok) {
    // The verifier's own 403 explains the TEAMS assistant; this is the rubric.
    return refuse(who.status, who.status === 403 ? "Only this course's instructor can import a rubric." : who.error);
  }
  if (!deps.allowed(who.email)) {
    return refuse(403, "Rubric import is not switched on for your account. Ask whoever runs this site to add you.");
  }

  const taken = deps.limiter.take(who.userId);
  if (!taken.ok) {
    return refuse(429, `That is a lot of imports in a short time. Try again in ${wait(taken.retryAfterSec)}.`);
  }

  let got: Downloaded;
  try {
    got = await deps.download(token, request.path);
  } catch (e) {
    got = { ok: false, missing: false, message: e instanceof Error ? e.message : String(e) };
  }
  if (!got.ok) {
    deps.log("rubric-import: download failed", { path: request.path, message: got.message });
    return got.missing
      ? refuse(404, "That PDF could not be found. Upload it again.")
      : refuse(502, "That PDF could not be fetched just now. Try again.");
  }
  // Size first, from the blob, so an oversized file is never read into memory.
  if (got.file.size > MAX_IMPORT_BYTES) return refuse(413, `That PDF is over ${MB} MB.`);
  const bytes = new Uint8Array(await got.file.arrayBuffer());
  if (!looksLikePdf(bytes)) return refuse(415, "That file is not a PDF.");

  let result: ModelResult;
  try {
    result = await deps.model({
      system: RUBRIC_IMPORT_PROMPT,
      turns: [
        {
          role: "user",
          text: "Lay out the rubric in this PDF.",
          file: { mimeType: "application/pdf", data: Buffer.from(bytes).toString("base64") },
        },
      ],
      tools: [DRAFT_RUBRIC],
      requireTool: true,
    });
  } catch (e) {
    return providerFailure(e, deps.log);
  }
  return toDraft(result, deps.log);
}
