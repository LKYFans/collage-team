// The harness itself: the preview index loads the demo team and is accessible.
// Screen journeys (S1–S5, F1–F4 in docs/trace/EVALS.md) go in their own files,
// written by the sessions that build those screens.
import { expect, test } from "@playwright/test";
import { expectAccessible } from "./helpers";

test("[H1] preview index loads the demo team and is accessible", async ({ page }) => {
  await page.goto("/trace-preview");
  await expect(page.getByTestId("demo-status")).toHaveText("Team Alpha: 22 timeline entries. MG486: 2 teams.");
  await expect(page.getByRole("link", { name: /as Bilal A\./ })).toBeVisible();
  await expectAccessible(page, "preview index");
});
