// Browser driver for verify-collage-team. Import it from a script under
// scripts/journeys/ (or your own scratch script inside the repo, so that
// `playwright` resolves from the repo's node_modules).
//
//   import { open, signUp, signIn, proof } from "../lib.mjs";
//
// Every helper drives the UI the way a person would: role + accessible name,
// never CSS classes or coordinates. Evidence goes to $CK_EVIDENCE (set by
// `ck drive`), default .verify/evidence/manual-<time>.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";

export const BASE = process.env.CK_BASE_URL || "http://localhost:5181";
export const RUN = process.env.CK_RUN_ID || `manual-${Date.now()}`;
export const EVIDENCE = process.env.CK_EVIDENCE || join(process.cwd(), ".verify", "evidence", RUN);
mkdirSync(EVIDENCE, { recursive: true });

const LOG = join(EVIDENCE, "steps.log");
export function step(msg) {
  const line = `${new Date().toISOString()}  ${msg}`;
  appendFileSync(LOG, line + "\n");
  console.log(line);
}

/**
 * A browser. Tries Playwright's own Chromium first; falls back to
 * $PW_CHROMIUM, then the preinstalled /opt/pw-browsers/chromium (Claude Code
 * cloud containers), because the repo's playwright version may not match the
 * browser that is installed.
 *
 * `share`: the title of the tab, or "Entire screen", that this browser picks by
 * itself when a page asks to share one. Only a browser with a window can share,
 * so it needs a display: run the journey under xvfb-run.
 */
export async function launch({ share } = {}) {
  const options = share ? { headless: false, args: [`--auto-select-desktop-capture-source=${share}`] } : {};
  if (share && !process.env.DISPLAY) {
    throw new Error('No display. Run it as: xvfb-run -a -s "-screen 0 1600x1000x24" ck drive <journey>');
  }
  try {
    return await chromium.launch(options);
  } catch (e) {
    const exe = process.env.PW_CHROMIUM || "/opt/pw-browsers/chromium";
    step(`default chromium unavailable (${String(e.message).split("\n")[0]}); using ${exe}`);
    return await chromium.launch({ ...options, executablePath: exe });
  }
}

/** A fresh, signed-out person: their own browser context, so their session is theirs alone. */
export async function open(browser, who) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on("pageerror", (err) => step(`[${who}] page error: ${err.message}`));
  page.on("console", (m) => m.type() === "error" && step(`[${who}] console error: ${m.text()}`));
  return page;
}

/** A unique address for this run. Local auth has email confirmation off, so any address works. */
export function email(role) {
  return `${role}.${RUN}.${Math.random().toString(36).slice(2, 6)}@verify.example.com`.toLowerCase();
}

export const PASSWORD = "verify-pass-123";

/**
 * Create an account through the sign-in screen's "Create one" form.
 * side: "teach" (I'm teaching a course) or "join" (I have a class code).
 */
export async function signUp(page, { side, name, address, code = "" }) {
  await page.goto(BASE + "/ck");
  await page.getByRole("button", { name: "Create one" }).click();
  await page.getByText("Create an account", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: side === "teach" ? "I’m teaching a course" : "I have a class code" })
    .click();
  await page.getByRole("textbox", { name: "Your name", exact: true }).fill(name);
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(address);
  await page.getByRole("textbox", { name: /^Password/ }).fill(PASSWORD);
  if (code) await page.getByRole("textbox", { name: /^Class code/ }).fill(code);
  await page.getByRole("button", { name: "Create account" }).click();
  step(`signed up ${address} as ${side}${code ? ` with code ${code}` : ""}`);
}

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Turn a just-signed-up teaching account into an instructor with one course,
 * and open it. A new account owns nothing: `Set up my course` leads to the
 * Courses page, where the course is named and its card opened. Ends on the
 * course's `Activities` screen.
 */
/**
 * `ap50: true` ticks "AP 50 course" (0071), which is what offers Combo,
 * Challenge, Skills and Amplify. Off, the course is an ordinary one whose
 * hand-in type is the Assignment.
 */
export async function setUpCourse(page, { name = "Verify Course", code = "", term = "", ap50 = false } = {}) {
  await page.getByRole("button", { name: "Set up my course" }).click();
  await page.getByRole("heading", { name: "Courses", level: 1 }).waitFor();
  // An account with no course gets the popup already open; otherwise New course opens it.
  if (!(await page.getByRole("dialog").count())) await page.getByRole("button", { name: "New course" }).click();
  await page.getByRole("textbox", { name: "Course name" }).fill(name);
  if (code) await page.getByRole("textbox", { name: /^Section or code/ }).fill(code);
  if (term) await page.getByRole("textbox", { name: /^Term/ }).fill(term);
  if (ap50) await page.getByRole("checkbox", { name: /^AP 50 course/ }).check();
  await page.getByRole("button", { name: "Create course" }).click();
  // The card's accessible name starts with the course name, then its section,
  // term and headcount.
  await page.getByRole("button", { name: new RegExp(`^${escapeRe(name)}`) }).click();
  await page.getByRole("heading", { name: "Activities", level: 1 }).waitFor();
  step(`set up ${ap50 ? "AP 50 " : ""}course "${name}"${code ? ` (${code})` : ""} and opened it`);
}

export async function signIn(page, address) {
  await page.goto(BASE + "/ck");
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(address);
  await page.getByRole("textbox", { name: /^Password/ }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  step(`signed in ${address}`);
}

/**
 * Proof of what is on screen right now: a full-page screenshot and the ARIA
 * snapshot of the page, both named for the feature and the moment.
 */
export async function proof(page, name) {
  const shot = join(EVIDENCE, `${name}.png`);
  await page.screenshot({ path: shot, fullPage: true });
  const aria = await page.locator("body").ariaSnapshot();
  writeFileSync(join(EVIDENCE, `${name}.aria.txt`), `url: ${page.url()}\n${aria}\n`);
  step(`proof ${name} → ${shot}`);
}

/** Fail the journey with a message and a proof of the screen it failed on. */
export async function expectVisible(page, locator, what) {
  try {
    await locator.first().waitFor({ state: "visible", timeout: 20_000 });
    step(`ok: ${what}`);
  } catch (e) {
    await proof(page, `FAILED-${what.replace(/[^a-z0-9]+/gi, "-").slice(0, 50)}`);
    throw new Error(`Expected to see ${what}: ${e.message.split("\n")[0]}`);
  }
}
