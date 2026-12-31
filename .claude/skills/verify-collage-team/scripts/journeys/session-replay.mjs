// Feature: session-replay (features/project-workspaces.md).
// Ada works in her workspace twice. First a doc, a note and a question to
// Claude; then she comes back, moves and renames the doc, types more, asks
// again, takes the note off and puts it back with Undo, and types a last line.
// What her canvas is in the database is read off at three moments: when the
// first visit ends, halfway through the second, and at its end → the instructor
// finds two recordings under her name, opens the second, plays it, pauses, and
// scrubs to each of those moments: every block's place, size, name and words,
// every chat message, and the highlighted row are what the database had; the
// note is gone at the row that removed it and back at the next → Back is the
// list it was played from, a team's too → Ada plays the same recording from My
// ledger → Bo, her teammate, is offered no ledger or recording of hers, and his
// own token reads none of it. Proof: screenshots at 1440 and 390 wide, and the
// rows and canvases read back from the database (read only).
//
// Claude is played by a server this script runs on :5189, as in project-workspace:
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
const people = { "Ada Lovelace": email("ada"), "Bo Diaz": email("bo") };
const ADA = `(select id from students where email = '${people["Ada Lovelace"]}')`;

const query = (sql) => execFileSync("psql", [DB_URL, "-X", "-A", "-t", "-c", sql], { encoding: "utf8" }).trim();
const json = (sql) => JSON.parse(query(sql) || "null");
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}
function same(got, want, what, file) {
  writeFileSync(join(EVIDENCE, file), JSON.stringify({ onScreen: got, inDatabase: want }, null, 2));
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`Expected ${what}\n on screen   ${JSON.stringify(got)}\n in database ${JSON.stringify(want)}`);
  }
  step(`ok: ${what} (${file})`);
}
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
const block = (page, title) => page.getByRole("region", { name: title, exact: true });
/** A doc's body is its editor's document: its words, a line for each paragraph. */
const textOf = (body) => {
  const lines = [];
  const each = (n) => {
    if (n.type === "paragraph" || n.type === "heading") lines.push((n.content ?? []).map((c) => c.text ?? "").join(""));
    else (n.content ?? []).forEach(each);
  };
  each(JSON.parse(body));
  return lines.join("\n");
};

/** Ada's canvas as the database has it now: each block, and what a doc, a note or a chat says. */
const inDatabase = () =>
  json(`select json_agg(json_build_object('title', b.title, 'x', b.x, 'y', b.y, 'w', b.w, 'h', b.h, 'kind', b.kind, 'says',
          case b.kind when 'chat' then coalesce((select json_agg(m.content order by m.id) from ai_messages m where m.block_id = b.id), '[]')
                      else to_json(b.body) end) order by b.title)
          from workspace_blocks b join workspaces w on w.id = b.workspace_id where w.student_id = ${ADA} and b.removed_at is null`)
    .map(({ kind, says, ...b }) => ({ ...b, says: kind === "doc" ? textOf(says) : says }));
/** The same, off the screen: the canvas a recording is showing. */
const onScreen = (page) =>
  page.locator(".lg-stage .wk-block").evaluateAll((all) =>
    all
      .map((el) => ({
        title: el.getAttribute("aria-label"),
        x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: parseFloat(el.style.width), h: parseFloat(el.style.height),
        says: el.querySelector("textarea")
          ? el.querySelector("textarea").value
          : el.querySelector(".ProseMirror")
            ? [...el.querySelectorAll(".ProseMirror :is(p, h1, h2, h3)")].map((t) => t.textContent).join("\n")
            : [...el.querySelectorAll(".wk-msg div")].map((d) => d.textContent),
      }))
      .sort((a, b) => (a.title < b.title ? -1 : 1)),
  );
/** The rows of one of Ada's sessions, oldest first. */
const rowsOf = (session) =>
  json(`select json_agg(json_build_object('kind', kind, 'block', block_title) order by occurred_at, id) from ledger_events where session_id = '${session}'`);
const count = (kind) => Number(query(`select count(*) from ledger_events where student_id = ${ADA} and kind = '${kind}'`));
const saved = (title) => {
  const [kind, body] = query(`select b.kind || '|' || b.body from workspace_blocks b join workspaces w on w.id = b.workspace_id where w.student_id = ${ADA} and b.title = '${title}' and b.removed_at is null`).split(/\|(.*)/s);
  return kind === "doc" && body ? textOf(body) : body;
};
const actions = (page) => page.getByRole("complementary", { name: "Actions in this recording" }).getByRole("button");
const highlighted = (page) => actions(page).evaluateAll((all) => all.map((b) => b.getAttribute("aria-current")).indexOf("step"));

let asked = 0;
const stub = createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    asked += 1;
    const { model } = JSON.parse(raw);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
      id: `msg_${asked}`, type: "message", role: "assistant", model,
      content: [{ type: "text", text: `Reply ${asked}. A truss spreads the load.` }], stop_reason: "end_turn", stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 20 },
    }));
  });
});
await new Promise((ok, no) => stub.once("error", no).listen(5189, "127.0.0.1", ok));

const b = await launch();
try {
  // ---- Ada and Bo on a team, and a project
  const f = await open(b, "faculty");
  await f.setViewportSize(DESKTOP);
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Rewind", code: "VC-R" });
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("textbox", { name: "Paste students" }).fill([...Object.entries(people).map(([n, e]) => `${n}, ${e}, 1`), `Cy Young, ${email("cy")}, 2`].join("\n"));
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

  const student = async (name) => {
    const s = await open(b, name.split(" ")[0].toLowerCase());
    await s.setViewportSize(DESKTOP);
    await signUp(s, { side: "join", name, address: people[name], code });
    await s.getByRole("button", { name: "Continue" }).click();
    await s.getByRole("button", { name: "Projects", exact: true }).click();
    await s.getByRole("button", { name: /Term project/ }).click();
    await s.getByRole("button", { name: "Open workspace" }).click();
    await s.getByRole("button", { name: "Accept and open my workspace" }).click();
    return s;
  };
  /** Types at the end of a doc, and waits for the database to have it. */
  const write = async (page, title, text) => {
    await block(page, title).locator(".ProseMirror :is(p, h1)").last().click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(text, { delay: 10 });
    await until(() => saved(title).endsWith(text), `“${text.trim()}” is saved in ${title}`);
  };
  const CHAT = "Claude: How do I";
  const ask = async (page, title, prompt, reply) => {
    await block(page, title).getByRole("textbox", { name: "Message Claude" }).fill(prompt);
    await block(page, title).getByRole("button", { name: "Send" }).click();
    await expectVisible(page, block(page, CHAT).getByText(reply), `the answer to “${prompt}” (is the app pointed at :5189?)`);
  };

  // ---- Ada's first visit
  const ada = await student("Ada Lovelace");
  const rail = ada.getByRole("toolbar", { name: "Canvas tools" });
  await expectVisible(ada, rail, "Ada's canvas");
  const ground = () => ada.mouse.click(1300, 500);
  const DOC = "Our bridge spans 80 cm.";
  await rail.getByRole("button", { name: "Add a doc" }).click();
  await block(ada, "Untitled doc").locator(".ProseMirror").pressSequentially(DOC, { delay: 10 });
  await ground();
  await expectVisible(ada, block(ada, DOC), "a doc, named for its first line");
  await until(() => saved(DOC) === DOC, "and saved");
  await rail.getByRole("button", { name: "Add a note" }).click();
  await block(ada, "Note").getByRole("textbox").fill("Ask about the glue");
  await ground();
  await until(() => saved("Note") === "Ask about the glue", "a note, saved");
  await rail.getByRole("button", { name: "Add a Claude chat" }).click();
  await ask(ada, "Claude", "How do I make a bridge hold 12 kg?", "Reply 1. A truss spreads the load.");
  await until(() => query(`select count(*) from workspace_blocks b join workspaces w on w.id = b.workspace_id where w.student_id = ${ADA} and b.title = '${CHAT}'`) === "1", "the chat is named for its first prompt");
  await ada.getByRole("button", { name: "Term project" }).click();
  await until(() => count("session_ended") === 1, "leaving ends the first visit");
  const before = { blocks: inDatabase() };

  // ---- her second
  await ada.getByRole("button", { name: "Open workspace" }).click();
  await expectVisible(ada, block(ada, DOC), "the canvas again");
  await until(() => count("session_started") === 2, "a second visit starts");
  const session = query(`select session_id from ledger_events where student_id = ${ADA} and kind = 'session_started' order by id desc limit 1`);
  const did = (kind) => Number(query(`select count(*) from ledger_events where session_id = '${session}' and kind = '${kind}'`));
  await ada.getByRole("button", { name: "Fit" }).click();
  await dragBy(ada, block(ada, DOC).getByRole("button", { name: /^Move / }), -60, 90);
  await until(() => did("block_moved") === 1, "she moves the doc");
  await block(ada, DOC).getByRole("button", { name: `Open ${DOC} full screen` }).click();
  await until(() => did("block_opened") === 1, "opens it full screen");
  await ada.getByRole("textbox", { name: "Name" }).fill("Report");
  await ada.getByRole("textbox", { name: "Name" }).press("Enter");
  await until(() => did("block_renamed") === 1, "renames it");
  await write(ada, "Report", " It holds 12 kg.");
  await ada.getByRole("button", { name: "Back to canvas" }).click();
  await until(() => did("block_closed") === 1, "and goes back to the canvas, which logs what she typed");
  // ---- halfway: what the database has now is what a recording has to show then
  const half = { blocks: inDatabase(), at: rowsOf(session).length - 1 };
  await ask(ada, CHAT, "Why triangles?", "Reply 2. A truss spreads the load.");
  // The reply moved the view: a handle off screen can't be dragged.
  await ada.getByRole("button", { name: "Fit" }).click();
  await dragBy(ada, block(ada, "Report").getByRole("button", { name: /^Resize / }), 40, 30);
  await until(() => did("block_resized") === 1, "she resizes the doc");
  await block(ada, "Note").getByRole("button", { name: "Remove Note" }).click();
  await until(() => did("block_removed") === 1, "takes the note off");
  await ada.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await until(() => did("block_restored") === 1, "and puts it back with Undo");
  await write(ada, "Report", " Triangles, then.");
  await ada.getByRole("button", { name: "Term project" }).click();
  await until(() => count("session_ended") === 2, "and leaves");
  const end = { blocks: inDatabase() };
  const rows = rowsOf(session);
  writeFileSync(join(EVIDENCE, "00-db-second-session.json"), JSON.stringify(rows, null, 2));
  expect(half.at > 2 && half.at < rows.length - 3, `halfway is row ${half.at + 1} of ${rows.length}`);
  expect(JSON.stringify(half.blocks) !== JSON.stringify(before.blocks) && JSON.stringify(half.blocks) !== JSON.stringify(end.blocks), "and the canvas was different before, then and after");
  const gone = rows.findIndex((r) => r.kind === "block_removed");
  expect(gone > half.at && rows[gone + 1].kind === "block_restored", "the note's removal and its return are two rows, one after the other");

  // ---- the instructor finds both recordings
  await f.getByRole("button", { name: "Ledger" }).click();
  const picker = f.getByRole("navigation", { name: "Class" });
  await picker.getByRole("button", { name: /^Ada Lovelace/ }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "Ada's ledger");
  await expectVisible(f, f.getByText(/2 prompts on 1 day/), "with her two prompts counted");
  const views = f.getByRole("group", { name: "View" });
  await views.getByRole("button", { name: "Recordings" }).click();
  const plays = f.getByRole("button", { name: /^Play Ada’s recording/ });
  await until(async () => (await plays.count()) === 2, "two recordings");
  await expectVisible(f, f.getByText(/2 recordings, \d+ min in total\./), "counted above them");
  // Newest first.
  const second = f.getByRole("row", { name: /^Play Ada’s recording/ }).first();
  expect(new RegExp(`Report[\\s\\S]*1 prompt, ${rows.length} actions`).test(await second.innerText()), `the second says what she worked on, 1 prompt and ${rows.length} actions`);
  await proof(f, "01-recordings");
  await f.setViewportSize(PHONE);
  await proof(f, "01-recordings-390");
  await f.setViewportSize(DESKTOP);

  /** The second recording, opened by whoever is on `page`, holds up against the database at three moments. */
  const check = async (page, who) => {
    const slider = page.getByRole("slider", { name: "Action" });
    await expectVisible(page, slider, `${who} opens the second recording`);
    const shown = actions(page);
    expect((await shown.count()) === rows.length, `${who} sees its ${rows.length} rows`);
    same(await onScreen(page), before.blocks, `${who}: it starts from the canvas the first visit left`, `${who}-start.json`);
    await slider.fill(String(half.at));
    same(await onScreen(page), half.blocks, `${who}: scrubbed halfway, the canvas is what the database had then`, `${who}-halfway.json`);
    expect((await highlighted(page)) === half.at, `${who}: and row ${half.at + 1} is the highlighted one`);
    expect(rows[half.at].kind === "block_closed" && /Went back to the canvas[\s\S]*Report/.test(await shown.nth(half.at).innerText()), `${who}: which says what the database's does`);
    expect((await block(page, CHAT).locator(".wk-msg").count()) === 2, `${who}: the chat has its first prompt and reply, and not the second yet`);
    await proof(page, `${who}-halfway`);
    await shown.nth(gone).click();
    await until(async () => (await highlighted(page)) === gone && (await block(page, "Note").count()) === 0, `${who}: at the row that removed the note, it is off the canvas`);
    await proof(page, `${who}-note-removed`);
    await shown.nth(gone + 1).click();
    await expectVisible(page, block(page, "Note"), `${who}: at the next, put back`);
    expect((await block(page, "Note").getByRole("textbox").inputValue()) === "Ask about the glue" && /Put back on canvas[\s\S]*Note/.test(await shown.nth(gone + 1).innerText()), `${who}: with what it said, and the row says so`);
    await slider.press("End");
    same(await onScreen(page), end.blocks, `${who}: at the end it is the canvas she left`, `${who}-end.json`);
    await expectVisible(page, block(page, CHAT).getByText("Reply 2. A truss spreads the load."), `${who}: with Claude's second reply in the chat`);
  };

  await plays.first().click();
  await check(f, "instructor");
  expect((await f.locator(".lg-stage textarea:not([readonly]), .lg-stage .ProseMirror[contenteditable='true']").count()) === 0
    && (await f.getByRole("toolbar", { name: "Canvas tools" }).count()) === 0
    && (await f.getByRole("button", { name: /^(Remove|Move|Resize) / }).count()) === 0, "nothing on it can be changed");
  await proof(f, "02-end");

  // ---- plays, pauses, steps
  const where = f.getByRole("status", { name: "Where it is" });
  const speed = f.getByRole("button", { name: "Playback speed" });
  await speed.click();
  await speed.click();
  await expectVisible(f, speed.getByText("4×"), "the speed goes 1×, 2×, 4×");
  await f.getByRole("button", { name: "Play", exact: true }).click();
  await until(async () => (await highlighted(f)) >= 3, "played from the end, it starts over and moves along the rows");
  await f.getByRole("button", { name: "Pause", exact: true }).click();
  const paused = await highlighted(f);
  await f.waitForTimeout(1500);
  expect((await highlighted(f)) === paused && paused < rows.length - 1, "paused, it stays");
  expect((await where.innerText()) === `${paused + 1} of ${rows.length}`, `and says where it is: ${paused + 1} of ${rows.length}`);
  await proof(f, "03-paused");
  await f.getByRole("slider", { name: "Action" }).press("ArrowRight");
  expect((await highlighted(f)) === paused + 1, "the right arrow is one row on");
  await f.getByRole("slider", { name: "Action" }).press("ArrowLeft");
  await f.getByRole("button", { name: "Play", exact: true }).click();
  await until(async () => (await f.getByRole("button", { name: "Play", exact: true }).count()) === 1 && (await highlighted(f)) === rows.length - 1, "played on, it stops by itself at the end", 40_000);
  same(await onScreen(f), end.blocks, "on the canvas she left", "instructor-played.json");

  await f.reload();
  await expectVisible(f, f.getByRole("slider", { name: "Action" }), "a reload keeps the recording open");
  await expectVisible(f, f.getByText("Recording 1 of 2"), "which says it is the first of two");
  await f.getByRole("button", { name: "Next", exact: true }).click();
  await expectVisible(f, f.getByText("Recording 2 of 2"), "Next is her earlier one");
  await f.getByRole("button", { name: "Previous", exact: true }).click();
  await expectVisible(f, f.getByText("Recording 1 of 2"), "and Previous comes back");
  await f.getByRole("slider", { name: "Action" }).fill(String(half.at));
  await f.setViewportSize(PHONE);
  await f.getByRole("button", { name: "Fit" }).click();
  await proof(f, "04-replay-390");
  await f.setViewportSize(DESKTOP);
  await f.getByRole("button", { name: "Back to recordings" }).click();
  await until(async () => (await plays.count()) === 2, "Back is her list of recordings");
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "under her name");

  // ---- played off her team's list, Back is that list
  await picker.getByRole("button", { name: /^Team 1/ }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Team 1", level: 2 }), "Team 1's ledger");
  await views.getByRole("button", { name: "Recordings" }).click();
  await until(async () => (await plays.count()) === 2, "the team's recordings are hers, with her name");
  await plays.first().click();
  await expectVisible(f, f.getByRole("slider", { name: "Action" }), "one of them plays");
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "under her name");
  await f.getByRole("button", { name: "Back to recordings" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Team 1", level: 2 }), "and Back is the team's list again");
  await until(async () => (await plays.count()) === 2, "with its recordings");
  await proof(f, "04-back-to-team");

  // ---- Ada, the same from My ledger
  await ada.getByRole("button", { name: "Open workspace" }).click();
  await ada.getByRole("button", { name: "My ledger" }).click();
  await ada.getByRole("group", { name: "View" }).getByRole("button", { name: "Recordings" }).click();
  // Newest first: the visit she is on now, then the second.
  const mine = ada.getByRole("button", { name: /^Play my recording/ });
  await until(async () => (await mine.count()) === 3, "her three recordings, this visit too");
  await mine.nth(1).click();
  await check(ada, "ada");
  await ada.setViewportSize(PHONE);
  await ada.getByRole("button", { name: "Fit" }).click();
  await proof(ada, "05-ada-replay-390");
  await ada.setViewportSize(DESKTOP);
  await ada.getByRole("button", { name: "Back to recordings" }).click();
  await until(async () => (await mine.count()) === 3, "and Back is her list");

  // ---- Bo, on her team
  const bo = await student("Bo Diaz");
  await bo.getByRole("button", { name: "Open Ada Lovelace’s workspace" }).click();
  await expectVisible(bo, block(bo, "Report"), "Bo sees Ada's canvas");
  await bo.getByRole("button", { name: "My ledger" }).click();
  await bo.getByRole("group", { name: "View" }).getByRole("button", { name: "Recordings" }).click();
  await until(async () => (await bo.getByRole("button", { name: /^Play / }).count()) === 1, "but My ledger has his own one recording");
  await proof(bo, "06-bo-recordings");
  const read = await bo.evaluate(async ([pid, sid]) => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    const token = JSON.parse(localStorage.getItem(key)).access_token;
    const base = performance.getEntriesByType("resource").find((r) => r.name.includes("/rest/v1/")).name.split("/rest/v1/")[0] + "/rest/v1/";
    const headers = { apikey: token, authorization: `Bearer ${token}`, "content-type": "application/json" };
    const get = async (path, init) => (await fetch(base + path, { headers, ...init })).json();
    return {
      sessions: await get("rpc/ledger_sessions", { method: "POST", body: JSON.stringify({ pid, sid }) }),
      rows: await get(`ledger_events?select=id&student_id=eq.${sid}`),
      texts: await get("ledger_texts?select=event_id"),
    };
  }, [query("select id from projects order by created_at desc limit 1"), query(`select id from students where email = '${people["Ada Lovelace"]}'`)]);
  writeFileSync(join(EVIDENCE, "07-bo-asks-for-adas.json"), JSON.stringify(read, null, 2));
  expect(JSON.stringify(read) === '{"sessions":[],"rows":[],"texts":[]}', "and his own token reads none of Ada's sessions, rows or texts");
  step("PASS session-replay");
} finally {
  await b.close();
  stub.close();
}
