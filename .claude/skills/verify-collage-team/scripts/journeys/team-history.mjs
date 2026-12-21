// Feature: team-history (features/roster-and-teams.md).
// A class with teams → Form teams again, so there are two arrangements →
// Team history lists each in its own labelled box with all its teams inside,
// the one in use first, and the page scrolls → a box opens alone → "Use these
// teams now" asks, then switches the class → the roster page shows the earlier
// teams. Proof: screenshots, and the set in use read back from the database
// (read only: every write is a button press).
import { launch, open, signUp, setUpCourse, email, proof, expectVisible, step, EVIDENCE } from "../lib.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const addr = email("faculty");
function db(file, sql) {
  const out = execFileSync("psql", [DB_URL, "-X", "-A", "-F", " | ", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, file), `-- ${sql}\n${out}`);
  step(`db ${file}:\n${out.trim()}`);
  return out;
}
const COURSE = `(select c.id from courses c join auth.users u on u.id = c.owner_id where c.code = 'VC-H' and u.email = '${addr}')`;
const IN_USE = `select s.name from courses c join team_sets s on s.id = c.current_team_set_id where c.id = ${COURSE}`;
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}

const b = await launch();
const f = await open(b, "faculty");
await f.setViewportSize({ width: 1440, height: 900 });

try {
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Course", code: "VC-H" });
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Roster and teams", level: 1 }), "Roster and teams");

  // ---- twelve students in four teams of three, from the paste
  const people = Array.from({ length: 12 }, (_, i) => `Student ${String.fromCharCode(65 + i)}`);
  await f.getByRole("textbox", { name: "Paste students" }).fill(
    people.map((n, i) => `${n}, s${i}@verify.example.com, ${Math.floor(i / 3) + 1}`).join("\n"),
  );
  await f.getByRole("button", { name: "Add to roster" }).click();
  await f.getByRole("button", { name: "Add to roster and set teams" }).click();
  await expectVisible(f, f.getByText("4 teams of 3. These are the teams students see now."), "four teams of 3");
  const first = db("01-db-first-set.txt", IN_USE);

  // ---- a second arrangement: teams of 2
  await f.getByRole("button", { name: "Form teams" }).click();
  await f.getByRole("radio", { name: "2", exact: true }).click();
  await f.getByRole("button", { name: "Apply" }).click();
  await expectVisible(f, f.getByText("6 teams of 2. These are the teams students see now."), "six teams of 2");
  const second = db("02-db-second-set.txt", IN_USE);
  expect(first !== second, "the class moved to a new set");

  // ---- Team history: a box per arrangement
  await f.getByRole("button", { name: "Team history" }).click();
  const boxes = f.getByRole("list", { name: "Team history, newest first" }).locator("> li");
  await expectVisible(f, boxes.first(), "history boxes");
  expect((await boxes.count()) === 2, "two arrangements, one box each");
  await expectVisible(f, boxes.nth(0).getByText("In use now"), "the one in use is first and says so");
  expect((await boxes.nth(0).locator(".fv-tcard").count()) === 6, "the first box holds all six teams");
  expect((await boxes.nth(1).locator(".fv-tcard").count()) === 4, "the second box holds all four teams");
  await expectVisible(f, boxes.nth(1).getByText(/4 teams · 12 students/), "the label counts teams and students");
  await proof(f, "03-history-list");
  const scroller = f.locator(".fv-scroll");
  const room = await scroller.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight, overflow: getComputedStyle(el).overflowY }));
  expect(room.overflow === "auto", `the list scrolls up and down (${JSON.stringify(room)})`);
  await boxes.nth(1).scrollIntoViewIfNeeded();
  await proof(f, "04-history-scrolled");

  // ---- click into the earlier one, like a version
  await boxes.nth(1).getByRole("button", { name: /^Open / }).click();
  await expectVisible(f, f.getByRole("button", { name: "Back to team history" }), "one arrangement, alone");
  expect((await f.locator(".fv-tcard").count()) === 4, "only that arrangement's four teams are shown");
  await proof(f, "05-history-opened");
  await f.getByRole("button", { name: "Use these teams now" }).click();
  await expectVisible(f, f.getByRole("group", { name: "Switch the class to these teams" }), "asked first");
  expect(db("05-db-not-yet.txt", IN_USE) === second, "nothing switched before confirming");
  await proof(f, "06-history-confirm");
  await f.getByRole("button", { name: "Switch the class" }).click();
  await expectVisible(f, f.getByRole("heading", { level: 2 }).getByText("In use now"), "now marked in use");
  expect(db("07-db-switched.txt", IN_USE) === first, "the class is back on the first set");
  await proof(f, "07-history-switched");

  // ---- back out: the list, then the roster page with the earlier teams
  await f.getByRole("button", { name: "Back to team history" }).click();
  await expectVisible(f, boxes.nth(0).getByText(/4 teams · 12 students/), "the earlier arrangement is first now");
  await f.getByRole("button", { name: "Back to roster and teams" }).click();
  await expectVisible(f, f.getByText("4 teams of 3. These are the teams students see now."), "the roster page shows four teams of 3");
  await proof(f, "08-roster-after-switch");
  step("PASS team-history");
} finally {
  await b.close();
}
