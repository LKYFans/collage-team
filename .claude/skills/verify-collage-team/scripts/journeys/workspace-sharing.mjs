// Feature: canvas-sharing (features/project-workspaces.md).
// Ada and Bo on Team 1, Cy and Di on Team 2. Ada has a doc, a link, a Claude chat
// and an empty shared tab. Cy has no tab for her canvas, and his own token reads
// none of it → Ada finds him by name and shares → her tab comes up on Cy's screen
// without a reload, he reads all of it and can change none → he copies her doc,
// goes to it, writes on: hers is unchanged, live on his screen as before → both
// ledgers say it with names, and the instructor reads the same → a replay of Cy's
// session, his own and the instructor's, shows the copy when he made it, with her
// words → Cy's token is refused sharing, copying and writing what isn't his →
// Ada takes it back while he is looking: the tab goes, and his token reads
// nothing of hers again. Proof: screenshots at 1440 and 390 wide, the API's
// answers, and rows read back from the database (read only: every write is a
// button press, or a forgery that has to be refused).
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
const people = { "Ada Lovelace": email("ada"), "Bo Diaz": email("bo"), "Cy Young": email("cy"), "Di Prince": email("di") };
const HERS = "Our bridge spans 80 cm.";
const HIS = " Ours spans 90.";

const query = (sql) => execFileSync("psql", [DB_URL, "-X", "-A", "-t", "-c", sql], { encoding: "utf8" }).trim();
const idOf = (name) => query(`select id from students where email = '${people[name]}'`);
const blockOf = (name, title) =>
  query(`select b.id from workspace_blocks b join workspaces w on w.id = b.workspace_id where w.student_id = '${idOf(name)}' and b.title = '${title}'`);
const bodyOf = (id) => query(`select body from workspace_blocks where id = '${id}'`);
function ledger(file, name) {
  const rows = query(`select kind || ' ' || detail::text from ledger_events where student_id = '${idOf(name)}' order by id`);
  writeFileSync(join(EVIDENCE, file), rows + "\n");
  return rows;
}
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}
async function until(read, what, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await read()) return step(`ok: ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Expected ${what}`);
}
/** What is in view: a student's own canvas stays in the page behind the one they are looking at. */
const block = (page, title) => page.getByRole("region", { name: title, exact: true }).filter({ visible: true });
const tabs = (page) => page.getByRole("group", { name: "Whose canvas" });

/** Straight at the API with the token of whoever is on `page`. */
const api = (page, calls) =>
  page.evaluate(async (all) => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    const token = JSON.parse(localStorage.getItem(key)).access_token;
    const base = performance.getEntriesByType("resource").find((r) => r.name.includes("/rest/v1/")).name.split("/rest/v1/")[0] + "/rest/v1/";
    const out = [];
    for (const [method, path, body] of all) {
      const r = await fetch(base + path, {
        method,
        headers: { apikey: token, authorization: `Bearer ${token}`, "content-type": "application/json", prefer: "return=representation" },
        body: body ? JSON.stringify(body) : undefined,
      });
      out.push({ method, path, sent: body, status: r.status, body: await r.json().catch(() => null) });
    }
    return out;
  }, calls);

const stub = createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () =>
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
      id: "msg_1", type: "message", role: "assistant", model: JSON.parse(raw).model,
      content: [{ type: "text", text: "A truss spreads the load." }], stop_reason: "end_turn", stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 20 },
    })),
  );
});
await new Promise((ok, no) => stub.once("error", no).listen(5189, "127.0.0.1", ok));

const b = await launch();
try {
  // ---- two teams of 2, and a project
  const f = await open(b, "faculty");
  await f.setViewportSize(DESKTOP);
  await signUp(f, { side: "teach", name: "Verify Faculty", address: email("faculty") });
  await setUpCourse(f, { name: "Verify Sharing", code: "VC-H" });
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("textbox", { name: "Paste students" }).fill(Object.entries(people).map(([n, e], i) => `${n}, ${e}, ${i < 2 ? 1 : 2}`).join("\n"));
  await f.getByRole("button", { name: "Add to roster" }).click();
  await f.getByRole("button", { name: "Add to roster and set teams" }).click();
  await expectVisible(f, f.getByText("2 teams of 2."), "two class teams");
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
    await expectVisible(s, s.getByText("any classmate you share your canvas with"), `${name}'s notice says who sees a shared canvas`);
    if (name === "Ada Lovelace") await proof(s, "01-notice");
    await s.getByRole("button", { name: "Accept and open my workspace" }).click();
    await expectVisible(s, s.getByRole("toolbar", { name: "Add to the canvas" }), `${name}'s canvas`);
    return s;
  };

  // ---- Ada's canvas: one block of each kind but a note
  const ada = await student("Ada Lovelace");
  const adds = ada.getByRole("toolbar", { name: "Add to the canvas" });
  await adds.getByRole("button", { name: "Doc" }).click();
  await block(ada, "Doc 1").getByRole("textbox").fill(HERS);
  await block(ada, "Doc 1").getByRole("button", { name: "Rename Doc 1" }).click();
  await ada.getByRole("textbox", { name: "New name for Doc 1" }).fill("Report");
  await ada.keyboard.press("Enter");
  await adds.getByRole("button", { name: "Link" }).click();
  await block(ada, "Link 1").getByRole("textbox", { name: "Web address" }).fill("docs.google.com/document/d/abc");
  await block(ada, "Link 1").getByRole("button", { name: "Set link" }).click();
  await adds.getByRole("button", { name: "Claude chat" }).click();
  await block(ada, "Claude chat 1").getByRole("textbox", { name: "Message Claude" }).fill("Why triangles?");
  await block(ada, "Claude chat 1").getByRole("button", { name: "Send" }).click();
  await expectVisible(ada, block(ada, "Claude chat 1").getByText("A truss spreads the load."), "Claude's reply (is the app pointed at :5189?)");
  await adds.getByRole("button", { name: "Shared tab" }).click();
  await until(() => bodyOf(blockOf("Ada Lovelace", "Report")) === HERS, "her doc is saved");
  const hers = {
    ws: query(`select id from workspaces where student_id = '${idOf("Ada Lovelace")}'`),
    doc: blockOf("Ada Lovelace", "Report"), link: blockOf("Ada Lovelace", "Link 1"),
    chat: blockOf("Ada Lovelace", "Claude chat 1"), tab: blockOf("Ada Lovelace", "Shared tab 1"),
  };

  // ---- Cy, on the other team, has no way in
  const cy = await student("Cy Young");
  await expectVisible(cy, tabs(cy).getByRole("button", { name: "Di" }), "Cy's teammate has a tab");
  expect((await tabs(cy).getByRole("button").allInnerTexts()).join() === "My canvas,Di", "and nobody else has");
  const cyWs = query(`select id from workspaces where student_id = '${idOf("Cy Young")}'`);
  const reads = [
    ["GET", `workspaces?id=eq.${hers.ws}`], ["GET", `workspace_blocks?workspace_id=eq.${hers.ws}`],
    ["GET", `ai_messages?block_id=eq.${hers.chat}`], ["GET", `ledger_events?workspace_id=eq.${hers.ws}`],
  ];
  const session = crypto.randomUUID();
  const copyOf = (bid) => ["POST", "rpc/copy_block", { bid, session }];
  const readBy = async (page, file) => {
    const got = await api(page, reads);
    writeFileSync(join(EVIDENCE, file), JSON.stringify(got, null, 2));
    return got.map((r) => r.body.length).join(" ");
  };
  expect((await readBy(cy, "02-cy-reads-before.json")) === "0 0 0 0", "Cy's token reads no workspace, block, message or ledger of Ada's");
  expect((await api(cy, [copyOf(hers.doc)]))[0].status === 403, "and can't copy a block he can't see");

  // ---- Ada shares with him
  await ada.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = ada.getByRole("dialog", { name: "Share my canvas" });
  await expectVisible(ada, dialog.getByText("Nobody yet"), "shared with nobody yet");
  const listed = await dialog.getByRole("list", { name: "Classmates" }).getByRole("listitem").locator("span").allInnerTexts();
  expect(listed.join() === "Cy Young,Di Prince", "her classmates are offered, not her teammate or herself");
  await dialog.getByRole("searchbox", { name: "Find a classmate" }).fill("cy");
  await proof(ada, "03-share-find");
  await dialog.getByRole("button", { name: "Share with Cy Young" }).click();
  await expectVisible(ada, dialog.getByRole("list", { name: "Shared with" }).getByText("Cy Young"), "Cy is on the list it is shared with");
  await dialog.getByRole("searchbox", { name: "Find a classmate" }).fill("");
  await proof(ada, "03-shared");
  await ada.setViewportSize(PHONE);
  await proof(ada, "03-shared-390");
  await ada.setViewportSize(DESKTOP);
  await dialog.getByRole("button", { name: "Done" }).click();
  await until(async () => (await dialog.count()) === 0, "the dialog closes");

  // ---- it comes up on Cy's screen by itself, to read
  const adaTab = tabs(cy).getByRole("button", { name: "Ada Lovelace" });
  await expectVisible(cy, adaTab, "Ada's tab, without a reload");
  expect((await tabs(cy).getByRole("button").allInnerTexts()).join() === "My canvas,Di,Ada Lovelace", "after his teammate's");
  await adaTab.click();
  await expectVisible(cy, block(cy, "Report"), "her doc");
  expect((await block(cy, "Report").getByRole("textbox").inputValue()) === HERS, "with her words");
  await expectVisible(cy, block(cy, "Claude chat 1").getByText("A truss spreads the load."), "her chat");
  expect((await cy.getByRole("button", { name: /^(Remove|Rename|Move|Resize) / }).filter({ visible: true }).count()) === 0
    && (await cy.getByRole("toolbar", { name: "Add to the canvas" }).filter({ visible: true }).count()) === 0
    && (await cy.locator("textarea:not([readonly])").filter({ visible: true }).count()) === 0
    && (await cy.getByRole("button", { name: "Share", exact: true }).count()) === 0, "nothing on it to change, add to or share on");
  expect((await readBy(cy, "04-cy-reads-shared.json")) === "1 4 2 0", "his token reads her workspace, 4 blocks and 2 messages, and still not her ledger");
  for (const title of ["Report", "Link 1"]) {
    expect((await block(cy, title).getByRole("button", { name: "Copy to my canvas" }).count()) === 1, `${title} can be copied`);
  }
  for (const title of ["Claude chat 1", "Shared tab 1"]) {
    expect((await block(cy, title).getByRole("button", { name: "Copy to my canvas" }).count()) === 0, `${title} can't`);
  }
  await proof(cy, "04-cy-looks");

  // ---- he copies her doc and goes on from it
  await block(cy, "Report").getByRole("button", { name: "Open Report full screen" }).click();
  await block(cy, "Report").getByRole("button", { name: "Copy to my canvas" }).click();
  await expectVisible(cy, cy.getByRole("status").getByText("“Report” is now on your canvas"), "he is told, over a full screen too");
  await proof(cy, "05-copied-full-screen");
  await cy.getByRole("button", { name: "Go to my canvas" }).click();
  await expectVisible(cy, block(cy, "Report").getByText("Copied from Ada Lovelace"), "the copy on his canvas, saying whose it was");
  await proof(cy, "05-cy-copy");
  const field = block(cy, "Report").getByRole("textbox");
  expect((await field.inputValue()) === HERS, "with her words in it");
  const copy = blockOf("Cy Young", "Report");
  await field.press("ControlOrMeta+End");
  await field.pressSequentially(HIS, { delay: 10 });
  await until(() => bodyOf(copy) === HERS + HIS, "what he adds is saved in his");
  expect(bodyOf(hers.doc) === HERS, "and hers says what it did");
  await adaTab.click();
  await expectVisible(cy, block(cy, "Report"), "her canvas again");
  expect((await block(cy, "Report").getByRole("textbox").inputValue()) === HERS, "on his screen too");
  await block(ada, "Report").getByRole("textbox").press("ControlOrMeta+End");
  await block(ada, "Report").getByRole("textbox").pressSequentially(" It holds 12 kg.", { delay: 10 });
  await until(async () => (await block(cy, "Report").getByRole("textbox").inputValue()).endsWith("12 kg."), "what she types next shows up on his screen");
  expect(bodyOf(copy) === HERS + HIS, "and not in his copy");
  await cy.reload();
  await expectVisible(cy, block(cy, "Report").getByText("Copied from Ada Lovelace"), "a reload finds the copy");
  await cy.setViewportSize(PHONE);
  await proof(cy, "05-cy-copy-390");
  await cy.setViewportSize(DESKTOP);

  // ---- a teammate can copy as well
  const bo = await student("Bo Diaz");
  await tabs(bo).getByRole("button", { name: "Ada" }).click();
  await block(bo, "Link 1").getByRole("button", { name: "Copy to my canvas" }).click();
  await bo.getByRole("button", { name: "Go to my canvas" }).click();
  await expectVisible(bo, block(bo, "Link 1").getByRole("link", { name: /Open docs\.google\.com/ }), "Bo has her link");
  await expectVisible(bo, block(bo, "Link 1").getByText("Copied from Ada Lovelace"), "from her");

  // ---- the ledgers
  const COPIED = "Copied “Report” from Ada Lovelace";
  const SHARED = "Shared this canvas with Cy Young";
  await cy.getByRole("button", { name: "My ledger" }).click();
  await expectVisible(cy, cy.getByRole("cell", { name: COPIED }), "Cy's ledger says what he copied and from whom");
  await expectVisible(cy, cy.getByRole("cell", { name: `Edited the doc: ${HIS.length} characters added, ${(HERS + HIS).length} in all` }), "and counts only what he wrote himself");
  await proof(cy, "06-cy-ledger");
  await ada.getByRole("button", { name: "My ledger" }).click();
  await expectVisible(ada, ada.getByRole("cell", { name: SHARED }), "Ada's says who she shared with");
  await proof(ada, "06-ada-ledger");
  const his = ledger("06-db-cy.txt", "Cy Young");
  expect((his.match(/^block_copied /gm) ?? []).length === 1 && !/^(block_added|prompt_sent|ai_replied) /m.test(his), "in the database one copy, and no block or prompt he didn't make");
  await f.getByRole("button", { name: "Ledger" }).click();
  await expectVisible(f, f.getByRole("row", { name: new RegExp(`Ada Lovelace.*${SHARED}`) }), "the instructor reads Ada's row, under Team 1");
  const picker = f.getByRole("navigation", { name: "Whose ledger" });
  await picker.getByRole("button", { name: "Students" }).click();
  await picker.getByRole("button", { name: /^Cy Young/ }).click();
  await expectVisible(f, f.getByRole("cell", { name: COPIED }), "and Cy's");
  await proof(f, "07-instructor-ledger");

  // ---- his session, replayed: the copy arrives when he made it
  const replays = async (page, who) => {
    await page.getByRole("button", { name: "Sessions" }).click();
    // Newest first: the reload began the second.
    await page.getByRole("button", { name: /^Replay / }).last().click();
    const rows = page.getByRole("list", { name: "Actions in this session" }).getByRole("button");
    await expectVisible(page, rows.filter({ hasText: COPIED }), `${who} replays the session he copied in`);
    const at = (await rows.allInnerTexts()).findIndex((t) => t.includes(COPIED));
    await rows.nth(at - 1).click();
    expect((await block(page, "Report").count()) === 0, `${who}: just before, it isn't there`);
    await rows.nth(at).click();
    await expectVisible(page, block(page, "Report").getByText("Copied from Ada Lovelace"), `${who}: then it is, and says whose it was`);
    expect((await block(page, "Report").getByRole("textbox").inputValue()) === HERS, `${who}: with her words and none of his`);
    await proof(page, `08-replay-${who}`);
    await page.getByRole("slider", { name: "Action" }).press("End");
    expect((await block(page, "Report").getByRole("textbox").inputValue()) === HERS + HIS, `${who}: and his by the end`);
    await page.getByRole("button", { name: "Back to sessions" }).click();
  };
  await replays(f, "instructor");
  await replays(cy, "cy");
  await cy.getByRole("button", { name: "Canvas", exact: true }).click();

  // ---- Cy's own token, straight at the API
  const box = { session_id: session, kind: "doc", x: 0, y: 0, w: 400, h: 300, title: "Forged" };
  const forged = await api(cy, [
    ["POST", "rpc/share_workspace", { wid: hers.ws, sid: idOf("Di Prince"), session }],
    ["POST", "rpc/stop_sharing_workspace", { wid: hers.ws, sid: idOf("Cy Young"), session }],
    ["POST", "workspace_shares", { workspace_id: hers.ws, student_id: idOf("Di Prince") }],
    copyOf(blockOf("Bo Diaz", "Link 1")),
    ["POST", "rpc/copy_block", { bid: hers.doc, session, wid: hers.ws }],
    ["POST", "workspace_blocks", { ...box, workspace_id: hers.ws }],
    ["POST", "workspace_blocks", { ...box, workspace_id: cyWs, copied_from: hers.doc, copied_from_name: "Ada Lovelace" }],
    ["PATCH", `workspace_blocks?id=eq.${copy}`, { copied_from: null, copied_from_name: null }],
    copyOf(hers.tab),
    copyOf(hers.chat),
    ["POST", "rpc/ledger_log", { wid: cyWs, what: "block_copied", session, bid: copy }],
    ["POST", "rpc/workspace_classmates", { wid: hers.ws }],
  ]);
  const roster = await api(cy, [
    ["GET", "students?select=name,email"],
    ["POST", "rpc/workspace_classmates", { wid: cyWs }],
    ["POST", "rpc/shared_with_me", { pid: query(`select project_id from workspaces where id = '${cyWs}'`) }],
    ["PATCH", `workspace_blocks?id=eq.${hers.doc}`, { body: "Forged" }],
  ]);
  writeFileSync(join(EVIDENCE, "09-forgeries.json"), JSON.stringify({ forged, roster }, null, 2));
  for (const r of forged) expect(r.status >= 400, `${r.method} ${r.path.split("?")[0]} ${JSON.stringify(r.sent).slice(0, 60)} is refused: ${r.status} ${r.body?.message}`);
  const [table, mates, sharers, wrote] = roster.map((r) => r.body);
  expect(table.map((s) => s.name).sort().join() === "Cy Young,Di Prince", "the roster table gives him himself and his teammate, as before");
  expect(mates.map((s) => s.name).join() === "Ada Lovelace,Bo Diaz" && mates.every((s) => Object.keys(s).sort().join() === "id,name,shared"), "his classmates are names and ids, nothing more");
  expect(sharers.length === 1 && Object.keys(sharers[0]).sort().join() === "id,name", "and so is who shared with him");
  expect(wrote.length === 0 && !bodyOf(hers.doc).includes("Forged"), "writing over her doc reaches no rows");

  // ---- Ada takes it back while he is looking
  await adaTab.click();
  await expectVisible(cy, block(cy, "Claude chat 1"), "Cy is on her canvas");
  await ada.getByRole("button", { name: "Canvas", exact: true }).click();
  await ada.getByRole("button", { name: "Share", exact: true }).click();
  await dialog.getByRole("button", { name: "Remove Cy Young" }).click();
  await expectVisible(ada, dialog.getByText("Nobody yet"), "shared with nobody again");
  await dialog.getByRole("button", { name: "Done" }).click();
  await until(async () => (await adaTab.count()) === 0, "her tab is gone from his screen, without a reload");
  await expectVisible(cy, block(cy, "Report").getByText("Copied from Ada Lovelace"), "he is back on his own canvas, with his copy");
  expect((await block(cy, "Claude chat 1").count()) === 0, "and nothing of hers");
  await proof(cy, "10-taken-back");
  expect((await readBy(cy, "10-cy-reads-after.json")) === "0 0 0 0", "his token reads nothing of hers");
  expect((await api(cy, [copyOf(hers.doc)]))[0].status === 403, "and copies nothing");
  await cy.reload();
  await expectVisible(cy, tabs(cy).getByRole("button", { name: "Di" }), "after a reload");
  expect((await adaTab.count()) === 0, "her tab is still gone");
  await ada.getByRole("button", { name: "My ledger" }).click();
  await expectVisible(ada, ada.getByRole("cell", { name: "Stopped sharing this canvas with Cy Young" }), "and her ledger says she took it back");
  ledger("10-db-ada.txt", "Ada Lovelace");
  step("PASS workspace-sharing");
} finally {
  await b.close();
  stub.close();
}
