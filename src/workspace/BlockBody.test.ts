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
