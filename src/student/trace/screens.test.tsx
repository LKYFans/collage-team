// The student Trace screens on the fixture adapter: what Bilal sees, what he
// can do, and what never reaches the page (redacted and excluded text).

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecordError, TraceAccessError, type StudentProgressView, type TraceData } from "@/trace";
import { SENTINELS, fixtureStore } from "@/trace/fixture";
import { createFixtureTraceData } from "@/trace/fixtureAdapter";
import { createFixtureRecord } from "@/trace/fixtureRecord";
import { createOfflineAssistant } from "./assistant";
import { TraceChats } from "./TraceChats";
import { TraceProgress } from "./TraceProgress";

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
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function render(ui: React.ReactElement) {
  await act(async () => root.render(ui));
  await settle();
}
const buttons = (re: RegExp | string) =>
  [...host.querySelectorAll("button")].filter((b) => (typeof re === "string" ? b.textContent?.trim() === re : re.test(b.textContent ?? "")));
const button = (re: RegExp | string) => {
  const found = buttons(re);
  expect(found.length, `button ${re}`).toBeGreaterThan(0);
  return found[0];
};
async function click(el: Element) {
  await act(async () => (el as HTMLElement).click());
  await settle();
}
const text = () => host.textContent ?? "";
const noSentinels = () => {
  for (const s of SENTINELS) expect(host.innerHTML).not.toContain(s);
};
const timeline = () => host.querySelector('[aria-label="Timeline"]')!;
const row = (title: string) => [...timeline().querySelectorAll<HTMLButtonElement>("button.sv-pg-row")].find((b) => b.textContent?.startsWith(title))!;

const bilal = () => createFixtureTraceData({ role: "student", personId: "ba" });
const progress = (data: Pick<TraceData, "studentProgress"> = bilal(), onOpenChat = vi.fn()) =>
  render(<TraceProgress data={data} assistant={createOfflineAssistant()} onOpenChat={onOpenChat} />);

describe("Progress", () => {
  it("groups the timeline: coming up first, then this week and back", async () => {
    await progress();
    const groups = [...host.querySelectorAll(".sv-pg-group h2")].map((h) => h.textContent);
    expect(groups.slice(0, 3)).toEqual(["Coming up", "This week", "Week 6"]);
    expect(groups.at(-1)).toBe("Week 1");
    expect(text()).toContain("MG486 · Team Alpha");
    expect(text()).toContain("Collage Capture last checked Wed 24 Feb, 07:00");
    noSentinels();
  });

  it("shows what to do next and why on the next milestone", async () => {
    await progress();
    await click(row("Red-team findings"));
    expect(row("Red-team findings").getAttribute("aria-expanded")).toBe("true");
    expect(text()).toContain("Record what the other team found.");
    expect(text()).toContain("Pick a resolution definition, back 2028 or drop it, add week 6.");
  });

  it("opens my own chat; a teammate's chat says only its author can open it", async () => {
    const onOpenChat = vi.fn();
    await progress(bilal(), onOpenChat);
    await click(row("Red-team prep"));
    await click(button("Read the whole chat"));
    expect(onOpenChat).toHaveBeenCalledWith("c6");

    await click(row("Interview notes: three findings"));
    expect(text()).toContain("Only Mei L. can open this chat.");
    expect(buttons("Read the whole chat")).toHaveLength(0);
  });

  it("shows a redacted source as redacted, with nothing of what it said", async () => {
    await progress();
    await click(row("Redacted by Sam O."));
    expect(text()).toContain("Nobody can see what it said");
    expect(buttons(/Ask about this/)).toHaveLength(0);
    noSentinels();
  });

  it("answers 'How am I doing?' on arrival, with entries to open", async () => {
    await progress();
    const log = host.querySelector('[role="log"]')!;
    expect(log.textContent).toContain("How am I doing?");
    expect(log.textContent).toContain("Still open: Red-team findings, due Fri 5 Mar.");
    const chip = [...log.querySelectorAll("button")].find((b) => b.textContent === "Red-team findings")!;
    await click(chip);
    expect(row("Red-team findings").getAttribute("aria-expanded")).toBe("true");
  });

  it("builds the reference list and copies it in Harvard", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await progress();
    await click(button("Bibliography"));
    const list = host.querySelector('[aria-label="Reference list"]')!;
    expect(list.querySelectorAll("li")).toHaveLength(7);
    expect(list.textContent).toContain("1 redacted source is left out.");
    await click(button("Harvard"));
    await click(button("Copy Harvard list"));
    const copied = writeText.mock.calls[0]?.[0] ?? "";
    expect(copied.startsWith("Reference list\n\n")).toBe(true);
    expect(copied).toContain("Goldfarb and Tucker (2019) ‘Digital economics’");
    expect(text()).toContain("Copied to your clipboard.");
    for (const s of SENTINELS) expect(copied).not.toContain(s);
  });

  it("answers 'What's weak?' with entries it can point to", async () => {
    await progress();
    await click(button("What’s weak?"));
    const turns = host.querySelectorAll(".sv-pg-turn");
    const last = turns[turns.length - 1];
    expect(last.textContent).toMatch(/own evidence/);
    expect(last.querySelectorAll("button.sv-pg-chip").length).toBeGreaterThan(0);
    noSentinels();
  });

  it("says when nothing is recorded yet", async () => {
    const v = await bilal().studentProgress();
    const empty: StudentProgressView = { ...v, entries: v.entries.filter((e) => e.kind === "milestone"), insights: [], lastScanAt: null };
    await progress({ studentProgress: async () => empty });
    expect(text()).toContain("Nothing recorded yet.");
    expect(text()).not.toContain("Collage Capture last checked");
  });

  it("explains a failed load and offers to try again", async () => {
    let fail = true;
    const real = bilal();
    await progress({ studentProgress: async () => (fail ? Promise.reject(new Error("network")) : real.studentProgress()) });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Your progress didn't load. Check your connection and try again.");
    fail = false;
    await click(button("Try again"));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(text()).toContain("Coming up");
  });

  it("passes on who-can-see-what refusals as they are, with no retry", async () => {
    await progress({ studentProgress: async () => Promise.reject(new TraceAccessError("You're not on a team yet.")) });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("You're not on a team yet.");
    expect(buttons("Try again")).toHaveLength(0);
  });

  it("shows a loading state first", async () => {
    await act(async () => root.render(<TraceProgress data={{ studentProgress: () => new Promise(() => {}) }} assistant={createOfflineAssistant()} onOpenChat={vi.fn()} />));
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Loading your progress…");
  });
});

describe("Chats", () => {
  const chats = (data: Parameters<typeof TraceChats>[0]["data"] = bilal(), chatId: string | null = null) =>
    render(<TraceChats data={data} chatId={chatId} onPick={vi.fn()} onBack={vi.fn()} />);

  it("lists only my own chats, newest first, and opens the newest", async () => {
    await chats();
    const items = [...host.querySelectorAll(".sv-ch-item .t")].map((t) => t.textContent);
    expect(items[0]).toBe("Red-team prep");
    expect(items).not.toContain("Interview notes: three findings");
    expect(host.querySelector("#tr-chat-title")?.textContent).toBe("Red-team prep");
    expect(text()).toContain("Upload 1 · Mon 22 Feb · Collage Capture · 4 messages");
    expect(text()).toContain("Upload 2 · Tue 23 Feb · Collage Capture · 2 new messages");
    expect(text()).toContain("Redacted by you on Mon 22 Feb.");
    noSentinels();
  });

  it("reads like a claude.ai chat: mine on the right in bubbles, Claude's as text, and who said each one", async () => {
    await chats(bilal(), "c5");
    const mine = host.querySelectorAll(".tu-msg.you");
    const claude = host.querySelectorAll(".tu-msg.claude");
    expect(mine.length).toBeGreaterThan(0);
    expect(claude.length).toBeGreaterThan(0);
    // A screen reader hears who said it before what was said.
    expect(mine[0].textContent).toMatch(/^You said: /);
    expect(claude[0].textContent).toMatch(/^Claude said: /);
    // A record takes no replies: the chat ends with a plain note, not a box to type into.
    expect(host.querySelector(".tu-end")?.textContent).toContain("That’s everything recorded so far.");
    expect(host.querySelector("textarea, input, [contenteditable], [role=textbox]")).toBeNull();
  });

  it("on a narrow screen, folds the list behind a button that closes again once I pick a chat", async () => {
    const onPick = vi.fn();
    await render(<TraceChats data={bilal()} chatId={null} onPick={onPick} onBack={vi.fn()} />);
    const toggle = host.querySelector<HTMLButtonElement>(".sv-ch-listtoggle")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe("tr-chat-list");
    expect(toggle.textContent).toMatch(/All your chats \(\d+\)/);
    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("#tr-chat-list")?.classList.contains("open")).toBe(true);
    await click([...host.querySelectorAll(".sv-ch-item")].find((b) => b.textContent?.startsWith("Stress-testing the claim"))!);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("won't open a teammate's chat", async () => {
    await chats(bilal(), "cm1");
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/isn’t one of yours/);
    expect(text()).not.toContain("support lead interview. Pull out");
  });

  it("redacts a message only after I confirm, and says what the teaching team will see", async () => {
    const data = bilal();
    const redact = vi.spyOn(data, "redactMessage");
    await chats(data, "c5");
    const msg = "Play devil's advocate. What's the strongest case against our claim?";
    expect(text()).toContain(msg);

    await click(host.querySelector('button[aria-label^="Redact your message"]')!);
    const confirm = host.querySelector('[aria-label="Confirm redaction"]')!;
    expect(confirm.textContent).toContain("You can’t undo this. Your teaching team will see that a message was here, not what it said.");
    await click(button("Keep it"));
    expect(host.querySelector('[aria-label="Confirm redaction"]')).toBeNull();
    expect(redact).not.toHaveBeenCalled();

    await click(host.querySelector('button[aria-label^="Redact your message"]')!);
    const yes = [...host.querySelector('[aria-label="Confirm redaction"]')!.querySelectorAll("button")].find((b) => b.textContent === "Redact")!;
    await click(yes);
    expect(redact).toHaveBeenCalledWith("c5", "c5a");
    expect(text()).not.toContain(msg);
    expect(text()).toMatch(/Redacted by you on .*Your teaching team sees that a message was here, not what it said\./);
    expect(text()).toContain("1 redacted");
  });

  it("deletes a chat only after I confirm, says what that means, and moves on to the next one", async () => {
    const data = bilal();
    const del = vi.spyOn(data, "deleteChat");
    const onPick = vi.fn();
    await render(<TraceChats data={data} chatId="c5" onPick={onPick} onBack={vi.fn()} />);
    const title = host.querySelector("#tr-chat-title")!.textContent!;
    const confirmBox = () => host.querySelector('[aria-label="Confirm deleting this chat"]');

    await click(button("Delete chat"));
    expect(confirmBox()!.textContent).toContain("Delete this chat from your record? You can’t undo this.");
    expect(confirmBox()!.textContent).toContain("Your teaching team won’t see it or that it was here");
    expect(confirmBox()!.textContent).toContain("Collage won’t add it again.");
    await click(button("Keep it"));
    expect(confirmBox()).toBeNull();
    expect(del).not.toHaveBeenCalled();

    await click(button("Delete chat"));
    await click([...confirmBox()!.querySelectorAll("button")].find((b) => b.textContent === "Delete chat")!);
    expect(del).toHaveBeenCalledWith("c5");
    expect(host.querySelector(".sv-ch-done")?.textContent).toBe(`Deleted “${title}”. It’s off your record, and your teaching team won’t see it.`);
    expect([...host.querySelectorAll(".sv-ch-item .t")].map((t) => t.textContent)).not.toContain(title);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0][0]).not.toBe("c5");
    expect(await data.studentChat("c5")).toBeNull();
  });

  it("explains a delete that didn't go through, and keeps the chat", async () => {
    const real = bilal();
    await chats({ ...real, deleteChat: () => Promise.reject(new Error("offline")) }, "c5");
    await click(button("Delete chat"));
    await click([...host.querySelector('[aria-label="Confirm deleting this chat"]')!.querySelectorAll("button")].find((b) => b.textContent === "Delete chat")!);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("That chat wasn't deleted. Nothing changed. Try again in a moment.");
    expect(host.querySelector("#tr-chat-title")?.textContent).toBeTruthy();
    expect(await real.studentChat("c5")).not.toBeNull();
  });

  it("says so when there are no chats yet", async () => {
    const real = bilal();
    await chats({ ...real, studentChats: async () => [], studentChat: real.studentChat, redactMessage: real.redactMessage, studentProgress: real.studentProgress });
    expect(text()).toContain("No chats on your record yet.");
  });

  it("explains a failed load", async () => {
    const real = bilal();
    await chats({ ...real, studentChats: () => Promise.reject(new Error("x")), studentChat: real.studentChat, redactMessage: real.redactMessage, studentProgress: real.studentProgress });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Your chats didn't load. Check your connection and try again.");
  });
});

describe("[A8-ui] Progress: adding to the team's record", () => {
  /** Bilal's view and his record on one store, so what he adds shows on his timeline. */
  const world = () => {
    const store = fixtureStore();
    const me = { role: "student" as const, personId: "ba" };
    return { data: createFixtureTraceData(me, { store }), record: createFixtureRecord(me, { store }) };
  };
  const withRecord = async (w = world()) => {
    await render(<TraceProgress data={w.data} record={w.record} assistant={createOfflineAssistant()} onOpenChat={vi.fn()} />);
    return w;
  };
  const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]');
  const status = () => host.querySelector('.sv-pg-screen > [role="status"]')?.textContent ?? "";
  async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const field = (label: string) => {
    const l = [...dialog()!.querySelectorAll("label")].find((x) => x.textContent?.trim().startsWith(label));
    expect(l, `field ${label}`).toBeTruthy();
    return l!.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")!;
  };
  const submit = async () => {
    const b = dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(b.disabled).toBe(false);
    await click(b);
  };

  it("with no record to write to, Progress shows no way to add anything", async () => {
    await progress();
    expect(buttons("Add a source")).toHaveLength(0);
    expect(buttons(/^(Rename|Name your project)$/)).toHaveLength(0);
    await click(row("Red-team findings"));
    expect(buttons(/^Hand in/)).toHaveLength(0);
  });

  it("adds a source, with the chats that used it, and opens it on the timeline", async () => {
    await withRecord();
    await click(button("Add a source"));
    expect(dialog()?.textContent).toContain("Add a source");
    await type(field("The source, as you would cite it") as HTMLTextAreaElement, "Autor, D. (2015). Why are there still so many jobs? Journal of Economic Perspectives.");
    await type(field("DOI") as HTMLInputElement, "10.1257/jep.29.3.3");
    const redTeamPrep = field("Red-team prep") as HTMLInputElement;
    await click(redTeamPrep);
    await submit();
    expect(dialog()).toBeNull();
    expect(status()).toBe("Source added to your team's record.");
    const added = row("Autor (2015)");
    expect(added.getAttribute("aria-expanded")).toBe("true");
    expect(text()).toContain("As recorded: Autor, D. (2015). Why are there still so many jobs?");
    expect(text()).toContain("Red-team prep");
  });

  it("adds own evidence, keeping a file's name and fingerprint but not the file", async () => {
    const w = await withRecord();
    const add = vi.spyOn(w.record, "addSource");
    await click(button("Add a source"));
    await click(button("Our own evidence"));
    expect(dialog()?.textContent).toContain("Add your own evidence");
    expect(dialog()?.textContent).toContain("The file itself stays on your computer.");
    await type(field("What it is") as HTMLInputElement, "Interview: head of support, German insurer");
    const file = new File(["three findings"], "notes.txt", { type: "text/plain" });
    const input = dialog()!.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [file] });
    await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
    await settle();
    expect(dialog()?.textContent).toContain("notes.txt: Collage keeps its name and a fingerprint");
    await submit();
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "evidence", recorded: "Interview: head of support, German insurer", file: { name: "notes.txt", sha256: expect.stringMatching(/^[0-9a-f]{64}$/) } }),
    );
    expect(status()).toBe("Evidence added to your team's record.");
    expect(row("Interview: head of support, German insurer").textContent).toContain("Own evidence");
  });

  it("keeps a refusal in the dialog, in the record's own words", async () => {
    const w = world();
    vi.spyOn(w.record, "addSource").mockRejectedValue(new RecordError("You can only link your own chats on the record."));
    await withRecord(w);
    await click(button("Add a source"));
    await type(field("The source, as you would cite it") as HTMLTextAreaElement, "Someone (2020). Something.");
    await submit();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe("You can only link your own chats on the record.");
    expect(status()).toBe("");
  });

  it("renames the project, and the new name heads the page", async () => {
    await withRecord();
    await click(button("Rename"));
    await type(dialog()!.querySelector("input")!, "Zendesk: who pays for a resolution?");
    await submit();
    expect(status()).toBe("Project name saved.");
    expect(text()).toContain("MG486 · Team Alpha · Zendesk: who pays for a resolution?");
  });

  it("hands in for a milestone, saying it can't be taken back", async () => {
    await withRecord();
    await click(row("Red-team findings"));
    await click(button(/^Hand in/));
    expect(dialog()?.textContent).toContain("Hand in: Red-team findings");
    expect(dialog()?.textContent).toContain("can’t be changed or taken back");
    await type(dialog()!.querySelector("textarea")!, "Two holes: reopen rates, and no German data.");
    await submit();
    expect(status()).toBe("Handed in: Red-team findings.");
  });

  it("links sources to my own chat; a teammate's chat offers no links", async () => {
    const w = await withRecord();
    const v = await w.data.studentProgress();
    const mine = v.entries.find((e) => e.kind === "chat" && e.byId === "ba")!;
    const theirs = v.entries.find((e) => e.kind === "chat" && e.byId !== "ba")!;
    await click(row(theirs.title));
    expect(buttons("Sources it used")).toHaveLength(0);
    await click(row(mine.title));
    await click(button("Sources it used"));
    expect(dialog()?.textContent).toContain("Sources this chat used");
    const box = [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((b) => !b.checked)!;
    await click(box);
    await submit();
    expect(status()).toBe("Saved which sources this chat used.");
  });
});
