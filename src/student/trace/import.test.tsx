// "Add chats from claude.ai": the model and the screen, on the fixture capture
// and Bilal's demo export (./testing/demoExport.ts). What Collage adds on its
// own, what it leaves out, and what never leaves the browser.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TraceAccessError, importedChatOf, parseClaudeExport, type CaptureState, type StudentCapture } from "@/trace";
import { fixtureStore, type RawStore } from "@/trace/fixture";
import { createFixtureTraceData } from "@/trace/fixtureAdapter";
import { createFixtureCapture } from "@/trace/fixtureCapture";
import { addedSummary, addedTitles, grouped, guessTeamProject, reviewExport, reviewSummary, savePlan } from "./importModel";
import { DEMO, DEMO_EXPORT_FILE_NAME, DEMO_TEAM_PROJECT, demoExportZip, earlierExportZip } from "./testing/demoExport";
import { TraceImport } from "./TraceImport";

const demo = () => parseClaudeExport(demoExportZip(), DEMO_EXPORT_FILE_NAME).conversations;
const NOTHING: CaptureState = { recorded: [], excluded: [] };
const BILAL = { role: "student" as const, personId: "ba" };

/** Bilal's record with last week's export on it. */
async function lastWeek(store: RawStore = fixtureStore()) {
  const capture = createFixtureCapture(BILAL, { store });
  await capture.includeChats("export_upload", parseClaudeExport(earlierExportZip(), "e.zip").conversations.map(importedChatOf));
  return { store, capture };
}

describe("the review", () => {
  it("sorts a first export: new chats, one that needs a look, an empty one skipped", async () => {
    const rows = await reviewExport(demo(), NOTHING, null);
    const r = grouped(rows);
    expect(r.fresh.map((x) => x.id).sort()).toEqual(
      [DEMO.zendesk, DEMO.dossier, DEMO.interview, DEMO.fin, DEMO.redteam, DEMO.lisbon, DEMO.visa, DEMO.dissertation].sort(),
    );
    expect(r.needsLook.map((x) => [x.id, x.refusedFor])).toEqual([[DEMO.whiteboard, "no_text"]]);
    expect([r.updates.length, r.unchanged, r.empty]).toEqual([0, 0, 1]);
    expect(reviewSummary(r, rows.length)).toBe("10 chats in this export: 8 new chats, 1 that needs a look, 1 empty chat skipped.");
  });

  it("ticks what looks like group work; personal and other work start unticked", async () => {
    const ticked = (await reviewExport(demo(), NOTHING, DEMO_TEAM_PROJECT)).filter((r) => r.ticked).map((r) => r.id);
    expect(ticked.sort()).toEqual([DEMO.zendesk, DEMO.dossier, DEMO.interview, DEMO.fin, DEMO.redteam].sort());
    const visa = (await reviewExport(demo(), NOTHING, null)).find((r) => r.id === DEMO.visa)!;
    expect(visa.suggestion?.label).toBe("personal");
  });

  it("on a re-upload, finds what grew, what reads differently and what is unchanged", async () => {
    const { capture } = await lastWeek();
    const rows = await reviewExport(demo(), await capture.captureState(), DEMO_TEAM_PROJECT);
    const r = grouped(rows);
    expect(r.updates.map((x) => [x.id, x.outcome, x.newCount, x.changedCount, x.ticked])).toEqual([
      [DEMO.zendesk, "grew", 2, 0, true],
      [DEMO.interview, "changed", 0, 1, true],
    ]);
    expect(r.unchanged).toBe(1);
    expect(r.fresh.map((x) => x.id)).not.toContain(DEMO.dossier);
  });

  it("saving sends the ticked chats, and only the ids of new chats left unticked", async () => {
    const rows = await reviewExport(demo(), NOTHING, DEMO_TEAM_PROJECT);
    const plan = savePlan(rows);
    expect(plan.include.map((c) => c.claudeConversationId).sort()).toEqual([DEMO.zendesk, DEMO.dossier, DEMO.interview, DEMO.fin, DEMO.redteam].sort());
    expect(plan.exclude.sort()).toEqual([DEMO.lisbon, DEMO.visa, DEMO.dissertation].sort());
  });

  it("a chat said no to before starts unticked and isn't said no to twice", async () => {
    const rows = await reviewExport(demo(), { recorded: [], excluded: [DEMO.fin] }, DEMO_TEAM_PROJECT);
    const fin = rows.find((r) => r.id === DEMO.fin)!;
    expect([fin.saidNoBefore, fin.ticked]).toEqual([true, false]);
    expect(savePlan(rows).exclude).not.toContain(DEMO.fin);
  });

  it("finds the team's Claude Project in an export by its name, and only when there is one", () => {
    const p = (id: string, name: string) => ({ claude_project_id: id, name });
    expect(guessTeamProject([p("a", "MG486 Team Alpha: Zendesk"), p("b", "Recipes")])).toBe("a");
    expect(guessTeamProject([p("a", "Team Alpha"), p("b", "MG486 reading notes")])).toBeNull();
    expect(guessTeamProject([p("b", "Recipes")])).toBeNull();
  });

  it("says what Collage added and what it left out, in plain words", async () => {
    const rows = await reviewExport(demo(), NOTHING, DEMO_TEAM_PROJECT);
    const r = (id: string, outcome: "new" | "grew" | "changed" | "refused", added: number) => ({ claudeConversationId: id, chatId: "c", outcome, added, changed: 0 });
    const results = [r(DEMO.zendesk, "new", 3), r(DEMO.fin, "new", 2), r(DEMO.interview, "grew", 2)];
    expect(addedSummary(results, rows, "export_upload")).toBe(
      "Added 2 chats about your group project to your record. Added 2 new messages to 1 chat already on it. Left out 3 chats: 1 looks personal and 2 aren’t about the project. They never left your computer.",
    );
    expect(addedTitles(results, rows).sort()).toEqual(["Intercom Fin vs Zendesk pricing", "Interview questions for a support lead", "Zendesk: seat vs resolution pricing"]);
    expect(addedSummary([], [], "capture_extension")).toBe("Nothing new to add.");
  });
});

// ------------------------------------------------------------------ screen

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function render(ui: React.ReactElement) {
  await act(async () => root.render(ui));
  await settle();
}
const text = () => host.textContent ?? "";
const button = (label: string) => {
  const b = [...host.querySelectorAll("button")].find((x) => x.textContent?.trim() === label);
  expect(b, `button ${label}`).toBeTruthy();
  return b!;
};
async function click(el: Element) {
  await act(async () => (el as HTMLElement).click());
  await settle();
}
async function upload(bytes: Uint8Array, name = DEMO_EXPORT_FILE_NAME) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File([bytes.slice()], name, { type: "application/zip" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await settle();
}

function screen(capture: StudentCapture, onOpenChats = vi.fn()) {
  return render(<TraceImport capture={capture} onOpenChats={onOpenChats} onBack={vi.fn()} />);
}

describe("Add chats from claude.ai", () => {
  it("says how to get the export, and that Collage adds only the chats about the project", async () => {
    await screen(createFixtureCapture(BILAL));
    expect(text()).toContain("In claude.ai, open Settings, then Privacy, and choose Export data.");
    expect(host.querySelector('[data-testid="import-how"]')?.textContent).toContain(
      "Collage knows your course brief, what your instructor wrote about the project and your team’s Claude Project, so it adds only the chats about your group project.",
    );
    expect(text()).toContain("Collage sends only the chats about your group project; the rest never leave your computer.");
  });

  it("adds the chats about the project on its own: nothing to tick, and the others' words never reach the record", async () => {
    const store = fixtureStore();
    const capture = createFixtureCapture(BILAL, { store });
    const openChats = vi.fn();
    await screen(capture, openChats);
    await upload(demoExportZip());

    expect(host.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(host.querySelector('[data-testid="import-result"]')?.textContent).toContain(
      "Added 5 chats about your group project to your record. Left out 3 chats: 1 looks personal and 2 aren’t about the project. They never left your computer.",
    );
    expect(text()).toContain("Needs a look");
    expect(text()).toContain("claude.ai’s copy has no text Collage can read");
    const titles = (await createFixtureTraceData(BILAL, { store }).studentChats()).map((c) => c.title);
    expect(titles).toEqual(
      expect.arrayContaining(["Zendesk: seat vs resolution pricing", "Intercom Fin vs Zendesk pricing", "Dossier: Zendesk 10-K risk factors"]),
    );
    expect(titles).not.toContain("Letter for my visa appointment");
    expect(JSON.stringify(store)).not.toContain("student visa appointment");
    expect((await capture.captureState()).excluded.sort()).toEqual([DEMO.lisbon, DEMO.visa, DEMO.dissertation].sort());
    expect(text()).toContain("Choose another file");

    await click(button("See your chats"));
    expect(openChats).toHaveBeenCalled();
  });

  it("a week later: adds only what's new to chats on the record, and never brings back a chat left out before", async () => {
    const { store, capture } = await lastWeek();
    await capture.excludeChats([DEMO.fin]);
    await screen(capture);
    await upload(demoExportZip());
    const result = host.querySelector('[data-testid="import-result"]')?.textContent ?? "";
    expect(result).toContain("Added 2 new messages to 1 chat already on it.");
    expect(result).toContain("1 chat reads differently on claude.ai now; your record keeps what was saved first.");
    const chats = await createFixtureTraceData(BILAL, { store }).studentChats();
    expect(chats.find((c) => c.title === "Zendesk: seat vs resolution pricing")).toMatchObject({ messageCount: 4, captureCount: 2 });
    expect(chats.map((c) => c.title)).not.toContain("Intercom Fin vs Zendesk pricing");
  });

  it("explains a file it can't read", async () => {
    await screen(createFixtureCapture(BILAL));
    await upload(new TextEncoder().encode("not an export"), "notes.txt");
    expect(host.querySelector('[role="alert"]')?.textContent ?? "").not.toBe("");
    expect(host.querySelector('[data-testid="import-summary"]')).toBeNull();
  });

  it("passes on who-can-add refusals as they are", async () => {
    await screen(createFixtureCapture({ role: "staff", personId: "staff1" }));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(new TraceAccessError("Only students add chats to their record.").message);
  });
});
