// Opens the demo video's stage (/trace-preview/demo) in Playwright, the way
// record.cjs films it: a 1600x900 window at a fixed time in London, with
// Collage Capture's real popup served at /demo-ext/ from a collage-trace
// checkout (its panel.html, panel.css and src/panel.ts, built here with
// esbuild; nothing of it is copied into this repo).
//
//   COLLAGE_TRACE_DIR  the collage-trace checkout (default ../collage-trace)
//   DEMO_CHROMIUM      a Chrome to film with, when this repo's Playwright has
//                      no browser of its own installed
//   DEMO_THEME         "cool" films Collage in a blue-grey neutral instead of
//                      its cream (src/demo-video/theme-cool.css), popup included

const fs = require("node:fs");
const path = require("node:path");
const { buildSync } = require("esbuild");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const TRACE = path.resolve(ROOT, process.env.COLLAGE_TRACE_DIR || "../collage-trace");
const EXT = path.join(TRACE, "extension");

const VIEWPORT = { width: 1600, height: 900 };
/** 1600x900 CSS pixels filmed at 1920x1080. */
const SCALE = 1.2;
/** When the student's half of the video happens. */
const STUDENT_TIME = "2027-02-24T11:40:00Z";
const THEME = process.env.DEMO_THEME || "";
/** The popup's own tokens (its panel.css), retoned to match theme-cool.css. */
const POPUP_THEME = {
  cool:
    "\n:root { --paper: #f8fafc; --sunken: #eef2f6; --on-primary: #f8fafc; --gold: #d6e1ee;" +
    " --gold-soft: rgb(214 225 238 / 0.6); --gold-ink: #2d4a6b; }\n",
};

function extensionFiles() {
  if (!fs.existsSync(path.join(EXT, "panel.html"))) {
    throw new Error(`No collage-trace checkout at ${TRACE}: set COLLAGE_TRACE_DIR to the folder holding extension/panel.html.`);
  }
  const html = fs
    .readFileSync(path.join(EXT, "panel.html"), "utf8")
    .replace('<script type="module" src="panel.js"></script>', '<script src="chrome-stub.js"></script><script type="module" src="panel.js"></script>');
  if (!html.includes("chrome-stub.js")) throw new Error("panel.html no longer loads panel.js the way stage.cjs expects.");
  // The extension ships Geist in its own folder; here it comes from Google Fonts, as Collage's does.
  const css =
    "@import url('https://fonts.googleapis.com/css2?family=Geist:wght@300..800&display=swap');\n" +
    fs.readFileSync(path.join(EXT, "panel.css"), "utf8").replace(/@font-face\s*{[^}]*}/, "") +
    (POPUP_THEME[THEME] || "");
  const js = buildSync({
    entryPoints: [path.join(EXT, "src/panel.ts")],
    bundle: true,
    format: "esm",
    target: "chrome120",
    write: false,
    logLevel: "warning",
  }).outputFiles[0].text;
  const stub = fs.readFileSync(path.join(__dirname, "panel-stub.js"), "utf8");
  return {
    "panel.html": { body: html, contentType: "text/html" },
    "panel.css": { body: css, contentType: "text/css" },
    "panel.js": { body: js, contentType: "text/javascript" },
    "chrome-stub.js": { body: stub, contentType: "text/javascript" },
  };
}

/** A browser on the stage, ready to film: { browser, context, page }. */
async function openStage(baseUrl, { time = STUDENT_TIME } = {}) {
  const files = extensionFiles();
  const browser = await chromium.launch(process.env.DEMO_CHROMIUM ? { executablePath: process.env.DEMO_CHROMIUM } : {});
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: SCALE,
    locale: "en-GB",
    timezoneId: "Europe/London",
    colorScheme: "light",
  });
  await context.route("**/demo-ext/**", (route) => {
    const name = new URL(route.request().url()).pathname.split("/demo-ext/")[1];
    const file = files[name];
    return file ? route.fulfill({ status: 200, ...file }) : route.fulfill({ status: 404, body: "" });
  });
  // The assistant's Copy button writes to the clipboard.
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseUrl).origin });
  await context.clock.install({ time });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("[page error]", e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.error("[console]", m.text());
  });
  await page.goto(new URL(`/trace-preview/demo${THEME ? `?theme=${THEME}` : ""}`, baseUrl).toString());
  await page.waitForFunction(() => Boolean(window.__demo));
  return { browser, context, page };
}

module.exports = { openStage, VIEWPORT, SCALE, STUDENT_TIME };
