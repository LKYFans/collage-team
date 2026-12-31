// Feature: canvas-sharing (features/project-workspaces.md).
// Ada and Bo on Team 1, Cy and Di on Team 2. Ada has a doc, a link, a Claude chat
// and an empty Claude tab. Cy has no way to her workspace, and his own token
// reads none of it → Ada finds him by name and shares → her face comes up on
// Cy's screen without a reload, under Shared with me, he reads all of it and can
// change none → he copies her doc, goes to it, writes on: hers is unchanged, live
// on his screen as before → both ledgers say it with names, and the instructor
// reads the same → a recording of Cy's, his own and the instructor's, shows the
// copy when he made it, with her words → Cy's token is refused sharing, copying,
// drawing and writing what isn't his → Ada takes it back while he is looking: her
// workspace goes, and his token reads nothing of hers again. Proof: screenshots at 1440 and 390 wide, the API's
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
/** What is in view: a student's own canvas stays in the page, hidden, behind the one they are looking at. */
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
/** The words of a doc on screen. */
const words = async (page, title) => (await block(page, title).locator(".ProseMirror").innerText()).trim();
/** Whose workspaces a student can open, in the order of their faces. */
const faces = async (page) => {
  const all = await page.getByRole("button", { name: /^Open .+’s workspace$/ }).all();
  return (await Promise.all(all.map((b) => b.getAttribute("aria-label")))).map((l) => l.replace(/^Open (.+)’s workspace$/, "$1")).join();
};
const CHAT = "Claude: Why triangles?";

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
    await expectVisible(s, s.getByText(/Your team, and classmates you share with, see your canvas/), `${name}'s notice says who sees a shared workspace`);
    if (name === "Ada Lovelace") await proof(s, "01-notice");
    await s.getByRole("button", { name: "Accept and open my workspace" }).click();
    await expectVisible(s, s.getByRole("toolbar", { name: "Canvas tools" }), `${name}'s canvas`);
    return s;
  };

  // ---- Ada's canvas: one block of each kind but a note
  const ada = await student("Ada Lovelace");
  const rail = ada.getByRole("toolbar", { name: "Canvas tools" });
  await rail.getByRole("button", { name: "Add a doc" }).click();
  await block(ada, "Untitled doc").locator(".ProseMirror").pressSequentially(HERS, { delay: 10 });
  await ada.mouse.click(1300, 500);
  await block(ada, HERS).getByRole("button", { name: `Open ${HERS} full screen` }).click();
  await ada.getByRole("textbox", { name: "Name" }).fill("Report");
  await ada.getByRole("textbox", { name: "Name" }).press("Enter");
  await ada.getByRole("button", { name: "Back to canvas" }).click();
  await expectVisible(ada, block(ada, "Report"), "her doc, called Report");
  await rail.getByRole("button", { name: "Add a link" }).click();
  const asks = ada.getByRole("dialog", { name: "Add a link" });
  await asks.getByRole("textbox", { name: "Website or Google Doc" }).fill("docs.google.com/document/d/abc");
  await asks.getByRole("button", { name: "Add link" }).click();
  await expectVisible(ada, block(ada, "Google Doc"), "her link");
  await rail.getByRole("button", { name: "Add a Claude chat" }).click();
  await block(ada, "Claude").getByRole("textbox", { name: "Message Claude" }).fill("Why triangles?");
  await block(ada, "Claude").getByRole("button", { name: "Send" }).click();
  await expectVisible(ada, block(ada, CHAT).getByText("A truss spreads the load."), "Claude's reply, in a chat named for the prompt (is the app pointed at :5189?)");
  await rail.getByRole("button", { name: "Show my Claude tab" }).click();
  await expectVisible(ada, block(ada, "My Claude tab"), "her Claude tab");
  await until(() => textOf(bodyOf(blockOf("Ada Lovelace", "Report"))) === HERS, "her doc is saved");
  const hers = {
    ws: query(`select id from workspaces where student_id = '${idOf("Ada Lovelace")}'`),
    doc: blockOf("Ada Lovelace", "Report"), link: blockOf("Ada Lovelace", "Google Doc"),
    chat: blockOf("Ada Lovelace", CHAT), tab: blockOf("Ada Lovelace", "My Claude tab"),
  };
  expect(Object.values(hers).every((id) => /^[0-9a-f-]{36}$/.test(id)), "all four blocks are in the database");

  // ---- Cy, on the other team, has no way in
  const cy = await student("Cy Young");
  await expectVisible(cy, cy.getByRole("button", { name: "Open Di Prince’s workspace" }), "Cy can open his teammate's workspace");
  expect((await faces(cy)) === "Di Prince", "and nobody else's");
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
  const dialog = ada.getByRole("dialog", { name: "Share my workspace" });
  const viewers = dialog.getByRole("list", { name: "Who can view" }).getByRole("listitem");
  await expectVisible(ada, viewers.filter({ hasText: "Team 1" }).getByText("Always"), "her team can always view");
  await expectVisible(ada, viewers.filter({ hasText: "Your instructor" }).getByText("Always"), "and her instructor");
  const offered = dialog.getByRole("list", { name: "Classmates" }).getByRole("button");
  await expectVisible(ada, offered.first(), "her classmates");
  expect((await viewers.count()) === 2, "and nobody else yet");
  expect((await Promise.all((await offered.all()).map((x) => x.getAttribute("aria-label")))).join() === "Add Cy Young,Add Di Prince", "her classmates are offered, not her teammate or herself");
  await dialog.getByRole("searchbox", { name: "Add a classmate" }).fill("cy");
  await until(async () => (await offered.count()) === 1, "typing a name narrows the list to him");
  await proof(ada, "03-share-find");
  await dialog.getByRole("button", { name: "Add Cy Young" }).click();
  await expectVisible(ada, dialog.getByRole("list", { name: "Who can view" }).getByRole("button", { name: "Remove Cy Young" }), "Cy is on the list of who can view");
  await dialog.getByRole("searchbox", { name: "Add a classmate" }).fill("");
  await proof(ada, "03-shared");
  await ada.setViewportSize(PHONE);
  await proof(ada, "03-shared-390");
  await ada.setViewportSize(DESKTOP);
  await dialog.getByRole("button", { name: "Done" }).click();
  await until(async () => (await dialog.count()) === 0, "the dialog closes");

  // ---- it comes up on Cy's screen by itself, to read
  const adaFace = cy.getByRole("button", { name: "Open Ada Lovelace’s workspace" });
  await expectVisible(cy, adaFace, "Ada's face, without a reload");
  expect((await faces(cy)) === "Di Prince,Ada Lovelace", "after his teammate's");
  await cy.getByRole("button", { name: "My workspace. Change workspace" }).click();
  const menu = cy.getByRole("menu", { name: "Workspaces" });
  await expectVisible(cy, menu.getByText("Shared with me"), "the menu of workspaces has her under Shared with me");
  await proof(cy, "04-cy-menu");
  await menu.getByRole("menuitemradio", { name: "Ada Lovelace" }).click();
  await expectVisible(cy, block(cy, "Report"), "her doc");
  await expectVisible(cy, cy.getByText("View only"), "marked view only");
  expect((await words(cy, "Report")) === HERS, "with her words");
  await expectVisible(cy, block(cy, CHAT).getByText("A truss spreads the load."), "her chat");
  expect((await cy.getByRole("button", { name: /^(Remove|Move|Resize) / }).count()) === 0
    && (await cy.getByRole("toolbar", { name: "Canvas tools" }).count()) === 0
    && (await cy.locator(".ProseMirror[contenteditable='true'], textarea:not([readonly])").filter({ visible: true }).count()) === 0
    && (await cy.getByRole("button", { name: "Share", exact: true }).count()) === 0, "nothing on it to change, add to or share on");
  expect((await readBy(cy, "04-cy-reads-shared.json")) === "1 4 2 0", "his token reads her workspace, 4 blocks and 2 messages, and still not her ledger");
  for (const title of ["Report", "Google Doc"]) {
    expect((await block(cy, title).getByRole("button", { name: `Copy ${title} to my canvas` }).count()) === 1, `${title} can be copied`);
  }
  for (const title of [CHAT, "My Claude tab"]) {
    expect((await block(cy, title).getByRole("button", { name: /^Copy / }).count()) === 0, `${title} can't`);
  }
  await cy.getByRole("button", { name: "Fit" }).click();
  await proof(cy, "04-cy-looks");

  // ---- he copies her doc and goes on from it
  await block(cy, "Report").getByRole("button", { name: "Open Report full screen" }).click();
  await block(cy, "Report").getByRole("button", { name: "Copy Report to my canvas" }).click();
  await expectVisible(cy, cy.getByRole("status").getByText("“Report” is now on your canvas"), "he is told, over a full screen too");
  await proof(cy, "05-copied-full-screen");
  await cy.getByRole("status").getByRole("button", { name: "Go to my workspace" }).click();
  await expectVisible(cy, block(cy, "Report").getByText("Copied from Ada Lovelace"), "the copy on his canvas, saying whose it was");
  await proof(cy, "05-cy-copy");
  expect((await words(cy, "Report")) === HERS, "with her words in it");
  const copy = blockOf("Cy Young", "Report");
  const write = async (page, text) => {
    // A block off screen is still in the page, where a click can't reach it.
    await page.getByRole("button", { name: "Fit" }).click();
    await block(page, "Report").locator(".ProseMirror p").last().click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(text, { delay: 10 });
  };
  await write(cy, HIS);
  await until(() => textOf(bodyOf(copy)) === HERS + HIS, "what he adds is saved in his");
  expect(textOf(bodyOf(hers.doc)) === HERS, "and hers says what it did");
  await adaFace.click();
  await expectVisible(cy, block(cy, "Report"), "her canvas again");
  expect((await words(cy, "Report")) === HERS, "on his screen too");
  await write(ada, " It holds 12 kg.");
  await until(async () => (await words(cy, "Report")).endsWith("12 kg."), "what she types next shows up on his screen");
  expect(textOf(bodyOf(copy)) === HERS + HIS, "and not in his copy");
  await cy.reload();
  await expectVisible(cy, block(cy, "Report").getByText("Copied from Ada Lovelace"), "a reload finds the copy");
  await cy.setViewportSize(PHONE);
  await cy.getByRole("button", { name: "Fit" }).click();
  await proof(cy, "05-cy-copy-390");
  await cy.setViewportSize(DESKTOP);

  // ---- a teammate can copy as well
  const bo = await student("Bo Diaz");
  await bo.getByRole("button", { name: "Open Ada Lovelace’s workspace" }).click();
  await block(bo, "Google Doc").getByRole("button", { name: "Copy Google Doc to my canvas" }).click();
  await bo.getByRole("status").getByRole("button", { name: "Go to my workspace" }).click();
  await expectVisible(bo, block(bo, "Google Doc").getByRole("link", { name: "Open in Google Docs" }), "Bo has her link");
  await expectVisible(bo, block(bo, "Google Doc").getByText("Copied from Ada Lovelace"), "from her");

  // ---- the ledgers
  const COPIED = "Copied from Ada Lovelace";
  const SHARED = "Shared the canvas with Cy Young";
  await cy.getByRole("button", { name: "My ledger" }).click();
  await expectVisible(cy, cy.getByRole("row", { name: new RegExp(`${COPIED}[\\s\\S]*Report`) }), "Cy's ledger says what he copied and from whom");
  await expectVisible(cy, cy.getByRole("row", { name: /Edited the doc[\s\S]*Report/ }), "and that he wrote in it");
  await proof(cy, "06-cy-ledger");
  await ada.getByRole("button", { name: "My ledger" }).click();
  await expectVisible(ada, ada.getByRole("row", { name: new RegExp(SHARED) }), "Ada's says who she shared with");
  await proof(ada, "06-ada-ledger");
  const his = ledger("06-db-cy.txt", "Cy Young");
  expect((his.match(/^block_copied /gm) ?? []).length === 1 && !/^(block_added|prompt_sent|ai_replied) /m.test(his), "in the database one copy, and no block or prompt he didn't make");
  const edits = [...his.matchAll(/^doc_edited (.+)$/gm)].map((m) => JSON.parse(m[1]).delta);
  expect(edits.length > 0 && edits.reduce((a, n) => a + n, 0) === HIS.length, `and his edits count only the ${HIS.length} characters he wrote himself`);
  await f.getByRole("button", { name: "Ledger" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Team 1", level: 2 }), "the instructor's ledger opens on Team 1");
  await expectVisible(f, f.getByRole("row", { name: new RegExp(`${SHARED}[\\s\\S]*Ada`) }), "with Ada's row, under her name");
  const picker = f.getByRole("navigation", { name: "Class" });
  await picker.getByRole("button", { name: /^Cy Young/ }).click();
  await expectVisible(f, f.getByRole("row", { name: new RegExp(`${COPIED}[\\s\\S]*Report`) }), "and Cy's");
  await proof(f, "07-instructor-ledger");

  // ---- his recording, played back: the copy arrives when he made it
  const replays = async (page, who) => {
    await page.getByRole("button", { name: "Recordings", exact: true }).click();
    // Newest first: the reload began the second.
    await page.getByRole("button", { name: /^Play / }).last().click();
    const rows = page.getByRole("complementary", { name: "Actions in this recording" }).getByRole("button");
    await expectVisible(page, rows.filter({ hasText: COPIED }), `${who} plays the recording he copied in`);
    const at = (await rows.allInnerTexts()).findIndex((t) => t.includes(COPIED));
    await rows.nth(at - 1).click();
    expect((await block(page, "Report").count()) === 0, `${who}: just before, it isn't there`);
    await rows.nth(at).click();
    await expectVisible(page, block(page, "Report").getByText("Copied from Ada Lovelace"), `${who}: then it is, and says whose it was`);
    expect((await words(page, "Report")) === HERS, `${who}: with her words and none of his`);
    await proof(page, `08-replay-${who}`);
    await page.getByRole("slider", { name: "Action" }).press("End");
    await until(async () => (await words(page, "Report")) === HERS + HIS, `${who}: and his by the end`);
    await page.getByRole("button", { name: "Back to recordings" }).click();
    await expectVisible(page, page.getByRole("button", { name: /^Play / }).first(), `${who}: Back is the list of recordings`);
  };
  await replays(f, "instructor");
  await replays(cy, "cy");
  await cy.getByRole("button", { name: "Workspace", exact: true }).click();

  // ---- Cy's own token, straight at the API
  const box = { session_id: session, kind: "doc", x: 0, y: 0, w: 400, h: 300, title: "Forged" };
  const forged = await api(cy, [
    ["POST", "rpc/share_workspace", { wid: hers.ws, sid: idOf("Di Prince"), session }],
    ["POST", "rpc/stop_sharing_workspace", { wid: hers.ws, sid: idOf("Cy Young"), session }],
    ["POST", "workspace_shares", { workspace_id: hers.ws, student_id: idOf("Di Prince") }],
    copyOf(blockOf("Bo Diaz", "Google Doc")),
    ["POST", "rpc/copy_block", { bid: hers.doc, session, wid: hers.ws }],
    ["POST", "workspace_blocks", { ...box, workspace_id: hers.ws }],
    ["POST", "workspace_blocks", { ...box, workspace_id: cyWs, copied_from: hers.doc, copied_from_name: "Ada Lovelace" }],
    ["PATCH", `workspace_blocks?id=eq.${copy}`, { copied_from: null, copied_from_name: null }],
    copyOf(hers.tab),
    copyOf(hers.chat),
    ["POST", "rpc/ledger_log", { wid: cyWs, what: "block_copied", session, bid: copy }],
    ["POST", "rpc/workspace_classmates", { wid: hers.ws }],
    ["POST", "rpc/draw_ink", { wid: hers.ws, session, x: 0, y: 0, w: 40, h: 40, path: "M0 0 L20 20" }],
  ]);
  const roster = await api(cy, [
    ["GET", "students?select=name,email"],
    ["POST", "rpc/workspace_classmates", { wid: cyWs }],
    ["POST", "rpc/shared_with_me", { pid: query(`select project_id from workspaces where id = '${cyWs}'`) }],
    ["PATCH", `workspace_blocks?id=eq.${hers.doc}`, { body: "Forged" }],
    ["PATCH", `workspace_blocks?id=eq.${hers.doc}`, { removed_at: new Date().toISOString() }],
  ]);
  writeFileSync(join(EVIDENCE, "09-forgeries.json"), JSON.stringify({ forged, roster }, null, 2));
  for (const r of forged) expect(r.status >= 400, `${r.method} ${r.path.split("?")[0]} ${JSON.stringify(r.sent).slice(0, 60)} is refused: ${r.status} ${r.body?.message}`);
  const [table, mates, sharers, wrote, took] = roster.map((r) => r.body);
  expect(table.map((s) => s.name).sort().join() === "Cy Young,Di Prince", "the roster table gives him himself and his teammate, as before");
  expect(mates.map((s) => s.name).join() === "Ada Lovelace,Bo Diaz" && mates.every((s) => Object.keys(s).sort().join() === "id,name,shared"), "his classmates are names and ids, nothing more");
  expect(sharers.length === 1 && Object.keys(sharers[0]).sort().join() === "id,name", "and so is who shared with him");
  expect(wrote.length === 0 && !bodyOf(hers.doc).includes("Forged"), "writing over her doc reaches no rows");
  expect(took.length === 0 && query(`select count(*) from workspace_blocks where id = '${hers.doc}' and removed_at is null`) === "1", "and nor does taking it off her canvas");

  // ---- Ada takes it back while he is looking
  await adaFace.click();
  await expectVisible(cy, block(cy, CHAT), "Cy is on her canvas");
  await ada.getByRole("button", { name: "Workspace", exact: true }).click();
  await ada.getByRole("button", { name: "Share", exact: true }).click();
  await dialog.getByRole("button", { name: "Remove Cy Young" }).click();
  await until(async () => (await viewers.count()) === 2 && (await dialog.getByRole("button", { name: "Add Cy Young" }).count()) === 1, "only her team and her instructor can view again");
  await dialog.getByRole("button", { name: "Done" }).click();
  await until(async () => (await adaFace.count()) === 0, "her face is gone from his screen, without a reload");
  await expectVisible(cy, block(cy, "Report").getByText("Copied from Ada Lovelace"), "he is back on his own canvas, with his copy");
  expect((await block(cy, CHAT).count()) === 0, "and nothing of hers");
  await proof(cy, "10-taken-back");
  expect((await readBy(cy, "10-cy-reads-after.json")) === "0 0 0 0", "his token reads nothing of hers");
  expect((await api(cy, [copyOf(hers.doc)]))[0].status === 403, "and copies nothing");
  await cy.reload();
  await expectVisible(cy, cy.getByRole("button", { name: "Open Di Prince’s workspace" }), "after a reload");
  expect((await adaFace.count()) === 0, "her workspace is still gone");
  await ada.getByRole("button", { name: "My ledger" }).click();
  await expectVisible(ada, ada.getByRole("row", { name: /Stopped sharing the canvas with Cy Young/ }), "and her ledger says she took it back");
  ledger("10-db-ada.txt", "Ada Lovelace");
  step("PASS workspace-sharing");
} finally {
  await b.close();
  stub.close();
}
