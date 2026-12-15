// Films the ES 55 demo video: node scripts/demo-video/es55/record.cjs <base-url> [out-dir]
// See README.md. Every click, drag and keystroke lands on the real screens;
// teammates' steps on Table 3's board are played in through window.__es55, so
// they arrive on Maya's screen live, as a teammate's would. The cursor,
// captions, chapter cards and callouts are the stage's overlays. Writes
// collage-es55-demo.mp4 (silent) and marks.json (when each scene starts) to
// out-dir; mix.cjs then lays the recorded narration over it.
//
// Paced to the narration: each scene lasts as long as its cue in voice.json,
// and the clicks that a line describes land on its words (word(label, t) waits
// for the moment t seconds into that cue's recording, as voice.json's
// transcript times it).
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

const VOICE = JSON.parse(fs.readFileSync(path.join(__dirname, "voice.json"), "utf8"));
const cue = (label) => {
  const c = VOICE.cues.find((c) => c.at === label);
  if (!c) throw new Error(`No narration cue for ${label}`);
  return c;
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
  const live = (name) => $(".es-live", { hasText: name });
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
  const started = {};
  const beat = async (label, caption) => {
    film.mark(label);
    started[label] = Date.now();
    if (caption !== undefined) await d.caption(caption);
  };
  /** Waits until `sec` seconds after the scene `label` began. */
  const sync = async (label, sec) => {
    const ms = started[label] + sec * 1000 - Date.now();
    if (ms > 0) await d.wait(ms);
  };
  /** Waits for the word said `t` seconds into the recording that `label`'s cue comes from. */
  const word = (label, t) => {
    const c = cue(label);
    return sync(label, c.offset + t - c.from);
  };
  /** Waits for `label`'s narration to end, then `pad` seconds more. */
  const spoken = (label, pad = 0.5) => {
    const c = cue(label);
    return sync(label, c.offset + c.to - c.from + pad);
  };

  // ---------------------------------------------------------- opening
  await beat("hello");
  await d.chapter({ tone: "title", title: "Collage for ES 55", sub: "A sketch, not a finished product: a few ways we might support your class this spring" });
  await spoken("hello", 0.3);

  await beat("steps");
  await d.chapter({
    kicker: "ES 55",
    title: "A workspace that grows with the course",
    sub: "Shown on Practica 0, the one-day design sprint",
    steps: ["The Workspace", "The design sprint", "What you see", "Built to grow"],
  });
  await spoken("steps", 0.6);

  // ---------------------------------------------------- 1. The Workspace
  await beat("ch-workspace");
  await d.chapter({ kicker: "1 · The Workspace", title: "One place for a team's design work", sub: "Maya, at Table 3" });
  await spoken("ch-workspace", 0.2);
  await d.chapter(null);
  await d.demo("cursorShow", true);

  await beat("w-tiles", "The Workspace: students do parts of the project, and you see the process.");
  await word("w-tiles", 15.6); // "So the workspace is kind of a place where students can work"
  await d.pointAt($(".ws-tools"), { ms: 1200, at: [0.3, 0.45] });
  await word("w-tiles", 24.3); // "Currently there are two tiles"
  await d.caption("Two tiles so far: the idea board and Progress.");
  await word("w-tiles", 26.6); // "idea board"
  await d.pointAt($("button.ws-tool", { hasText: "Idea board" }), { ms: 700, at: [0.5, 0.4] });
  await word("w-tiles", 27.6); // "in progress"
  await d.pointAt($("button.ws-tool", { hasText: "Progress" }), { ms: 600, at: [0.5, 0.4] });
  await spoken("w-tiles", 0.8);
  await d.caption(null);

  // ----------------------------------------------- 2. The design sprint
  await beat("ch-sprint");
  await d.chapter({ kicker: "2 · The design sprint", title: "Practica 0, on the idea board", sub: "Lecture 4 · The client: heating older homes without oil or gas" });
  await d.demo("cursorShow", false);
  await d.wait(3000);
  await d.chapter(null);
  await d.demo("cursorShow", true);

  await beat("analyze", "Analyze: problems, users and stakeholders, opportunities, written as the client talks.");
  await word("analyze", 1.0); // "when I click on the idea board"
  await d.click($("button.ws-tool", { hasText: "Idea board" }), { ms: 700, after: 600 });
  await word("analyze", 7.4); // "This is one way we could potentially support your design practicas"
  await d.pointAt(column("Problems").locator(".ib-colname"), { ms: 800 });
  await word("analyze", 13.4); // "which involves students listening to a client's talk"
  await d.pointAt(column("Users & stakeholders").locator(".ib-colname"), { ms: 700 });
  await word("analyze", 19.4); // "and writing down different solutions, ideas"
  await d.pointAt(column("Opportunities").locator(".ib-colname"), { ms: 700 });
  await spoken("analyze", 0.4);

  await beat("a-type", "Maya adds a note. Enter saves it, and the box stays open for the next.");
  await word("a-type", 35.9); // "I can easily press add a new note"
  await d.click(column("Problems").locator(".ib-add"), { ms: 800, after: 200 });
  await d.type(MAYA.analyze[0], 45); // "type my note"
  await word("a-type", 40.9); // "and then press enter"
  await page.keyboard.press("Enter");
  await es("step", ...script.LIVE_ANALYZE[0]);
  await d.wait(500);
  await d.type(MAYA.analyze[1], 40);
  await page.keyboard.press("Enter");
  await d.wait(400);
  await page.keyboard.press("Escape");

  await beat("a-live", "Every note lands on every screen at the table as it's written.");
  await d.wait(300);
  await es("step", ...script.LIVE_ANALYZE[1]);
  await d.pointAt(note("Rooms upstairs stay cold"), { ms: 700, at: [0.4, 0.4] });
  await d.wait(1200);
  await es("step", ...script.LIVE_ANALYZE[2]);
  await d.pointAt(note("Utilities pay people"), { ms: 700, at: [0.4, 0.4] });
  await spoken("a-live", 0.6);
  await d.caption(null);

  // Define: the rest of the talk plays in under the card, then the table
  // parks all but twelve while the narration says so, in one breath.
  await beat("define-card");
  await d.chapter({ kicker: "Define", title: "48 notes down to 12", sub: "Twelve from each of the four, as your syllabus has it" });
  await d.demo("cursorShow", false);
  for (const [at, by, e] of script.LATE_ANALYZE) await es("step", by, e, at);
  await setTime(AT.define);
  await page.evaluate(() => document.querySelector(".ib-scroll")?.scrollTo({ top: 0 }));
  await word("define-card", 53.7); // "... our 40 or 50 notes,"
  await d.chapter(null);
  await d.demo("cursorShow", true);

  await beat("d-park", "Define: whatever isn't in the twelve is parked, with a reason. Not thrown away.");
  await d.pointAt(column("Parked").locator(".ib-colname"), { ms: 700 });
  await playIn(script.LIVE_DEFINE, 55);
  await d.pointAt(column("Parked").locator(".ib-note").first(), { ms: 500, at: [0.4, 0.6] });

  await word("define-card", 60.1); // "by dragging and dropping"
  await beat("d-last", "Maya drags the last one to Parked, and says why.");
  const last = note(MAYA.park);
  await d.drag(last, column("Parked").locator(".ib-colhead"), { at: [0.35, 0.3], to: [0.4, 1.6], ms: 1200 });
  await d.wait(500);
  await d.click(note(MAYA.park).locator(".ib-whyin"), { ms: 600, after: 150 });
  await d.type(MAYA.why, 40);
  await page.keyboard.press("Enter");
  await d.wait(600);

  await beat("d-twelve", "Twelve left in play: 5 problems, 4 users and stakeholders, 3 opportunities.");
  const counts = await es("counts");
  if (counts.Problems !== 5 || counts["Users & stakeholders"] !== 4 || counts.Opportunities !== 3) throw new Error(`Define didn't leave twelve: ${JSON.stringify(counts)}`);
  await d.spot($(".ib-cols"));
  await d.pointAt(column("Problems").locator(".ib-n"), { ms: 600 });
  await d.wait(700);
  await d.pointAt(column("Users & stakeholders").locator(".ib-n"), { ms: 500 });
  await d.wait(600);
  await d.pointAt(column("Opportunities").locator(".ib-n"), { ms: 500 });
  await d.wait(1500);
  await d.spot(null);

  // Ideate and Select: no narration of their own, so kept short.
  await setTime(AT.ideate);
  await beat("i-column", "Ideate: Maya adds a column for interventions.");
  await d.click($(".ib-addcol"), { ms: 800, after: 300 });
  await d.type(MAYA.column, 45);
  await page.keyboard.press("Enter");
  await d.wait(500);

  await beat("i-ideas", "The table's ideas come in. Maya's: a plug-in heat pump for one room.");
  for (const [by, text] of script.LIVE_IDEATE.slice(0, 3)) {
    await es("addTo", by, MAYA.column, text);
    await d.wait(350);
  }
  await d.click(column(MAYA.column).locator(".ib-add"), { ms: 700, after: 200 });
  await d.type(MAYA.idea, 30);
  await page.keyboard.press("Enter");
  await d.wait(200);
  await page.keyboard.press("Escape");
  for (const [by, text] of script.LIVE_IDEATE.slice(3)) {
    await es("addTo", by, MAYA.column, text);
    await d.wait(350);
  }
  await d.wait(300);

  await beat("s-vote", "Select: three votes each. The top three are numbered.");
  const votes = script.LIVE_SELECT;
  for (let i = 0; i < MAYA.votes.length; i++) {
    await d.click(note(MAYA.votes[i]).locator(".ib-vote"), { ms: 650, after: 250 });
    for (const v of votes.slice(i * 3, i * 3 + 3)) {
      await es("voteFor", ...v);
      await d.wait(150);
    }
  }
  await d.pointAt($(".ws-left"), { ms: 600 });
  await d.wait(500);
  // A fourth vote: none left, and the counter says so.
  await d.click(note("Street install days").locator(".ib-vote"), { ms: 650, after: 900 });

  await beat("s-pick", "The table's pick. One representative presents it to the client for feedback.");
  await d.spot(note(MAYA.idea));
  await d.pointAt(note(MAYA.idea).locator(".ib-rank"), { ms: 700 });
  await d.wait(3000);
  await d.spot(null);
  await d.caption(null);

  // ------------------------------------------------- 3. What you see
  await beat("ch-staff");
  await d.chapter({ kicker: "3 · What you see", title: "How the board was built", sub: "Replay a table's board, or one student's part in it" });
  await d.demo("cursorShow", false);
  await setTime(AT.replay);
  await d.demo("setPersona", "faculty");
  await d.demo("facultyGo");
  await d.wait(2600);
  await d.chapter(null);
  await d.demo("cursorShow", true);

  await beat("f-grid", "Mark sees every table on Progress, and opens Table 3's idea board.");
  await d.pointAt($("button.fp-team", { hasText: "Table 1" }), { ms: 800, at: [0.6, 0.3] });
  await d.wait(900);
  await d.click($("button.fp-team", { hasText: "Table 3" }), { ms: 800, after: 900 });
  await d.click(role("tab", { name: "Idea board" }), { ms: 800, after: 600 });
  await spoken("f-grid", 0.3);

  await beat("f-replay", "Played back step by step: who wrote what, how many, and in what order.");
  const scrub = $(".br-scrub");
  await word("f-replay", 9.3); // "Specifically you can see who wrote what post-it note"
  await d.drag(scrub, scrub, { at: [0.01, 0.5], to: [0.5, 0.5], ms: 7500, hold: 300 });
  await word("f-replay", 18.0); // "the timing between post-it notes ... with a live playback"
  await d.click(role("button", { name: "Play" }), { ms: 600, after: 200 });
  await spoken("f-replay", 0.5);

  await beat("f-person", "Or one student's part: their notes highlighted, everyone else's greyed out.");
  await word("f-person", 2.1); // "Let's say I click on Jordan"
  await d.click(role("radio", { name: /Jordan P\./ }), { ms: 800, after: 300 });
  await word("f-person", 4.3); // "then I can see Jordan's notes, they become highlighted"
  await d.click(role("button", { name: "Play" }), { ms: 600, after: 200 });
  await word("f-person", 6.6); // "relative to all the other sticky notes that the table wrote"
  // To Jordan's last step: the whole board, Jordan's notes in full colour. ("Now" would go back to everyone.)
  await d.drag(scrub, scrub, { at: [0.06, 0.5], to: [1, 0.5], ms: 2200, hold: 200 });
  await spoken("f-person", 0.6);
  await d.caption(null);

  // ------------------------------------------------- 4. Built to grow
  await beat("ch-grow");
  await d.chapter({ kicker: "4 · Built to grow", title: "A workspace made of tiles", sub: "Each one turned on or off for a class" });
  await d.demo("cursorShow", false);
  await setTime(AT.evening);
  await d.demo("setPersona", "student");
  await d.demo("studentGo", "workspace");
  await spoken("ch-grow", 0.2);
  await d.chapter(null);
  await d.demo("cursorShow", true);

  await beat("g-progress", "Progress was built for a different class. Here it's turned on for ES 55.");
  await word("g-progress", 8.1); // "An example of this is really progress"
  await d.pointAt($("button.ws-tool", { hasText: "Progress" }), { ms: 700, at: [0.5, 0.4] });
  await word("g-progress", 10.3); // "this progress button"
  await d.click($("button.ws-tool", { hasText: "Progress" }), { ms: 400, after: 1200 });
  await d.pointAt(role("region", { name: "Timeline" }), { ms: 800, at: [0.4, 0.15] });
  await spoken("g-progress", 0.4);

  await beat("g-fit", "Set up with your outline: milestones, sources, and the AI chats students add.");
  await word("g-fit", 29.0); // "if you set up an outline, set milestones"
  await d.pointAt(role("region", { name: "Timeline" }), { ms: 700, at: [0.3, 0.06] });
  await word("g-fit", 31.0); // "and potential sources"
  await d.wheel(420, 16);
  await spoken("g-fit", 0.4);

  await beat("g-ai", "Acknowledging generative AI, as your syllabus asks, builds up as students work.");
  const pitch = $(".sv-pg-entry", { hasText: "Our pitch to the client, in one minute" });
  await word("g-ai", 36.0); // "this progress tab keeps track of how students are using AI"
  await d.click(pitch.locator(".sv-pg-row"), { ms: 800, after: 600 });
  await word("g-ai", 41.2); // "Because your syllabus asks"
  await d.click(pitch.getByRole("button", { name: "Read the whole chat" }), { ms: 800, after: 1200 });
  await d.pointAt($(".tu-msg").first(), { ms: 700, at: [0.4, 0.4] });
  await spoken("g-ai", 0.5);
  await d.caption(null);

  // The same Workspace, each tile tagged: on for this class, and where it came from.
  await beat("g-tiles", "The Workspace: new to Collage, and very much a work in progress.");
  await d.demo("cursorShow", false);
  await d.demo("ideas", 0);
  await d.demo("off", []);
  await d.demo("studentGo", "future");
  await d.wait(700);
  await d.demo("cursorShow", true);
  await d.pointAt(live("Idea board").locator(".es-idea-when"), { ms: 800, at: [0.3, 0.6] });
  await spoken("g-tiles", 0.2);

  await beat("g-modular", "Each tile is turned on or off for a class. These two are on for ES 55.");
  await word("g-modular", 3.5); // "it's modular and each tile can be turned off or on"
  await d.pointAt(live("Idea board").locator(".es-idea-tag"), { ms: 600 });
  await d.wait(700);
  await d.pointAt(live("Progress").locator(".es-idea-tag"), { ms: 500 });
  await word("g-modular", 7.7); // "the progress thing is not useful"
  await d.caption("Not useful for a class? Turn that tile off.");
  await word("g-modular", 8.6); // "We can turn it off"
  await d.click(live("Progress").locator(".es-idea-tag"), { ms: 300, after: 0 });
  await d.demo("off", ["Progress"]);
  await d.pointAt(live("Progress"), { ms: 500, at: [1.1, 0.85] });
  await spoken("g-modular", 0.1);

  await beat("g-ideas", "Or add tiles made for your class. Ideas, not built yet, from the ES 55 outline.");
  await d.demo("cursorShow", false);
  for (let n = 1; n <= 7; n++) {
    await d.demo("ideas", n);
    await d.wait(750);
  }
  await spoken("g-ideas", 0.8);
  await d.caption(null);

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
  await spoken("g-shape", 0.5);
  await d.callout(null);

  // ----------------------------------------------------------- close
  await beat("outro");
  await d.chapter({ tone: "outro", title: "Collage for ES 55", sub: "A workspace that grows with the course, tile by tile. We'd love your feedback." });
  await spoken("outro", 2.0);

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
