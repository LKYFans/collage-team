// Films the ES 55 demo video: node scripts/demo-video/es55/record.cjs <base-url> [out-dir]
// See README.md. Every click, drag and keystroke lands on the real screens;
// teammates' steps on Table 3's board are played in through window.__es55, so
// they arrive on Maya's screen live, as a teammate's would. The cursor,
// captions, chapter cards and callouts are the stage's overlays. Writes
// collage-es55-demo.mp4 and marks.json (when each beat starts, for the
// voiceover) to out-dir.
//
// Four parts: the Workspace; Practica 0, the one-day design sprint, on the
// idea board (Analyze, Define, Ideate, Select); what the teaching team sees
// (the board's replay, one student at a time); and how the Workspace grows,
// tile by tile, each turned on or off for a class (Progress, built for another
// class and turned on here, then tools from the course outline as ideas).

const fs = require("node:fs");
const path = require("node:path");
const { openStage } = require("./stage.cjs");
const { startFilming, assemble, director } = require("../film.cjs");

const AT = {
  analyze: "2027-02-04T18:20:00Z",
  define: "2027-02-04T18:38:00Z",
  ideate: "2027-02-04T18:46:00Z",
  replay: "2027-02-04T20:40:00Z",
  evening: "2027-02-05T00:15:00Z",
};

async function main() {
  const base = process.argv[2] || "http://localhost:5180";
  const out = path.resolve(process.argv[3] || "out/demo-video-es55");
  fs.mkdirSync(out, { recursive: true });

  const { browser, page } = await openStage(base, { time: AT.analyze });
  const d = director(page);
  const $ = (sel, opts) => page.locator(sel, opts);
  const role = (r, opts) => page.getByRole(r, opts);
  const es = (fn, ...args) => page.evaluate(([fn, args]) => window.__es55[fn](...args), [fn, args]);
  const script = await page.evaluate(() => window.__es55.script);
  const { MAYA } = script;
  const setTime = (iso) => page.clock.setSystemTime(new Date(iso));

  const column = (name) => $(".ib-col").filter({ has: page.locator(".ib-colname", { hasText: new RegExp(`^${name}$`) }) });
  const note = (text) => $(".ib-note").filter({ hasText: text });
  /** Teammates' steps, spaced out the way people type. */
  const playIn = async (steps, gap) => {
    for (const [by, e] of steps) {
      await es("step", by, e);
      await d.wait(gap);
    }
  };

  await d.chapter({ tone: "title", title: "Collage for ES 55", sub: "" });
  await d.wait(2500);

  const film = await startFilming(page, path.join(out, "frames"));
  const beat = async (label, caption) => {
    film.mark(label);
    if (caption !== undefined) await d.caption(caption);
  };

  // ---------------------------------------------------------- opening
  await beat("hello");
  await d.chapter({ tone: "title", title: "Collage for ES 55", sub: "A sketch, not a finished product: a few ways we might support your class this spring" });
  await d.wait(17000);

  await beat("steps");
  await d.chapter({
    kicker: "ES 55",
    title: "A workspace that grows with the course",
    sub: "Shown on Practica 0, the one-day design sprint",
    steps: ["The Workspace", "The design sprint", "What you see", "Built to grow"],
  });
  await d.wait(17000);

  // ---------------------------------------------------- 1. The Workspace
  await beat("ch-workspace");
  await d.chapter({ kicker: "1 · The Workspace", title: "One place for a team's design work", sub: "Maya, at Table 3" });
  await d.wait(2800);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(600);

  await beat("w-tiles", "Each team's Workspace is made of tiles, turned on or off for each class.");
  await d.pointAt($("button.ws-tool", { hasText: "Idea board" }), { ms: 900, at: [0.5, 0.4] });
  await d.wait(3600);
  await d.pointAt($("button.ws-tool", { hasText: "Progress" }), { ms: 800, at: [0.5, 0.4] });
  await d.wait(3600);
  await d.caption(null);

  // ----------------------------------------------- 2. The design sprint
  await beat("ch-sprint");
  await d.chapter({ kicker: "2 · The design sprint", title: "Practica 0, on the idea board", sub: "Lecture 4 · The client: heating older homes without oil or gas" });
  await d.demo("cursorShow", false);
  await d.wait(3000);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(400);

  await beat("analyze", "Analyze: problems, users and stakeholders, opportunities, written as the client talks.");
  await d.click($("button.ws-tool", { hasText: "Idea board" }), { ms: 800, after: 1400 });
  await d.pointAt(column("Problems").locator(".ib-colname"), { ms: 800 });
  await d.wait(1200);
  await d.pointAt(column("Users & stakeholders").locator(".ib-colname"), { ms: 700 });
  await d.wait(1100);
  await d.pointAt(column("Opportunities").locator(".ib-colname"), { ms: 700 });
  await d.wait(2600);

  await beat("a-type", "Maya adds a note. Enter keeps the box open for the next.");
  await d.click(column("Problems").locator(".ib-add"), { ms: 900, after: 400 });
  await d.type(MAYA.analyze[0], 45);
  await d.wait(300);
  await page.keyboard.press("Enter");
  await es("step", ...script.LIVE_ANALYZE[0]);
  await d.wait(700);
  await d.type(MAYA.analyze[1], 45);
  await d.wait(300);
  await page.keyboard.press("Enter");
  await d.wait(500);
  await page.keyboard.press("Escape");

  await beat("a-live", "Teammates' notes land as they write them, on every screen.");
  await d.wait(400);
  await es("step", ...script.LIVE_ANALYZE[1]);
  await d.pointAt(note("Rooms upstairs stay cold"), { ms: 800, at: [0.4, 0.4] });
  await d.wait(1500);
  await es("step", ...script.LIVE_ANALYZE[2]);
  await d.pointAt(note("Utilities pay people"), { ms: 900, at: [0.4, 0.4] });
  await d.wait(2400);
  await d.caption(null);

  // Define: the rest of the talk plays in under the card.
  await beat("define-card");
  await d.chapter({ kicker: "Define", title: "48 notes down to 12", sub: "Twelve from each of the four, as your syllabus has it" });
  await d.demo("cursorShow", false);
  for (const [at, by, e] of script.LATE_ANALYZE) await es("step", by, e, at);
  await setTime(AT.define);
  await page.evaluate(() => document.querySelector(".ib-scroll")?.scrollTo({ top: 0 }));
  await d.wait(3600);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(500);

  await beat("d-board", "By the end of the talk: 48 notes, twelve from each of the four.");
  await d.pointAt($(".ws-faces"), { ms: 900 });
  await d.wait(4200);

  await beat("d-park", "Define: whatever isn't in the twelve is parked, with a reason. Not thrown away.");
  await d.pointAt(column("Parked").locator(".ib-colname"), { ms: 900 });
  await playIn(script.LIVE_DEFINE, 150);
  await d.wait(600);
  await d.pointAt(column("Parked").locator(".ib-note").first(), { ms: 700, at: [0.4, 0.6] });
  await d.wait(1800);

  await beat("d-last", "Maya parks the last one, and says why.");
  const last = note(MAYA.park);
  await d.drag(last, column("Parked").locator(".ib-colhead"), { at: [0.35, 0.3], to: [0.4, 1.6], ms: 1300 });
  await d.wait(900);
  const whyBox = note(MAYA.park).locator(".ib-whyin");
  await d.click(whyBox, { ms: 700, after: 200 });
  await d.type(MAYA.why, 50);
  await page.keyboard.press("Enter");
  await d.wait(900);

  await beat("d-twelve", "Twelve left in play: 5 problems, 4 users and stakeholders, 3 opportunities.");
  const counts = await es("counts");
  if (counts.Problems !== 5 || counts["Users & stakeholders"] !== 4 || counts.Opportunities !== 3) throw new Error(`Define didn't leave twelve: ${JSON.stringify(counts)}`);
  await d.spot($(".ib-cols"));
  await d.pointAt(column("Problems").locator(".ib-n"), { ms: 800 });
  await d.wait(1000);
  await d.pointAt(column("Users & stakeholders").locator(".ib-n"), { ms: 600 });
  await d.wait(900);
  await d.pointAt(column("Opportunities").locator(".ib-n"), { ms: 600 });
  await d.wait(2200);
  await d.spot(null);
  await d.caption(null);

  // Ideate and Select.
  await beat("ideate-card");
  await d.chapter({ kicker: "Ideate · Select", title: "From twelve to one pick", sub: "Optimistic and speculative first, then a vote" });
  await d.demo("cursorShow", false);
  await setTime(AT.ideate);
  await d.wait(3000);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(400);

  await beat("i-column", "Ideate: Maya adds a column for interventions.");
  await d.click($(".ib-addcol"), { ms: 1000, after: 400 });
  await d.type(MAYA.column, 60);
  await d.wait(300);
  await page.keyboard.press("Enter");
  await d.wait(900);

  await beat("i-ideas", "The table's ideas come in. Maya's is a plug-in heat pump for one room.");
  for (const [by, text] of script.LIVE_IDEATE.slice(0, 3)) {
    await es("addTo", by, MAYA.column, text);
    await d.wait(700);
  }
  await d.click(column(MAYA.column).locator(".ib-add"), { ms: 900, after: 300 });
  await d.type(MAYA.idea, 42);
  await d.wait(250);
  await page.keyboard.press("Enter");
  await d.wait(300);
  await page.keyboard.press("Escape");
  for (const [by, text] of script.LIVE_IDEATE.slice(3)) {
    await es("addTo", by, MAYA.column, text);
    await d.wait(700);
  }
  await d.wait(600);

  await beat("s-vote", "Select: three votes each. The top three are numbered.");
  await d.pointAt($(".ws-left"), { ms: 900 });
  await d.wait(1000);
  const votes = script.LIVE_SELECT;
  for (let i = 0; i < MAYA.votes.length; i++) {
    await d.click(note(MAYA.votes[i]).locator(".ib-vote"), { ms: 800, after: 500 });
    for (const v of votes.slice(i * 3, i * 3 + 3)) {
      await es("voteFor", ...v);
      await d.wait(260);
    }
  }
  await d.pointAt($(".ws-left"), { ms: 800 });
  await d.wait(900);
  // A fourth vote: none left, and the counter says so.
  await d.click(note("Street install days").locator(".ib-vote"), { ms: 800, after: 1200 });

  await beat("s-pick", "The table's pick. One representative presents it to the client for feedback.");
  await d.spot(note(MAYA.idea));
  await d.pointAt(note(MAYA.idea).locator(".ib-rank"), { ms: 800 });
  await d.wait(4200);
  await d.spot(null);
  await d.caption(null);

  // ------------------------------------------------- 3. What you see
  await beat("ch-staff");
  await d.chapter({ kicker: "3 · What you see", title: "How the board was built", sub: "Replay a table's board, or one student's part in it" });
  await d.demo("cursorShow", false);
  await setTime(AT.replay);
  await d.demo("setPersona", "faculty");
  await d.demo("facultyGo");
  await d.wait(3000);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(500);

  await beat("f-grid", "Mark sees every table on Progress, and opens Table 3's idea board.");
  await d.pointAt($("button.fp-team", { hasText: "Table 1" }), { ms: 900, at: [0.6, 0.3] });
  await d.wait(1200);
  await d.click($("button.fp-team", { hasText: "Table 3" }), { ms: 900, after: 1100 });
  await d.click(role("tab", { name: "Idea board" }), { ms: 900, after: 1200 });

  await beat("f-replay", "Played back step by step, from an empty board to the twelve and the pick.");
  const scrub = $(".br-scrub");
  await d.drag(scrub, scrub, { at: [0.01, 0.5], to: [1, 0.5], ms: 7000, hold: 400 });
  await d.wait(1600);

  await beat("f-person", "Or one student at a time: their notes stay bright, the rest fade.");
  await d.click(role("radio", { name: /Jordan P\./ }), { ms: 900, after: 900 });
  await d.pointAt(role("radio", { name: /Jordan P\./ }), { ms: 500, at: [0.7, 0.75] });
  await d.wait(1400);
  await d.click(role("button", { name: "Play" }), { ms: 800, after: 300 });
  await d.pointAt($(".br-cap"), { ms: 900, at: [0.2, 0.5] });
  await d.wait(6400);
  await d.click(role("button", { name: "Pause" }), { ms: 700, after: 500 });

  await beat("f-maya", "Each step in plain words, with the time it was taken.");
  await d.click(role("radio", { name: /Maya R\./ }), { ms: 900, after: 700 });
  await scrub.focus();
  for (let i = 0; i < 11; i++) {
    await page.keyboard.press("ArrowRight");
    await d.wait(180);
  }
  await d.pointAt($(".br-cap"), { ms: 800, at: [0.25, 0.5] });
  await d.wait(3800);
  await d.click(role("button", { name: "Now" }), { ms: 800, after: 900 });
  await d.caption(null);

  // ------------------------------------------------- 4. Built to grow
  await beat("ch-grow");
  await d.chapter({ kicker: "4 · Built to grow", title: "A workspace made of tiles", sub: "Each one turned on or off for a class" });
  await d.demo("cursorShow", false);
  await setTime(AT.evening);
  await d.demo("setPersona", "student");
  await d.demo("studentGo", "workspace");
  await d.wait(3000);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(400);

  await beat("g-progress", "Progress was built for a different class. Here it's turned on for ES 55.");
  await d.pointAt($("button.ws-tool", { hasText: "Progress" }), { ms: 900, at: [0.5, 0.4] });
  await d.wait(3400);
  await d.click($("button.ws-tool", { hasText: "Progress" }), { ms: 500, after: 1500 });

  await beat("g-fit", "Set up with your outline: milestones, sources, and the AI chats students add.");
  await d.pointAt(role("region", { name: "Timeline" }), { ms: 800, at: [0.4, 0.15] });
  await d.wait(1800);
  await d.wheel(420, 16);
  await d.wait(2200);

  await beat("g-ai", "Acknowledging generative AI, as your syllabus asks, builds up as students work.");
  const pitch = $(".sv-pg-entry", { hasText: "Our pitch to the client, in one minute" });
  await d.click(pitch.locator(".sv-pg-row"), { ms: 900, after: 1100 });
  await d.click(pitch.getByRole("button", { name: "Read the whole chat" }), { ms: 900, after: 1600 });
  await d.pointAt($(".tu-msg").first(), { ms: 800, at: [0.4, 0.4] });
  await d.wait(3600);
  await d.caption(null);

  // The same Workspace, each tile tagged: on for this class, and where it came from.
  await beat("g-tiles", "Each tile is turned on or off for a class. These two are on for ES 55.");
  await d.demo("cursorShow", false);
  await d.demo("ideas", 0);
  await d.demo("studentGo", "future");
  await d.wait(900);
  await d.demo("cursorShow", true);
  await d.pointAt($(".es-live", { hasText: "Idea board" }).locator(".es-on"), { ms: 900 });
  await d.wait(2000);
  await d.pointAt($(".es-live", { hasText: "Progress" }).locator(".es-idea-when"), { ms: 800, at: [0.62, 0.6] });
  await d.wait(3000);

  await beat("g-ideas", "Ideas, not built yet: tiles from the ES 55 outline.");
  await d.demo("cursorShow", false);
  await d.wait(600);
  for (let n = 1; n <= 7; n++) {
    await d.demo("ideas", n);
    await d.wait(n === 7 ? 1200 : 2300);
  }
  await d.demo("cursorShow", true);
  await d.pointAt($('[data-idea="House of Quality"]'), { ms: 900, at: [0.5, 0.4] });
  await d.wait(2600);
  await d.pointAt($('[data-idea="Morph chart"]'), { ms: 800, at: [0.5, 0.4] });
  await d.wait(3000);
  await d.caption(null);
  await d.demo("cursorShow", false);
  await beat("g-shape");
  await d.callout({
    title: "Yours to shape",
    items: [
      "Which tiles to turn on for ES 55, and when",
      "Votes, columns and stages to match how you run the sprint",
      "What you'd want to see as an instructor, and what you wouldn't",
    ],
    foot: "Everything here is a starting point. We'd build from your feedback.",
  });
  await d.wait(12000);
  await d.callout(null);

  // ----------------------------------------------------------- close
  await beat("outro");
  await d.chapter({ tone: "outro", title: "Collage for ES 55", sub: "A workspace that grows with the course, tile by tile. We'd love your feedback." });
  await d.wait(15000);

  const take = await film.stop();
  await browser.close();

  fs.writeFileSync(path.join(out, "marks.json"), JSON.stringify(take.marks, null, 2) + "\n");
  console.log(`${take.frames.length} frames over ${(take.ended - take.started).toFixed(1)} s`);
  assemble(take, path.join(out, "collage-es55-demo.mp4"), out);
  console.log(`Wrote ${path.join(out, "collage-es55-demo.mp4")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
