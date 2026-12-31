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

  // ---- her canvas
  const adds = ada.getByRole("toolbar", { name: "Add to the canvas" });
  await expectVisible(ada, adds, "the canvas");
  await adds.getByRole("button", { name: "Doc" }).click();
  await block(ada, "Doc 1").getByRole("textbox").pressSequentially("Our bridge spans 80 cm.", { delay: 15 });
  await adds.getByRole("button", { name: "Note" }).click();
  await block(ada, "Note 1").getByRole("textbox").fill("Ask about the glue");
  await adds.getByRole("button", { name: "Link" }).click();
  const url = block(ada, "Link 1").getByRole("textbox", { name: "Web address" });
  await url.fill("not a link");
  await block(ada, "Link 1").getByRole("button", { name: "Set link" }).click();
  await expectVisible(ada, block(ada, "Link 1").getByText("That isn’t a web address"), "a bad address is refused");
  await url.fill("docs.google.com/document/d/abc");
  await block(ada, "Link 1").getByRole("button", { name: "Set link" }).click();
  await expectVisible(ada, block(ada, "Link 1").getByRole("link", { name: /Open docs\.google\.com/ }), "the link is set");
  await proof(ada, "02-canvas-three-blocks");

  await dragBy(ada, block(ada, "Note 1").locator("header h2"), 60, 180);
  await dragBy(ada, block(ada, "Note 1").getByRole("button", { name: /^Resize/ }), 80, 40);
  await block(ada, "Doc 1").getByRole("button", { name: "Rename Doc 1" }).click();
  await ada.getByRole("textbox", { name: "New name for Doc 1" }).fill("Report");
  await ada.keyboard.press("Enter");
  await expectVisible(ada, block(ada, "Report"), "the doc is called Report");
  await block(ada, "Report").getByRole("button", { name: "Open Report full screen" }).click();
  await expectVisible(ada, ada.getByRole("button", { name: "Back to canvas" }), "the doc fills the screen");
  await proof(ada, "03-doc-full-screen");
  await ada.keyboard.press("Escape");
  await expectVisible(ada, adds, "Escape goes back to the canvas");
  const [tab] = await Promise.all([ada.context().waitForEvent("page"), block(ada, "Link 1").getByRole("link").click()]);
  await tab.close();
  await until(
    () => db("03-db-ada.txt", LEDGER("Ada Lovelace")).includes("link_opened"),
    "opening the link reached the ledger",
  );
  await proof(ada, "04-canvas-moved");
  const kinds = db("04-db-ada.txt", LEDGER("Ada Lovelace"));
  for (const k of ["recording_acknowledged", "session_started", "block_added", "note_edited", "link_set", "block_moved", "block_resized", "block_renamed", "block_opened", "block_closed", "link_opened"]) {
    expect(kinds.includes(`| ${k} |`), `the ledger has ${k}`);
  }
  expect((kinds.match(/\| block_moved \|/g) ?? []).length === 1, "one drag is one block_moved");

  // ---- a reload finds it all where it was
  await ada.reload();
  await expectVisible(ada, block(ada, "Report"), "the doc after a reload");
  expect((await block(ada, "Report").getByRole("textbox").inputValue()) === "Our bridge spans 80 cm.", "with its text");

  // ---- a Claude chat
  await adds.getByRole("button", { name: "Claude chat" }).click();
  const chat = block(ada, "Claude chat 1");
  const box = chat.getByRole("textbox", { name: "Message Claude" });
  const PROMPT = "How do I make an 80 cm bridge hold 12 kg?";
  await box.fill(PROMPT);
  await box.press("Enter");
  await expectVisible(ada, chat.getByText("Claude is answering…"), "the prompt is on its way");
  await expectVisible(ada, chat.getByText("Reply 1. A truss spreads the load."), "Claude's reply (is the app pointed at :5189?)");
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
  await proof(ada, "04-chat");
  await block(ada, "Claude chat 1").getByRole("button", { name: /full screen$/ }).click();
  await proof(ada, "04-chat-full-screen");
  await ada.getByRole("button", { name: "Back to canvas" }).click();
  const turns = db("04-db-chat.txt", `${LEDGER("Ada Lovelace").replace(" order by", " and e.kind in ('prompt_sent', 'ai_replied') order by")}`);
  expect((turns.match(/\| prompt_sent \|/g) ?? []).length === 2 && (turns.match(/\| ai_replied \|/g) ?? []).length === 2, "two prompts and two replies recorded, the failed one not");
  await ada.reload();
  await expectVisible(ada, block(ada, "Claude chat 1").getByText("Reply 2. A truss spreads the load."), "the chat after a reload");

  // ---- one block comes off the canvas, and stays in the ledger
  await ada.getByRole("button", { name: "Fit all" }).click();
  await block(ada, "Note 1").getByRole("button", { name: "Remove Note 1" }).click();
  await ada.getByRole("alertdialog").or(ada.getByRole("dialog")).getByRole("button", { name: "Remove" }).click();
  await until(async () => (await block(ada, "Note 1").count()) === 0, "the note is off the canvas");

  // ---- her own ledger
  await ada.getByRole("button", { name: "My ledger" }).click();
  await expectVisible(ada, ada.getByRole("cell", { name: "Renamed it from “Doc 1” to “Report”" }), "her ledger");
  await expectVisible(ada, ada.getByRole("cell", { name: /^Edited the doc: 23 characters added/ }), "with what she typed, counted");
  await expectVisible(ada, ada.getByRole("cell", { name: /How do I make an 80 cm bridge/ }), "and her prompt");
  await proof(ada, "05-my-ledger");
  await ada.setViewportSize(PHONE);
  await proof(ada, "05-my-ledger-390");
  await ada.getByRole("button", { name: "Canvas", exact: true }).click();
  await ada.getByRole("button", { name: "Fit all" }).click();
  await proof(ada, "05-canvas-390");
  await ada.setViewportSize(DESKTOP);

  // ---- a teammate looks on, live, and can't touch it
  const bo = await student("Bo Diaz");
  await bo.getByRole("button", { name: "Accept and open my workspace" }).click();
  await expectVisible(bo, bo.getByRole("toolbar", { name: "Add to the canvas" }), "Bo's own canvas");
  await bo.getByRole("group", { name: "Whose canvas" }).getByRole("button", { name: "Ada" }).click();
  await expectVisible(bo, block(bo, "Report"), "Bo sees Ada's doc");
  expect((await bo.getByRole("toolbar", { name: "Add to the canvas" }).count()) === 0, "nothing to add on Ada's canvas");
  expect((await bo.getByRole("button", { name: /^(Remove|Rename|Move|Resize) / }).count()) === 0, "nor to change");
  expect((await block(bo, "Report").getByRole("textbox").getAttribute("readonly")) !== null, "her doc is read-only");
  await block(ada, "Report").getByRole("textbox").press("End");
  await block(ada, "Report").getByRole("textbox").pressSequentially(" It holds 12 kg.", { delay: 15 });
  await until(
    async () => (await block(bo, "Report").getByRole("textbox").inputValue()).endsWith("It holds 12 kg."),
    "what Ada types shows up on Bo's screen",
  );
  const seen = block(bo, "Claude chat 1");
  await expectVisible(bo, seen.getByText("Reply 2. A truss spreads the load."), "Bo reads her chat");
  expect((await seen.getByRole("textbox").count()) === 0, "with no box to write in it");
  await block(ada, "Claude chat 1").getByRole("textbox", { name: "Message Claude" }).fill("How wide should it be?");
  await block(ada, "Claude chat 1").getByRole("button", { name: "Send" }).click();
  await expectVisible(bo, seen.getByText("Reply 3. A truss spreads the load."), "her next turn shows up on Bo's screen");
  await proof(bo, "06-bo-watches-ada");

  // ---- another team can't
  const cy = await student("Cy Young");
  await cy.getByRole("button", { name: "Accept and open my workspace" }).click();
  await expectVisible(cy, cy.getByRole("toolbar", { name: "Add to the canvas" }), "Cy's own canvas");
  expect((await cy.getByRole("group", { name: "Whose canvas" }).count()) === 0, "Cy, alone on Team 2, has nobody to look at");

  // ---- the instructor: the same rows for Ada and for her team
  await f.getByRole("button", { name: "Ledger" }).click();
  const picker = f.getByRole("navigation", { name: "Whose ledger" });
  await expectVisible(f, f.getByRole("heading", { name: "Team 1", level: 2 }), "the ledger opens on Team 1");
  await expectVisible(f, f.getByRole("row", { name: /Ada Lovelace.*Renamed it from/ }), "Ada's row, with her name");
  await expectVisible(f, f.getByRole("row", { name: /Bo Diaz.*Opened the workspace/ }), "Bo's row, with his");
  await proof(f, "07-ledger-team");
  await picker.getByRole("button", { name: "Students" }).click();
  await picker.getByRole("button", { name: /^Ada Lovelace/ }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "Ada's ledger");
  await expectVisible(f, f.getByRole("cell", { name: "Renamed it from “Doc 1” to “Report”" }), "the same row");
  expect((await f.getByRole("columnheader", { name: "Student" }).count()) === 0, "with no column of names");
  expect(/3 prompts/.test(await picker.getByRole("button", { name: /^Ada Lovelace/ }).innerText()), "3 prompts beside her name");
  await proof(f, "08-ledger-student");
  await f.getByRole("row", { name: /How do I make an 80 cm bridge/ }).getByRole("button").first().click();
  const whole = f.getByRole("complementary", { name: /Claude chat 1/ });
  await expectVisible(f, whole.getByText(PROMPT), "the whole prompt");
  await expectVisible(f, whole.getByText("Test it at 5 kg first."), "and the whole reply");
  await proof(f, "08-ledger-turn");
  await f.reload();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "a reload keeps Ada's ledger open");
  await f.setViewportSize(PHONE);
  await proof(f, "08-ledger-student-390");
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
