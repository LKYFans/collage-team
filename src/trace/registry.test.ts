// Adding a kind means one row in registry.ts. These tests fail if the row is
// incomplete, so a new kind can't ship without a label a person can read.
import { describe, expect, it } from "vitest";
import {
  CAPTURE_SOURCE_LABEL,
  CAPTURE_SOURCES,
  DELIVERABLE_INFO,
  DELIVERABLE_TYPES,
  ENTRY_KIND_INFO,
  ENTRY_KINDS,
} from "./registry";

const HEX = /^#[0-9a-f]{6}$/i;

describe("trace registries", () => {
  it("every entry kind has a plain label and both colours", () => {
    for (const k of ENTRY_KINDS) {
      const info = ENTRY_KIND_INFO[k];
      expect(info.label.trim(), k).not.toBe("");
      expect(info.fg, k).toMatch(HEX);
      expect(info.bg, k).toMatch(HEX);
    }
    expect(Object.keys(ENTRY_KIND_INFO).sort()).toEqual([...ENTRY_KINDS].sort());
  });
  it("every deliverable type has a label", () => {
    for (const d of DELIVERABLE_TYPES) expect(DELIVERABLE_INFO[d].label.trim(), d).not.toBe("");
    expect(Object.keys(DELIVERABLE_INFO).sort()).toEqual([...DELIVERABLE_TYPES].sort());
  });
  it("every capture path has a label", () => {
    for (const c of CAPTURE_SOURCES) expect(CAPTURE_SOURCE_LABEL[c].trim(), c).not.toBe("");
  });
});
