import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEDGER_KINDS, isAi, readLedgerRow, sayEvent, sayExcerpt, type LedgerRow } from "./ledger";

const row = (over: Partial<LedgerRow>): LedgerRow => ({
  id: 1,
  occurred_at: "2026-10-05T14:01:02.123456+00:00",
  student_id: "ada",
  team_id: "t1",
  team_name: "Team 1",
  block_id: "b1",
  block_title: "Doc 1",
  session_id: "s1",
  kind: "block_moved",
  detail: { x: 1, y: 2 },
  message_id: null,
  ...over,
});
const say = (kind: string, detail: Record<string, unknown> = {}) => sayEvent(readLedgerRow(row({ kind, detail })));

describe("the kinds of row", () => {
  it("are the ones the database takes", () => {
    const dir = join(process.cwd(), "supabase/migrations");
    const lists = readdirSync(dir)
      .sort()
      .flatMap((f) => [
        ...readFileSync(join(dir, f), "utf8").matchAll(
          /add constraint ledger_events_kind_check check \(kind in \(([^)]*)\)\)/g,
        ),
      ]);
    // The last one written is the one in force.
    const inForce = [...lists[lists.length - 1][1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect([...LEDGER_KINDS].sort()).toEqual(inForce.sort());
  });
});

describe("a row in words", () => {
  it("says what was done, and leaves what it was done to for the next column", () => {
    expect(say("block_added", { block: "chat", x: 0, y: 0, w: 400, h: 300 })).toBe("Added to canvas");
    expect(say("block_added", { block: "note", x: 0, y: 0, w: 200, h: 200 })).toBe("Added a note");
    expect(say("block_added", { block: "ink", x: 0, y: 0, w: 20, h: 9, path: "M0 0 L20 9" })).toBe("Drew on the canvas");
    expect(say("block_moved", { x: 5, y: 6 })).toBe("Moved on canvas");
    expect(say("block_removed")).toBe("Removed from canvas");
    expect(say("block_restored", { block: "doc", x: 0, y: 0, w: 400, h: 300 })).toBe("Put back on canvas");
    expect(say("block_renamed", { from: "Doc 1", to: "Report" })).toBe("Renamed from “Doc 1”");
    expect(say("doc_edited", { delta: 1240, chars: 5300 })).toBe("Edited the doc");
    expect(say("note_edited", { delta: -1, chars: 9 })).toBe("Wrote on a note");
  });

  it("says what was copied from whom, and who a canvas was shared with", () => {
    expect(say("block_copied", { block: "doc", x: 0, y: 0, w: 400, h: 300, title: "Report", source: "b9", from: "Bo Diaz" })).toBe("Copied from Bo Diaz");
    expect(say("canvas_shared", { student: "cy", name: "Cy Young" })).toBe("Shared the canvas with Cy Young");
    expect(say("canvas_unshared", { student: "cy", name: "Cy Young" })).toBe("Stopped sharing the canvas with Cy Young");
  });

  it("says what came of sharing a tab", () => {
    expect(say("share_started", { share: "s" })).toBe("Shared a Claude tab");
    expect(say("share_stopped", { share: "s", pictures: 212, seconds: 1560 })).toBe("Stopped sharing the tab");
    expect(say("share_refused", { picked: "monitor" })).toBe("Picked the whole screen to share, so nothing was shared");
    expect(say("share_refused", { picked: "window" })).toContain("Picked a whole window");
  });

  it("opens a prompt with its first words on one line, and says when there are more", () => {
    expect(say("prompt_sent", { excerpt: "What is a lever?", chars: 16 })).toBe("Sent a prompt");
    expect(sayExcerpt({ excerpt: "What is\n a lever?", chars: 17 })).toBe("What is a lever?");
    expect(sayExcerpt({ excerpt: "A rigid", chars: 900 })).toBe("A rigid…");
    // Six characters to Postgres, more to a JS string: nothing was cut.
    expect(sayExcerpt({ excerpt: "👩‍🔬 hi", chars: 6 })).toBe("👩‍🔬 hi");
  });

  it("counts a prompt and a reply as AI use, and nothing else", () => {
    const of = (kind: string, detail: Record<string, unknown>) => isAi(readLedgerRow(row({ kind, detail })));
    expect(of("prompt_sent", { excerpt: "Hi", chars: 2 })).toBe(true);
    expect(of("ai_replied", { excerpt: "Yo", chars: 2, model: "m" })).toBe(true);
    expect(of("doc_edited", { delta: 1, chars: 1 })).toBe(false);
  });
});

describe("a row this build can't read", () => {
  it("is kept and says so, whether it's the kind or the detail", () => {
    expect(say("block_exploded")).toBe("Did something this page can't describe (block_exploded)");
    expect(say("doc_edited", { delta: "lots" })).toBe("Did something this page can't describe (doc_edited)");
    expect(say("block_added", { block: "video", x: 0, y: 0, w: 1, h: 1 })).toContain("can't describe");
    expect(say("constructor")).toContain("can't describe");
  });
});
