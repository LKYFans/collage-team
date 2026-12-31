// Feature: kept-ledger (features/project-workspaces.md).
// The notice says how long the record is kept → Ada writes in a doc, asks Claude
// and is halfway through a sentence when the instructor takes her off the
// roster → her ledger is still under the project, marked removed: the prompt in
// full, and a replay that ends on that half sentence → Ada's own way in is gone,
// and her token reads none of it → the instructor deletes the project → its
// ledger is under Deleted projects, the same rows, prompt and replay, and a
// reload stays on it → what Clear roster asks says the ledgers are kept. Proof:
// screenshots at 1440 and 390 wide, and the rows before and after each delete
// read back from the database (read only: both deletes are button presses).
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
const PROMPT = "How do I make an 80 cm bridge hold 12 kg?";

const query = (sql) => execFileSync("psql", [DB_URL, "-X", "-A", "-t", "-c", sql], { encoding: "utf8" }).trim();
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
const block = (page, title) => page.getByRole("region", { name: title, exact: true });

const stub = createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () =>
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
      id: "msg_1", type: "message", role: "assistant", model: JSON.parse(raw).model,
      content: [{ type: "text", text: "A truss spreads the load.\n\nTest it at 5 kg first." }], stop_reason: "end_turn", stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 20 },
    })),
  );
});
await new Promise((ok, no) => stub.once("error", no).listen(5189, "127.0.0.1", ok));

const b = await launch();
try {
  const f = await open(b, "faculty");
  await f.setViewportSize(DESKTOP);
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Keeping", code: "VC-K" });
  const tab = (name) => f.getByRole("button", { name, exact: true });
  await tab("Teams").click();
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
  await tab("Projects").click();
  await f.getByRole("button", { name: "New project" }).first().click();
  await f.getByRole("textbox", { name: "Project title" }).fill("Term project");
  await f.getByRole("button", { name: "Create" }).click();
  await expectVisible(f, f.getByRole("button", { name: "Ledger" }), "Ledger on the project's page");

  // ---- Ada works
  const ada = await open(b, "ada");
  await ada.setViewportSize(DESKTOP);
  await signUp(ada, { side: "join", name: "Ada Lovelace", address: people["Ada Lovelace"], code });
  await ada.getByRole("button", { name: "Continue" }).click();
  await ada.getByRole("button", { name: "Projects", exact: true }).click();
  await ada.getByRole("button", { name: /Term project/ }).click();
  await ada.getByRole("button", { name: "Open workspace" }).click();
  await expectVisible(ada, ada.getByText("Until the whole course is deleted, even if this project is deleted or you leave the class"), "the notice says how long it is kept");
  await proof(ada, "01-notice");
  await ada.getByRole("button", { name: "Accept and open my workspace" }).click();
  const adds = ada.getByRole("toolbar", { name: "Add to the canvas" });
  await adds.getByRole("button", { name: "Claude chat" }).click();
  await block(ada, "Claude chat 1").getByRole("textbox", { name: "Message Claude" }).fill(PROMPT);
  await block(ada, "Claude chat 1").getByRole("button", { name: "Send" }).click();
  await expectVisible(ada, block(ada, "Claude chat 1").getByText("Test it at 5 kg first."), "Claude's reply (is the app pointed at :5189?)");
  await adds.getByRole("button", { name: "Doc" }).click();
  await block(ada, "Doc 1").getByRole("textbox").pressSequentially("Our bridge spans 80 c", { delay: 10 });
  const adaId = query(`select id from students where email = '${people["Ada Lovelace"]}'`);
  const projectId = query(`select p.id from projects p join students s on s.course_id = p.course_id where s.id = '${adaId}'`);
  await until(() => query(`select body from workspace_blocks b join workspaces w on w.id = b.workspace_id where w.student_id = '${adaId}' and b.kind = 'doc'`) === "Our bridge spans 80 c", "she is halfway through a sentence");
  const record = (file) => {
    const sql = `select e.id, e.student_name, e.project_title, e.team_name, e.kind, coalesce(m.content, k.body) as said from ledger_events e left join ai_messages m on m.id = e.message_id left join ledger_texts k on k.event_id = e.id where e.student_id = '${adaId}' order by e.id`;
    const out = query(sql);
    writeFileSync(join(EVIDENCE, file), `-- ${sql}\n${out}\n`);
    return out;
  };
  const working = record("02-db-working.txt");
  expect(!working.includes("doc_edited"), "which nothing has logged yet");

  // ---- off the roster
  await tab("Teams").click();
  await f.getByRole("button", { name: "Remove Ada Lovelace" }).click();
  await f.getByRole("button", { name: "Remove?" }).click();
  await until(() => query(`select count(*) from students where id = '${adaId}'`) === "0", "the instructor takes Ada off the roster");
  const removed = record("03-db-removed.txt");
  expect(removed.startsWith(working) && /\|doc_edited\|Our bridge spans 80 c$/.test(removed), "every row she had is there, and her half sentence after them");

  /** Ada's ledger, wherever it is reached: her row in the picker, her prompt whole, and a replay to its end. */
  const readAda = async (shot) => {
    const picker = f.getByRole("navigation", { name: "Whose ledger" });
    await picker.getByRole("button", { name: "Students" }).click();
    await picker.getByRole("button", { name: "Ada Lovelace (removed) 1 prompt" }).click();
    await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace (removed)", level: 2 }), "Ada, marked removed");
    await f.getByRole("row", { name: /How do I make an 80 cm bridge/ }).getByRole("button").first().click();
    const whole = f.getByRole("complementary", { name: /Claude chat 1/ });
    await expectVisible(f, whole.getByText(PROMPT), "her prompt in full");
    await expectVisible(f, whole.getByText("Test it at 5 kg first."), "and the reply");
    await proof(f, `${shot}-prompt`);
    await f.getByRole("button", { name: "Sessions", exact: true }).click();
    await f.getByRole("button", { name: /^Replay / }).click();
    await f.getByRole("slider", { name: "Action" }).press("End");
    expect((await block(f, "Doc 1").getByRole("textbox").inputValue()) === "Our bridge spans 80 c", "her session replays to her last words");
    expect((await block(f, "Claude chat 1").getByText(PROMPT).count()) === 1, "with her chat beside them");
    await proof(f, `${shot}-replay`);
    await f.getByRole("button", { name: "Back to sessions" }).click();
  };
  await tab("Projects").click();
  await f.getByRole("button", { name: /Term project/ }).click();
  await f.getByRole("button", { name: "Ledger", exact: true }).click();
  await readAda("04-removed");

  // ---- Ada's own access went with her place in the class
  const seen = await ada.evaluate(async () => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    const token = JSON.parse(localStorage.getItem(key)).access_token;
    const base = performance.getEntriesByType("resource").find((r) => r.name.includes("/rest/v1/")).name.split("/rest/v1/")[0] + "/rest/v1/";
    const out = {};
    for (const t of ["ledger_events", "ledger_texts", "ai_messages", "workspace_blocks"]) {
      out[t] = await (await fetch(`${base}${t}?select=*`, { headers: { apikey: token, authorization: `Bearer ${token}` } })).json();
    }
    return out;
  });
  writeFileSync(join(EVIDENCE, "05-ada-reads.json"), JSON.stringify(seen, null, 2));
  expect(Object.values(seen).every((rows) => Array.isArray(rows) && rows.length === 0), "her own token reads no row, text, message or block");
  await ada.reload();
  await until(async () => (await ada.getByRole("region", { name: "Doc 1" }).count()) === 0 && (await ada.getByRole("button", { name: "Open workspace" }).count()) === 0, "and her workspace is gone from her screen");
  await ada.waitForTimeout(1500);
  await proof(ada, "05-ada-after");

  // ---- the project goes
  await f.getByRole("button", { name: "Back to Term project" }).click();
  await f.getByRole("button", { name: "Edit", exact: true }).click();
  await f.getByRole("button", { name: "Delete project" }).click();
  const ask = f.getByRole("alertdialog").or(f.getByRole("dialog"));
  await expectVisible(f, ask.getByText("The ledger of what students did there is kept, under Deleted projects."), "the dialog says the ledger is kept");
  await f.waitForTimeout(400); // the dialog fades in
  await proof(f, "06-delete-project");
  await ask.getByRole("button", { name: "Delete project" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Deleted projects" }), "the project is under Deleted projects");
  expect(query(`select count(*) from projects where id = '${projectId}'`) === "0", "and gone from the database");
  expect(record("07-db-deleted.txt") === removed, "with Ada's record exactly as it was");
  await proof(f, "07-deleted-projects");
  await f.setViewportSize(PHONE);
  await proof(f, "07-deleted-projects-390");
  await f.setViewportSize(DESKTOP);
  await f.getByRole("button", { name: "Ledger of Term project" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Term project (deleted): ledger", level: 1 }), "its ledger opens");
  await readAda("08-deleted");
  await f.reload();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace (removed)", level: 2 }), "a reload stays on it");
  await f.getByRole("button", { name: "Back to projects" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Deleted projects" }), "and Back is the list of projects");

  // ---- what the other delete says
  await tab("Teams").click();
  await f.getByRole("button", { name: "Clear roster" }).click();
  await expectVisible(f, ask.getByText(/The ledgers of what they did in their project workspaces are kept\./), "Clear roster says the ledgers are kept");
  await proof(f, "09-clear-roster");
  await ask.getByRole("button", { name: "Cancel" }).click();
  step("PASS kept-ledger");
} finally {
  await b.close();
  stub.close();
}
