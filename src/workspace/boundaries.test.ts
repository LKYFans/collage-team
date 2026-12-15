// The Workspace's screens see the board through @/workspace, never a table or
// an adapter, so moving where boards are kept changes one file, not screens.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCREEN_ROOTS = ["src/student/workspace", "src/faculty/workspace", "src/workspace-ui"];
const FORBIDDEN = [
  /from\s+["']@supabase\//,
  /from\s+["']@\/lib\/supabaseClient["']/,
  /from\s+["']@\/workspace\/(fixture|supabase|board|data)["']/,
  /from\s+["']@\/trace\/supabase\/.*["']/,
];

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p) ? [p] : [];
  });
}

describe("[W1] Workspace module boundaries", () => {
  it("screens import only from @/workspace", () => {
    const all = SCREEN_ROOTS.flatMap(files);
    expect(all.length).toBeGreaterThan(0);
    const hits = all.flatMap((f) => {
      const src = readFileSync(f, "utf8");
      return FORBIDDEN.filter((re) => re.test(src)).map((re) => `${f} matches ${re}`);
    });
    expect(hits).toEqual([]);
  });
});
