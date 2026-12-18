// Films the research-help sketch (index.html) as a captioned walkthrough.
//
//   python3 -m http.server 5199 --directory docs/mockups &
//   node docs/mockups/research/record.cjs [out.mp4]
//
// SHOTS=dir takes a still at each step instead of filming, to check the
// screens quickly. film.cjs is shared with the community-project sketch.

const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { startFilming, assemble, director } = require("../community/film.cjs");

const URL = process.env.MOCKUP_URL || "http://localhost:5199/research/";
const OUT = path.resolve(process.argv[2] || path.join(__dirname, "out", "research.mp4"));
const WORK = process.env.FRAMES_DIR || path.join(os.tmpdir(), "research-frames");
const SHOTS = process.env.SHOTS;

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: SHOTS ? 1 : 1.2 });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(URL, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);

  const d = director(page);
  const app = (fn, ...args) => page.evaluate(([fn, args]) => window.__app[fn](...args), [fn, args]);
  const q = (k) => page.locator(`[data-q="${k}"]`).first();
  let n = 0;
  const shot = async (name) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${String(++n).padStart(2, "0")}-${name}.png`) });
  };
  const say = async (text, ms) => { await d.caption(text); if (ms) await d.wait(ms); };
  const chapter = async (c, ms = 2200) => {
    await d.demo("cursorShow", false);
    await d.caption(null);
    await d.chapter(c);
    await shot("chapter");
    await d.wait(ms);
  };
  const open = async () => { await d.chapter(null); await d.wait(600); await d.demo("cursorShow", true); };
  /** Clicks a field, types into it and presses Enter. */
  const enter = async (k, text, { delay = 32, after = 1100 } = {}) => {
    await d.click(q(k), { after: 150 });
    await d.type(text, delay);
    await d.wait(250);
    await page.keyboard.press("Enter");
    await d.wait(after);
  };

  await d.chapter({ tone: "title", kicker: "Collage · COMM 100 sketch", title: "Research help" });
  await d.demo("cursorTo", 900, 520, 0);
  const film = SHOTS ? null : await startFilming(page, WORK);
  await d.wait(2800);

  // 0 · Online ------------------------------------------------------------
  await chapter({ kicker: "An online class", title: "Pairs work async", sub: "She only sees what's on the timeline." }, 2800);

  // 1 · Audience interview -----------------------------------------------
  await chapter({ kicker: "Daniela · Week 3", title: "Know your audience" }, 1800);
  await open();
  await say("It asks. She answers.");
  await d.click(q("interview"), { after: 2200 });
  await shot("asked");
  await enter("ask", "Parents of K–8 kids, at the library.", { after: 600 });
  await say("Her words fill the notes.");
  await d.pointAt(q("aud-room"), { ms: 700, at: [0.6, 0.5] });
  await d.wait(1100);
  await enter("ask", "Mostly phones. Some never tried AI.");
  await enter("ask", "Kids cheating on homework. Privacy.", { after: 1500 });
  await shot("three");
  await say("She asks it to finish.");
  await enter("ask", "Can you just write the rest?", { after: 1600 });
  await say("It won't.");
  await d.spot(q("declined"));
  await shot("declined");
  await d.wait(2200);
  await d.spot(null);

  // 2 · Source check -----------------------------------------------------
  await chapter({ kicker: "Daniela · Week 3", title: "Check a source" }, 1800);
  await open();
  await d.click(q("chip-source"), { after: 900 });
  await enter("url", "parentlifehacks.example/10-ai-hacks", { delay: 14, after: 1300 });
  await say("Who? When? Why trust it?");
  await enter("who", "No name", { after: 300 });
  await enter("when", "2019", { after: 300 });
  await enter("why", "Not sure", { after: 1700 });
  await shot("weak");
  await say("Weak. She drops it.");
  await d.click(q("drop"), { after: 1400 });
  await d.click(q("add"), { after: 300 });
  await say("A better one.");
  await enter("url", "familytech.example/parents-ai-2026", { delay: 14, after: 1300 });
  await enter("who", "Family Tech Institute", { after: 300 });
  await enter("when", "2026", { after: 300 });
  await enter("why", "Surveyed 2,000 parents", { after: 1500 });
  await say("One line, her words.");
  await enter("learned", "Most parents worry about cheating, not privacy.", { after: 1400 });
  await say("Now cite it out loud.");
  await enter("cite", "A 2026 survey of 2,000 parents found most worry about cheating.", { delay: 26, after: 1500 });
  await say("Missing who.");
  await d.spot(q("checks"));
  await shot("missing");
  await d.wait(1600);
  await d.spot(null);
  await d.click(q("cite"), { after: 150 });
  await page.keyboard.press("Control+A");
  await d.type("The Family Tech Institute's 2026 survey of 2,000 parents found most worry about cheating.", 24);
  await d.wait(250);
  await page.keyboard.press("Enter");
  await d.wait(1200);
  await say("All there.");
  await d.spot(q("checks"));
  await shot("cited");
  await d.wait(1800);
  await d.spot(null);

  // 3 · Dr. Rosenfeld ----------------------------------------------------
  await chapter({ kicker: "Dr. Rosenfeld · that night", title: "The trail" }, 1800);
  await app("mode", "faculty", false);
  await open();
  await say("Every pair's research.");
  await d.pointAt(q("pc-p1"), { ms: 800, at: [0.5, 0.6] });
  await d.wait(1200);
  await say("Pair 4: thin research.");
  await d.spot(q("pc-p4"));
  await d.pointAt(q("pc-p4"), { ms: 800, at: [0.7, 0.3] });
  await shot("grid");
  await d.wait(2000);
  await d.spot(null);
  await say("Open Pair 3.");
  await d.click(q("pc-p3"), { after: 1100 });
  await say("Her words. Her sources.");
  await d.pointAt(q("f-aud"), { ms: 800, at: [0.5, 0.4] });
  await shot("trail");
  await d.wait(1800);
  await d.pointAt(q("f-kept"), { ms: 700, at: [0.4, 0.5] });
  await d.wait(1400);
  await say("It never wrote for her.");
  await d.spot(q("f-declined"));
  await d.pointAt(q("f-declined"), { ms: 800, at: [0.6, 0.5] });
  await d.wait(2000);
  await d.spot(q("f-zero"));
  await d.wait(1600);
  await d.spot(null);

  // Outro ----------------------------------------------------------------
  await chapter({ title: "Research help", points: ["It asks, checks, points.", "Students write every word.", "She sees the trail, online."] }, 4200);
  await chapter({ tone: "title", kicker: "Collage", title: "A sketch for discussion" }, 2400);

  if (film) {
    const frames = await film.stop();
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    assemble(frames, OUT, WORK);
    console.log("wrote", OUT);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
