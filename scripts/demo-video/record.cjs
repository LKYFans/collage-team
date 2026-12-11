// Films the demo video: node scripts/demo-video/record.cjs <base-url> [out-dir]
// See README.md. Every click lands on the real screens; the cursor, captions,
// chapter cards and the claude.ai slot are the stage's overlays. Writes
// collage-demo.mp4 and marks.json (when each beat starts, for the voiceover)
// to out-dir.
//
// Four stages, as MG486 runs: teams form in Week 1 (the seminar leader, with
// the assistant), students research with AI, the team builds its artifact,
// and a panel grades it. Where Ben works in
// claude.ai, the video shows a slot: real claude.ai footage goes there
// (voiceover.md's shot list).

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
  await d.chapter({ tone: "title", title: "Collage for MG486", sub: "" });
  await d.wait(2500);

  const film = await startFilming(page, path.join(out, "frames"));
  const beat = async (label, caption) => {
    film.mark(label);
    if (caption !== undefined) await d.caption(caption);
  };

  // ---------------------------------------------------------- opening
  await beat("hello");
  await d.chapter({ tone: "title", title: "Collage for MG486", sub: "A proof of concept: AI-assisted group work, with a verifiable trace of the process" });
  await d.wait(22500);

  await beat("steps");
  await d.chapter({ kicker: "MG486", title: "Four steps, one idea", sub: "Support AI-assisted group work, and leave a verifiable trace of the process", steps: ["Teams", "Research with AI", "The artifact", "The panel"] });
  // Behind the card: the seminar leader's Teams screen, ready for stage 1.
  await d.demo("setPersona", "faculty");
  await d.demo("setStaff", "leader");
  await d.demo("facultyGo", "teams");
  await d.wait(25000);

  // ---------------------------------------------------------- 1. Teams
  await beat("ch-teams");
  await d.chapter({ kicker: "1 · Teams", title: "Teams form in Week 1", sub: "Your seminar leader, with Collage's assistant" });
  await d.wait(2800);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(700);

  await beat("t-builder", "Week 1: teams of five or six within each seminar group, no more than two from one programme, mixing technical training.");
  await d.pointAt(page.getByRole("button", { name: /Week 1 icebreaker/ }), { ms: 900 });
  await d.wait(1800);
  await d.pointAt($(".t-teamcard").first(), { ms: 800, at: [0.5, 0.35] });
  await d.wait(5800);

  await beat("t-ask", "Your seminar leader attaches the class spreadsheet and asks the assistant.");
  await d.click(role("button", { name: "Assistant", exact: true }), { ms: 900, after: 900 });
  const classFile = await page.evaluate(() => window.__demoClassFile);
  const assistant = $('aside[aria-label="Assistant"]');
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), d.click(assistant.getByRole("button", { name: /Attach a file/ }), { ms: 800, after: 100 })]);
  await chooser.setFiles({ name: classFile.name, mimeType: "text/csv", buffer: Buffer.from(classFile.text) });
  await d.wait(900);
  await d.click(assistant.locator("textarea"), { ms: 700, after: 300 });
  // Attaching a file starts the box with "Make new teams of 4." The seminar leader types over it.
  await page.keyboard.press("ControlOrMeta+A");
  await d.wait(250);
  await d.type("Make teams of 5 or 6 within each seminar group. No more than 2 from one programme, and mix technical and less technical training.", 26);
  await d.wait(500);
  await page.keyboard.press("Enter");
  await assistant.locator(".fv-as-draft").waitFor();
  await d.wait(500);

  await beat("t-draft", "It drafts the teams in code, and checks every rule against the spreadsheet.");
  await d.pointAt(assistant.locator(".fv-as-checks"), { ms: 800, at: [0.4, 0.3] });
  await d.spot(assistant.locator(".fv-as-checks"));
  await d.wait(3600);
  await d.spot(null);
  await d.click(assistant.getByRole("button", { name: /Show the 5 teams/ }), { ms: 800, after: 900 });
  await d.scrollTo(assistant.locator(".fv-as-teams"), { block: "start", ms: 1200 });
  await d.pointAt(assistant.locator(".fv-as-teams li").first(), { ms: 700, at: [0.4, 0.3] });
  await d.wait(2400);

  await beat("t-apply", "One click applies them.");
  await d.click(assistant.getByRole("button", { name: "Apply", exact: true }), { ms: 900, after: 1600 });
  await $(".t-teamcard").filter({ has: page.locator('input[aria-label="Team name"][value="Team 1"]') }).waitFor();
  await d.pointAt($(".t-teamcard").first(), { ms: 900, at: [0.5, 0.35] });
  await d.wait(3600);
  await d.caption(null);

  // ------------------------------------------------------- 2. Research
  await beat("ch-research");
  await d.chapter({ kicker: "2 · Research with AI", title: "Weekly research, captured", sub: "Ben, Team Alpha" });
  await d.demo("cursorShow", false);
  await d.demo("setStaff", "instructor");
  await d.demo("setPersona", "student");
  await d.demo("setTab", "collage");
  await d.wait(2800);
  await d.chapter(null);

  await beat("claude");
  await d.demo("slot", {
    label: "Clip A · real claude.ai",
    title: "Ben, in his team's Claude project",
    lines: [
      "Project: MG486 Team Alpha: Zendesk",
      "He asks: Compare Intercom Fin's per-resolution price with Zendesk's AI agent pricing for our claim.",
      "Claude answers; let it stream for a few seconds.",
    ],
  });
  await d.wait(12800);
  await d.demo("slot", null);
  await d.demo("cursorShow", true);
  await d.wait(500);

  await beat("scan", "Collage Capture scans every few hours, or when Ben asks.");
  await d.click($('[data-testid="ext-icon"]'), { ms: 900, after: 1000 });
  await d.click(popup.locator("#scan"), { ms: 800, after: 300 });
  await page.locator(".dv-ext-badge").waitFor();
  await d.wait(700);
  await d.pointAt($(".dv-ext-badge"), { ms: 600 });
  await d.wait(1600);

  await beat("added", "It knows the course brief and the team's project, so it adds only the chats about the project.");
  await d.click(popup.locator("#origin-link"), { after: 600 });
  await $('[data-testid="import-result"]').waitFor();
  await d.wait(400);
  await d.scrollTo($('[data-testid="import-result"]'), { ms: 1200 });
  await d.pointAt($(".sv-im-added"), { ms: 800, at: [0.3, 0.2] });
  await d.spot($('[data-testid="import-result"]'));
  await d.wait(6800);

  await beat("personal", "Nothing to tick. A personal chat, like his visa letter, never leaves his browser.");
  await d.pointAt($('[data-testid="import-result"] p'), { ms: 800, at: [0.5, 0.75] });
  await d.wait(4600);
  await d.spot(null);

  await beat("progress", "Everything lands on the team's Progress timeline.");
  await d.click(role("button", { name: "Progress" }).first(), { ms: 900, after: 1200 });
  await d.pointAt(role("region", { name: "Timeline" }), { ms: 800, at: [0.45, 0.45] });
  await d.wheel(520, 16);
  await d.wait(1200);
  await d.wheel(-520, 16);
  await d.wait(900);

  await beat("bib", "Ask the assistant for a bibliography of every source the team used…");
  await d.click(role("button", { name: "Bibliography" }), { ms: 1000, after: 2200 });
  await d.click(role("button", { name: "Harvard" }), { ms: 800, after: 900 });
  await d.caption("…in APA or Harvard, ready to copy into the report.");
  await d.click(role("button", { name: /Copy Harvard list/ }), { ms: 700, after: 1800 });

  await beat("weak", "Or ask where the argument is weak. Each point links to its entry.");
  await d.click(role("button", { name: "What’s weak?" }), { ms: 900, after: 2200 });
  await d.pointAt($(".sv-pg-ai").last(), { ms: 800, at: [0.5, 0.2] });
  await d.wait(2600);
  await d.click($(".sv-pg-chips").last().getByRole("button", { name: "Interview", exact: true }), { ms: 900, after: 2200 });
  await d.caption(null);

  // ------------------------------------------------------- 3. Artifact
  await beat("ch-artifact");
  await d.chapter({ kicker: "3 · The artifact", title: "The process stays on the record", sub: "Students stay in control. You see how the work was built." });
  await d.demo("cursorShow", false);
  await d.demo("studentGo", "chats");
  await d.wait(2800);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(500);

  await beat("a-record", "Every chat that shaped the artifact stays on the record: the build conversations your syllabus asks for.");
  await d.pointAt($("button.sv-ch-item").first(), { ms: 900 });
  await d.wait(2600);
  await d.pointAt($(".tu-marker").first(), { ms: 800 });
  await d.wait(6200);

  await beat("delete", "Just like in Claude, Ben can delete any chat. It's gone from the record for good.");
  await d.click($("button.sv-ch-item", { hasText: "Planning our team's meeting times" }), { ms: 1000, after: 1200 });
  await d.pointAt($("#tr-chat-title"), { ms: 700, at: [0.3, 0.5] });
  await d.wait(1400);
  await d.click(role("button", { name: "Delete chat" }), { ms: 800, after: 900 });
  await d.pointAt(role("group", { name: "Confirm deleting this chat" }), { ms: 700, at: [0.3, 0.5] });
  await d.wait(2200);
  await d.click(role("group", { name: "Confirm deleting this chat" }).getByRole("button", { name: "Delete chat", exact: true }), { ms: 800, after: 1200 });
  await d.pointAt($(".sv-ch-done"), { ms: 700, at: [0.4, 0.5] });
  await d.wait(1600);

  await beat("redact", "He can also redact a single message. Only a marker is left.");
  await d.click($("button.sv-ch-item", { hasText: "Red-team plan for our artifact" }), { ms: 900, after: 1000 });
  const aside = $(".tu-msg", { hasText: "family emergency" });
  await d.scrollTo(aside, { ms: 900 });
  await d.pointAt(aside, { ms: 700, at: [0.5, 0.5] });
  await d.wait(900);
  await d.click(page.getByRole("button", { name: /^Redact your message from/ }).last(), { ms: 800, after: 900 });
  await d.click(role("group", { name: "Confirm redaction" }).getByRole("button", { name: "Redact", exact: true }), { ms: 800, after: 1100 });
  await d.pointAt($(".tu-msg.redacted").last(), { ms: 700 });
  await d.wait(2200);
  await d.caption(null);

  await beat("f-grid", "Youngjin sees every team at a glance, and who has gone quiet.");
  await d.demo("cursorShow", false);
  await d.demo("setPersona", "faculty");
  await d.demo("facultyGo", "progress");
  await d.wait(1200);
  await d.demo("cursorShow", true);
  await d.pointAt($("button.fp-team", { hasText: "Team Delta" }), { ms: 900, at: [0.75, 0.2] });
  await d.wait(4000);
  await d.click($("button.fp-team", { hasText: "Team Alpha" }), { ms: 900, after: 1300 });

  await beat("f-chats", "Everything the team kept, filterable by student. The deleted chat isn't there; the redaction is a marker.");
  await d.click(role("tab", { name: "Chats" }), { ms: 900, after: 1100 });
  await d.click($(".fp-pill", { hasText: /^Ben/ }), { ms: 700, after: 1600 });
  await d.click(role("button", { name: /Red-team plan for our artifact/ }), { ms: 800, after: 1200 });
  await d.spot($(".tu-msg.redacted").last());
  await d.pointAt($(".tu-msg.redacted").last(), { ms: 700, at: [0.2, 0.5] });
  await d.wait(3000);
  await d.spot(null);
  await d.click($(".fp-pill", { hasText: /^Everyone/ }), { ms: 700, after: 800 });

  await beat("f-agent", "Export the chats, and go over them with an AI agent.");
  await d.click(role("button", { name: "Export" }), { ms: 900, after: 1800 });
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
  await d.wait(14000);
  await d.callout(null);

  // ---------------------------------------------------------- 4. Panel
  await beat("ch-panel");
  await d.chapter({ kicker: "4 · The panel", title: "Demo Day grading", sub: "Wednesday 24 March: Team Alpha presents" });
  await d.demo("cursorShow", false);
  await page.clock.setSystemTime(new Date(DEMO_DAY));
  await d.demo("facultyGo", "projects");
  await d.wait(2800);
  await d.chapter(null);
  await d.demo("cursorShow", true);
  await d.wait(500);

  await beat("pj-page", "At the board rehearsal and on Demo Day: a sheet for every judge, for each team, with progress live.");
  await d.click($(".pj-card", { hasText: "Demo Day" }), { ms: 900, after: 1400 });
  await d.pointAt($("li.pj-teamrow", { hasText: "Team Beta" }).locator(".pj-teamscore"), { ms: 900 });
  await d.wait(2400);
  await d.click(page.getByRole("button", { name: "Team Alpha, Youngjin: in progress" }), { ms: 900, after: 1500 });

  await beat("pj-sheet", "While Team Alpha presents, Youngjin scores them on your five criteria: a level, and a line on why.");
  await d.wait(800);
  const robust = page.getByRole("radiogroup", { name: "Robustness under questioning score" });
  await d.scrollTo(robust, { ms: 1100 });
  await d.click(robust.getByRole("radio", { name: /^5/ }), { ms: 900, after: 600 });
  await d.click(page.getByLabel(/^Why Robustness under questioning/), { ms: 700, after: 200 });
  await d.type("Took Team Beta's red-team attack on 2028 head on; everyone we picked defended the work, Megan on the calculator.", 24);
  await d.wait(700);

  const design = page.getByRole("radiogroup", { name: "Design rationale and ethics score" });
  await d.scrollTo(design, { ms: 1100 });
  await d.click(design.getByRole("radio", { name: /^4/ }), { ms: 900, after: 600 });
  await d.click(page.getByLabel(/^Why Design rationale and ethics/), { ms: 700, after: 200 });
  await d.type("Clear on who carries the risk if AI adds support work.", 26);
  await d.wait(700);

  await beat("pj-reqs", "The requirements, met or not. One fabricated citation caps grounding at a Pass.");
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

  await beat("pj-done", "Mark done, and the score updates for the whole panel. One step releases the results.");
  await d.click(role("button", { name: "Mark done" }), { ms: 1000, after: 1600 });
  await d.click(role("button", { name: "Back to teams" }), { ms: 900, after: 1500 });
  await d.spot($("li.pj-teamrow", { hasText: "Team Alpha" }));
  await d.pointAt($("li.pj-teamrow", { hasText: "Team Alpha" }).locator(".pj-teamscore"), { ms: 800 });
  await d.wait(2200);
  await d.spot(null);
  await d.click(role("button", { name: "Release results" }), { ms: 1000, after: 900 });
  await d.pointAt(role("alertdialog"), { ms: 700, at: [0.5, 0.4] });
  await d.wait(2600);
  await d.click(role("alertdialog").getByRole("button", { name: "Cancel" }), { ms: 700, after: 800 });
  await d.caption(null);
  await d.wait(800);

  // ----------------------------------------------------------- close
  await beat("outro");
  await d.demo("cursorShow", false);
  await d.chapter({ tone: "outro", title: "Collage for MG486", sub: "Teams, research, the artifact and the panel, with a verifiable trace of how students worked with AI at every step." });
  await d.wait(15500);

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
