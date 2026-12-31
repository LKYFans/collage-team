// Feature: shared-tab (features/project-workspaces.md).
// Ada adds a Claude tab to her canvas and shares the tab her Claude is in → a
// picture of it is kept, and no more while only a cursor blinks → Bo, on her
// team, and the instructor watch the next ones arrive without a reload → she
// works on in the tab with the workspace behind it, and behind My ledger →
// she stops, shares again and closes the tab, shares again and leaves the
// workspace, and each ends the share → the instructor reads a row for each share,
// with how many pictures and how long, opens a share's pictures on their own
// page and comes back, and steps through a recording: at every stop the block
// shows the picture the database has for that moment → she picks her whole screen instead, which is refused and
// logged → with her own token she can't put a picture on Bo's block, change,
// replace or delete one, or write a sharing row. Cy, on another team, reads none.
//
// Headless Chromium can't capture a tab, so this one needs a display:
//   xvfb-run -a -s "-screen 0 1600x1000x24" ck drive shared-tab
//
// The Claude tab is a stand-in (claude-tab.mjs) served on :5190. A coloured
// strip across it says which moment a picture is of, so the journey checks what
// is IN each picture, not only that there is one.
import { launch, open, signUp, signIn, setUpCourse, email, proof, expectVisible, step, EVIDENCE } from "../lib.mjs";
import { CLAUDE_TAB, claudeTabHtml } from "../claude-tab.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const addr = email("faculty");
const people = { "Ada Lovelace": email("ada"), "Bo Diaz": email("bo"), "Cy Young": email("cy") };
const ADA = `(select id from students where email = '${people["Ada Lovelace"]}')`;

const query = (sql) => execFileSync("psql", [DB_URL, "-X", "-A", "-t", "-c", sql], { encoding: "utf8" }).trim();
const json = (sql) => JSON.parse(query(sql) || "null");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}
async function until(read, what, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await read()) return step(`ok: ${what}`);
    await sleep(200);
  }
  throw new Error(`Expected ${what}`);
}
const block = (page, title) => page.getByRole("region", { name: title, exact: true });
const shotCount = () => Number(query(`select count(*) from tab_shots where student_id = ${ADA}`));
const ledger = () =>
  json(`select coalesce(json_agg(json_build_object('kind', kind, 'detail', detail) order by id), '[]') from ledger_events where student_id = ${ADA} and kind like 'share%'`);
const lastKind = () => ledger().at(-1)?.kind;

const COLORS = { red: [200, 0, 0], green: [0, 150, 0], blue: [0, 0, 200], purple: [140, 0, 140], teal: [0, 130, 130] };
/** What the strip across the top of a picture says, reading the file the page's own link leads to. */
async function colorIn(img, saveAs) {
  const got = await img.evaluate(async (el) => {
    const file = await (await fetch(el.src)).blob();
    const bmp = await createImageBitmap(file);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext("2d");
    ctx.drawImage(bmp, 0, 0);
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { type: file.type, size: file.size, w: bmp.width, h: bmp.height, rgb: [...ctx.getImageData(bmp.width / 2, 6, 1, 1).data].slice(0, 3), file: btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")) };
  });
  if (saveAs) {
    writeFileSync(join(EVIDENCE, saveAs), Buffer.from(got.file, "base64"));
    step(`picture ${saveAs}: ${got.type} ${got.w}x${got.h}, ${got.size} bytes`);
  }
  const [name, off] = Object.entries(COLORS)
    .map(([n, rgb]) => [n, Math.max(...rgb.map((v, i) => Math.abs(v - got.rgb[i])))])
    .sort((a, b) => a[1] - b[1])[0];
  return off < 40 ? name : `none (${got.rgb})`;
}
const TAB = "My Claude tab";
const picture = (page) => block(page, TAB).locator("img");
/** Waits for a page that isn't reloaded to show the picture of this moment. */
const shows = (page, color, what) =>
  until(async () => (await picture(page).count()) > 0 && (await colorIn(picture(page))) === color, what);

const site = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(claudeTabHtml));
await new Promise((ok, no) => site.once("error", no).listen(5190, "127.0.0.1", ok));

const b = await launch();
const hers = await launch({ share: CLAUDE_TAB });
let wrong = null;
try {
  // ---- Ada and Bo on a team, Cy on another, and a project
  const f = await open(b, "faculty");
  await f.setViewportSize(DESKTOP);
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Shared Tab", code: "VC-S" });
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("textbox", { name: "Paste students" }).fill(Object.entries(people).map(([n, e], i) => `${n}, ${e}, ${i < 2 ? 1 : 2}`).join("\n"));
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

  const student = async (browser, name) => {
    const s = await open(browser, name.split(" ")[0].toLowerCase());
    await s.setViewportSize(DESKTOP);
    await signUp(s, { side: "join", name, address: people[name], code });
    await s.getByRole("button", { name: "Continue" }).click();
    await s.getByRole("button", { name: "Projects", exact: true }).click();
    await s.getByRole("button", { name: /Term project/ }).click();
    await s.getByRole("button", { name: "Open workspace" }).click();
    await expectVisible(s, s.getByText(/Pictures of a browser tab, only while you share it\./), `${name}'s notice says pictures are kept`);
    if (name === "Ada Lovelace") await proof(s, "01-notice");
    await s.getByRole("button", { name: "Accept and open my workspace" }).click();
    await expectVisible(s, s.getByRole("toolbar", { name: "Canvas tools" }), `${name}'s canvas`);
    return s;
  };

  // ---- Ada shares the tab her Claude is in
  const ada = await student(hers, "Ada Lovelace");
  /** Her Claude, in another tab of the same browser. */
  const openClaude = async () => {
    const tab = await ada.context().newPage();
    await tab.setViewportSize({ width: 1440, height: 860 });
    await tab.goto("http://127.0.0.1:5190/");
    return tab;
  };
  let claude = await openClaude();
  const says = (color, text) =>
    claude.evaluate(([rgb, t]) => { window.mark(`rgb(${rgb})`); window.say(t); }, [COLORS[color].join(","), text]);
  await says("red", "Red: how do I make an 80 cm bridge hold 12 kg?");
  await ada.bringToFront();
  const rail = ada.getByRole("toolbar", { name: "Canvas tools" });
  await rail.getByRole("button", { name: "Show my Claude tab" }).click();
  const tab = block(ada, TAB);
  // Once a picture has been kept, the button says Share again.
  const share = tab.getByRole("button", { name: /^Share (my Claude tab|again)$/ });
  await expectVisible(ada, tab.getByRole("button", { name: "Share my Claude tab" }), "the button to share");
  await expectVisible(ada, tab.getByText("Use your own Claude account"), "under what it is for");
  await expectVisible(ada, tab.getByText("Pictures of the tab are kept while you share it."), "beside it, that pictures are kept and who sees them");
  await proof(ada, "02-before-sharing");
  await share.click();
  await expectVisible(ada, tab.getByRole("status").getByText("Sharing"), "it says it is sharing");
  await until(() => shotCount() === 1, "a picture is kept");
  await until(async () => tab.locator("video").evaluate((v) => v.videoWidth > 0 && !v.paused), "the tab plays live in the block");
  await expectVisible(ada, tab.getByText("1 picture", { exact: true }), "and is counted");
  await proof(ada, "03-sharing");
  const [row] = json(`select json_agg(s) from tab_shots s where student_id = ${ADA}`);
  const stored = json(`select json_build_object('name', name, 'size', (metadata->>'size')::int, 'type', metadata->>'mimetype') from storage.objects where bucket_id = 'tab-shots' and name = '${row.path}'`);
  writeFileSync(join(EVIDENCE, "03-db-first-shot.json"), JSON.stringify({ row, stored }, null, 2));
  expect(stored.size === row.bytes && stored.type === "image/webp" && row.width === 1280, `its file is in the bucket: ${stored.size} bytes, 1280 wide`);

  // ---- a tab nobody touches: only its cursor blinks
  await claude.bringToFront();
  await sleep(10_000);
  expect(shotCount() === 1, "10 seconds of a blinking cursor keep no more");

  // ---- Bo, on her team, watches
  const bo = await student(b, "Bo Diaz");
  await bo.getByRole("button", { name: "Open Ada Lovelace’s workspace" }).click();
  await shows(bo, "red", "Bo sees the picture, and what was on the tab");
  await colorIn(picture(bo), "04-picture-red.webp");
  await proof(bo, "04-bo-red");
  expect((await block(bo, TAB).getByRole("button", { name: /^(Share|Stop)/ }).count()) === 0, "with nothing to share or stop");

  // ---- the instructor too, on her canvas as it is now
  await f.getByRole("button", { name: "Ledger" }).click();
  await f.getByRole("navigation", { name: "Class" }).getByRole("button", { name: /^Ada Lovelace/ }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "Ada's ledger");
  const views = f.getByRole("group", { name: "View" });
  await views.getByRole("button", { name: "Canvas" }).click();
  await shows(f, "red", "the instructor sees it on her canvas");

  await says("green", "Green: keep the panels close to square and the diagonals near 60 degrees.");
  await until(() => shotCount() === 2, "Claude answers, and a second picture is kept while Ada is in the tab");
  await shows(bo, "green", "it reaches Bo without a reload");
  await shows(f, "green", "and the instructor");
  await proof(bo, "05-bo-green");
  await proof(f, "05-instructor-green");
  await bo.setViewportSize(PHONE);
  await proof(bo, "05-bo-green-390");
  await bo.setViewportSize(DESKTOP);

  // ---- something else on the canvas between two pictures, and sharing goes on behind My ledger
  await ada.bringToFront();
  await rail.getByRole("button", { name: "Add a note" }).click();
  await block(ada, "Note").getByRole("textbox").fill("Try square panels");
  await ada.getByRole("button", { name: "My ledger" }).click();
  await expectVisible(ada, ada.getByRole("row", { name: /Shared a Claude tab sharing now/ }), "her own ledger says she is sharing");
  await says("blue", "Blue: lap each joint with a thin gusset on both sides.");
  await until(() => shotCount() === 3, "a third picture, with the canvas out of sight");
  await shows(bo, "blue", "which Bo gets too");
  await ada.getByRole("button", { name: "Workspace", exact: true }).click();
  await expectVisible(ada, tab.getByText("3 pictures"), "3 pictures by the block's count");
  await tab.getByRole("button", { name: "Stop sharing" }).click();
  await expectVisible(ada, tab.getByRole("button", { name: "Share again" }), "she stops, and can share again");
  await expectVisible(ada, tab.getByText(/^Last picture, /), "under it, when the last picture was kept");
  await until(() => lastKind() === "share_stopped", "the ledger says so");
  const first = ledger().at(-1).detail;
  expect(first.pictures === 3 && first.seconds >= 15, `with 3 pictures and ${first.seconds} seconds`);
  await until(async () => (await colorIn(picture(ada))) === "blue", "her block keeps the last picture");
  await proof(ada, "06-stopped");

  // ---- the tab is closed while it is shared
  await share.click();
  await says("purple", "Purple: what about the gussets?");
  await shows(bo, "purple", "she shares again, and Bo sees that");
  const kept = shotCount();
  await claude.close();
  await expectVisible(ada, share, "closing the Claude tab ends it on the page");
  await until(() => lastKind() === "share_stopped" && ledger().filter((r) => r.kind === "share_stopped").length === 2, "and on the ledger");
  expect(ledger().at(-1).detail.pictures === kept - 3, `with what was kept of it (${kept - 3})`);

  // ---- and she leaves the workspace while sharing
  claude = await openClaude();
  await says("teal", "Teal: one more question.");
  await ada.bringToFront();
  await share.click();
  await until(() => shotCount() === kept + 1, "a third share, with a picture");
  await ada.getByRole("button", { name: "Term project" }).click();
  await until(() => ledger().filter((r) => r.kind === "share_stopped").length === 3, "leaving the workspace stops it");
  await until(() => query(`select count(*) from ledger_events where student_id = ${ADA} and kind = 'session_ended'`) === "1", "and ends the session");
  await claude.waitForTimeout(4000);
  expect(shotCount() === kept + 1, "with no more pictures after");

  // ---- the instructor reads it
  await f.reload();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 2 }), "a reload stays on Ada's ledger");
  await expectVisible(f, f.getByText(/3 shared tabs/), "which counts her three shared tabs");
  const first3 = f.getByRole("row", { name: /Shared a Claude tab 3 pictures over \d+ min/ });
  await expectVisible(f, first3, "the first share is one row, with its count and its length");
  expect((await f.getByRole("row", { name: /Shared a Claude tab \d+ pictures? over \d+ min/ }).count()) === 3, "three rows, one for each share, all of them over");
  await proof(f, "07-ledger");
  await first3.getByRole("button", { name: "See the pictures" }).click();
  const pictures = f.getByRole("img", { name: /^Picture \d+ of the shared Claude tab$/ });
  await expectVisible(f, pictures.first(), "the share's pictures, on a page of their own");
  await expectVisible(f, f.getByText(/Shared a Claude tab, 3 pictures over \d+ min\./), "which says whose share it is");
  await expectVisible(f, f.getByText("A picture is kept each time the tab changes."), "and how they come to be kept");
  const seen = [];
  for (const img of await pictures.all()) seen.push(await colorIn(img));
  expect(seen.join(" ") === "red green blue", "red, green, blue: that share's three, in order");
  const times = await f.locator(".lg-shots figcaption").allInnerTexts();
  expect(times.length === 3 && times.every((t) => /^\d+:\d\d [AP]M$/.test(t)), `each with its time (${times.join(" · ")})`);
  const [big] = await Promise.all([f.context().waitForEvent("page"), f.getByRole("link", { name: "Open picture 1 full size" }).click()]);
  await big.waitForURL(/tab-shots/, { waitUntil: "load" });
  await until(async () => big.evaluate(() => document.images[0]?.naturalWidth === 1280), "pressing one opens it full size");
  await big.close();
  await proof(f, "08-pictures");
  await f.setViewportSize(PHONE);
  await proof(f, "08-pictures-390");
  await f.setViewportSize(DESKTOP);
  await f.getByRole("button", { name: "Back to ledger" }).click();
  await expectVisible(f, first3, "Back is the ledger, where it was");

  // ---- and replays it: every stop against the database
  const session = query(`select session_id from ledger_events where student_id = ${ADA} and kind = 'session_ended'`);
  const stops = json(`select json_agg(json_build_object('at', at, 'what', what, 'path',
      (select path from tab_shots s where s.session_id = '${session}' and s.taken_at <= x.at order by taken_at desc limit 1)) order by at, picture, id)
    from (select occurred_at at, kind what, 0 picture, id::text from ledger_events where session_id = '${session}'
          union all select taken_at, 'picture', 1, id::text from tab_shots where session_id = '${session}') x`);
  writeFileSync(join(EVIDENCE, "09-db-stops.json"), JSON.stringify(stops, null, 2));
  await views.getByRole("button", { name: "Recordings" }).click();
  await f.getByRole("button", { name: /^Play Ada’s recording/ }).last().click();
  const where = f.getByRole("status", { name: "Where it is" });
  await until(async () => (await where.innerText()) === `1 of ${stops.length}`, `the recording has ${stops.length} stops: its rows and its pictures`);
  const slider = f.getByRole("slider", { name: "Action" });
  for (const [i, s] of stops.entries()) {
    const src = (await picture(f).count()) ? decodeURIComponent(new URL(await picture(f).getAttribute("src")).pathname) : null;
    if (s.path ? !src?.endsWith(s.path) : src !== null) throw new Error(`At stop ${i + 1} (${s.what}) expected ${s.path}, on screen ${src}`);
    if (i === stops.findIndex((x) => x.what === "picture")) {
      expect((await colorIn(picture(f))) === "red", "the first picture in the recording is the red one");
      expect(/Picture of the shared tab/.test(await slider.getAttribute("aria-valuetext")), "and the slider says it is a picture");
      await proof(f, "09-replay-red");
    }
    if (s.what === "block_added" && s.path) {
      expect((await colorIn(picture(f))) === "green", "when she added the note, the tab was green");
      await proof(f, "09-replay-green");
    }
    if (i < stops.length - 1) {
      await slider.press("ArrowRight");
      await until(async () => (await where.innerText()) === `${i + 2} of ${stops.length}`, `stop ${i + 2}`, 5000);
    }
  }
  step(`ok: at each of the ${stops.length} stops the block shows the picture the database has for that moment`);
  await proof(f, "09-replay-end");
  await f.getByRole("button", { name: "Back to recordings" }).click();

  // ---- the whole screen, picked instead of a tab
  wrong = await launch({ share: "Entire screen" });
  const ada2 = await open(wrong, "ada, whole screen");
  await ada2.setViewportSize(DESKTOP);
  await signIn(ada2, people["Ada Lovelace"]);
  await ada2.getByRole("button", { name: "Projects", exact: true }).click();
  await ada2.getByRole("button", { name: /Term project/ }).click();
  await ada2.getByRole("button", { name: "Open workspace" }).click();
  const before = shotCount();
  await block(ada2, TAB).getByRole("button", { name: "Share again" }).click();
  await expectVisible(ada2, block(ada2, TAB).getByRole("alert").getByText(/You picked the whole screen/), "she is told to pick a tab");
  await until(() => lastKind() === "share_refused" && ledger().at(-1).detail.picked === "monitor", "the refusal is on the ledger");
  await sleep(4000);
  expect(shotCount() === before && query("select count(*) from tab_shares where stopped_at is null and student_id = " + ADA) === "0", "nothing was shared, and no picture kept");
  await proof(ada2, "10-refused");
  await f.reload();
  await expectVisible(f, f.getByRole("row", { name: /Picked the whole screen to share, so nothing was shared/ }), "the instructor reads that too");
  await proof(f, "10-ledger-refused");

  // ---- Ada's own token, straight at the API, while Bo has a share open
  const watching = await launch({ share: CLAUDE_TAB });
  let forged;
  try {
    const bo2 = await open(watching, "bo, sharing");
    await bo2.setViewportSize(DESKTOP);
    const boClaude = await bo2.context().newPage();
    await boClaude.goto("http://127.0.0.1:5190/");
    await bo2.bringToFront();
    await signIn(bo2, people["Bo Diaz"]);
    await bo2.getByRole("button", { name: "Projects", exact: true }).click();
    await bo2.getByRole("button", { name: /Term project/ }).click();
    await bo2.getByRole("button", { name: "Open workspace" }).click();
    await bo2.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name: "Show my Claude tab" }).click();
    await block(bo2, TAB).getByRole("button", { name: "Share my Claude tab" }).click();
    const BO = `(select id from students where email = '${people["Bo Diaz"]}')`;
    await until(() => query(`select count(*) from tab_shots where student_id = ${BO}`) === "1", "Bo is sharing");
    const his = json(`select row_to_json(s) from tab_shares s where student_id = ${BO} and stopped_at is null`);
    const mine = json(`select row_to_json(s) from tab_shots s where student_id = ${ADA} order by taken_at limit 1`);
    const files = () => json(`select json_agg(json_build_object('name', name, 'etag', metadata->>'eTag', 'size', metadata->>'size') order by name) from storage.objects where bucket_id = 'tab-shots'`);
    const was = { files: files(), rows: query("select md5(string_agg(s::text, '' order by id)) from tab_shots s"), ledger: query(`select count(*) from ledger_events where kind like 'share%'`) };

    forged = await ada2.evaluate(async ({ his, mine }) => {
      const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
      const token = JSON.parse(localStorage.getItem(key)).access_token;
      const base = performance.getEntriesByType("resource").find((r) => r.name.includes("/rest/v1/")).name.split("/rest/v1/")[0];
      const auth = { apikey: token, authorization: `Bearer ${token}` };
      const call = async (what, method, path, body, headers = {}) => {
        const file = body instanceof Blob;
        const r = await fetch(`${base}/${path}`, {
          method,
          headers: { ...auth, ...(body && { "content-type": file ? "image/webp" : "application/json" }), ...headers },
          body: file ? body : body && JSON.stringify(body),
        });
        return { what, method, path: path.split("?")[0], status: r.status, body: (await r.text()).slice(0, 200) };
      };
      const picture = new Blob(["not a picture of anything"], { type: "image/webp" });
      const id = crypto.randomUUID();
      const { id: _id, path: _path, ...copy } = mine;
      const [row] = await (await fetch(`${base}/rest/v1/ledger_events?kind=eq.share_stopped&limit=1`, { headers: auth })).json();
      const { id: _row, ...event } = row;
      return [
        await call("a picture's row for Bo's block", "POST", "rest/v1/tab_shots", { ...copy, id, block_id: his.block_id, path: "x" }),
        await call("a file in Bo's share", "POST", `storage/v1/object/tab-shots/${his.course_id}/${his.workspace_id}/${his.id}/${id}.webp`, picture),
        await call("a picture in Bo's share", "POST", "rest/v1/rpc/keep_tab_shot", { sid: his.id, shot: id, width: 1280, height: 720 }),
        await call("a share on Bo's block", "POST", "rest/v1/rpc/start_tab_share", { bid: his.block_id, session: mine.session_id }),
        await call("stopping Bo's share", "POST", "rest/v1/rpc/stop_tab_share", { sid: his.id }),
        await call("a file in a share of her own that is over", "POST", `storage/v1/object/tab-shots/${mine.path.replace(/[^/]+$/, `${id}.webp`)}`, picture),
        await call("overwriting her picture", "PUT", `storage/v1/object/tab-shots/${mine.path}`, picture),
        await call("overwriting it as an upsert", "POST", `storage/v1/object/tab-shots/${mine.path}`, picture, { "x-upsert": "true" }),
        await call("deleting her picture", "DELETE", `storage/v1/object/tab-shots/${mine.path}`),
        await call("deleting its row", "DELETE", `rest/v1/tab_shots?id=eq.${mine.id}`),
        await call("changing its row", "PATCH", `rest/v1/tab_shots?id=eq.${mine.id}`, { taken_at: "2020-01-01" }),
        await call("a started row", "POST", "rest/v1/ledger_events", { ...event, kind: "share_started" }),
        await call("a stopped row", "POST", "rest/v1/ledger_events", { ...event, detail: { ...event.detail, pictures: 900 } }),
        await call("a stopped row, reported", "POST", "rest/v1/rpc/ledger_log", { wid: mine.workspace_id, what: "share_stopped", session: mine.session_id, bid: mine.block_id }),
        await call("ending a share by the inside door", "POST", "rest/v1/rpc/end_tab_share", { sid: mine.share_id }),
        // Answers 200 with an empty list when it deleted nothing, so it is judged by what is left.
        await call("deleting in bulk", "DELETE", "storage/v1/object/tab-shots", { prefixes: [mine.path] }),
      ];
    }, { his, mine });
    writeFileSync(join(EVIDENCE, "11-forgeries.json"), JSON.stringify(forged, null, 2));
    for (const r of forged) {
      step(`forgery: ${r.what} → ${r.status} ${r.body}`);
      expect(r.status >= 400 || (r.what === "deleting in bulk" && r.body === "[]"), `${r.what} is refused`);
    }
    const now = { files: files(), rows: query("select md5(string_agg(s::text, '' order by id)) from tab_shots s"), ledger: query(`select count(*) from ledger_events where kind like 'share%'`) };
    expect(JSON.stringify(now) === JSON.stringify(was), "every picture, every row and the ledger are as they were");
  } finally {
    await watching.close();
  }

  // ---- another team
  const cy = await student(b, "Cy Young");
  const reads = await cy.evaluate(async () => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    const token = JSON.parse(localStorage.getItem(key)).access_token;
    const base = performance.getEntriesByType("resource").find((r) => r.name.includes("/rest/v1/")).name.split("/rest/v1/")[0];
    return (await fetch(`${base}/rest/v1/tab_shots?select=id`, { headers: { apikey: token, authorization: `Bearer ${token}` } })).json();
  });
  expect(Array.isArray(reads) && reads.length === 0, "Cy, on another team, reads no pictures with his own token");
  const sizes = json("select json_build_object('pictures', count(*), 'mean_kb', round(avg(bytes) / 1024.0, 1), 'most_kb', round(max(bytes) / 1024.0, 1)) from tab_shots where student_id = " + ADA);
  writeFileSync(join(EVIDENCE, "12-sizes.json"), JSON.stringify(sizes));
  step(`sizes: ${JSON.stringify(sizes)}`);
  step("PASS shared-tab");
} finally {
  await wrong?.close();
  await hers.close();
  await b.close();
  site.close();
}
