// The engine is a read-only copy of collage-trace's. A hand edit here would
// fork the logic from the evals that check it, so it fails this test. Change it
// in collage-trace and re-run scripts/sync-trace-engine.mjs instead.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "./MANIFEST.json";

describe("synced engine", () => {
  it("matches MANIFEST.json byte for byte", () => {
    for (const [file, sha] of Object.entries(manifest.files)) {
      const text = readFileSync(join("src/trace/engine", file), "utf8");
      expect(createHash("sha256").update(text).digest("hex"), `${file} was edited by hand`).toBe(sha);
    }
  });
});
