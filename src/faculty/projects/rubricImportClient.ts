// Importing a rubric PDF from the browser.
//
// Two steps, as with a PDF of questions (src/faculty/live/importClient.ts): the
// PDF does not fit in a request to the route, so it goes to the private
// "imports" bucket under this course first, then /api/project-rubric-import
// drafts from that path. The instructor's own Supabase session goes with both.
//
// What comes back is a DRAFT (src/projects/rubricDraft.ts). Nothing is saved;
// the editor shows it and she saves what she keeps.

import { MAX_IMPORT_BYTES, importPath } from "@/assistant/liveDraft";
import { put } from "@/checkins/storage";
import { requireSupabase } from "@/lib/supabaseClient";
import type { RubricDraft, RubricImportResponse } from "@/projects/rubricDraft";

const MB = Math.round(MAX_IMPORT_BYTES / (1024 * 1024));

/** A PDF by its type, or by its name when the browser did not say (some do not). */
function isPdf(file: File): boolean {
  return file.type === "application/pdf" || (!file.type && /\.pdf$/i.test(file.name));
}

export async function importRubricPdf(opts: { courseId: string; file: File }, signal?: AbortSignal): Promise<RubricDraft> {
  const { courseId, file } = opts;
  // Refused here, before the upload, so a wrong file costs nothing.
  if (!isPdf(file)) throw new Error("That file is not a PDF. Save the rubric as a PDF and try again.");
  if (file.size > MAX_IMPORT_BYTES) throw new Error(`That PDF is over ${MB} MB.`);

  const { data } = await requireSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your sign-in has expired. Reload the page and sign in again.");

  // A folder of its own per upload: a new project has no id yet to file it under.
  const uploadId = crypto.randomUUID();
  const path = importPath(courseId, uploadId, file.name, Date.now());
  const failure = await put("imports", path, file, "application/pdf");
  if (failure) throw new Error(`The PDF could not be uploaded: ${failure.message}`);

  let res: Response;
  try {
    res = await fetch("/api/project-rubric-import", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ courseId, uploadId, path }),
      signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new Error("The import could not be reached. Check your connection and try again.");
  }

  let body: RubricImportResponse | null = null;
  try {
    body = (await res.json()) as RubricImportResponse;
  } catch {
    // A host timeout or crash page is HTML, not the route's JSON.
  }
  if (!body) {
    throw new Error(
      res.status === 504
        ? "Reading that PDF took too long. Try a shorter one."
        : "The import sent back something unreadable. Try again.",
    );
  }
  if (!body.ok) throw new Error(body.error);
  return body.draft;
}
