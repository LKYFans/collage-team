// Films the community-project sketch (index.html) as a captioned walkthrough.
//
//   python3 -m http.server 5199 --directory docs/mockups/community &
//   node docs/mockups/community/record.cjs [out.mp4]
//
// film.cjs is a copy of scripts/demo-video/film.cjs from the ES 55 video
// (branch claude/friendly-bohr-ty4gq1): Chrome's screencast frames, a cursor
// that glides to what it clicks, and ffmpeg at the end.

const path = require("node:path");
const os = require("node:os");
const { chromium } = require("playwright");
const { startFilming, assemble, director } = require("./film.cjs");

const URL = process.env.MOCKUP_URL || "http://localhost:5199/";
const OUT = path.resolve(process.argv[2] || path.join(__dirname, "out", "community-project.mp4"));
const WORK = process.env.FRAMES_DIR || path.join(os.tmpdir(), "community-frames");

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2 });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(URL, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);

  const d = director(page);
  const app = (fn, ...args) => page.evaluate(([fn, args]) => window.__app[fn](...args), [fn, args]);
  const q = (k) => page.locator(`[data-q="${k}"]`).first();
  const say = async (text, ms) => { await d.caption(text); if (ms) await d.wait(ms); };
  /** Scrolls the panel that holds `k` until it sits `at` of the way down, smoothly. */
  const scrollTo = async (k, at = 0.3, ms = 900) => {
    await q(k).evaluate((el, at) => {
      const sc = el.closest(".scroll");
      const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect();
      const scale = s.height / sc.offsetHeight;
      sc.scrollBy({ top: (r.top - s.top) / scale - sc.clientHeight * at, behavior: "smooth" });
    }, at);
    await d.wait(ms);
  };
  const chapter = async (c, ms = 2600) => {
    await d.demo("cursorShow", false);
    await d.caption(null);
    await d.chapter(c);
    await d.wait(ms);
  };
  const open = async (fn) => {
    await fn();
    await d.chapter(null);
    await d.wait(650);
    await d.demo("cursorShow", true);
  };

  // Set the first scene behind the title card.
  await app("set", { today: "2027-07-01", week: 2, time: "7:40 pm" });
  await app("mode", "split", false);
  await d.chapter({ tone: "title", kicker: "Collage · COMM 100 sketch", title: "Community project" });
  await d.demo("cursorTo", 640, 520, 0);

  const film = await startFilming(page, WORK);
  await d.wait(3000);

  // 1 · Roles -------------------------------------------------------------
  await chapter({ kicker: "Week 2", title: "Roles" }, 1800);
  await open(async () => {});
  await say("Marcus picked Planner.");
  await d.pointAt(q("role-planner"), { ms: 900 });
  await d.wait(1600);
  await say("Daniela takes Lead contact.");
  await d.click(q("role-lead"), { after: 700 });
  await say("Dr. Rosenfeld sees it live.");
  await d.spot(q("team-p3"));
  await d.pointAt(q("team-p3"), { ms: 900, at: [0.7, 0.35] });
  await d.wait(2000);
  await d.spot(null);
  await d.caption(null);
  await app("mode", "faculty");
  await say("Pair 5 hasn't picked. She assigns them.");
  await d.pointAt(q("team-p5"), { ms: 900, at: [0.5, 0.45] });
  await d.wait(1600);
  await d.click(q("assign-p5"), { after: 1800 });

  // 2 · Daniela's week ----------------------------------------------------
  await chapter({ kicker: "Week 4", title: "Daniela's week" }, 1800);
  await open(async () => {
    await app("set", { today: "2027-07-12", week: 4, time: "", sRoute: "home" });
    await app("mode", "student", false);
  });
  await say("A new tile in her Workspace.");
  await d.pointAt(q("tile-community"), { ms: 900 });
  await d.wait(1600);
  await say("What's due this week, and whose.");
  await d.spot(q("weekcard"));
  await d.pointAt(q("wk-hear"), { ms: 900, at: [0.6, 0.5] });
  await d.wait(2000);
  await d.spot(null);
  await d.caption(null);
  await d.click(q("wk-script"), { after: 500 });
  await scrollTo("step-script", 0.06);
  await say("Dr. Rosenfeld's template. Two blanks.");
  await d.wait(800);
  await d.click(q("in-contact"), { after: 200 });
  await d.type("Ms. Alvarez", 55);
  await d.wait(300);
  await d.click(q("in-care"), { after: 200 });
  await d.type("homework help", 50);
  await d.wait(900);
  await say("Copy, send, Done.");
  await d.click(q("copy"), { after: 900 });
  await d.click(q("sb-script-done"), { after: 900 });
  await scrollTo("step-reach", 0.25);
  await say("Reach out: when and how.");
  await d.wait(600);
  await d.click(q("reach-when-today"), { after: 300 });
  await d.click(q("reach-how-Email"), { after: 500 });
  await d.click(q("sb-reach-done"), { after: 900 });
  await say("Marcus sees it too.", 2000);

  // 3 · Stuck -------------------------------------------------------------
  await chapter({ kicker: "Friday", title: "Stuck" }, 1800);
  await open(async () => {
    await app("friday");
    await app("mode", "split", false);
    await scrollTo("step-hear", 0.12, 50);
  });
  await say("No reply yet.");
  await d.pointAt(q("row-hear"), { ms: 900, at: [0.85, 0.5] });
  await d.wait(1400);
  await say("She taps Stuck.");
  await d.click(q("sb-hear-stuck"), { after: 700 });
  await scrollTo("stuckbox", 0.2);
  await d.click(q("reason-No"), { after: 500 });
  await d.click(q("stuck-note"), { after: 200 });
  await d.type("Emailed Monday. Should we call?", 34);
  await d.wait(500);
  await say("Private. Not graded.");
  await d.pointAt(q("ask"), { ms: 800 });
  await d.wait(1200);
  await d.click(q("ask"), { after: 500 });
  await say("Dr. Rosenfeld sees it now.");
  await d.spot(q("card-p3"));
  await d.pointAt(q("card-p3"), { ms: 1000, at: [0.6, 0.6] });
  await d.wait(2400);
  await d.spot(null);

  // 4 · Kimberly ---------------------------------------------------------
  await chapter({ kicker: "Dr. Rosenfeld", title: "Her board" }, 1800);
  await open(async () => {
    await app("mode", "faculty", false);
  });
  await say("Stuck first.");
  await d.spot(q("sec-needs"));
  await d.pointAt(q("card-p3"), { ms: 900, at: [0.5, 0.55] });
  await d.wait(1600);
  await say("Then late.");
  await d.spot(q("sec-late"));
  await d.pointAt(q("card-p4"), { ms: 900, at: [0.5, 0.6] });
  await d.wait(1800);
  await say("Every pair, every step.");
  await d.spot(q("sec-matrix"));
  await d.pointAt(q("sec-matrix"), { ms: 900, at: [0.6, 0.45] });
  await d.wait(2200);
  await d.spot(null);
  await say("Nudge Pair 4.");
  await d.click(q("nudge-p4"), { after: 1200 });
  await d.caption(null);
  await d.click(q("card-p3"), { after: 900 });
  await d.pointAt(q("stuck-detail"), { ms: 900, at: [0.4, 0.5] });
  await d.wait(1600);
  await app("set", { time: "2:31 pm" });
  await say("She replies, with her phone script.");
  await d.click(q("reply-box"), { after: 200 });
  await d.type("Normal for a busy center. Call Tuesday and ask for the volunteer coordinator.", 22);
  await d.wait(400);
  await d.click(q("att-phone"), { after: 700 });
  await d.click(q("send"), { after: 1400 });

  // 5 · Back on track -----------------------------------------------------
  await d.caption(null);
  await app("set", { fRoute: "board", flashStep: "hear" });
  await app("mode", "split");
  await scrollTo("reply", 0.18, 900);
  await say("Daniela gets it on the step.");
  await d.pointAt(q("reply"), { ms: 1000, at: [0.45, 0.55] });
  await d.wait(2600);
  await scrollTo("sb-hear-doing", 0.62, 700);
  await d.click(q("sb-hear-doing"), { after: 800 });
  await say("Back on track.");
  await d.spot(q("card-p3"));
  await d.pointAt(q("card-p3"), { ms: 1000, at: [0.6, 0.75] });
  await d.wait(2400);
  await d.spot(null);
  await d.caption(null);
  await app("mode", "faculty");
  await say("Or a morning email.");
  await d.click(q("mail"), { after: 2600 });

  // Outro -----------------------------------------------------------------
  await chapter({ title: "What she gets", points: ["Who's stuck, in time to help", "Students ask in one tap", "Private. Not graded."] }, 4200);
  await d.chapter({ tone: "title", kicker: "Collage-Team", title: "A sketch for discussion", sub: "Sample data. Not built." });
  await d.wait(2600);

  const shot = await film.stop();
  await browser.close();
  require("node:fs").mkdirSync(path.dirname(OUT), { recursive: true });
  assemble(shot, OUT, WORK);
  console.log(`${OUT}  ${(shot.ended - shot.started).toFixed(1)} s, ${shot.frames.length} frames`);
})().catch((e) => { console.error(e); process.exit(1); });
