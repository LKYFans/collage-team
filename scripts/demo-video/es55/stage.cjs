// Opens the ES 55 demo video's stage (/trace-preview/demo-es55) in Playwright,
// the way record.cjs films it: a 1600x900 window filmed at 1920x1080, in
// Boston's time zone, with the clock fixed to the design sprint's day. No
// extension popup here (that's the MG486 video's), so no collage-trace
// checkout is needed.
//
//   DEMO_CHROMIUM  a Chrome to film with, when Playwright has no browser of its own

const { chromium } = require("playwright");

const VIEWPORT = { width: 1600, height: 900 };
/** 1600x900 CSS pixels filmed at 1920x1080. */
const SCALE = 1.2;

/** A browser on the stage, ready to film: { browser, context, page }. */
async function openStage(baseUrl, { time }) {
  const browser = await chromium.launch(process.env.DEMO_CHROMIUM ? { executablePath: process.env.DEMO_CHROMIUM } : {});
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: SCALE,
    locale: "en-US",
    timezoneId: "America/New_York",
    colorScheme: "light",
  });
  await context.clock.install({ time });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("[page error]", e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.error("[console]", m.text());
  });
  await page.goto(new URL("/trace-preview/demo-es55", baseUrl).toString());
  await page.waitForFunction(() => Boolean(window.__demo && window.__es55));
  return { browser, context, page };
}

module.exports = { openStage, VIEWPORT, SCALE };
