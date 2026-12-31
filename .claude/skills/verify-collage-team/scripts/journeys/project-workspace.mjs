// Features: student-workspace and project-ledger (features/project-workspaces.md).
// A class of 3, Ada and Bo on Team 1 and Cy on Team 2 → a project fair → Ada
// accepts the recording notice, adds a doc, a note and a link, types in the doc,
// moves the note, resizes and renames, opens the link → she asks Claude twice in
// a chat, and a third time while Claude is down → her ledger says so → Bo watches
// her canvas and her chat change and can't change them, Cy can't see them → the
// instructor reads the same rows under Ada and under Team 1, and one prompt and
// its reply in full → Ada's own token, used straight on the API, can't add,
// change or delete a ledger row, or record a Claude reply. Proof: screenshots at
// 1440 and 390 wide, ARIA snapshots, and the rows read back from the database
// (read only: every write is a button press, or a forgery that has to be refused).
//
// Claude is played by a server this script runs on :5189, so no key is spent and
// the replies are known. The app has to have been started to talk to it:
//   ANTHROPIC_API_KEY=stub ANTHROPIC_BASE_URL=http://127.0.0.1:5189 ck up
import { launch, open, signUp, setUpCourse, email, proof, expectVisible, step, EVIDENCE } from "../lib.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const addr = email("faculty");
const people = { "Ada Lovelace": email("ada"), "Bo Diaz": email("bo"), "Cy Young": email("cy") };

function db(file, sql) {
  const out = execFileSync("psql", [DB_URL, "-X", "-A", "-F", " | ", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, file), `-- ${sql}\n${out}`);
  step(`db ${file}:\n${out.trim()}`);
  return out;
}
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}
/** Waits for `read` to answer truthfully: what a page saved or a socket carried isn't there at once. */
async function until(read, what, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await read()) return step(`ok: ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Expected ${what}`);
}
async function dragBy(page, locator, dx, dy) {
  const box = await locator.boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + dx / 2, at.y + dy / 2, { steps: 5 });
  await page.mouse.move(at.x + dx, at.y + dy, { steps: 5 });
  await page.mouse.up();
}
const LEDGER = (who) =>
  `select e.id, s.name as student, e.team_name, e.kind, e.block_title, e.detail from ledger_events e join students s on s.id = e.student_id where s.email = '${people[who]}' order by e.id`;
const block = (page, title) => page.getByRole("region", { name: title, exact: true });

// ---- Claude, played here: it numbers its replies, and can be switched to failing
const claude = { asked: [], down: false };
const stub = createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    const answer = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (claude.down) return answer(400, { type: "error", error: { type: "invalid_request_error", message: "stub is down" } });
    const asked = JSON.parse(raw);
    claude.asked.push(asked);
    const text = `Reply ${claude.asked.length}. A truss spreads the load.\n\n- Keep the triangles small.\n- Test it at 5 kg first.`;
    setTimeout(
      () =>
        answer(200, {
          id: `msg_${claude.asked.length}`, type: "message", role: "assistant", model: asked.model,
          content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 20 },
        }),
      600,
    );
  });
});
await new Promise((ok, no) => stub.once("error", no).listen(5189, "127.0.0.1", ok));

const b = await launch();
try {
  // ---- a class of 3 on two teams, and a project
  const f = await open(b, "faculty");
  await f.setViewportSize(DESKTOP);
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Workspaces", code: "VC-W" });
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f
    .getByRole("textbox", { name: "Paste students" })
    .fill(Object.entries(people).map(([n, e], i) => `${n}, ${e}, ${i < 2 ? 1 : 2}`).join("\n"));
  await f.getByRole("button", { name: "Add to roster" }).click();
  await f.getByRole("button", { name: "Add to roster and set teams" }).click();
  await expectVisible(f, f.getByText("1 team of 2, 1 team of 1."), "two class teams");
  await f.getByRole("button", { name: "Class code" }).click();
  const create = f.getByRole("button", { name: "Create code" });
  if (await create.count()) await create.click();
  const codeEl = f.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await expectVisible(f, codeEl, "the class code");
  const code = (await codeEl.first().innerText()).trim();
  await f.keyboard.press("Escape");
  await f.getByRole("button", { name: "Projects", exact: true }).click();
  await f.getByRole("button", { name: "New project" }).first().click();
  await f.getByRole("textbox", { name: "Project title" }).fill("Term project");
  await f.getByRole("button", { name: "Create" }).click();
  await expectVisible(f, f.getByRole("button", { name: "Ledger" }), "Ledger on the project's page");

  /** A student, signed up with the code, on the project's page. */
  const student = async (name) => {
    const s = await open(b, name.split(" ")[0].toLowerCase());
    await s.setViewportSize(DESKTOP);
    await signUp(s, { side: "join", name, address: people[name], code });
    await s.getByRole("button", { name: "Continue" }).click();
    await s.getByRole("button", { name: "Projects", exact: true }).click();
    await s.getByRole("button", { name: /Term project/ }).click();
    await s.getByRole("button", { name: "Open workspace" }).click();
    return s;
  };

  // ---- Ada: nothing opens before the notice
  const ada = await student("Ada Lovelace");
  const accept = ada.getByRole("button", { name: "Accept and open my workspace" });
  await expectVisible(ada, accept, "the recording notice");
  expect((await ada.getByRole("toolbar").count()) === 0, "no canvas before it is accepted");
  await proof(ada, "01-notice");
  await ada.setViewportSize(PHONE);
  await proof(ada, "01-notice-390");
  await ada.setViewportSize(DESKTOP);
  await accept.click();

  // ---- her canvas: the rail of tools, and nothing on it yet
  const rail = ada.getByRole("toolbar", { name: "Canvas tools" });
  await expectVisible(ada, rail, "the canvas and its tools");
  await expectVisible(ada, ada.getByText("Start with Claude, a doc or a link"), "an empty canvas says where to start");
  await proof(ada, "02-empty-canvas");
  const ground = () => ada.mouse.click(1300, 500);

  // a doc, named for its first line once she leaves it
  await rail.getByRole("button", { name: "Add a doc" }).click();
  await block(ada, "Untitled doc").getByRole("textbox").pressSequentially("Our bridge spans 80 cm.", { delay: 15 });
  await ground();
  await expectVisible(ada, block(ada, "Our bridge spans 80 cm."), "the doc is named for its first line");
  const DOC = "Our bridge spans 80 cm.";

  // a note, from its key
  await ada.keyboard.press("n");
  await block(ada, "Note").getByRole("textbox").fill("Ask about the glue");
  await ground();

  // a link: a bad address is refused, a Google Doc opens in place, a site is a card
  await ada.keyboard.press("l");
  const asks = ada.getByRole("dialog", { name: "Add a link" });
  await asks.getByRole("textbox", { name: "Website or Google Doc" }).fill("not a link");
  await asks.getByRole("button", { name: "Add link" }).click();
  await expectVisible(ada, asks.getByText("Paste a full link, such as https://example.org"), "a bad address is refused");
  await asks.getByRole("textbox", { name: "Website or Google Doc" }).fill("docs.google.com/document/d/abc");
  await asks.getByRole("button", { name: "Add link" }).click();
  await expectVisible(ada, block(ada, "Google Doc").locator("iframe"), "a Google Doc opens in place");
  await rail.getByRole("button", { name: "Add a link" }).click();
  await asks.getByRole("textbox", { name: "Website or Google Doc" }).fill("https://example.org/bridges");
  await asks.getByRole("button", { name: "Add link" }).click();
  await expectVisible(ada, block(ada, "example.org").getByRole("link", { name: "Open site" }), "a site is a card with a button");
  expect((await block(ada, "example.org").getByRole("button", { name: /full screen/ }).count()) === 0, "which has no full screen");
  await proof(ada, "02-canvas-blocks");

  // the pen
  await ada.keyboard.press("p");
  expect((await rail.getByRole("button", { name: "Draw" }).getAttribute("aria-pressed")) === "true", "P picks the pen");
  await ada.mouse.move(1150, 640);
  await ada.mouse.down();
  await ada.mouse.move(1200, 700, { steps: 6 });
  await ada.mouse.move(1290, 650, { steps: 6 });
  await ada.mouse.up();
  await until(
    () => /ink \| M\d+ \d+ L/.test(db("02-db-ink.txt", `select b.kind, b.body from workspace_blocks b join workspaces w on w.id = b.workspace_id join students s on s.id = w.student_id where s.email = '${people["Ada Lovelace"]}' and b.kind = 'ink'`)),
    "the stroke is kept as a line",
  );
  await ada.keyboard.press("Escape");
  expect((await rail.getByRole("button", { name: "Move" }).getAttribute("aria-pressed")) === "true", "Escape puts the pen down");

  // move and resize; undo and redo
  const size = () => db("03-db-note.txt", `select b.x, b.y, b.w, b.h from workspace_blocks b join workspaces w on w.id = b.workspace_id join students s on s.id = w.student_id where s.email = '${people["Ada Lovelace"]}' and b.kind = 'note'`).split("\n")[1];
  const before = size();
  await dragBy(ada, block(ada, "Note").getByRole("button", { name: /^Move/ }), 60, 80);
  await until(() => size() !== before, "the note moved");
  const moved = size();
  await dragBy(ada, block(ada, "Note").getByRole("button", { name: /^Resize/ }), 80, 40);
  await until(() => size() !== moved, "and was resized");
  const resized = size();
  await ground();
  await ada.keyboard.press("Control+z");
  await until(() => size() === moved, "Ctrl Z takes the resize back");
  await rail.getByRole("button", { name: "Redo" }).click();
  await until(() => size() === resized, "Redo makes it again");

  // tidy up, and its Undo
  await ada.getByRole("button", { name: "Tidy up" }).click();
  await expectVisible(ada, ada.getByRole("status").getByText("Canvas tidied"), "tidying says so");
  await until(() => size() !== resized, "tidying moved the note");
  await proof(ada, "03-tidied");
  await ada.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await until(() => size() === resized, "and Undo puts it back");
  await ada.getByRole("button", { name: "Tidy up" }).click();
  await ada.getByRole("button", { name: "Fit" }).click();

  // the doc full screen: the whole toolbar, an outline, a picture, a table, a download
  await block(ada, DOC).getByRole("button", { name: `Open ${DOC} full screen` }).click();
  await expectVisible(ada, ada.getByRole("button", { name: "Back to canvas" }), "the doc fills the screen");
  await ada.getByRole("textbox", { name: "Name" }).fill("Report");
  await ada.getByRole("textbox", { name: "Name" }).press("Enter");
  const page = block(ada, "Report").locator(".ProseMirror");
  await expectVisible(ada, page, "the doc is called Report");
  const bar = ada.getByRole("toolbar", { name: "Formatting" });
  await page.click();
  await ada.keyboard.press("Control+a");
  await bar.getByRole("button", { name: "Text style" }).click();
  await ada.getByRole("menuitemradio", { name: "Title" }).click();
  await expectVisible(ada, ada.getByRole("navigation", { name: "Outline" }).getByRole("button", { name: DOC }), "its title is in the outline");
  await ada.keyboard.press("End");
  await ada.keyboard.press("Enter");
  await bar.getByRole("button", { name: "Bold" }).click();
  await ada.keyboard.type("It must hold 12 kg.");
  await bar.getByRole("button", { name: "Bold" }).click();
  await ada.keyboard.press("Enter");
  await bar.getByRole("button", { name: "Checklist" }).click();
  await ada.keyboard.type("Buy glue");
  await ada.keyboard.press("Enter");
  await ada.keyboard.press("Enter");
  await bar.getByRole("button", { name: "Table" }).click();
  await ada.getByRole("menuitem", { name: "Insert table" }).click();
  // The page takes the cursor back a frame after the menu closes.
  await ada.waitForFunction(() => document.activeElement?.classList.contains("ProseMirror"));
  await ada.keyboard.type("Span");
  await expectVisible(ada, page.locator("table th", { hasText: "Span" }), "a table");
  // a picture: a 2000 px wide PNG, kept no wider than 1200
  const png = await ada.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 2000;
    c.height = 500;
    const g = c.getContext("2d");
    g.fillStyle = "#002341";
    g.fillRect(0, 0, 2000, 500);
    g.fillStyle = "#fcf7ec";
    g.font = "120px sans-serif";
    g.fillText("Bridge sketch", 80, 300);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator("p").last().click();
  await ada.getByLabel("Choose a picture").setInputFiles({ name: "sketch.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expectVisible(ada, page.locator("img"), "the picture is in the doc");
  await until(async () => (await page.locator("img").evaluate((i) => i.naturalWidth)) === 1200, "kept 1200 px wide");
  const kept = db("03-db-picture.txt", "select bucket_id, name, metadata->>'mimetype' as type from storage.objects where bucket_id = 'doc-pictures'");
  expect(/doc-pictures \| [0-9a-f-]{36}\/[0-9a-f-]{36}\.png \| image\/png/.test(kept), "and in its bucket, under her workspace");
  await expectVisible(ada, bar.getByRole("status", { name: "Word count" }).or(bar.locator("output")), "a word count");
  await proof(ada, "03-doc-full-screen");
  const [file] = await Promise.all([
    ada.waitForEvent("download"),
    bar.getByRole("button", { name: "Download" }).click().then(() => ada.getByRole("menuitem", { name: "Plain text" }).click()),
  ]);
  expect(file.suggestedFilename() === "Report.txt", "it downloads as Report.txt");
  const [word] = await Promise.all([
    ada.waitForEvent("download"),
    bar.getByRole("button", { name: "Download" }).click().then(() => ada.getByRole("menuitem", { name: "Word document" }).click()),
  ]);
  expect(word.suggestedFilename() === "Report.doc", "and as Report.doc");
  await ada.keyboard.press("Escape");
  await expectVisible(ada, rail, "Escape goes back to the canvas");

  // a link opened
  const [tab] = await Promise.all([ada.context().waitForEvent("page"), block(ada, "example.org").getByRole("link", { name: "Open site" }).click()]);
  await tab.close();
  await until(() => db("03-db-ada.txt", LEDGER("Ada Lovelace")).includes("link_opened"), "opening the link reached the ledger");
  const kinds = db("04-db-ada.txt", LEDGER("Ada Lovelace"));
  for (const k of ["recording_acknowledged", "session_started", "block_added", "note_edited", "link_set", "block_moved", "block_resized", "block_renamed", "block_opened", "block_closed", "link_opened"]) {
    expect(kinds.includes(`| ${k} |`), `the ledger has ${k}`);
  }

  // ---- a reload finds it all where it was
  await ada.reload();
  await expectVisible(ada, block(ada, "Report").locator("h1", { hasText: DOC }), "the doc after a reload, with its title");
  await expectVisible(ada, block(ada, "Report").locator("strong", { hasText: "It must hold 12 kg." }), "its bold line");
  await expectVisible(ada, block(ada, "Report").locator("img"), "and its picture");
  expect((await ada.locator(".wk-ink path").count()) === 1, "and the stroke");

  // ---- a Claude chat, named for its first prompt
  await rail.getByRole("button", { name: "Add a Claude chat" }).click();
  let chat = block(ada, "Claude");
  await expectVisible(ada, chat.getByText("How can I help you today?"), "an empty chat");
  const PROMPT = "How do I make an 80 cm bridge hold 12 kg?";
  await chat.getByRole("textbox", { name: "Message Claude" }).fill(PROMPT);
  await chat.getByRole("textbox", { name: "Message Claude" }).press("Enter");
  await expectVisible(ada, ada.getByText("Claude is answering…"), "the prompt is on its way");
  chat = block(ada, "Claude: How do I");
  const box = chat.getByRole("textbox", { name: "Message Claude" });
  await expectVisible(ada, chat.getByText("Reply 1. A truss spreads the load."), "Claude's reply, in a chat named for the prompt (is the app pointed at :5189?)");
  await box.fill("Why triangles?");
  await chat.getByRole("button", { name: "Send" }).click();
  await expectVisible(ada, chat.getByText("Reply 2. A truss spreads the load."), "the second reply");
  expect(claude.asked[1].messages.length === 3, "the second prompt went with the first turn before it");
  expect(claude.asked[1].messages[0].content === PROMPT, "word for word");
  const outgoing = JSON.stringify(claude.asked);
  expect(!outgoing.includes("Ada") && !outgoing.includes("@") && !outgoing.includes("Our bridge spans"), "no name, address or other block goes to Claude");
  claude.down = true;
  await box.fill("And glue?");
  await box.press("Enter");
  await expectVisible(ada, chat.getByRole("alert").getByText("No reply came back just now. Try again."), "a failed prompt says so");
  expect((await box.inputValue()) === "And glue?", "and is back in the box");
  claude.down = false;
  await ada.getByRole("button", { name: "Fit" }).click();
  await proof(ada, "04-canvas");
  await chat.getByRole("button", { name: /full screen$/ }).click();
  await proof(ada, "04-chat-full-screen");
  await ada.getByRole("button", { name: "Back to canvas" }).click();
  const turns = db("04-db-chat.txt", `${LEDGER("Ada Lovelace").replace(" order by", " and e.kind in ('prompt_sent', 'ai_replied') order by")}`);
  expect((turns.match(/\| prompt_sent \|/g) ?? []).length === 2 && (turns.match(/\| ai_replied \|/g) ?? []).length === 2, "two prompts and two replies recorded, the failed one not");

  // ---- a block comes off the canvas at once, comes back with Undo, and stays in the ledger
  await block(ada, "Note").getByRole("button", { name: "Remove Note" }).click();
  await expectVisible(ada, ada.getByRole("status").getByText("Note removed"), "removing says so");
  await until(async () => (await block(ada, "Note").count()) === 0, "the note is off the canvas");
  await ada.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expectVisible(ada, block(ada, "Note").getByRole("textbox"), "Undo puts it back");
  expect((await block(ada, "Note").getByRole("textbox").inputValue()) === "Ask about the glue", "with what it said");
  await until(() => db("04-db-restored.txt", LEDGER("Ada Lovelace")).includes("| block_restored |"), "and the ledger says it was put back");

  // ---- what is recorded, again; and the phone
  await ada.getByRole("button", { name: "Recorded" }).click();
  await expectVisible(ada, ada.getByRole("dialog", { name: "Your work here is recorded" }), "what is recorded can be read again");
  await ada.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await ada.setViewportSize(PHONE);
  await ada.getByRole("button", { name: "Fit" }).click();
  await proof(ada, "05-canvas-390");
  await ada.setViewportSize(DESKTOP);

  // ---- her own ledger
  await ada.getByRole("button", { name: "My ledger" }).click();
  await expectVisible(ada, ada.getByRole("heading", { name: "My ledger" }), "her ledger");
  await expectVisible(ada, ada.getByText("Your instructor sees this same list."), "says who else reads it");
  await expectVisible(ada, ada.getByRole("row", { name: /Sent a prompt How do I make an 80 cm bridge[\s\S]*Claude replied: Reply 1/ }), "with her prompt and its reply in one row");
  await proof(ada, "05-my-ledger");
  await ada.setViewportSize(PHONE);
  await proof(ada, "05-my-ledger-390");
  await ada.setViewportSize(DESKTOP);
  await ada.getByRole("button", { name: "Workspace", exact: true }).click();

  // ---- a teammate looks on, live, and can't touch it
  const bo = await student("Bo Diaz");
  await bo.getByRole("button", { name: "Accept and open my workspace" }).click();
  await expectVisible(bo, bo.getByRole("toolbar", { name: "Canvas tools" }), "Bo's own canvas");
  await bo.getByRole("button", { name: "Open Ada Lovelace’s workspace" }).click();
  await expectVisible(bo, block(bo, "Report"), "Bo sees Ada's doc");
  await expectVisible(bo, bo.getByText("View only"), "marked view only");
  expect((await bo.getByRole("toolbar", { name: "Canvas tools" }).count()) === 0, "no tools on Ada's canvas");
  expect((await bo.getByRole("button", { name: /^(Remove|Move|Resize) / }).count()) === 0, "nothing to change");
  expect((await block(bo, "Report").locator(".ProseMirror").getAttribute("contenteditable")) === "false", "her doc is read-only");
  await expectVisible(bo, block(bo, "Report").locator("img"), "with its picture");
  await block(ada, "Report").locator(".ProseMirror h1").click();
  await ada.keyboard.press("End");
  await ada.keyboard.type(" It holds.");
  await expectVisible(bo, block(bo, "Report").locator("h1", { hasText: "It holds." }), "what Ada types shows up on Bo's screen");
  const seen = block(bo, "Claude: How do I");
  await expectVisible(bo, seen.getByText("Reply 2. A truss spreads the load."), "Bo reads her chat");
  expect((await seen.getByRole("textbox").count()) === 0, "with no box to write in it");
  await block(ada, "Claude: How do I").getByRole("textbox", { name: "Message Claude" }).fill("How wide should it be?");
  await block(ada, "Claude: How do I").getByRole("button", { name: "Send" }).click();
  await expectVisible(bo, seen.getByText("Reply 3. A truss spreads the load."), "her next turn shows up on Bo's screen");
  await bo.getByRole("button", { name: "Fit" }).click();
  await proof(bo, "06-bo-watches-ada");
  await block(bo, "Note").getByRole("button", { name: "Copy Note to my canvas" }).click();
  await expectVisible(bo, bo.getByRole("status").getByText("“Note” is now on your canvas"), "Bo copies her note");
  await bo.getByRole("status").getByRole("button", { name: "Go to my workspace" }).click();
  await expectVisible(bo, block(bo, "Note").getByText("Copied from Ada Lovelace"), "and it says whose it was");

  // ---- another team can't, until she shares
  const cy = await student("Cy Young");
  await cy.getByRole("button", { name: "Accept and open my workspace" }).click();
  await expectVisible(cy, cy.getByRole("toolbar", { name: "Canvas tools" }), "Cy's own canvas");
  expect((await cy.getByRole("button", { name: /’s workspace$/ }).count()) === 0, "Cy, alone on Team 2, has nobody to look at");
  await ada.getByRole("button", { name: "Share" }).click();
  const share = ada.getByRole("dialog", { name: "Share my workspace" });
  await expectVisible(ada, share.getByRole("list", { name: "Who can view" }).getByText("Team 1"), "her team can always view");
  await share.getByRole("searchbox", { name: "Add a classmate" }).fill("cy");
  await share.getByRole("button", { name: "Add Cy Young" }).click();
  await expectVisible(ada, share.getByRole("button", { name: "Remove Cy Young" }), "Cy can view");
  await proof(ada, "06-share");
  await share.getByRole("button", { name: "Done" }).click();
  await cy.getByRole("button", { name: "Open Ada Lovelace’s workspace" }).click();
  await expectVisible(cy, block(cy, "Report"), "and Cy sees Ada's doc");

  // ---- the instructor: the class, a team's ledger, a student's, one prompt in full
  await f.getByRole("button", { name: "Ledger" }).click();
  const picker = f.getByRole("navigation", { name: "Class" });
  await expectVisible(f, f.getByRole("heading", { name: "Team 1", level: 2 }), "the ledger opens on Team 1");
  await expectVisible(f, f.getByRole("row", { name: /Sent a prompt How do I make an 80 cm bridge[\s\S]*Ada/ }).first(), "Ada's prompt, with her name");
  await expectVisible(f, f.getByRole("row", { name: /Copied from Ada Lovelace[\s\S]*Bo/ }), "Bo's copy, with his");
  await proof(f, "07-ledger-team");
  await picker.getByRole("button", { name: /^Ada Lovelace/ }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "Ada's ledger");
  await expectVisible(f, f.getByText(/3 prompts on 1 day/), "her prompts, counted");
  expect((await f.getByRole("columnheader", { name: "Student" }).count()) === 0, "with no column of names");
  await expectVisible(f, f.getByRole("row", { name: /Drew on the canvas/ }), "the stroke");
  await expectVisible(f, f.getByRole("row", { name: /Put back on canvas/ }), "the note put back");
  await proof(f, "08-ledger-student");
  await f.getByRole("searchbox").fill("triangles");
  await expectVisible(f, f.getByRole("row", { name: /Why triangles\?/ }), "search finds a prompt by its words");
  expect((await f.getByRole("row", { name: /Drew on the canvas/ }).count()) === 0, "and leaves the rest out");
  await f.getByRole("searchbox").fill("");
  await f.getByRole("row", { name: /Sent a prompt How do I make an 80 cm bridge/ }).getByRole("button", { name: "Read in full" }).click();
  await expectVisible(f, f.getByText("Prompt 1 of 3"), "the prompt's own page");
  await expectVisible(f, f.getByText(PROMPT), "the whole prompt");
  await expectVisible(f, f.getByText("Test it at 5 kg first."), "and the whole reply");
  await expectVisible(f, f.getByRole("heading", { name: "What happened next" }), "and what happened next");
  await proof(f, "08-ledger-prompt");
  await f.getByRole("button", { name: "Next", exact: true }).click();
  await expectVisible(f, f.getByText("Prompt 2 of 3"), "Next goes to the next prompt");
  await f.getByRole("button", { name: "Back to ledger" }).click();

  // a recording, played back
  await f.getByRole("button", { name: "Recordings", exact: true }).click();
  await f.getByRole("button", { name: /^Play / }).first().click();
  await expectVisible(f, f.getByRole("button", { name: "Back to recordings" }), "the player");
  const actions = f.getByRole("complementary", { name: "Actions in this recording" });
  await expectVisible(f, actions, "with its list of actions");
  await f.getByRole("slider", { name: "Action" }).press("End");
  await expectVisible(f, f.getByRole("region", { name: "Report", exact: true }).locator("h1", { hasText: DOC }), "the last step shows the doc as she left it");
  await expectVisible(f, f.getByRole("region", { name: "Claude: How do I", exact: true }).getByText("Reply 3. A truss spreads the load."), "and the chat");
  expect((await f.locator(".wk-ink path").count()) === 1, "and the stroke");
  await proof(f, "09-recording-end");
  await f.getByRole("slider", { name: "Action" }).press("Home");
  await f.getByRole("button", { name: "Playback speed" }).click();
  await expectVisible(f, f.getByRole("button", { name: "Playback speed" }).getByText("2×"), "speed goes to 2×");
  await f.getByRole("button", { name: "Play", exact: true }).click();
  await expectVisible(f, f.getByRole("button", { name: "Pause", exact: true }), "it plays");
  await f.getByRole("button", { name: "Pause", exact: true }).click();
  await proof(f, "09-recording-playing");
  await f.getByRole("button", { name: "Back to recordings" }).click();

  // the export
  await f.getByRole("button", { name: "Export AI use" }).click();
  const [csv] = await Promise.all([f.waitForEvent("download"), f.getByRole("dialog", { name: "Export AI use" }).getByRole("button", { name: "Download CSV" }).click()]);
  const text = (await (await import("node:fs/promises")).readFile(await csv.path(), "utf8"));
  writeFileSync(join(EVIDENCE, "10-export.csv"), text);
  expect(/^\uFEFF?Date,Time,Team,Student,Action,Item,Prompt,Claude’s reply,Pictures/.test(text), "the CSV has its columns");
  expect(text.includes(PROMPT) && text.includes("Reply 1. A truss spreads the load."), "and the prompt with its reply");
  step(`export: ${csv.suggestedFilename()}`);
  await f.reload();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "a reload keeps Ada's ledger open");
  await f.setViewportSize(PHONE);
  await proof(f, "10-ledger-student-390");
  await f.setViewportSize(DESKTOP);

  // ---- Ada's own token, straight at the API
  const forged = await ada.evaluate(async () => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    const token = JSON.parse(localStorage.getItem(key)).access_token;
    const seen = performance.getEntriesByType("resource").find((r) => r.name.includes("/rest/v1/"));
    const base = seen.name.split("/rest/v1/")[0] + "/rest/v1/";
    // The anon key is in the page's own requests; the token alone names the caller.
    const call = async (method, path, body) => {
      const r = await fetch(base + path, {
        method,
        headers: { apikey: window.__anon ?? token, authorization: `Bearer ${token}`, "content-type": "application/json", prefer: "return=representation" },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { method, path: path.split("?")[0], status: r.status, body: (await r.text()).slice(0, 160) };
    };
    const get = async (path) => (await fetch(base + path, { headers: { apikey: token, authorization: `Bearer ${token}` } })).json();
    const [row] = await get("ledger_events?select=*&limit=1");
    const [b] = await get("workspace_blocks?select=id&limit=1");
    const { id: _id, ...copy } = row;
    return [
      await call("POST", "ledger_events", { ...copy, kind: "ai_replied" }),
      await call("PATCH", `ledger_events?id=eq.${row.id}`, { kind: "block_opened" }),
      await call("DELETE", `ledger_events?id=eq.${row.id}`),
      await call("POST", "ai_messages", { block_id: b.id, role: "assistant", content: "Well done", model: "m" }),
      await call("POST", "rpc/ledger_log", { wid: row.workspace_id, what: "ai_replied", session: row.session_id, bid: b.id }),
      await call("POST", "rpc/record_ai_turn", { secret: "a guess", bid: b.id, session: row.session_id, prompt: "p", reply: "r", model_name: "m", took_ms: 0 }),
      await call("GET", "ledger_server_key?select=*"),
    ];
  });
  writeFileSync(join(EVIDENCE, "09-forgeries.json"), JSON.stringify(forged, null, 2));
  for (const r of forged) {
    step(`forgery ${r.method} ${r.path} → ${r.status} ${r.body}`);
    expect(r.status >= 400, `${r.method} ${r.path} is refused`);
  }
  step("PASS project-workspace");
} finally {
  await b.close();
  stub.close();
}
