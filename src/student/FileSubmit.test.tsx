// An Assignment is handed in as one file of any kind (0070). What a student can
// observe is pinned here: the file they chose is the one stored and named back
// to them, choosing another replaces it, removing it leaves nothing, and a web
// page or a file over the limit never leaves the browser.
//
// The data layer is the real one. Only what sits under it is replaced — the
// bucket and the table — by an in-memory pair, so "stored" below means what
// submissions.ts actually sent, not what a mock of it was told.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Row {
  [col: string]: unknown;
}

/** The bucket: path → what it was sent as. */
const bucket = new Map<string, string>();
const put = vi.fn(async (_b: string, path: string, _body: Blob, contentType: string) => {
  bucket.set(path, contentType);
  return null;
});

/** The tables submissions.ts reads and writes. */
const tables: Record<string, Row[]> = {};

vi.mock("@/checkins/storage", () => ({
  RESIGN_MS: 60_000,
  put,
  remove: vi.fn(async (_b: string, paths: string[]) => {
    for (const p of paths) bucket.delete(p);
    return null;
  }),
  signedUrl: vi.fn(async (_b: string, path: string, _s: number, download: boolean | string) => ({
    url: `https://storage.test/${path}?download=${download}`,
    error: null,
  })),
}));

/**
 * Just enough of a PostgREST builder for submissions.ts: select, eq, limit,
 * order, insert, delete and update, resolved when awaited.
 */
function from(table: string) {
  const filters: [string, unknown][] = [];
  let op: "select" | "insert" | "delete" | "update" = "select";
  let payload: Row = {};
  const rows = () => (tables[table] ??= []);
  const matches = (r: Row) => filters.every(([c, v]) => r[c] === v);
  const run = () => {
    if (op === "insert") {
      const row = { id: `${table}-${rows().length + 1}`, created_at: "2026-12-21T00:00:00Z", ...payload };
      rows().push(row);
      return { data: [row], error: null };
    }
    if (op === "delete") {
      tables[table] = rows().filter((r) => !matches(r));
      return { data: null, error: null };
    }
    if (op === "update") {
      for (const r of rows()) if (matches(r)) Object.assign(r, payload);
      return { data: null, error: null };
    }
    return { data: rows().filter(matches), error: null };
  };
  const q = {
    select: () => q,
    limit: () => q,
    order: () => q,
    eq: (c: string, v: unknown) => (filters.push([c, v]), q),
    insert: (v: Row) => ((op = "insert"), (payload = v), q),
    delete: () => ((op = "delete"), q),
    update: (v: Row) => ((op = "update"), (payload = v), q),
    then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
      Promise.resolve(run()).then(ok, bad),
  };
  return q;
}

vi.mock("@/lib/supabaseClient", () => ({
  requireSupabase: () => ({ from }),
  isSupabaseConfigured: true,
}));

// pdfjs counts a PDF's pages; jsdom cannot run it, and the count is the fact
// under test, not how it is read.
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: () => ({
    promise: Promise.resolve({ numPages: 4, destroy: async () => undefined }),
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom's File has no arrayBuffer(); every browser this runs in does.
if (!File.prototype.arrayBuffer) {
  File.prototype.arrayBuffer = function (this: File) {
    return new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(this);
    });
  };
}

const { FileSubmit } = await import("./FileSubmit");

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

let host: HTMLDivElement;
let root: Root;
const onChanged = vi.fn();

async function mount(lockedWhy?: string): Promise<void> {
  await act(async () => {
    root.render(
      <FileSubmit
        resultId="r1"
        courseId="c1"
        activityId="a1"
        locked={lockedWhy !== undefined}
        lockedWhy={lockedWhy}
        onChanged={onChanged}
      />,
    );
  });
}

async function choose(file: File): Promise<void> {
  const picker = host.querySelector<HTMLInputElement>('input[type="file"]');
  if (!picker) throw new Error("no file picker");
  Object.defineProperty(picker, "files", { value: [file], configurable: true });
  await act(async () => picker.dispatchEvent(new Event("change", { bubbles: true })));
}

const button = (text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

const fileRow = () => (tables.submission_files ?? [])[0];

beforeEach(() => {
  bucket.clear();
  for (const t of Object.keys(tables)) delete tables[t];
  tables.check_in_results = [{ id: "r1", status: "draft" }];
  put.mockClear();
  onChanged.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("FileSubmit", () => {
  it("stores the chosen file under its own type and names it back", async () => {
    await mount();
    expect(host.textContent).toContain("Upload your work");

    await choose(new File(["essay"], "My essay.docx", { type: DOCX }));

    const stored = [...bucket.entries()];
    expect(stored).toHaveLength(1);
    expect(stored[0][0]).toMatch(/^c1\/a1\/r1\/[^/]+\.docx$/);
    expect(stored[0][1]).toBe(DOCX);
    expect(fileRow()).toMatchObject({ name: "My essay.docx", mime: DOCX, size_bytes: 5, page_count: null });

    expect(host.textContent).toContain("My essay.docx");
    const download = host.querySelector<HTMLAnchorElement>("a[download]");
    expect(download?.textContent).toBe("Download");
    expect(download?.getAttribute("download")).toBe("My essay.docx");
    // Signed to be saved under the student's own name, never rendered.
    expect(download?.href).toContain("download=My%20essay.docx");
    expect(button("Preview")).toBeTruthy();
    expect(onChanged).toHaveBeenCalled();
  });

  it("counts a PDF's pages, so the marker gets the page pane", async () => {
    await mount();
    await choose(new File(["%PDF"], "lab.pdf", { type: "application/pdf" }));
    // Reading the bytes to count pages finishes a turn later than the press.
    await act(async () => {
      await vi.waitFor(() => expect(fileRow()).toBeTruthy());
    });

    expect([...bucket.values()]).toEqual(["application/pdf"]);
    expect(fileRow()).toMatchObject({ name: "lab.pdf", page_count: 4 });
    expect(host.textContent).toContain("4 pages");
  });

  it("replaces the file: the new one is stored and the old one is gone", async () => {
    await mount();
    await choose(new File(["v1"], "draft.docx", { type: DOCX }));
    const first = [...bucket.keys()][0];

    expect(button("Replace")).toBeTruthy();
    await choose(new File(["a,b"], "data.csv", { type: "text/csv" }));

    expect(bucket.has(first)).toBe(false);
    expect([...bucket.keys()]).toHaveLength(1);
    expect([...bucket.keys()][0]).toMatch(/\.csv$/);
    expect(tables.submission_files).toHaveLength(1);
    expect(fileRow()).toMatchObject({ name: "data.csv" });
    expect(host.textContent).toContain("data.csv");
    expect(host.textContent).not.toContain("draft.docx");
  });

  it("removes the file after asking, and offers the upload again", async () => {
    await mount();
    await choose(new File(["v1"], "draft.docx", { type: DOCX }));

    await act(async () => button("Remove")!.click());
    expect(bucket.size).toBe(1);
    await act(async () => button("Remove it?")!.click());

    expect(bucket.size).toBe(0);
    expect(tables.submission_files ?? []).toHaveLength(0);
    expect(host.textContent).toContain("Upload your work");
  });

  it("refuses a web page before anything is sent", async () => {
    await mount();
    await choose(new File(["<script>"], "page.html", { type: "text/html" }));

    expect(put).not.toHaveBeenCalled();
    expect(bucket.size).toBe(0);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("“page.html” is a web page");
  });

  it("refuses a file over 50 MB before anything is sent", async () => {
    await mount();
    const big = new File(["x"], "video.mov", { type: "video/quicktime" });
    Object.defineProperty(big, "size", { value: 51 * 1024 * 1024 });
    await choose(big);

    expect(put).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("over the 50 MB limit");
  });

  it("shows what was handed in once closed, with no way to change it", async () => {
    tables.submission_files = [
      { id: "f1", result_id: "r1", path: "c1/a1/r1/x.docx", page_count: null, name: "essay.docx", mime: DOCX, size_bytes: 2048 },
    ];
    const why = "Hand-ins closed at the deadline.";
    await mount(why);

    expect(host.textContent).toContain("essay.docx");
    expect(host.textContent).toContain("2 KB");
    expect(host.textContent).toContain(why);
    expect(button("Replace")).toBeUndefined();
    expect(button("Remove")).toBeUndefined();
  });
});
