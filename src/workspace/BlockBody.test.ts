import { describe, expect, it } from "vitest";
import { webAddress } from "./BlockBody";

describe("a web address", () => {
  it("is one with or without https in front", () => {
    expect(webAddress(" docs.google.com/document/d/1 ")).toBe("https://docs.google.com/document/d/1");
    expect(webAddress("http://lse.ac.uk")).toBe("http://lse.ac.uk/");
  });

  it("is nothing else: teammates and staff press it", () => {
    for (const bad of ["", "glue", "two words.com", "javascript:alert(1)", "data:text/html,hi", "mailto:a@b.co", "file:///etc/passwd", `a.co/${"x".repeat(2000)}`]) {
      expect(webAddress(bad)).toBeNull();
    }
  });
});

describe("a link", () => {
  it("opens in place when it is a Google Doc, and is named for its site otherwise", async () => {
    const { isGoogleDoc, linkTitle } = await import("./BlockBody");
    expect(isGoogleDoc("https://docs.google.com/document/d/1/edit")).toBe(true);
    expect(isGoogleDoc("https://docs.google.com.evil.example/document")).toBe(false);
    expect(isGoogleDoc("http://docs.google.com/document/d/1")).toBe(false);
    expect(linkTitle("https://docs.google.com/document/d/1/edit")).toBe("Google Doc");
    expect(linkTitle("https://www.lse.ac.uk/study")).toBe("lse.ac.uk");
  });
});
