// Films the demo video: node scripts/demo-video/record.cjs <base-url> [out-dir]
// See README.md. Every click lands on the real screens; the cursor, captions
// and chapter cards are the stage's overlays. Writes collage-demo.mp4 and
// marks.json (when each beat starts, for the voiceover) to out-dir.

const fs = require("node:fs");
const path = require("node:path");
const { openStage } = require("./stage.cjs");
const { startFilming, assemble, director } = require("./film.cjs");

const DEMO_DAY = "2027-03-24T14:40:00Z";

async function main() {
  const base = process.argv[2] || "http://localhost:5180";
  const out = path.resolve(process.argv[3] || "out/demo-video");
  fs.mkdirSync(out, { recursive: true });

  const { browser, page } = await openStage(base);
  const d = director(page);
  const $ = (sel, opts) => page.locator(sel, opts);
  const role = (r, opts) => page.getByRole(r, opts);
  const popup = page.frameLocator(".dv-popup-frame");

  // Let fonts and the first reads settle before the first frame.
  await d.chapter({ tone: "title", title: "Collage", sub: "" });
  await d.wait(2500);

  const film = await startFilming(page, path.join(out, "frames"));
  const beat = async (label, caption) => {
    film.mark(label);
    if (caption !== undefined) await d.caption(caption);
  };

  // ------------------------------------------------------------ title
  await beat("title");
  await d.chapter({ tone: "title", title: "Collage", sub: "Capture, Progress and Projects: how a team's work with AI becomes a record students and teachers can use" });
  await d.wait(7800);

  // ------------------------------------------------------- 1. Capture
  await beat("ch1");
  await d.chapter({ kicker: "1 · Students", title: "Chats are logged as students work", sub: "Collage Capture, a browser extension" });
  await d.wait(3800);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(900);

  await beat("chat", "Ben works in the team's Claude project, as usual.");
  await d.click($('[data-testid="claude-input"]'), { ms: 900 });
  await d.type("Compare Intercom Fin's per-resolution price with Zendesk's AI agent pricing for our claim.");
  await d.wait(350);
  await page.keyboard.press("Enter");
  await page.locator('[data-testid="claude-answer"]', { hasText: "two models." }).waitFor();
  await d.wait(1800);

  await beat("popup", "Collage Capture runs in the browser and checks for new chats every few hours.");
  await d.click($('[data-testid="ext-icon"]'), { ms: 900, after: 1200 });
  await d.pointAt(popup.locator("#status"), { ms: 700 });
  await d.wait(2600);

  await beat("scan", "Ben can also scan now. Nothing is recorded yet: new chats wait for a decision.");
  await d.click(popup.locator("#scan"), { after: 300 });
  await page.locator(".dv-ext-badge").waitFor();
  await d.wait(900);
  await d.pointAt($(".dv-ext-badge"), { ms: 600 });
  await d.wait(3200);

  await beat("review", "The arrow opens Collage, to review what was found.");
  await d.click(popup.locator("#origin-link"), { after: 1600 });
  await d.pointAt($('[data-testid="capture-linked"]'), { ms: 700, at: [0.35, 0.5] });
  await d.wait(2200);

  await beat("suggest", "Collage suggests which chats are group work. Ones that look personal start unticked.");
  await d.scrollTo(role("heading", { name: "New chats" }), { block: "start", ms: 1300 });
  await d.pointAt($("li.sv-im-row", { hasText: "Intercom Fin vs Zendesk pricing" }), { ms: 800, at: [0.3, 0.5] });
  await d.wait(1800);
  await d.pointAt($("li.sv-im-row", { hasText: "Letter for my visa appointment" }), { ms: 800, at: [0.3, 0.5] });
  await d.spot($("li.sv-im-row", { hasText: "Letter for my visa appointment" }));
  await d.wait(3400);
  await d.spot(null);
  await d.scrollTo($("li.sv-im-row", { hasText: "Zendesk: seat vs resolution pricing" }), { ms: 1100 });
  await d.pointAt($("li.sv-im-row", { hasText: "Zendesk: seat vs resolution pricing" }), { ms: 700, at: [0.3, 0.5] });
  await d.caption("A chat already on the record comes back with just its new messages.");
  await d.wait(3400);

  await beat("save", "Ticked chats go on the record. Unticked ones are never stored.");
  await d.click(role("button", { name: "Save my choices" }), { ms: 900, after: 1300 });
  await d.pointAt($('[data-testid="import-result"]'), { ms: 700, at: [0.4, 0.3] });
  await d.wait(3000);

  // ------------------------------------------------------ 2. Progress
  await beat("ch2");
  await d.chapter({ kicker: "2 · Students", title: "Every chat, on one timeline", sub: "The Progress tab, and an assistant that reads it" });
  await d.click(role("button", { name: "See your chats" }), { ms: 300, after: 300 });
  await d.wait(3200);
  await d.chapter(null);
  await d.wait(600);

  await beat("chats", "Your chats: everything Ben has added, newest first, with each upload marked.");
  await d.pointAt($("button.sv-ch-item").first(), { ms: 900 });
  await d.wait(1500);
  await d.pointAt($(".tu-marker").first(), { ms: 800 });
  await d.wait(2400);

  await beat("progress", "Progress puts the team's chats, sources and milestones on one timeline.");
  await d.click(role("button", { name: "Progress" }).first(), { ms: 900, after: 1200 });
  await d.pointAt(role("region", { name: "Timeline" }), { ms: 800, at: [0.45, 0.45] });
  await d.wheel(520, 16);
  await d.wait(1200);
  await d.wheel(-520, 16);
  await d.wait(1500);

  await beat("bib", "Ask the assistant for a bibliography of every source on the record…");
  await d.click(role("button", { name: "Bibliography" }), { ms: 1000, after: 2400 });
  await d.click(role("button", { name: "Harvard" }), { ms: 800, after: 900 });
  await d.caption("…in APA or Harvard, ready to copy into the report.");
  await d.click(role("button", { name: /Copy Harvard list/ }), { ms: 700, after: 2000 });

  await beat("weak", "Or ask where the argument is weak.");
  await d.click(role("button", { name: "What’s weak?" }), { ms: 900, after: 2200 });
  await d.pointAt($(".sv-pg-ai").last(), { ms: 800, at: [0.5, 0.2] });
  await d.caption("Too little of the team's own evidence, and work that rests on no source.");
  await d.wait(6200);
  await beat("jump", "Each point links to the entry it's about.");
  await d.click($(".sv-pg-chips").last().getByRole("button", { name: "Interview", exact: true }), { ms: 900, after: 1800 });
  await d.wait(2200);

  // ------------------------------------------------------- 3. Control
  await beat("ch3");
  await d.chapter({ kicker: "3 · Students", title: "Students decide what stays", sub: "Redact a message, or delete a whole chat" });
  await d.wait(600);
  await $(".sv-pg-entry", { has: $(".sv-pg-title", { hasText: "Red-team plan for our artifact" }) }).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await d.wait(2600);
  await d.chapter(null);
  await d.wait(500);

  await beat("redact-open", "A message in a recorded chat that Ben would rather keep private…");
  const redteamRow = $("button.sv-pg-row", { hasText: "Red-team plan for our artifact" });
  await d.click(redteamRow, { ms: 900, after: 900, at: [0.3, 0.5] });
  await d.click($(".sv-pg-detail").getByRole("button", { name: "Redact or delete" }), { ms: 800, after: 1500 });
  const aside = $(".tu-msg", { hasText: "family emergency" });
  await d.scrollTo(aside, { ms: 900 });
  await d.pointAt(aside, { ms: 800, at: [0.5, 0.5] });
  await d.wait(1600);

  await beat("redact", "…can be redacted. It can't be undone, and nobody can read it again.");
  await d.click(page.getByRole("button", { name: /^Redact your message from/ }).last(), { ms: 800, after: 900 });
  await d.wait(1800);
  await d.click(role("group", { name: "Confirm redaction" }).getByRole("button", { name: "Redact", exact: true }), { ms: 800, after: 1200 });
  await d.pointAt($(".tu-msg.redacted").last(), { ms: 700 });
  await d.caption("The teaching team will see that a message was there, never what it said.");
  await d.wait(3600);

  await beat("delete-open", "Or a whole chat that went on the record by mistake…");
  await d.click($("button.sv-ch-item", { hasText: "Cover letter for a summer internship" }), { ms: 1000, after: 1500 });
  await d.pointAt($("#tr-chat-title"), { ms: 800, at: [0.3, 0.5] });
  await d.wait(3800);

  await beat("delete", "…can be deleted. It leaves the record for good, and the teaching team never sees it.");
  await d.click(role("button", { name: "Delete chat" }), { ms: 800, after: 900 });
  await d.pointAt(role("group", { name: "Confirm deleting this chat" }), { ms: 700, at: [0.3, 0.5] });
  await d.wait(3400);
  await d.click(role("group", { name: "Confirm deleting this chat" }).getByRole("button", { name: "Delete chat", exact: true }), { ms: 800, after: 1200 });
  await d.pointAt($(".sv-ch-done"), { ms: 700, at: [0.4, 0.5] });
  await d.caption("Collage Capture won't record it again unless Ben adds it back.");
  await d.wait(4200);
  await beat("left-off", "And chats left unticked never reached Collage at all.");
  await d.wait(4800);
  await d.caption(null);

  // ----------------------------------------------- 4. Teaching team
  await beat("ch4");
  await d.chapter({ kicker: "4 · Faculty", title: "Teachers see what teams chose to share", sub: "Youngjin, MG486" });
  await d.demo("cursorShow", false);
  await d.wait(500);
  await d.demo("setPersona", "faculty");
  await d.wait(3200);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(600);

  await beat("f-grid", "Progress shows every team at a glance: milestones, chats and sources, and who has gone quiet.");
  await d.pointAt($("button.fp-team", { hasText: "Team Delta" }), { ms: 900, at: [0.75, 0.2] });
  await d.wait(3800);
  await d.click($("button.fp-team", { hasText: "Team Alpha" }), { ms: 900, after: 1500 });

  await beat("f-team", "Team Alpha's timeline, as the team recorded it.");
  await d.wait(2600);
  await d.click(role("tab", { name: "Chats" }), { ms: 900, after: 1300 });

  await beat("f-chats", "Every chat the team chose to keep, filterable by student. Ben's deleted chat isn't there.");
  await d.pointAt($(".fp-filter"), { ms: 800 });
  await d.wait(1600);
  await d.click($(".fp-pill", { hasText: /^Ben/ }), { ms: 700, after: 3600 });
  await d.click(role("button", { name: /Red-team plan for our artifact/ }), { ms: 800, after: 1300 });
  await beat("f-redacted", "Ben's redaction shows only as a marker.");
  await d.spot($(".tu-msg.redacted").last());
  await d.pointAt($(".tu-msg.redacted").last(), { ms: 700, at: [0.2, 0.5] });
  await d.wait(3200);
  await d.spot(null);
  await d.click($(".fp-pill", { hasText: /^Sam/ }), { ms: 800, after: 1200 });
  await d.click($(".fp-pill", { hasText: /^Everyone/ }), { ms: 700, after: 1000 });

  await beat("f-export", "Any chat can be exported for a closer look.");
  await d.click(role("button", { name: "Export" }), { ms: 900, after: 2200 });
  await beat("f-agent", null);
  await d.caption(null);
  await d.callout({
    title: "Then, with your own AI agent",
    items: [
      "Teamwork: who raised which ideas, and who built on them",
      "Work distribution: who did what, and when",
      "Use of AI: where it helped, and where it stood in for thinking",
    ],
    foot: "The record is the team's own chats, unchanged since recorded.",
  });
  await d.wait(16500);
  await d.callout(null);

  // ----------------------------------------------------- 5. Projects
  await beat("ch5");
  await d.chapter({ kicker: "5 · Faculty", title: "Demo Day grading", sub: "Wednesday 24 March: Team Alpha presents" });
  await d.demo("cursorShow", false);
  await page.clock.setSystemTime(new Date(DEMO_DAY));
  await d.demo("facultyGo", "projects");
  await d.wait(3800);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(600);

  await beat("pj-list", "Projects: each project fair or presentation day, graded team by team against a rubric.");
  await d.pointAt($(".pj-card", { hasText: "Week 8" }), { ms: 900 });
  await d.wait(2400);
  await d.click($(".pj-card", { hasText: "Demo Day" }), { ms: 900, after: 1400 });

  await beat("pj-page", "Three judges per team. Their progress shows live as they grade.");
  await d.pointAt($("li.pj-teamrow", { hasText: "Team Beta" }).locator(".pj-teamscore"), { ms: 900 });
  await d.wait(2400);
  await d.click(page.getByRole("button", { name: "Team Alpha, Youngjin: in progress" }), { ms: 900, after: 1500 });

  await beat("pj-sheet", "Youngjin grades Team Alpha against the MG486 panel rubric while they present.");
  await d.wait(1800);
  const robust = page.getByRole("radiogroup", { name: "Robustness under questioning score" });
  await d.scrollTo(robust, { ms: 1100 });
  await d.click(robust.getByRole("radio", { name: /^5/ }), { ms: 900, after: 600 });
  await d.click(page.getByLabel(/^Why Robustness under questioning/), { ms: 700, after: 200 });
  await d.type("Took Team Beta's attack on 2028 head on; every member defended the work, Sam on the calculator.", 26);
  await d.wait(700);

  const design = page.getByRole("radiogroup", { name: "Design rationale and ethics score" });
  await d.scrollTo(design, { ms: 1100 });
  await d.click(design.getByRole("radio", { name: /^4/ }), { ms: 900, after: 600 });
  await d.click(page.getByLabel(/^Why Design rationale and ethics/), { ms: 700, after: 200 });
  await d.type("Clear on who carries the risk if AI adds support work.", 26);
  await d.wait(700);

  await beat("pj-reqs", "Requirements are met or not; one that isn't met can cap a score.");
  const reqs = [
    "Own evidence (at least a quarter of the dossier)",
    "Claim registered in Week 3",
    "Record of the process",
    "Unseen test questions",
    "No fabricated or misattributed citation",
    "Individual defence",
    "Rejected alternatives",
  ];
  await d.scrollTo(page.getByRole("radiogroup", { name: `${reqs[0]}: met or not` }), { block: "start", ms: 1100 });
  for (const r of reqs) {
    const met = page.getByRole("radiogroup", { name: `${r}: met or not` }).getByRole("radio", { name: "Met", exact: true });
    // Centred, so the sheet's sticky footer never sits over it.
    await met.evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
    await d.wait(380);
    await d.click(met, { ms: 420, after: 260 });
  }
  await d.wait(600);

  await beat("pj-notes", "Judges-only notes, like what an AI audit flagged, stay with the teaching team.");
  const audit = page.getByLabel("AI audit flags: notes");
  await d.scrollTo(audit, { ms: 1100 });
  await d.click(audit, { ms: 800, after: 200 });
  await d.type("Agent flagged one quote with no source in the dossier; Megan showed it came from the team's interview notes. No action.", 22);
  await d.wait(2200);

  await beat("pj-done", "Mark done, and the team's score updates for the whole panel.");
  await d.click(role("button", { name: "Mark done" }), { ms: 1000, after: 1600 });
  await d.click(role("button", { name: "Back to teams" }), { ms: 900, after: 1500 });
  await d.spot($("li.pj-teamrow", { hasText: "Team Alpha" }));
  await d.pointAt($("li.pj-teamrow", { hasText: "Team Alpha" }).locator(".pj-teamscore"), { ms: 800 });
  await d.wait(3000);
  await d.spot(null);

  await beat("pj-release", "When every team is graded, one step releases the results to students. Judges-only notes stay private.");
  await d.click(role("button", { name: "Release results" }), { ms: 1000, after: 900 });
  await d.pointAt(role("alertdialog"), { ms: 700, at: [0.5, 0.4] });
  await d.wait(4200);
  await d.click(role("alertdialog").getByRole("button", { name: "Cancel" }), { ms: 700, after: 800 });
  await d.caption(null);
  await d.wait(800);

  // ----------------------------------------------------------- outro
  await beat("outro");
  await d.demo("cursorShow", false);
  await d.chapter({ tone: "outro", title: "Collage", sub: "Students keep an honest record of how they work with AI. Teachers see the process, not just the product." });
  await d.wait(8800);

  const take = await film.stop();
  await browser.close();

  fs.writeFileSync(path.join(out, "marks.json"), JSON.stringify(take.marks, null, 2) + "\n");
  console.log(`${take.frames.length} frames over ${(take.ended - take.started).toFixed(1)} s`);
  assemble(take, path.join(out, "collage-demo.mp4"), out);
  console.log(`Wrote ${path.join(out, "collage-demo.mp4")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
