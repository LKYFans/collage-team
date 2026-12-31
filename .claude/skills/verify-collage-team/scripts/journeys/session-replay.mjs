// Feature: session-replay (features/project-workspaces.md).
// Ada works in her workspace twice. First a doc, a note and a question to
// Claude; then she comes back, moves and renames the doc, types more, asks
// again, takes the note off, and types a last line. What her canvas is in the
// database is read off at three moments: when the first session ends, halfway
// through the second, and at its end → the instructor finds two sessions under
// her name, opens the second, plays it, pauses, and scrubs to each of those
// moments: every block's place, size, name and words, every message, and the
// highlighted row are what the database had → Ada replays the same session from
// My ledger → Bo, her teammate, is offered no ledger or replay of hers, and his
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

/** Ada's canvas as the database has it now: each block, and what a doc, a note or a chat says. */
const inDatabase = () =>
  json(`select json_agg(json_build_object('title', b.title, 'x', b.x, 'y', b.y, 'w', b.w, 'h', b.h, 'says',
          case b.kind when 'chat' then coalesce((select json_agg(m.content order by m.id) from ai_messages m where m.block_id = b.id), '[]')
                      else to_json(b.body) end) order by b.title)
          from workspace_blocks b join workspaces w on w.id = b.workspace_id where w.student_id = ${ADA} and b.removed_at is null`);
/** The same, off the screen. */
const onScreen = (page) =>
  page.locator(".wk-replay .wk-block").evaluateAll((all) =>
    all
      .map((el) => ({
        title: el.getAttribute("aria-label"),
        x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: parseFloat(el.style.width), h: parseFloat(el.style.height),
        says: el.querySelector("textarea") ? el.querySelector("textarea").value : [...el.querySelectorAll(".wk-msg div")].map((d) => d.textContent),
      }))
      .sort((a, b) => (a.title < b.title ? -1 : 1)),
  );
/** The rows of Ada's newest session, oldest first. */
const rowsOf = (session) =>
  json(`select json_agg(json_build_object('kind', kind, 'block', block_title) order by occurred_at, id) from ledger_events where session_id = '${session}'`);
const count = (kind) => Number(query(`select count(*) from ledger_events where student_id = ${ADA} and kind = '${kind}'`));
const bodyOf = (title) => query(`select body from workspace_blocks b join workspaces w on w.id = b.workspace_id where w.student_id = ${ADA} and b.title = '${title}'`);
const highlighted = async (page) => {
  const rows = page.getByRole("list", { name: "Actions in this session" }).getByRole("button");
  return rows.evaluateAll((all) => all.map((b) => b.getAttribute("aria-current")).indexOf("step"));
};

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
  const write = async (page, title, text) => {
    const field = block(page, title).getByRole("textbox");
    await field.press("ControlOrMeta+End");
    await field.pressSequentially(text, { delay: 10 });
    const all = await field.inputValue();
    await until(() => bodyOf(title) === all, `“${text.trim()}” is saved in ${title}`);
  };
  const ask = async (page, prompt, reply) => {
    const chat = block(page, "Claude chat 1");
    await chat.getByRole("textbox", { name: "Message Claude" }).fill(prompt);
    await chat.getByRole("button", { name: "Send" }).click();
    await expectVisible(page, chat.getByText(reply), `the answer to “${prompt}” (is the app pointed at :5189?)`);
  };

  // ---- Ada's first session
  const ada = await student("Ada Lovelace");
  const adds = ada.getByRole("toolbar", { name: "Add to the canvas" });
  await expectVisible(ada, adds, "Ada's canvas");
  await adds.getByRole("button", { name: "Doc" }).click();
  await write(ada, "Doc 1", "Our bridge spans 80 cm.");
  await adds.getByRole("button", { name: "Note" }).click();
  await write(ada, "Note 1", "Ask about the glue");
  await adds.getByRole("button", { name: "Claude chat" }).click();
  await ask(ada, "How do I make a bridge hold 12 kg?", "Reply 1. A truss spreads the load.");
  await ada.getByRole("button", { name: "Term project" }).click();
  await until(() => count("session_ended") === 1, "leaving ends the first session");
  const first = inDatabase();
  const before = { blocks: first, sessions: 1 };

  // ---- her second
  await ada.getByRole("button", { name: "Open workspace" }).click();
  await expectVisible(ada, block(ada, "Doc 1"), "the canvas again");
  await until(() => count("session_started") === 2, "a second session starts");
  const session = query(`select session_id from ledger_events where student_id = ${ADA} and kind = 'session_started' order by id desc limit 1`);
  await ada.getByRole("button", { name: "Fit all" }).click();
  await dragBy(ada, block(ada, "Doc 1").locator("header h2"), -60, 90);
  await until(() => count("block_moved") === 1, "she moves the doc");
  await block(ada, "Doc 1").getByRole("button", { name: "Rename Doc 1" }).click();
  await ada.getByRole("textbox", { name: "New name for Doc 1" }).fill("Report");
  await ada.keyboard.press("Enter");
  await until(() => count("block_renamed") === 1, "renames it");
  await write(ada, "Report", " It holds 12 kg.");
  await block(ada, "Report").getByRole("button", { name: "Open Report full screen" }).click();
  await until(() => count("block_opened") === 1, "and opens it full screen, which logs what she typed");
  // ---- halfway: what the database has now is what a replay has to show then
  const half = { blocks: inDatabase(), at: rowsOf(session).length - 1 };
  await ada.getByRole("button", { name: "Back to canvas" }).click();
  await until(() => count("block_closed") === 1, "back to the canvas");
  await ask(ada, "Why triangles?", "Reply 2. A truss spreads the load.");
  await dragBy(ada, block(ada, "Report").getByRole("button", { name: /^Resize/ }), 40, 30);
  await until(() => count("block_resized") === 1, "she resizes the doc");
  await block(ada, "Note 1").getByRole("button", { name: "Remove Note 1" }).click();
  await ada.getByRole("alertdialog").or(ada.getByRole("dialog")).getByRole("button", { name: "Remove" }).click();
  await until(() => count("block_removed") === 1, "takes the note off");
  await write(ada, "Report", " Triangles, then.");
  await ada.getByRole("button", { name: "Term project" }).click();
  await until(() => count("session_ended") === 2, "and leaves");
  const end = { blocks: inDatabase() };
  const rows = rowsOf(session);
  writeFileSync(join(EVIDENCE, "00-db-second-session.json"), JSON.stringify(rows, null, 2));
  expect(half.at > 2 && half.at < rows.length - 3, `halfway is row ${half.at + 1} of ${rows.length}`);
  expect(JSON.stringify(half.blocks) !== JSON.stringify(before.blocks) && JSON.stringify(half.blocks) !== JSON.stringify(end.blocks), "and the canvas was different before, then and after");

  // ---- the instructor finds both sessions
  await f.getByRole("button", { name: "Ledger" }).click();
  const picker = f.getByRole("navigation", { name: "Whose ledger" });
  await picker.getByRole("button", { name: "Students" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "Ada's ledger");
  await f.getByRole("button", { name: "Sessions" }).click();
  const list = f.getByRole("table").getByRole("row");
  await until(async () => (await list.count()) === 3, "two sessions, under a header");
  expect(/\b1\s*Replay$/.test((await list.nth(1).innerText()).replace(/\s+/g, " ")), "one prompt in the second");
  await proof(f, "01-sessions");
  await f.setViewportSize(PHONE);
  await proof(f, "01-sessions-390");
  await f.setViewportSize(DESKTOP);

  /** The second session, opened by whoever is on `page`, holds up against the database at three moments. */
  const check = async (page, who) => {
    const slider = page.getByRole("slider", { name: "Action" });
    await expectVisible(page, slider, `${who} opens the second session`);
    const shown = page.getByRole("list", { name: "Actions in this session" }).getByRole("button");
    expect((await shown.count()) === rows.length, `${who} sees its ${rows.length} rows`);
    same(await onScreen(page), before.blocks, `${who}: it starts from the canvas the first session left`, `${who}-start.json`);
    await slider.fill(String(half.at));
    same(await onScreen(page), half.blocks, `${who}: scrubbed halfway, the canvas is what the database had then`, `${who}-halfway.json`);
    expect((await highlighted(page)) === half.at, `${who}: and row ${half.at + 1} is the highlighted one`);
    expect(rows[half.at].kind === "block_opened" && /Report[\s\S]*Opened it full screen/.test(await shown.nth(half.at).innerText()), `${who}: which says what the database's does`);
    await proof(page, `${who}-halfway`);
    await slider.press("End");
    same(await onScreen(page), end.blocks, `${who}: at the end it is the canvas she left`, `${who}-end.json`);
  };

  await list.nth(1).getByRole("button", { name: /^Replay / }).click();
  await check(f, "instructor");
  expect((await f.locator(".wk-replay textarea:not([readonly])").count()) === 0 && (await f.getByRole("toolbar", { name: "Add to the canvas" }).count()) === 0, "nothing on it can be changed");
  await proof(f, "02-end");

  // ---- plays, pauses, steps
  await f.getByRole("button", { name: "Play", exact: true }).click();
  await f.getByRole("group", { name: "Speed" }).getByRole("button", { name: "4×" }).click();
  await until(async () => (await highlighted(f)) >= 3, "played from the start, it moves along the rows");
  await f.getByRole("button", { name: "Pause" }).click();
  const paused = await highlighted(f);
  await f.waitForTimeout(1500);
  expect((await highlighted(f)) === paused, "paused, it stays");
  await proof(f, "03-paused");
  await f.getByRole("button", { name: "Next", exact: true }).click();
  expect((await highlighted(f)) === paused + 1, "Next is one row on");
  await f.getByRole("button", { name: "Previous" }).click();
  await f.getByRole("button", { name: "Play", exact: true }).click();
  await until(async () => (await f.getByRole("button", { name: "Play", exact: true }).count()) === 1, "played on, it stops by itself", 40_000);
  same(await onScreen(f), end.blocks, "on the canvas she left", "instructor-played.json");

  await f.reload();
  await expectVisible(f, f.getByRole("slider", { name: "Action" }), "a reload keeps the replay open");
  await f.getByRole("slider", { name: "Action" }).fill(String(half.at));
  await f.setViewportSize(PHONE);
  await f.getByRole("button", { name: "Fit all" }).click();
  await proof(f, "04-replay-390");
  await f.setViewportSize(DESKTOP);
  await f.getByRole("button", { name: "Back to sessions" }).click();
  await expectVisible(f, f.getByRole("button", { name: /^Replay / }).first(), "back to the list of sessions");

  // ---- Ada, the same from My ledger
  await ada.getByRole("button", { name: "Open workspace" }).click();
  await ada.getByRole("button", { name: "My ledger" }).click();
  await ada.getByRole("button", { name: "Sessions" }).click();
  // Newest first: the visit she is on now, then the second.
  await until(async () => (await ada.getByRole("button", { name: /^Replay / }).count()) === 3, "her three sessions, this one too");
  await ada.getByRole("button", { name: /^Replay / }).nth(1).click();
  await check(ada, "ada");
  await ada.setViewportSize(PHONE);
  await ada.getByRole("button", { name: "Fit all" }).click();
  await proof(ada, "05-ada-replay-390");
  await ada.setViewportSize(DESKTOP);

  // ---- Bo, on her team
  const bo = await student("Bo Diaz");
  await bo.getByRole("group", { name: "Whose canvas" }).getByRole("button", { name: "Ada" }).click();
  await expectVisible(bo, block(bo, "Report"), "Bo sees Ada's canvas");
  await bo.getByRole("button", { name: "My ledger" }).click();
  await bo.getByRole("button", { name: "Sessions" }).click();
  await until(async () => (await bo.getByRole("button", { name: /^Replay / }).count()) === 1, "but My ledger has his own one session");
  await proof(bo, "06-bo-sessions");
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
