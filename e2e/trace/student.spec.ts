// Student journeys S1–S6 (docs/trace/EVALS.md): the preview screens on demo
// data, as Bilal A. Each counts the actions a student takes and checks the
// screen with axe. Going to the start page is free.
import { expect, test, type Page } from "@playwright/test";
import { DEMO_EXPORT_FILE_NAME, demoExportZip } from "../../src/student/trace/testing/demoExport";
import { expectAccessible, journey } from "./helpers";

const timeline = (page: Page) => page.getByRole("region", { name: "Timeline" });
/** A timeline row (it opens and closes), not a chip that points at it. */
const entry = (page: Page, title: string) =>
  timeline(page)
    .locator("button[aria-expanded]")
    .filter({ hasText: new RegExp(`^${title}`) });
const assistant = (page: Page) => page.getByRole("complementary", { name: "Assistant" });

test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith("[S6]")) return;
  await page.goto("/trace-preview/student");
  // The assistant opens with an answer to "How am I doing?".
  await expect(assistant(page).getByText("Still open: Red-team findings")).toBeVisible();
});

test("[S1] student sees what to do next, and why", async ({ page }) => {
  const j = journey(page, "S1 next step", 2);
  await j.act("open the next milestone", () => entry(page, "Red-team findings").click());
  await expect(entry(page, "Red-team findings")).toHaveAttribute("aria-expanded", "true");
  await expect(timeline(page).getByText("Record what the other team found.")).toBeVisible();
  await expect(timeline(page).getByText("Pick a resolution definition, back 2028 or drop it, add week 6.")).toBeVisible();
  await j.done();
  await expectAccessible(page, "student progress");
});

test("[S2] student opens a chat from the timeline and reads it", async ({ page }) => {
  const j = journey(page, "S2 read a chat", 2);
  await j.act("open the chat on the timeline", () => entry(page, "Red-team prep").click());
  await j.act("read the whole chat", () => timeline(page).getByRole("button", { name: "Read the whole chat" }).click());
  await expect(page.getByRole("heading", { level: 2, name: "Red-team prep" })).toBeVisible();
  await expect(page.getByText("Team Beta red-teams us on 5 March. What will they attack?")).toBeVisible();
  await expect(page.getByText(/Upload 2 · Tue 23 Feb · Collage Capture · 2 new messages/)).toBeVisible();
  await j.done();
  await expectAccessible(page, "student chat");
});

test("[S3] student redacts a message, warned that it can't be undone and what staff will see", async ({ page }) => {
  await page.goto("/trace-preview/student/chats?chat=c5");
  const text = "Play devil's advocate. What's the strongest case against our claim?";
  await expect(page.getByText(text)).toBeVisible();
  const j = journey(page, "S3 redact", 3);
  await j.act("ask to redact my message", () => page.getByRole("button", { name: /^Redact your message from/ }).click());
  const confirm = page.getByRole("group", { name: "Confirm redaction" });
  await expect(confirm).toContainText("You can’t undo this.");
  await expect(confirm).toContainText("Your teaching team will see that a message was here, not what it said.");
  await expectAccessible(page, "student redaction warning");
  await j.act("confirm", () => confirm.getByRole("button", { name: "Redact", exact: true }).click());
  await expect(page.getByText(text)).toHaveCount(0);
  await expect(page.getByText(/Redacted by you on .* Your teaching team sees that a message was here, not what it said\./)).toBeVisible();
  await j.done();
  await expectAccessible(page, "student chat after redaction");
});

test("[S7] student deletes a chat from the record, warned that it can't be undone and what staff will see", async ({ page }) => {
  await page.goto("/trace-preview/student/chats?chat=c5");
  const title = "Stress-testing the claim";
  await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  const j = journey(page, "S7 delete a chat", 3);
  await j.act("ask to delete the chat", () => page.getByRole("button", { name: "Delete chat" }).click());
  const confirm = page.getByRole("group", { name: "Confirm deleting this chat" });
  await expect(confirm).toContainText("You can’t undo this.");
  await expect(confirm).toContainText("Your teaching team won’t see it or that it was here");
  await expectAccessible(page, "student delete-chat warning");
  await j.act("confirm", () => confirm.getByRole("button", { name: "Delete chat", exact: true }).click());
  await expect(page.getByRole("status")).toHaveText(`Deleted “${title}”. It’s off your record, and your teaching team won’t see it.`);
  await expect(page.getByRole("navigation", { name: "Your chats, newest first" }).getByRole("button", { name: new RegExp(title) })).toHaveCount(0);
  await j.done();
  await expectAccessible(page, "student chats after deleting one");
});

test("[S4] student copies the reference list in Harvard", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const j = journey(page, "S4 Harvard list", 3);
  await j.act("ask for the bibliography", () => assistant(page).getByRole("button", { name: "Bibliography" }).click());
  const list = assistant(page).getByRole("group", { name: "Reference list" });
  await expect(list.getByRole("listitem")).toHaveCount(7);
  await j.act("switch to Harvard", () => list.getByRole("button", { name: "Harvard" }).click());
  await j.act("copy", () => list.getByRole("button", { name: "Copy Harvard list" }).click());
  await expect(list.getByRole("status")).toHaveText("Copied to your clipboard.");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.startsWith("Reference list\n\n")).toBe(true);
  expect(copied).toContain("Goldfarb and Tucker (2019) ‘Digital economics’");
  await j.done();
  await expectAccessible(page, "student reference list");
});

test("[S5] student asks what's weak, then opens an entry the answer cites", async ({ page }) => {
  const j = journey(page, "S5 weak spots", 3);
  await j.act("ask what's weak", () => assistant(page).getByRole("button", { name: "What’s weak?" }).click());
  const answer = assistant(page).getByRole("group", { name: "Entries this answer is based on" }).last();
  await expect(assistant(page).getByText(/only 1 of your 9 sources is your own evidence/)).toBeVisible();
  const cited = answer.getByRole("button").first();
  const label = (await cited.textContent()) ?? "";
  await j.act("open the first entry it cites", () => cited.click());
  const open = timeline(page).getByRole("button", { expanded: true });
  await expect(open).toHaveCount(1);
  await expect(open).toContainText(label);
  await expect(open).toBeFocused();
  await j.done();
  await expectAccessible(page, "student assistant");
});

test("[S6] student uploads a claude.ai export, reviews the suggestions and adds the group-work chats", async ({ page }) => {
  // The preview starts with Bilal's export from a week earlier on his record.
  await page.goto("/trace-preview/student/import");
  await expect(page.getByRole("heading", { level: 1, name: "Add chats from claude.ai" })).toBeVisible();
  const j = journey(page, "S6 add chats from an export", 3);
  await j.act("choose the export file", () =>
    page.locator('input[type="file"]').setInputFiles({ name: DEMO_EXPORT_FILE_NAME, mimeType: "application/zip", buffer: Buffer.from(demoExportZip()) }),
  );
  await expect(page.getByTestId("import-summary")).toHaveText(
    "10 chats in this export: 5 new chats, 2 chats on your record with something new, 1 already on your record with nothing new, 1 that needs a look, 1 empty chat skipped.",
  );
  await j.act("say which Claude Project is the team's", () => page.getByLabel("Your team’s Claude Project").selectOption({ label: "MG486 Team Alpha: Zendesk" }));
  await expect(page.getByRole("checkbox", { name: "Include “Intercom Fin vs Zendesk pricing”" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Include “Letter for my visa appointment”" })).not.toBeChecked();
  await expect(page.getByText("claude.ai’s copy has no text Collage can read")).toBeVisible();
  await expectAccessible(page, "student add chats (review)");
  await j.act("save", () => page.getByRole("button", { name: "Save my choices" }).click());
  await expect(page.getByTestId("import-result")).toContainText("Added 2 chats to your record. Added 2 new messages to 1 chat already on it.");
  await expect(page.getByTestId("import-result")).toContainText("3 chats you left unticked stay off your record.");
  await j.done();
  await expectAccessible(page, "student add chats (saved)");
});
