// Feature: students-choose-teams (features/roster-and-teams.md).
// A class of five with no teams and a project → Form teams, Students choose:
// a number of teams gives the seats and seats give the number → opened, teams
// of 2 → five students join, each list changing on its own as the others do →
// one asks for a seat that has just gone and is told why → one switches, one
// leaves and joins another → the instructor watches the count, closes it, and
// Team history has the set → then the project gets teams of its own to choose,
// closing at a time, and closes itself. Proof: screenshots at 1440 and 390
// wide, ARIA snapshots, and the rows read back from the database (read only:
// every write is a button press).
import { launch, open, signUp, setUpCourse, email, proof, expectVisible, step, EVIDENCE } from "../lib.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const PROJECT = "Term project";
const addr = email("faculty");
const people = Object.fromEntries(
  ["Ada Lovelace", "Bo Diaz", "Cy Young", "Dee Ruiz", "Eli Shaw"].map((n) => [n, email(n.split(" ")[0].toLowerCase())]),
);

function db(file, sql) {
  const out = execFileSync("psql", [DB_URL, "-X", "-A", "-F", " | ", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, file), `-- ${sql}\n${out}`);
  step(`db ${file}:\n${out.trim()}`);
  return out.trim().split("\n").slice(1).filter(Boolean).map((l) => l.split(" | "));
}
const COURSE = `(select c.id from courses c join auth.users u on u.id = c.owner_id where u.email = '${addr}')`;
const SEATS = (set) =>
  `select t.name, string_agg(split_part(s.name, ' ', 1), ' ' order by s.name) from teams t join team_members m on m.team_id = t.id join students s on s.id = m.student_id where t.team_set_id = (${set}) group by t.id order by t.position`;
const CLASS_SET = `select current_team_set_id from courses where id = ${COURSE}`;
const OWN_SET = `select team_set_id from projects where course_id = ${COURSE}`;
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}
async function fits(page, what) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over <= 0, `${what} fits the width (${over}px over)`);
}
/** One team on a student's list, and the button on it. */
const team = (page, name) => page.getByRole("region", { name, exact: true });
const press = (page, name, label) => team(page, name).getByRole("button", { name: label, exact: true }).click();
/** Who a student's list says is on a team, first names, in order. */
const onIt = async (page, name) =>
  (await team(page, name).locator(".sv-pickseats .sv-ellip").allInnerTexts()).map((n) => n.split(" ")[0]).join(" ");
async function until(what, ask) {
  for (let i = 0; i < 80; i++) {
    if (await ask()) return step(`ok: ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Expected ${what}`);
}

const b = await launch();
const f = await open(b, "faculty");
await f.setViewportSize(DESKTOP);
try {
  // ---- a class of five on no teams, and a project
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Choosing", code: "VC-T" });
  await f.getByRole("button", { name: "Projects", exact: true }).click();
  await f.getByRole("button", { name: "New project" }).first().click();
  await f.getByRole("textbox", { name: "Project title" }).fill(PROJECT);
  await f.getByRole("button", { name: "Create" }).click();
  await expectVisible(f, f.getByRole("heading", { name: PROJECT }), "the project");
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("textbox", { name: "Paste students" }).fill(Object.entries(people).map(([n, e]) => `${n}, ${e}`).join("\n"));
  await f.getByRole("button", { name: "Add to roster" }).click();
  await f.getByRole("button", { name: "Add to roster" }).last().click();
  await expectVisible(f, f.getByText("No teams have been formed yet."), "no teams yet");
  await f.getByRole("button", { name: "Class code" }).click();
  const create = f.getByRole("button", { name: "Create code" });
  if (await create.count()) await create.click();
  const codeEl = f.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await expectVisible(f, codeEl, "the class code");
  const code = (await codeEl.first().innerText()).trim();
  await f.keyboard.press("Escape");

  /** A student, signed up, on the class's assignments. `deaf`: their live channel never connects. */
  const student = async (name, deaf = false) => {
    const s = await open(b, name.split(" ")[0].toLowerCase());
    await s.setViewportSize(DESKTOP);
    if (deaf) await s.routeWebSocket(/realtime/, () => undefined);
    await signUp(s, { side: "join", name, address: people[name], code });
    await s.getByRole("button", { name: "Continue" }).click();
    await expectVisible(s, s.getByRole("button", { name: /^Assignments/ }), `${name} is in`);
    return s;
  };
  const ada = await student("Ada Lovelace");
  await expectVisible(ada, ada.getByText("You’re not on a team yet"), "nothing to choose yet");
  expect((await ada.getByRole("button", { name: "Choose your team" }).count()) === 0, "and no way in to choosing");

  // ---- the instructor sets it up
  await f.getByRole("button", { name: "Form teams" }).click();
  await f.getByRole("radio", { name: "Students choose" }).click();
  const count = f.getByRole("spinbutton", { name: "Number of teams" });
  const size = (n) => f.getByRole("radio", { name: String(n), exact: true });
  await count.fill("1");
  expect((await size(5).getAttribute("aria-checked")) === "true", "one team for five students means five seats");
  await count.fill("2");
  expect((await size(3).getAttribute("aria-checked")) === "true", "two teams for five students means three seats each");
  await size(2).click();
  expect((await count.inputValue()) === "3", "two seats each means three teams");
  expect((await f.getByText("2 seats", { exact: true }).count()) === 3, "the three empty teams are shown");
  await fits(f, "the setup at 1440");
  await proof(f, "01-instructor-setup-1440");
  await f.setViewportSize(PHONE);
  await fits(f, "the setup at 390");
  await proof(f, "01-instructor-setup-390");
  await f.setViewportSize(DESKTOP);
  await f.getByRole("button", { name: "Open to students" }).click();
  await expectVisible(f, f.getByText("Students are choosing", { exact: true }), "it is open");
  await expectVisible(f, f.getByText("0 of 5 on a team", { exact: true }), "nobody has chosen");
  const set = db("01-db-opened.txt", `select s.name, s.picking, s.team_size, s.picks_close_at, (select count(*) from teams where team_set_id = s.id) as teams, s.id = c.current_team_set_id as class_set from team_sets s join courses c on c.id = s.course_id where s.course_id = ${COURSE}`)[0];
  expect(set.slice(1).join() === "open,2,,3,t", "one set, open, two seats, no closing time, three teams, the class's");

  // ---- five students choose
  const choose = async (s, who) => {
    await s.reload();
    await s.getByRole("button", { name: "Choose your team", exact: true }).click();
    await expectVisible(s, team(s, "Team 3"), `${who} sees every team`);
  };
  await choose(ada, "Ada");
  await proof(ada, "02-student-nobody-yet-1440");
  const bo = await student("Bo Diaz");
  await choose(bo, "Bo");
  await press(ada, "Team 1", "Join");
  await until("Ada is on Team 1", async () => (await onIt(ada, "Team 1")) === "Ada");
  await until("Bo's list has Ada on it without a reload", async () => (await onIt(bo, "Team 1")) === "Ada");
  // Dee's live channel is cut, so her list goes stale the moment anyone moves.
  const dee = await student("Dee Ruiz", true);
  await choose(dee, "Dee");
  const cy = await student("Cy Young");
  await choose(cy, "Cy");
  await press(bo, "Team 1", "Join");
  await until("Cy sees Team 1 fill up", async () => (await team(cy, "Team 1").getByRole("button").innerText()) === "Full");
  expect(await team(cy, "Team 1").getByRole("button").isDisabled(), "and can't press it");
  await proof(cy, "03-student-team-full-1440");
  expect((await onIt(dee, "Team 1")) === "Ada", "Dee's list still shows a free seat");
  await press(dee, "Team 1", "Join");
  await expectVisible(dee, dee.getByRole("alert").filter({ hasText: "Team 1 is full." }), "Dee is refused, and told why");
  await until("and her list is now right", async () => (await onIt(dee, "Team 1")) === "Ada Bo");
  await proof(dee, "04-student-refused-1440");
  await dee.setViewportSize(PHONE);
  await fits(dee, "the list at 390");
  await proof(dee, "04-student-refused-390");
  await dee.setViewportSize(DESKTOP);
  await press(dee, "Team 2", "Join");
  await until("Dee is on Team 2", async () => (await onIt(dee, "Team 2")) === "Dee");
  await until("Cy sees her there", async () => (await onIt(cy, "Team 2")) === "Dee");
  await press(cy, "Team 2", "Join");
  await until("Cy is on Team 2", async () => (await onIt(cy, "Team 2")) === "Cy Dee" || (await onIt(cy, "Team 2")) === "Dee Cy");

  // ---- Bo switches, Cy leaves and joins another
  await press(bo, "Team 3", "Switch here");
  await until("Bo is on Team 3 and off Team 1", async () => (await onIt(bo, "Team 3")) === "Bo" && (await onIt(bo, "Team 1")) === "Ada");
  await until("Ada sees him go", async () => (await onIt(ada, "Team 1")) === "Ada");
  await press(cy, "Team 2", "Leave");
  await until("Cy is on no team", async () => (await onIt(cy, "Team 2")) === "Dee");
  await press(cy, "Team 3", "Join");
  await until("and then on Team 3", async () => (await onIt(cy, "Team 3")).split(" ").sort().join(" ") === "Bo Cy");
  const eli = await student("Eli Shaw");
  await choose(eli, "Eli");
  await press(eli, "Team 1", "Join");
  await expectVisible(f, f.getByText("5 of 5 on a team", { exact: true }), "the instructor's page counts all five, without a reload");
  await until("Ada's top bar has her team of two", async () => (await ada.getByRole("button", { name: /^Team 1: 2 members/ }).count()) === 1);
  await proof(f, "05-instructor-all-seated-1440");
  await proof(ada, "05-student-seated-1440");
  const seats = db("05-db-seats.txt", SEATS(CLASS_SET));
  expect(seats.map((r) => r.join(":")).join() === "Team 1:Ada Eli,Team 2:Dee,Team 3:Bo Cy", "the database has the same teams");
  const stints = db("05-db-stints.txt", `select s.name, t.team_name, t.left_at is null as there_now from team_stints t join students s on s.id = t.student_id where t.course_id = ${COURSE} order by s.name, t.joined_at`);
  expect(stints.filter((r) => r[0] === "Bo Diaz").map((r) => `${r[1]} ${r[2]}`).join() === "Team 1 f,Team 3 t", "Bo's team history: Team 1, ended, then Team 3");
  expect(stints.filter((r) => r[2] === "t").length === 5, "and five people are on one team each");

  // ---- the instructor closes it
  await f.getByRole("button", { name: "Close now" }).click();
  await expectVisible(f, f.getByText("Choosing is closed", { exact: true }), "closed");
  await expectVisible(f, f.getByText("2 teams of 2, 1 team of 1."), "the class's teams read as any others");
  await expectVisible(bo, bo.getByRole("heading", { name: "Your team", exact: true }), "Bo's screen closes on its own");
  expect((await bo.getByRole("button", { name: /^(Join|Leave|Switch here)$/ }).count()) === 0, "with nothing left to press");
  expect((await bo.getByRole("region", { name: /^Team \d$/ }).count()) === 1, "and only his own team on it");
  await proof(bo, "06-student-closed-1440");
  await proof(f, "06-instructor-closed-1440");
  // Dee's list is stale again: it still offers Team 1 or 3.
  await press(dee, "Team 2", "Leave");
  await expectVisible(dee, dee.getByText("Choosing teams is closed."), "Dee's late press is refused");
  expect(db("06-db-still-seated.txt", SEATS(CLASS_SET)).map((r) => r.join(":")).join() === "Team 1:Ada Eli,Team 2:Dee,Team 3:Bo Cy", "and nobody has moved");

  await f.getByRole("button", { name: "Team history" }).click();
  const box = f.getByRole("list", { name: "Team history, newest first" }).locator("> li").first();
  await expectVisible(f, box.getByText("Chosen by students · teams of 2"), "Team history has the set");
  await expectVisible(f, box.getByText("In use now"), "in use");
  for (const n of Object.keys(people)) await expectVisible(f, box.getByText(n), `${n} on it`);
  await proof(f, "07-history-1440");
  await f.getByRole("button", { name: /^Back/ }).first().click();

  // ---- teams for the project alone, closing at a time
  await f.getByRole("button", { name: "Form teams" }).click();
  await f.getByRole("radio", { name: "Students choose" }).click();
  await f.getByRole("switch", { name: "Just for chosen activities and projects" }).click();
  await f.getByRole("checkbox", { name: new RegExp(`^Project · ${PROJECT}`) }).click();
  await size(3).click();
  // The first whole minute at least 45 seconds off: the input has no seconds.
  const at = new Date(Math.ceil((Date.now() + 45_000) / 60_000) * 60_000);
  const pad = (n) => String(n).padStart(2, "0");
  await f.getByLabel("Closes (optional)").fill(`${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`);
  await f.getByRole("button", { name: "Open to students" }).click();
  await expectVisible(f, f.getByRole("group", { name: `Students choose ${PROJECT} teams` }).getByText("Students are choosing"), "the project's teams are open");
  await proof(f, "08-instructor-project-teams-1440");
  await ada.reload();
  await ada.getByRole("button", { name: "Projects", exact: true }).click();
  await ada.getByRole("button", { name: new RegExp(PROJECT) }).click();
  await proof(ada, "08-student-project-1440");
  await ada.getByRole("button", { name: "Choose your team" }).click();
  await expectVisible(ada, ada.getByText(/^Closes /), "Ada sees when it closes");
  await press(ada, "Team 2", "Join");
  await until("Ada is on the project's Team 2", async () => (await onIt(ada, "Team 2")) === "Ada");
  await proof(ada, "09-student-project-joined-1440");
  await expectVisible(f, f.getByText("1 of 5 on a team", { exact: true }), "the instructor sees one");
  step(`waiting for ${at.toLocaleTimeString()}`);
  await ada.getByRole("heading", { name: "Your team", exact: true }).waitFor({ timeout: 150_000 });
  step("ok: Ada's screen closes when the time comes");
  await expectVisible(f, f.getByRole("group", { name: `Students choose ${PROJECT} teams` }).getByText("Choosing is closed"), "and so does the instructor's");
  await proof(ada, "10-student-project-closed-1440");
  await proof(f, "10-instructor-project-closed-1440");
  await ada.getByRole("button", { name: "Projects", exact: true }).click();
  await ada.getByRole("button", { name: new RegExp(PROJECT) }).click();
  await expectVisible(ada, ada.getByText("Team 2 · just you"), "the project page names her team");
  await proof(ada, "11-student-project-page-1440");
  expect(db("10-db-project-seats.txt", SEATS(OWN_SET)).map((r) => r.join(":")).join() === "Team 2:Ada", "the project's set has Ada on Team 2");
  expect(db("10-db-class-seats.txt", SEATS(CLASS_SET)).map((r) => r.join(":")).join() === "Team 1:Ada Eli,Team 2:Dee,Team 3:Bo Cy", "the class's teams are as they were");
  step("PASS student-picked-teams");
} catch (e) {
  await proof(f, "FAILED-instructor").catch(() => undefined);
  step(`FAIL ${e.message}`);
  process.exitCode = 1;
} finally {
  await b.close();
}
