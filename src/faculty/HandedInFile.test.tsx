// The grading pane for a hand-in with no pages: an Assignment handed in as a
// .zip, a .docx, a spreadsheet (0070). SubmissionPages chooses it from the file
// row — a PDF carries its page count, anything else none — so these drive
// SubmissionPages itself, the way GradingScreen mounts it.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubmissionFile } from "@/checkins/submissions";

const getSubmissionFile = vi.fn<(resultId: string) => Promise<SubmissionFile | null>>();
const submissionDownloadUrl = vi.fn(
  async (f: Pick<SubmissionFile, "path" | "name">) => `https://storage.test/${f.path}?download=${f.name}`,
);
const submissionUrl = vi.fn(async (path: string) => `https://storage.test/${path}`);
vi.mock("@/checkins/submissions", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getSubmissionFile: (id: string) => getSubmissionFile(id),
  listSubmissionPages: vi.fn(async () => []),
  submissionUrl: (path: string) => submissionUrl(path),
  submissionDownloadUrl: (f: Pick<SubmissionFile, "path" | "name">) => submissionDownloadUrl(f),
}));
// A PDF goes to pdfjs. Refusing to open it here is enough to show which pane
// was chosen: the page renderer says "Could not open it", the file pane never
// asks pdfjs for anything.
const getDocument = vi.fn(() => ({ promise: Promise.reject(new Error("no pdfjs in this test")) }));
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, getDocument: () => getDocument() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { SubmissionPages } = await import("./SubmissionPages");

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** What a reader sees: the preview carries its stylesheet inline, and CSS is not copy. */
function visibleText(): string {
  const copy = host.cloneNode(true) as HTMLElement;
  for (const style of copy.querySelectorAll("style")) style.remove();
  return copy.textContent ?? "";
}

async function show(handIn: "pdf-pages" | "pdf" | "file"): Promise<void> {
  await act(async () => {
    root.render(<SubmissionPages resultId="r1" questionId="q1" questionLabel="1" handIn={handIn} />);
  });
  await act(async () => vi.waitFor(() => expect(host.textContent).not.toContain("Opening the submission")));
}

const zip: SubmissionFile = {
  id: "f1",
  result_id: "r1",
  path: "c1/a1/r1/0b6c.zip",
  page_count: null,
  name: "project.zip",
  mime: "application/zip",
  size_bytes: 3 * 1024 * 1024,
} as SubmissionFile;

describe("SubmissionPages, for a file with no pages", () => {
  it("shows the file's own name and size, and a download saved under that name", async () => {
    getSubmissionFile.mockResolvedValue(zip);
    await show("file");
    await act(async () => vi.waitFor(() => expect(host.querySelector("a[download]")).toBeTruthy()));

    expect(host.textContent).toContain("project.zip");
    expect(host.textContent).toContain("3.0 MB");
    const link = host.querySelector<HTMLAnchorElement>("a[download]")!;
    expect(link.textContent).toBe("Download");
    expect(link.getAttribute("download")).toBe("project.zip");
    // Signed as a download, never as a page the browser would render.
    expect(submissionDownloadUrl).toHaveBeenCalledWith(zip);
    expect(submissionUrl).not.toHaveBeenCalled();
    expect(getDocument).not.toHaveBeenCalled();
  });

  it("says when the app cannot draw it, instead of a broken page pane", async () => {
    getSubmissionFile.mockResolvedValue(zip);
    await show("file");
    await act(async () => vi.waitFor(() => expect(host.textContent).toContain("can’t be shown here")));
    expect(visibleText()).not.toContain("PDF");
    expect(visibleText()).not.toContain("Could not open it");
  });

  it("still opens a PDF handed in to an Assignment page by page", async () => {
    getSubmissionFile.mockResolvedValue({ ...zip, path: "c1/a1/r1/x.pdf", page_count: 3, mime: "application/pdf" });
    await show("file");
    expect(getDocument).toHaveBeenCalled();
    expect(host.querySelector("a[download]")).toBeNull();
  });

  it("names what is missing by what the activity takes", async () => {
    getSubmissionFile.mockResolvedValue(null);
    await show("file");
    expect(host.textContent).toContain("No file");

    await act(async () => root.unmount());
    root = createRoot(host);
    await show("pdf");
    expect(host.textContent).toContain("No PDF");
  });
});
