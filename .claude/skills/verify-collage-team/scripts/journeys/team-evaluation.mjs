// Feature: team-evaluation (features/team-evaluation.md).
// A class of 4, Ada, Bo and Cy on Team 1 and Dee on Team 2 → a team evaluation
// made with every default and put in front of the class → Ada rates her team on
// the grid at 1440 wide, tries to submit with things missing and is taken to the
// first one, reloads and finds the scores kept, finishes on her phone (390),
// answers the written questions, submits, and reopens it read-only → Bo rates
// everyone and submits, Cy doesn't → the instructor sees 2 of 4, Ada's page adds
// up, sends it to the gradebook and releases the results → Ada sees her own
// scores, Bo's as her teammates' average, and what he wrote without his name.
// Proof: screenshots at 1440 and 390 wide, ARIA snapshots, and the rows read
// back from the database (read only: every write is a button press).
import { launch, open, signUp, setUpCourse, email, proof, expectVisible, step, EVIDENCE } from "../lib.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const TITLE = "How is your team doing?";
const addr = email("faculty");
const people = { "Ada Lovelace": email("ada"), "Bo Diaz": email("bo"), "Cy Young": email("cy"), "Dee Ruiz": email("dee") };
const CATEGORIES = ["Contribution", "Communication", "Reliability", "Quality of work", "Respect"];

function db(file, sql) {
  const out = execFileSync("psql", [DB_URL, "-X", "-A", "-F", " | ", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, file), `-- ${sql}\n${out}`);
  step(`db ${file}:\n${out.trim()}`);
  return out;
}
const rowsOf = (out) => out.trim().split("\n").slice(1).filter(Boolean).map((l) => l.split(" | "));
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}
const ACTIVITY = `(select a.id from activities a join courses c on c.id = a.course_id join auth.users u on u.id = c.owner_id where a.type = 'teameval' and u.email = '${addr}')`;
const RATINGS = (who) =>
  `select e.name as ratee, c.name as category, r.score from te_ratings r join te_categories c on c.id = r.category_id join students e on e.id = r.ratee_id join students s on s.id = r.rater_id where r.activity_id = ${ACTIVITY} and s.email = '${people[who]}' order by e.name, c.position`;

/** One person's cell in one category: the row of five. */
const cell = (page, category, person) => page.getByRole("radiogroup", { name: `${category}: ${person}`, exact: true });
const rate = (page, category, person, score) => cell(page, category, person).getByRole("radio", { name: new RegExp(`^${score}:`) }).click();
const given = async (page, category, person) => {
  const on = cell(page, category, person).getByRole("radio", { checked: true });
  return (await on.count()) ? Number((await on.getAttribute("aria-label")).slice(0, 1)) : null;
};
/** Nothing sticks out sideways: a page that scrolls left and right on a phone is broken. */
async function fits(page, what) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over <= 0, `${what} fits the width (${over}px over)`);
}
/** No column heading of the results runs out of its column. */
async function headingsFit(page, what) {
  const spill = await page.evaluate(() =>
    [...document.querySelectorAll(".te-rhead > span")].filter((el) => {
      const text = document.createRange();
      text.selectNodeContents(el);
      return text.getBoundingClientRect().width > el.clientWidth - 2;
    }).length,
  );
  expect(spill === 0, `${what}: every column heading is inside its column (${spill} spill)`);
}
const saved = (page) => expectVisible(page, page.getByText("Saved", { exact: true }), "Saved");

const b = await launch();
try {
  // ---- a class of 4 on two teams
  const f = await open(b, "faculty");
  await f.setViewportSize(DESKTOP);
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Evaluation", code: "VC-E" });
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f
    .getByRole("textbox", { name: "Paste students" })
    .fill(Object.entries(people).map(([n, e], i) => `${n}, ${e}, ${i < 3 ? 1 : 2}`).join("\n"));
  await f.getByRole("button", { name: "Add to roster" }).click();
  await f.getByRole("button", { name: "Add to roster and set teams" }).click();
  await expectVisible(f, f.getByText("1 team of 3, 1 team of 1."), "two class teams");
  await f.getByRole("button", { name: "Class code" }).click();
  const create = f.getByRole("button", { name: "Create code" });
  if (await create.count()) await create.click();
  const codeEl = f.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await expectVisible(f, codeEl, "the class code");
  const code = (await codeEl.first().innerText()).trim();
  await f.keyboard.press("Escape");

  // ---- an evaluation with every default: a title, then Finish
  await f.getByRole("button", { name: "Activities", exact: true }).click();
  await f.getByRole("button", { name: "New week" }).click();
  await f.getByRole("button", { name: "Activity", exact: true }).click();
  await f.getByRole("menuitem", { name: /^Team evaluation/ }).click();
  await f.getByRole("textbox", { name: "Activity title" }).fill(TITLE);
  await f.getByRole("button", { name: "Continue" }).click();
  await expectVisible(f, f.getByRole("textbox", { name: "Category 1 name" }), "the categories, filled in");
  await proof(f, "01-builder-defaults");
  await f.getByRole("button", { name: "Finish" }).click();
  await expectVisible(f, f.getByText("Published", { exact: true }), "published");
  await expectVisible(f, f.getByText("of 4 submitted"), "nobody has submitted yet");
  await proof(f, "02-published");
  const cats = rowsOf(db("02-db-categories.txt", `select position, name from te_categories where activity_id = ${ACTIVITY} order by position`));
  expect(cats.map((r) => r[1]).join() === CATEGORIES.join(), "the five default categories are saved, in order");

  /** A student, signed up with the code, on the evaluation. */
  const openEval = async (s) => {
    await s.getByRole("button", { name: new RegExp(`^Team evaluation ${TITLE.replace("?", "\\?")}`) }).click();
    await expectVisible(s, s.getByRole("heading", { name: TITLE }), "the evaluation");
  };
  const student = async (name) => {
    const s = await open(b, name.split(" ")[0].toLowerCase());
    await s.setViewportSize(DESKTOP);
    await signUp(s, { side: "join", name, address: people[name], code });
    await s.getByRole("button", { name: "Continue" }).click();
    await openEval(s);
    return s;
  };

  // ---- Ada rates on the grid, on a laptop
  const ada = await student("Ada Lovelace");
  await expectVisible(ada, ada.getByText(/^0 of \d+ answered$/), "nothing answered yet");
  await proof(ada, "03-student-intro");
  await ada.getByRole("button", { name: "Start" }).click();
  await expectVisible(ada, ada.getByRole("heading", { name: "Rate your team" }), "the grid");
  for (const who of ["Bo Diaz", "Cy Young", "Yourself"]) await expectVisible(ada, ada.getByRole("region", { name: who, exact: true }), `a row for ${who}`);
  expect((await ada.getByRole("radiogroup").count()) === 15, "three people in five categories: 15 cells");
  expect((await ada.getByText("Dee Ruiz").count()) === 0, "nobody from another team");
  await fits(ada, "the grid at 1440");
  await proof(ada, "04-grid-empty-1440");
  const adaGave = { "Bo Diaz": [4, 5, 3, 4, 5], "Cy Young": [2, 3, 2, 3, 4], yourself: [3, 4, 4, 3, 5] };
  for (const [i, c] of CATEGORIES.entries()) await rate(ada, c, "Bo Diaz", adaGave["Bo Diaz"][i]);
  await rate(ada, "Contribution", "Cy Young", 2);
  await expectVisible(ada, ada.getByRole("region", { name: "What each score means: Contribution" }), "what each Contribution score means");
  await saved(ada);
  await proof(ada, "05-grid-part-way-1440");
  expect(rowsOf(db("05-db-draft.txt", RATINGS("Ada Lovelace"))).length === 6, "six ratings saved as a draft");

  // ---- a reload keeps them
  await ada.reload();
  await expectVisible(ada, ada.getByText(/^6 of \d+ answered$/), "after a reload, 6 are answered");
  await ada.getByRole("button", { name: "Continue" }).click();
  await expectVisible(ada, cell(ada, "Contribution", "Bo Diaz"), "the grid again");
  for (const [i, c] of CATEGORIES.entries()) expect((await given(ada, c, "Bo Diaz")) === adaGave["Bo Diaz"][i], `Bo still has ${adaGave["Bo Diaz"][i]} for ${c}`);
  expect((await given(ada, "Contribution", "Cy Young")) === 2 && (await given(ada, "Respect", "Cy Young")) === null, "Cy has the one she gave him and no more");

  // ---- submitting with things missing goes to the first of them
  await ada.getByRole("button", { name: "Written answers" }).click();
  await ada.getByRole("button", { name: "Submit", exact: true }).click();
  const missing = ada.getByRole("alertdialog");
  await expectVisible(ada, missing.getByText("Not finished yet"), "it says it isn't finished");
  await proof(ada, "06-not-finished");
  await missing.getByRole("button", { name: "Go to Cy Young" }).click();
  await expectVisible(ada, ada.getByRole("heading", { name: "Rate your team" }), "back on the grid");
  expect(await cell(ada, "Communication", "Cy Young").evaluate((el) => el.contains(document.activeElement)), "on the first cell she missed");

  // ---- the rest of it on her phone, by way of a small laptop
  await ada.setViewportSize({ width: 1024, height: 768 });
  await fits(ada, "the grid at 1024");
  await proof(ada, "07-grid-1024");
  await ada.setViewportSize(PHONE);
  await fits(ada, "the grid at 390");
  await proof(ada, "07-grid-390");
  for (const who of ["Cy Young", "yourself"]) for (const [i, c] of CATEGORIES.entries()) await rate(ada, c, who, adaGave[who][i]);
  await saved(ada);
  await proof(ada, "08-grid-done-390");
  await ada.getByRole("button", { name: "Written answers" }).click();
  await expectVisible(ada, ada.getByRole("heading", { name: "Written answers" }), "the written questions");
  await fits(ada, "the written questions at 390");
  const about = (page, heading) => page.locator("section").filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
  const WROTE = { bo: ["Keeps us on schedule", "Share drafts earlier"], cy: ["Good with the glue", "Reply to messages"], me: "I did the span test and would start sooner." };
  await about(ada, "About Bo Diaz").getByRole("textbox").nth(0).fill(WROTE.bo[0]);
  await about(ada, "About Bo Diaz").getByRole("textbox").nth(1).fill(WROTE.bo[1]);
  await about(ada, "About Cy Young").getByRole("textbox").nth(0).fill(WROTE.cy[0]);
  await about(ada, "About Cy Young").getByRole("textbox").nth(1).fill(WROTE.cy[1]);
  await about(ada, "Reflection").getByRole("textbox").fill(WROTE.me);
  await about(ada, "To your instructor").getByRole("textbox").fill("More time in the workshop, please.");
  await saved(ada);
  await proof(ada, "09-written-390");
  await ada.reload();
  await ada.getByRole("button", { name: "Continue" }).click();
  await expectVisible(ada, about(ada, "Reflection"), "all filled in, Continue lands where Submit is");
  expect((await about(ada, "About Bo Diaz").getByRole("textbox").nth(0).inputValue()) === WROTE.bo[0], "what she wrote is kept after a reload");
  await ada.getByRole("button", { name: "Submit", exact: true }).click();
  await ada.getByRole("alertdialog").getByRole("button", { name: "Submit", exact: true }).click();
  await expectVisible(ada, ada.getByText(/^Submitted /).first(), "submitted");
  await proof(ada, "10-submitted-390");

  // ---- reopened, it is read only
  await ada.setViewportSize(DESKTOP);
  await ada.reload();
  await ada.getByRole("button", { name: "View" }).click();
  await expectVisible(ada, ada.getByText("Submitted · read only"), "read only");
  expect((await given(ada, "Reliability", "Cy Young")) === 2 && (await given(ada, "Respect", "yourself")) === 5, "with the scores she gave");
  expect(await cell(ada, "Reliability", "Cy Young").getByRole("radio", { name: /^5/ }).isDisabled(), "and no other score to press");
  await proof(ada, "11-read-only-1440");
  await ada.getByRole("button", { name: "Written answers" }).click();
  expect((await about(ada, "About Bo Diaz").getByRole("textbox").nth(0).getAttribute("readonly")) !== null, "the answers can't be edited");
  await expectVisible(ada, ada.getByText("Sent anonymously"), "her note went without her name");
  const adaRows = rowsOf(db("11-db-ada.txt", RATINGS("Ada Lovelace")));
  const inDb = (who) => adaRows.filter((r) => r[0] === who).map((r) => Number(r[2])).join();
  expect(inDb("Bo Diaz") === adaGave["Bo Diaz"].join() && inDb("Cy Young") === adaGave["Cy Young"].join() && inDb("Ada Lovelace") === adaGave.yourself.join(), "all 15 ratings are in the database as she gave them");
  const note = db("11-db-note.txt", `select n.body from te_notes n where n.activity_id = ${ACTIVITY}`);
  expect(note.includes("More time in the workshop"), "the note is there, on a row that names nobody");

  // ---- Bo rates everyone and submits; Cy never does
  const bo = await student("Bo Diaz");
  await bo.getByRole("button", { name: "Start" }).click();
  const boGave = { "Ada Lovelace": [5, 4, 3, 2, 4], "Cy Young": [3, 3, 3, 3, 3], yourself: [4, 4, 4, 4, 4] };
  for (const [who, scores] of Object.entries(boGave)) for (const [i, c] of CATEGORIES.entries()) await rate(bo, c, who, scores[i]);
  await bo.getByRole("button", { name: "Written answers" }).click();
  await about(bo, "About Ada Lovelace").getByRole("textbox").nth(0).fill("Explains her numbers");
  await about(bo, "About Ada Lovelace").getByRole("textbox").nth(1).fill("Ask for help sooner");
  await about(bo, "About Cy Young").getByRole("textbox").nth(0).fill("Kind");
  await about(bo, "About Cy Young").getByRole("textbox").nth(1).fill("Turn up on time");
  await about(bo, "Reflection").getByRole("textbox").fill("I ran the meetings.");
  await bo.getByRole("button", { name: "Submit", exact: true }).click();
  await bo.getByRole("alertdialog").getByRole("button", { name: "Submit", exact: true }).click();
  await expectVisible(bo, bo.getByText(/^Submitted /).first(), "Bo has submitted");

  // ---- the instructor: who has submitted, and what Ada got
  await f.reload();
  await expectVisible(f, f.getByText("of 4 submitted"), "the evaluation's page after a reload");
  await expectVisible(f, f.locator(".te-statcard").getByText("2", { exact: true }), "2 of 4");
  await f.getByRole("button", { name: "View results" }).click();
  await expectVisible(f, f.getByText("2 of 4 submitted").first(), "the results");
  await proof(f, "12-results-cards");
  await f.getByRole("button", { name: /^Ada Lovelace/ }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Ada Lovelace", level: 1 }), "Ada's page");
  await expectVisible(f, f.getByText("Explains her numbers"), "what Bo said, with his name for staff");
  const total = f.getByRole("row", { name: /^Total/ });
  expect((await total.innerText()).replace(/\s+/g, " ").includes("18 / 25"), "her total is Bo's scores alone: 5+4+3+2+4 = 18 of 25");
  await proof(f, "13-results-ada");
  await f.getByRole("button", { name: "Back to results" }).click();
  await ada.reload();
  await expectVisible(ada, ada.getByRole("button", { name: "View" }), "before release Ada has no results");
  expect((await ada.getByText("Teammates’ avg").count()) === 0, "and sees no scores");
  await f.getByRole("button", { name: "Send to gradebook" }).click();
  await expectVisible(f, f.getByText(/Sent · 1 not rated yet|Sent/).first(), "sent to the gradebook");
  await f.getByRole("button", { name: "Release results" }).click();
  await expectVisible(f, f.getByRole("button", { name: "Hide results" }), "released");
  await proof(f, "14-released");
  const grades = db(
    "14-db-gradebook.txt",
    `select s.name, r.status, r.score from check_in_results r join check_ins k on k.id = r.check_in_id join students s on s.id = r.student_id where k.activity_id = ${ACTIVITY} order by s.name`,
  );
  expect(/Ada Lovelace \| scored \| 18(\.0+)?\n/.test(grades), "Ada's 18 is in the gradebook");
  expect(/Cy Young \| scored \| 0/.test(grades), "Cy, who never submitted, has 0");

  // ---- Ada's results
  await ada.reload();
  await expectVisible(ada, ada.getByText("Rated by 1 of 2 teammates"), "her results");
  for (const [i, c] of CATEGORIES.entries()) {
    await expectVisible(ada, ada.getByRole("region", { name: `${c}: you ${adaGave.yourself[i]}, teammates’ average ${boGave["Ada Lovelace"][i]}.0` }), `${c}: herself ${adaGave.yourself[i]}, her team ${boGave["Ada Lovelace"][i]}`);
  }
  await expectVisible(ada, ada.getByText("Explains her numbers"), "what a teammate wrote");
  const said = await ada.locator("section").filter({ has: ada.getByRole("heading", { name: "Comments", exact: true }) }).innerText();
  expect(!said.includes("Bo"), "without his name");
  expect((await ada.getByText("Turn up on time").count()) === 0, "and nothing written about Cy");
  await proof(ada, "15-results-1440");
  await ada.setViewportSize(PHONE);
  await fits(ada, "her results at 390");
  await headingsFit(ada, "her results at 390");
  await proof(ada, "15-results-390");
  await ada.getByRole("button", { name: "My answers" }).click();
  await expectVisible(ada, ada.getByText("Submitted · read only"), "her own answers are still there to read");
  step("PASS team-evaluation");
} finally {
  await b.close();
}
