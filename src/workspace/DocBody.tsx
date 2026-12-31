"use client";

// A doc on a canvas: a rich-text editor over the document doc.ts describes.
//
// In its box it has a short toolbar. Full screen it is a page on a desk, with
// the whole toolbar, an outline of its headings, a word count and a download.
// Without `onText` it is somebody else's, or a moment in a replay: the same
// page, not to be changed.
//
// A picture is kept in a bucket (0080) and the doc holds only where. The page
// asks for a link to show it with; nothing else is ever loaded as a picture.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Highlight } from "@tiptap/extension-highlight";
import { Image } from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { TextAlign } from "@tiptap/extension-text-align";
import { Color, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type Editor, type NodeViewProps } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { RESIGN_MS } from "@/checkins/storage";
import { webAddress } from "./BlockBody";
import { addDocPicture, signDocPictures } from "./data";
import { MOST_DOC, PICTURE_PATH, docText, firstLine, outline, readDoc, wordCount, type DocNode } from "./doc";
import { WIcon, type IconName } from "./icons";
import { Dialog, Menu, plural, type MenuItem } from "./ui";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

// ------------------------------------------------------------ pictures

/** The widest a picture is kept. */
const PICTURE_WIDTH = 1200;

/** Links to pictures, by where each is, and when each was made. */
const links = new Map<string, { url: string; at: number }>();
let asking: { paths: Set<string>; done: Promise<void> } | null = null;

/** A link to show a picture with. Asked for together with every other one wanted this moment. */
function linkTo(path: string): Promise<string | null> {
  const have = links.get(path);
  if (have && Date.now() - have.at < RESIGN_MS) return Promise.resolve(have.url);
  if (!asking) {
    const batch = { paths: new Set<string>(), done: Promise.resolve() };
    batch.done = new Promise<void>((resolve) => setTimeout(resolve, 0)).then(async () => {
      asking = null;
      const urls = await signDocPictures([...batch.paths]).catch(() => new Map<string, string>());
      for (const [p, url] of urls) links.set(p, { url, at: Date.now() });
    });
    asking = batch;
  }
  asking.paths.add(path);
  return asking.done.then(() => links.get(path)?.url ?? null);
}

function PictureView({ node, selected }: NodeViewProps) {
  const path = typeof node.attrs.path === "string" && PICTURE_PATH.test(node.attrs.path) ? node.attrs.path : null;
  const [url, setUrl] = useState<string | null>(path ? (links.get(path)?.url ?? null) : null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    const read = () => void linkTo(path).then((u) => alive && setUrl(u));
    read();
    const again = setInterval(read, RESIGN_MS);
    return () => {
      alive = false;
      clearInterval(again);
    };
  }, [path]);
  return (
    <NodeViewWrapper className={`wk-pic${selected ? " on" : ""}`}>
      {url ? <img src={url} alt={String(node.attrs.alt ?? "Picture")} draggable={false} /> : <span>Picture</span>}
    </NodeViewWrapper>
  );
}

/** A picture in a doc: where it is in the bucket, never an address on the web. */
const Picture = Image.extend({
  addAttributes() {
    return {
      path: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute("data-path"),
        renderHTML: (attrs: { path?: string | null }) => (attrs.path ? { "data-path": attrs.path } : {}),
      },
      alt: { default: null },
    };
  },
  // A picture has no address of its own, so one cut or copied inside a doc is known by its path.
  parseHTML() {
    return [{ tag: "img[data-path]", getAttrs: (el: HTMLElement) => (PICTURE_PATH.test(el.getAttribute("data-path") ?? "") ? null : false) }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PictureView);
  },
});

/** Whether what is pasted or dropped carries words, and not only files. */
export function hasText(data: DataTransfer | null | undefined): boolean {
  return !!data && ["text/html", "text/plain"].some((kind) => data.getData(kind).trim() !== "");
}

/** The picture no wider than PICTURE_WIDTH, as a JPEG; a PNG stays one, for its see-through parts. */
async function shrink(file: Blob): Promise<Blob> {
  const drawn = await createImageBitmap(file);
  const by = Math.min(1, PICTURE_WIDTH / drawn.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(drawn.width * by));
  canvas.height = Math.max(1, Math.round(drawn.height * by));
  canvas.getContext("2d")!.drawImage(drawn, 0, 0, canvas.width, canvas.height);
  drawn.close();
  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("That picture couldn’t be read"))), type, 0.85),
  );
}

// ---------------------------------------------------------- the editor

const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, protocols: ["http", "https", "mailto"], defaultProtocol: "https" },
  }),
  TextStyle,
  Color,
  FontSize,
  Highlight.configure({ multicolor: true }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: false } }),
  Picture,
];

/** A doc to read: somebody else's, or as it was at a moment in a replay. */
export function DocRead({ body, title = "Doc" }: { body: string; workspaceId?: string; title?: string }) {
  const editor = useEditor({ extensions, content: readDoc(body), editable: false, immediatelyRender: false });
  const shown = useRef(body);
  useEffect(() => {
    if (!editor || shown.current === body) return;
    shown.current = body;
    editor.commands.setContent(readDoc(body), { emitUpdate: false });
  }, [editor, body]);
  return (
    <div className="wk-doc">
      <div className="wk-page" data-scrolls>
        <EditorContent editor={editor} aria-label={`Text of ${title}`} />
      </div>
    </div>
  );
}

const STYLES = [
  { value: "p", label: "Normal text" },
  { value: "h1", label: "Title" },
  { value: "h2", label: "Heading" },
  { value: "h3", label: "Subheading" },
  { value: "quote", label: "Quote" },
] as const;
type Style = (typeof STYLES)[number]["value"];

const SIZES = ["14", "16", "18", "20", "24", "28", "36"];

const swatch = (colour: string) => <span className="wk-swatch" style={{ background: colour }} />;
const INKS: MenuItem<string>[] = [
  { value: "", label: "Default", before: swatch("#1f1f1f") },
  { value: "#002341", label: "Navy", before: swatch("#002341") },
  { value: "#b42318", label: "Red", before: swatch("#b42318") },
  { value: "#067647", label: "Green", before: swatch("#067647") },
  { value: "#175cd3", label: "Blue", before: swatch("#175cd3") },
  { value: "#6941c6", label: "Purple", before: swatch("#6941c6") },
];
const MARKERS: MenuItem<string>[] = [
  { value: "", label: "None", before: swatch("#ffffff") },
  { value: "#fef08a", label: "Yellow", before: swatch("#fef08a") },
  { value: "#bbf7d0", label: "Green", before: swatch("#bbf7d0") },
  { value: "#bfdbfe", label: "Blue", before: swatch("#bfdbfe") },
  { value: "#fbcfe8", label: "Pink", before: swatch("#fbcfe8") },
];

const TABLE = [
  { value: "new", label: "Insert table" },
  null,
  { value: "rowAfter", label: "Add row below" },
  { value: "colAfter", label: "Add column to the right" },
  { value: "rowDel", label: "Delete row" },
  { value: "colDel", label: "Delete column" },
  { value: "del", label: "Delete table" },
] as const;

const DOWNLOADS = [
  { value: "word", label: "Word document" },
  { value: "text", label: "Plain text" },
] as const;

function save(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The doc as a page Word opens, its pictures inside it. */
async function wordFile(editor: Editor, title: string): Promise<Blob> {
  const page = new DOMParser().parseFromString(editor.getHTML(), "text/html");
  for (const img of page.querySelectorAll("img")) {
    const path = img.getAttribute("data-path") ?? "";
    const url = PICTURE_PATH.test(path) ? await linkTo(path) : null;
    const data = url
      ? await fetch(url)
          .then((r) => r.blob())
          .then(
            (b) =>
              new Promise<string | null>((resolve) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => resolve(null);
                reader.readAsDataURL(b);
              }),
          )
          .catch(() => null)
      : null;
    if (data) img.setAttribute("src", data);
    else img.remove();
  }
  const html = `<html><head><meta charset="utf-8"><title>${escape(title)}</title></head><body>${page.body.innerHTML}</body></html>`;
  return new Blob(["\ufeff", html], { type: "application/msword" });
}

type Open = { menu: "style" | "size" | "ink" | "marker" | "table" | "download"; anchor: HTMLElement } | null;

export function DocBody({
  block,
  fresh,
  full,
  workspaceId,
  onText,
  onTitle,
}: {
  block: { id: string; title: string; body: string };
  fresh: boolean;
  full: boolean;
  workspaceId: string;
  onText: (body: string) => void;
  /** The doc has no name of its own yet: call it by its first line. */
  onTitle?: (title: string) => void;
}) {
  /** The body the page shows now: what was last read into it or sent from it. */
  const shown = useRef(block.body);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = useRef(onText);
  send.current = onText;
  const name = useRef({ title: block.title, onTitle });
  name.current = { title: block.title, onTitle };

  const addPictures = useRef<(files: File[]) => void>(() => undefined);

  const editor = useEditor({
    extensions,
    content: readDoc(block.body),
    autofocus: fresh,
    immediatelyRender: false,
    editorProps: {
      attributes: { "aria-label": `Text of ${block.title}`, role: "textbox", "aria-multiline": "true" },
      handlePaste: (_view, event) => {
        // Word and Excel put a picture of the text beside the text: the text is what was meant.
        if (hasText(event.clipboardData)) return false;
        const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        addPictures.current(files);
        return true;
      },
      handleDrop: (_view, event) => {
        if (hasText(event.dataTransfer)) return false;
        const files = [...(event.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        event.preventDefault();
        addPictures.current(files);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => {
      const body = JSON.stringify(e.getJSON());
      if (body === shown.current) return;
      if (body.length > MOST_DOC) return setError("This doc is full. Take something out before you add more.");
      setError(null);
      shown.current = body;
      send.current(body);
    },
    onBlur: ({ editor: e }) => {
      const { title, onTitle: call } = name.current;
      const first = firstLine(e.getJSON() as DocNode).slice(0, 60).trim();
      if (call && title === "Untitled doc" && first) call(first);
    },
  });

  // Changed somewhere else: another tab of theirs.
  useEffect(() => {
    if (!editor || block.body === shown.current) return;
    shown.current = block.body;
    editor.commands.setContent(readDoc(block.body), { emitUpdate: false });
  }, [editor, block.body]);

  addPictures.current = (files) => {
    if (!editor) return;
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        for (const file of files) {
          const path = await addDocPicture(workspaceId, await shrink(file));
          editor.chain().focus().insertContent({ type: "image", attrs: { path } }).run();
        }
      } catch (e) {
        setError(messageOf(e));
      }
      setBusy(false);
    })();
  };

  const doc = editor?.getJSON() as DocNode | undefined;
  const heads = useMemo(() => (doc && full ? outline(doc) : []), [doc, full]);
  const words = doc && full ? wordCount(docText(doc)) : 0;

  const picker = useRef<HTMLInputElement>(null);
  const askLink = useCallback(() => {
    if (editor) setLinking(String(editor.getAttributes("link").href ?? ""));
  }, [editor]);

  if (!editor) return <div className="wk-doc" />;

  const style: Style = editor.isActive("heading", { level: 1 })
    ? "h1"
    : editor.isActive("heading", { level: 2 })
      ? "h2"
      : editor.isActive("heading", { level: 3 })
        ? "h3"
        : editor.isActive("blockquote")
          ? "quote"
          : "p";
  const setStyle = (to: Style) => {
    const c = editor.chain().focus();
    if (editor.isActive("blockquote")) c.lift("blockquote");
    if (to === "quote") c.setParagraph().setBlockquote().run();
    else if (to === "p") c.setParagraph().run();
    else c.setHeading({ level: Number(to[1]) as 1 | 2 | 3 }).run();
  };
  const size = String(editor.getAttributes("textStyle").fontSize ?? "16px").replace("px", "");

  const tool = (label: string, icon: IconName, run: () => void, on = false, able = true) => (
    <button
      type="button"
      className="wk-ib"
      aria-label={label}
      data-tip={label}
      data-at="below"
      aria-pressed={on || undefined}
      disabled={!able}
      // The page keeps its selection.
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      <WIcon name={icon} />
    </button>
  );
  const drop = (menu: NonNullable<Open>["menu"], label: string, shown_: React.ReactNode, icon?: IconName) => (
    <button
      type="button"
      className={icon ? "wk-ib" : "wk-pick"}
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open?.menu === menu}
      data-tip={icon ? label : undefined}
      data-at="below"
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => setOpen(open?.menu === menu ? null : { menu, anchor: e.currentTarget })}
    >
      {icon ? <WIcon name={icon} /> : shown_}
      {icon ? null : <WIcon name="ExpandMore" />}
    </button>
  );
  const chain = () => editor.chain().focus();
  const inList = editor.isActive("taskItem") ? "taskItem" : "listItem";

  const styleMenu = drop("style", "Text style", STYLES.find((s) => s.value === style)!.label);
  const marks = (
    <>
      {tool("Bold", "FormatBold", () => chain().toggleBold().run(), editor.isActive("bold"))}
      {tool("Italic", "FormatItalic", () => chain().toggleItalic().run(), editor.isActive("italic"))}
      {tool("Underline", "FormatUnderlined", () => chain().toggleUnderline().run(), editor.isActive("underline"))}
    </>
  );
  const bullets = tool("Bulleted list", "FormatListBulleted", () => chain().toggleBulletList().run(), editor.isActive("bulletList"));
  const checks = tool("Checklist", "Checklist", () => chain().toggleTaskList().run(), editor.isActive("taskList"));
  const link = tool("Link", "Link", askLink, editor.isActive("link"));

  return (
    <div
      className={`wk-doc${full ? " full" : ""}`}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          askLink();
        }
      }}
    >
      <div className="wk-docbar" role="toolbar" aria-label="Formatting">
        {full ? (
          <>
            {tool("Undo typing", "Undo", () => chain().undo().run(), false, editor.can().undo())}
            {tool("Redo typing", "Redo", () => chain().redo().run(), false, editor.can().redo())}
            <i />
            {styleMenu}
            {drop("size", "Text size", size)}
            <i />
            {marks}
            {tool("Strikethrough", "StrikethroughS", () => chain().toggleStrike().run(), editor.isActive("strike"))}
            {drop("ink", "Text colour", null, "FormatColorText")}
            {drop("marker", "Highlight", null, "BorderColor")}
            <i />
            {link}
            {tool("Picture", "Image", () => picker.current?.click(), false, !busy)}
            {drop("table", "Table", null, "TableChart")}
            <i />
            {tool("Align left", "FormatAlignLeft", () => chain().setTextAlign("left").run(), editor.isActive({ textAlign: "left" }))}
            {tool("Align centre", "FormatAlignCenter", () => chain().setTextAlign("center").run(), editor.isActive({ textAlign: "center" }))}
            {tool("Align right", "FormatAlignRight", () => chain().setTextAlign("right").run(), editor.isActive({ textAlign: "right" }))}
            <i />
            {bullets}
            {tool("Numbered list", "FormatListNumbered", () => chain().toggleOrderedList().run(), editor.isActive("orderedList"))}
            {checks}
            {tool("Indent less", "FormatIndentDecrease", () => chain().liftListItem(inList).run(), false, editor.can().liftListItem(inList))}
            {tool("Indent more", "FormatIndentIncrease", () => chain().sinkListItem(inList).run(), false, editor.can().sinkListItem(inList))}
            <i />
            {tool("Clear formatting", "FormatClear", () => chain().unsetAllMarks().clearNodes().run())}
            <span className="wk-grow" />
            <output aria-label="Word count">{plural(words, "word")}</output>
            <button
              type="button"
              className="wk-b"
              aria-haspopup="menu"
              aria-expanded={open?.menu === "download"}
              onClick={(e) => setOpen(open?.menu === "download" ? null : { menu: "download", anchor: e.currentTarget })}
            >
              <WIcon name="FileDownload" /> Download
            </button>
            <input
              ref={picker}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              hidden
              aria-label="Choose a picture"
              onChange={(e) => {
                addPictures.current([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </>
        ) : (
          <>
            {styleMenu}
            <i />
            {marks}
            <i />
            {bullets}
            {checks}
            {link}
          </>
        )}
      </div>
      {error ? (
        <div className="wk-err" role="alert">
          {error}
        </div>
      ) : null}
      <div className="wk-desk">
        {full ? (
          <nav className="wk-outline" aria-label="Outline">
            <h3>Outline</h3>
            {heads.some((h) => h.text) ? (
              heads.map((h, i) =>
                h.text ? (
                  <button
                    key={i}
                    type="button"
                    className={`l${h.level}`}
                    onClick={() => editor.view.dom.querySelectorAll("h1, h2, h3")[i]?.scrollIntoView({ block: "start", behavior: "smooth" })}
                  >
                    {h.text}
                  </button>
                ) : null,
              )
            ) : (
              <p>Headings you add appear here.</p>
            )}
          </nav>
        ) : null}
        <div className="wk-page" data-scrolls>
          <EditorContent editor={editor} />
        </div>
      </div>

      {open?.menu === "style" ? (
        <Menu anchor={open.anchor} label="Text style" items={[...STYLES]} picked={style} onPick={setStyle} onClose={() => setOpen(null)} />
      ) : open?.menu === "size" ? (
        <Menu
          anchor={open.anchor}
          label="Text size"
          items={SIZES.map((s) => ({ value: s, label: s }))}
          picked={size}
          onPick={(s) => chain().setFontSize(`${s}px`).run()}
          onClose={() => setOpen(null)}
        />
      ) : open?.menu === "ink" ? (
        <Menu
          anchor={open.anchor}
          label="Text colour"
          items={INKS}
          picked={String(editor.getAttributes("textStyle").color ?? "")}
          onPick={(c) => (c ? chain().setColor(c).run() : chain().unsetColor().run())}
          onClose={() => setOpen(null)}
        />
      ) : open?.menu === "marker" ? (
        <Menu
          anchor={open.anchor}
          label="Highlight"
          items={MARKERS}
          picked={String(editor.getAttributes("highlight").color ?? "")}
          onPick={(c) => (c ? chain().setHighlight({ color: c }).run() : chain().unsetHighlight().run())}
          onClose={() => setOpen(null)}
        />
      ) : open?.menu === "table" ? (
        <Menu
          anchor={open.anchor}
          label="Table"
          items={editor.isActive("table") ? [...TABLE] : [TABLE[0]]}
          onPick={(what) => {
            const c = chain();
            if (what === "new") c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
            else if (what === "rowAfter") c.addRowAfter().run();
            else if (what === "colAfter") c.addColumnAfter().run();
            else if (what === "rowDel") c.deleteRow().run();
            else if (what === "colDel") c.deleteColumn().run();
            else c.deleteTable().run();
          }}
          onClose={() => setOpen(null)}
        />
      ) : open?.menu === "download" ? (
        <Menu
          anchor={open.anchor}
          label="Download"
          items={[...DOWNLOADS]}
          onPick={(as) => {
            const file = block.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Doc";
            if (as === "text") save(`${file}.txt`, new Blob([docText(editor.getJSON() as DocNode)], { type: "text/plain;charset=utf-8" }));
            else void wordFile(editor, block.title).then((blob) => save(`${file}.doc`, blob));
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}

      {linking !== null ? (
        <LinkTo
          was={linking}
          onClose={() => setLinking(null)}
          onLink={(url) => {
            setLinking(null);
            if (url) chain().extendMarkRange("link").setLink({ href: url }).run();
            else chain().extendMarkRange("link").unsetLink().run();
          }}
        />
      ) : null}
    </div>
  );
}

function LinkTo({ was, onLink, onClose }: { was: string; onLink: (url: string | null) => void; onClose: () => void }) {
  const [bad, setBad] = useState(false);
  return (
    <Dialog title={was ? "Change the link" : "Add a link"} icon="Link" onClose={onClose}>
      <form
        className="wk-form"
        onSubmit={(e) => {
          e.preventDefault();
          const url = webAddress(String(new FormData(e.currentTarget).get("url") ?? ""));
          if (url) onLink(url);
          else setBad(true);
        }}
      >
        <label className="wk-lab" htmlFor="wk-doc-link">
          Link to
        </label>
        <input id="wk-doc-link" name="url" className="wk-f" inputMode="url" autoComplete="off" defaultValue={was} autoFocus aria-invalid={bad} />
        {bad ? (
          <div className="wk-err" role="alert">
            Paste a full link, such as https://example.org
          </div>
        ) : null}
        <div className="wk-row">
          {was ? (
            <button type="button" className="wk-b" onClick={() => onLink(null)}>
              Remove link
            </button>
          ) : null}
          <button type="button" className="wk-b" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="wk-b p">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
