// A doc on a canvas is kept as its editor's document, as JSON. One written
// before 0080 is plain text, and reads as a paragraph a line.
//
// Pure: DocBody.tsx draws it. Nothing here is ever put on the page as HTML;
// the editor builds the page from this and drops what it doesn't know.

export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

/** The most a doc may hold, as 0080 checks. */
export const MOST_DOC = 600_000;

/** Where a doc's picture is in its bucket (0080): the workspace, then the file. */
export const PICTURE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png)$/;

export function readDoc(body: string): DocNode {
  if (body.startsWith("{")) {
    try {
      const doc = JSON.parse(body) as DocNode;
      if (doc && doc.type === "doc" && Array.isArray(doc.content)) return doc;
    } catch {
      // Not a document: text that begins with a brace.
    }
  }
  return {
    type: "doc",
    content: body.split("\n").map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })),
  };
}

const each = (node: DocNode, see: (n: DocNode) => void) => {
  see(node);
  node.content?.forEach((n) => each(n, see));
};

const textOf = (node: DocNode): string => node.text ?? (node.type === "hardBreak" ? "\n" : (node.content ?? []).map(textOf).join(""));

/** The kinds of node that are a line of their own. */
const LINES = new Set(["paragraph", "heading", "codeBlock"]);

/** The doc as plain text, a line for each paragraph. */
export function docText(doc: DocNode): string {
  const lines: string[] = [];
  each(doc, (n) => {
    if (LINES.has(n.type)) lines.push(textOf(n));
  });
  return lines.join("\n");
}

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** The first line with anything on it, for a doc nobody has named. */
export function firstLine(doc: DocNode): string {
  return (
    docText(doc)
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean) ?? ""
  );
}

export interface Heading {
  level: number;
  text: string;
}

/** The doc's headings in order, the empty ones too: the nth here is the nth on the page. */
export function outline(doc: DocNode): Heading[] {
  const found: Heading[] = [];
  each(doc, (n) => {
    if (n.type === "heading") found.push({ level: Number(n.attrs?.level ?? 1), text: textOf(n).trim() });
  });
  return found;
}

/** Where the doc's pictures are in the bucket. */
export function picturePaths(doc: DocNode): string[] {
  const paths: string[] = [];
  each(doc, (n) => {
    const path = n.attrs?.path;
    if (n.type === "image" && typeof path === "string" && PICTURE_PATH.test(path)) paths.push(path);
  });
  return paths;
}
