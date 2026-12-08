// Faculty journeys F1–F4 (docs/trace/EVALS.md), on the teaching team's
// Progress tab with demo data: /trace-preview/staff.
//
// The demo course has two teams. Team Beta missed its first milestone and is
// the one that needs attention; Team Alpha is on track and has a chat with a
// message its author redacted. Demo text starting "SENTINEL-" stands for words
// that must never reach the page.
import { expect, type Page, test } from "@playwright/test";
import { expectAccessible, journey } from "./helpers";

const COURSE = "/trace-preview/staff";
const SENTINEL = /SENTINEL-/;

async function openCourse(page: Page) {
  await page.goto(COURSE);
  await expect(page.getByRole("heading", { name: "Progress", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /Team Alpha/ })).toBeVisible();
}

test("[F1] staff spot the team that needs attention on the course overview", async ({ page }) => {
  await openCourse(page);
  const j = journey(page, "F1 spot the team needing attention", 1);

  // Nothing to press: the flag is on the team's card as the page opens.
  const beta = page.getByRole("button", { name: /Team Beta/ });
  await expect(beta).toContainText("Missed: Claim registered");
  await expect(page.getByRole("button", { name: /Team Alpha/ })).not.toContainText(/Missed|Nothing recorded/);
  await j.done();

  await expectAccessible(page, "staff course overview");
});

test("[F2] staff open a team's timeline from the overview", async ({ page }) => {
  await openCourse(page);
  const j = journey(page, "F2 open a team timeline", 1);

  await j.act("open Team Alpha", () => page.getByRole("button", { name: /Team Alpha/ }).click());
  await expect(page.getByRole("heading", { name: "Team Alpha", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Progress" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Zendesk should price AI-resolved tickets per resolution")).toBeVisible();
  // Grouped by teaching week, newest first, with what's still due under Coming up.
  const heads = page.getByRole("heading", { level: 2 });
  await expect(heads.first()).toHaveText("Coming up");
  await expect(heads.nth(1)).toHaveText(/^This week/);
  await expect(page.getByRole("heading", { level: 2, name: /^Week 1\b/ })).toBeVisible();
  const comingUp = page.locator("section").filter({ has: page.getByRole("heading", { name: "Coming up" }) });
  await expect(comingUp).toContainText("Red-team findings");
  await expect(comingUp).not.toContainText("Framing the decision");
  await j.done();

  await expectAccessible(page, "staff team timeline");
});

test("[F3] staff read a team chat, and a redacted message shows only that it was redacted", async ({ page }) => {
  // Starts where F2 ends: on Team Alpha's timeline.
  await page.goto(`${COURSE}?pteam=alpha`);
  await expect(page.getByRole("heading", { name: "Team Alpha", level: 1 })).toBeVisible();
  const j = journey(page, "F3 read a team chat with a redaction", 2);

  await j.act("switch to Chats", () => page.getByRole("tab", { name: "Chats" }).click());
  await j.act("open Red-team prep", () => page.getByRole("button", { name: /Red-team prep/ }).click());
  const thread = page.getByRole("article", { name: "Red-team prep" });
  await expect(thread.getByText("Team Beta red-teams us on 5 March. What will they attack?")).toBeVisible();
  await expect(thread.getByText(/Redacted by student on/)).toBeVisible();
  await j.done();

  expect(await page.content()).not.toMatch(SENTINEL);
  await expectAccessible(page, "staff team chat");
});

/** Every control on the page, as a person would name it. */
async function controls(page: Page): Promise<string[]> {
  return page
    .locator("main")
    .locator("button, a[href], input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='button'], [role='checkbox'], [role='switch'], [role='textbox']")
    .evaluateAll((els) =>
      els.map((e) => {
        const tag = e.tagName.toLowerCase();
        const name = (e.getAttribute("aria-label") || e.textContent || "").replace(/\s+/g, " ").trim();
        return `${tag}: ${name}`;
      }),
    );
}

// Words for an action that changes a record. Export, open, back and the
// Progress/Chats switch only read.
const WRITES = /\b(redact|unredact|delete|remove|edit|save|rename|change|update|include|exclude|hide|restore|undo|mark|approve|reject|upload|submit|grade|add)\b/i;

test("[F4] nothing on any staff Progress screen can change a student's record", async ({ page }) => {
  const seen: string[] = [];
  const look = async (where: string) => {
    for (const c of await controls(page)) seen.push(`${where} · ${c}`);
  };

  await openCourse(page);
  await look("course");
  await page.getByRole("button", { name: /Team Alpha/ }).click();
  await expect(page.getByRole("heading", { name: "Team Alpha", level: 1 })).toBeVisible();
  await look("timeline");
  // Open every entry on the timeline, so what an entry shows when opened is checked too.
  const closed = page.locator("main [aria-expanded='false']");
  while ((await closed.count()) > 0) await closed.first().click();
  await look("timeline, entries open");
  await page.getByRole("tab", { name: "Chats" }).click();
  await page.getByRole("button", { name: /Red-team prep/ }).click();
  await expect(page.getByRole("article", { name: "Red-team prep" })).toBeVisible();
  await look("chat");

  const editable = seen.filter((c) => /· (input|textarea|select)|contenteditable/.test(c));
  const writes = seen.filter((c) => WRITES.test(c.split(" · ").slice(1).join(" · ")));
  expect(seen.length, "the walk found the screens' controls").toBeGreaterThan(10);
  expect([...editable, ...writes], "controls that could change a record").toEqual([]);
});
