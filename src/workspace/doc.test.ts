import { describe, expect, it } from "vitest";
import { docText, firstLine, outline, picturePaths, readDoc, wordCount } from "./doc";

const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

describe("a doc", () => {
  it("written as plain text reads as a paragraph a line", () => {
    expect(readDoc("One\n\nTwo")).toEqual({ type: "doc", content: [p("One"), { type: "paragraph" }, p("Two")] });
    expect(readDoc("{not a doc").content).toEqual([p("{not a doc")]);
    expect(readDoc('{"type":"other"}').content).toEqual([p('{"type":"other"}')]);
  });

  it("kept as a document reads as it was", () => {
    const doc = { type: "doc", content: [p("Hello")] };
    expect(readDoc(JSON.stringify(doc))).toEqual(doc);
  });

  it("says its text, its words, its first line and its headings", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "paragraph" },
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Plan " }, { type: "text", text: "A" }] },
        p("three little words"),
        { type: "bulletList", content: [{ type: "listItem", content: [p("item")] }] },
        { type: "heading", attrs: { level: 2 } },
      ],
    };
    expect(docText(doc)).toBe("\nPlan A\nthree little words\nitem\n");
    expect(wordCount(docText(doc))).toBe(6);
    expect(firstLine(doc)).toBe("Plan A");
    expect(outline(doc)).toEqual([
      { level: 1, text: "Plan A" },
      { level: 2, text: "" },
    ]);
  });

  it("only names pictures that are in the bucket", () => {
    const path = "11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg";
    const doc = {
      type: "doc",
      content: [
        { type: "image", attrs: { path } },
        { type: "image", attrs: { path: "../other/thing.jpg" } },
        { type: "image", attrs: { src: "https://elsewhere.example/x.png" } },
      ],
    };
    expect(picturePaths(doc)).toEqual([path]);
  });
});
