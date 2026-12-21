// Feature: sections (features/roster-and-teams.md).
// A class list with a Section column → the sections are made and filled →
// Form teams draws each section on its own → one section shown alone → that
// section's teams drawn again while the other's stay on their rows → Undo →
// a student moved to the other section is flagged as a mixed team → a TF put
// on a section. Proof: screenshots and ARIA snapshots, and the rows read back
// from the database (read only: every write is a button press).
import { launch, open, signUp, setUpCourse, email, proof, expectVisible, step, EVIDENCE } from "../lib.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const addr = email("faculty");
function db(file, sql) {
  const out = execFileSync("psql", [DB_URL, "-X", "-A", "-t", "-F", " | ", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, file), `-- ${sql}\n${out}`);
  step(`db ${file}:\n${out.trim()}`);
  return out.trim();
}
const COURSE = `(select c.id from courses c join auth.users u on u.id = c.owner_id where c.code = 'VC-A' and u.email = '${addr}')`;
/** Every seated student of the set in use: name | section | team. */
const SEATS = `select s.name, coalesce(sec.name, '-'), t.name
  from courses c
  join teams t on t.team_set_id = c.current_team_set_id
  join team_members tm on tm.team_id = t.id
  join students s on s.id = tm.student_id
  left join course_sections sec on sec.id = s.section_id
 where c.id = ${COURSE} order by s.name`;
/** How many teams of the set in use hold students of more than one section. */
const MIXED = `select count(*) from (
  select t.id from courses c
    join teams t on t.team_set_id = c.current_team_set_id
    join team_members tm on tm.team_id = t.id
    join students s on s.id = tm.student_id
   where c.id = ${COURSE} group by t.id having count(distinct s.section_id) > 1) x`;
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}

const b = await launch();
const f = await open(b, "faculty");
await f.setViewportSize({ width: 1440, height: 1000 });

try {
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Course", code: "VC-A" });
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Roster and teams", level: 1 }), "Roster and teams");

  // ---- a class list with a Section column
  const A = ["Ada Lovelace", "Alan Turing", "Grace Hopper", "Dee Ruiz"];
  const B = ["Ben Okafor", "Cat Tanaka", "Eve Moreau", "Finn Olsen", "Gia Rossi"];
  const line = (n, sec) => `${n},${n.split(" ")[0].toLowerCase()}@verify.example.com,${sec}`;
  await f.getByRole("textbox", { name: "Paste students" }).fill(
    ["Name,Email,Section", ...A.map((n) => line(n, "Section A")), ...B.map((n) => line(n, "Section B"))].join("\n"),
  );
  await f.getByRole("button", { name: "Add to roster" }).click();
  await expectVisible(f, f.getByText(/9 students go into the section the file gives them · 2 new sections: Section A, Section B/), "the preview names the sections");
  await proof(f, "01-import-preview");
  // The paste box keeps its own Add to roster; the preview's is the second.
  await f.getByRole("button", { name: "Add to roster" }).last().click();
  await expectVisible(f, f.getByRole("radio", { name: "Section A 4" }), "a Section A filter with 4");
  await expectVisible(f, f.getByRole("radio", { name: "Section B 5" }), "a Section B filter with 5");
  await expectVisible(f, f.getByText("VC-A · 9 students in 2 sections."), "the header counts the sections");
  expect((await f.getByRole("combobox", { name: "Section for Ada Lovelace" }).locator("option:checked").textContent()) === "Section A", "Ada's row reads Section A");
  await proof(f, "02-roster-with-sections");
  expect(db("03-db-sections.txt", `select sec.name, count(s.id) from course_sections sec left join students s on s.section_id = sec.id where sec.course_id = ${COURSE} group by sec.name order by 1`) === "Section A | 4\nSection B | 5", "two sections in the database, 4 and 5 students");

  // ---- Form teams: every section drawn on its own
  await f.getByRole("button", { name: "Form teams" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Draft for VC-A" }), "a draft for the whole class");
  await f.getByRole("radio", { name: "2", exact: true }).click();
  await expectVisible(f, f.locator(".fv-draftgroup-h").filter({ hasText: "Section A · 4 students" }), "the draft's Section A group");
  await expectVisible(f, f.locator(".fv-draftgroup-h").filter({ hasText: "Section B · 5 students" }), "the draft's Section B group");
  // A name picked up in A is offered only A's other team.
  await f.getByRole("button", { name: /^Ada Lovelace/ }).click();
  expect((await f.getByRole("button", { name: "Move here" }).count()) === 1, "Move here on one team only: Section A's other one");
  await proof(f, "04-draft-by-section");
  await f.getByRole("button", { name: /^Ada Lovelace/ }).click();
  await f.getByRole("button", { name: "Apply" }).click();
  await expectVisible(f, f.getByText(/^Made 4 teams in /), "Apply made 4 teams");
  await expectVisible(f, f.getByText("2 teams of 3, 2 teams of 2. These are the teams students see now.").or(f.getByText("1 team of 3, 3 teams of 2. These are the teams students see now.")), "the teams line");
  await proof(f, "05-teams-all-sections");
  db("06-db-seats.txt", SEATS);
  expect(db("06-db-mixed.txt", MIXED) === "0", "no team holds two sections");
  const before = db("06-db-a-seats.txt", `select s.name, tm.team_id from team_members tm join students s on s.id = tm.student_id join teams t on t.id = tm.team_id join courses c on c.current_team_set_id = t.team_set_id join course_sections sec on sec.id = s.section_id where c.id = ${COURSE} and sec.name = 'Section A' order by 1`);

  // ---- one section alone
  await f.getByRole("radio", { name: "Section B 5" }).click();
  await expectVisible(f, f.getByText("5 of 9 students · Section B"), "the roster shows Section B's five");
  expect((await f.getByRole("textbox", { name: /^Name for / }).count()) === 5, "five roster rows");
  expect((await f.getByRole("region", { name: /^Team \d+$/ }).count()) === 2, "two team cards");
  await proof(f, "07-section-b-alone");

  // ---- Section B's teams drawn again; Section A stays on its rows
  await f.getByRole("button", { name: "Form teams" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Draft for Section B" }), "a draft for Section B alone");
  await f.getByRole("radio", { name: "3", exact: true }).click();
  await expectVisible(f, f.getByRole("region", { name: "Team 5" }), "the draft takes the numbers the set leaves free");
  await proof(f, "08-draft-section-b");
  await f.getByRole("button", { name: "Apply" }).click();
  await expectVisible(f, f.getByText(/^Made 2 teams for Section B\. Everyone in the other sections is on the team they were on/), "Apply for one section");
  await proof(f, "09-section-b-redrawn");
  db("10-db-seats.txt", SEATS);
  expect(db("10-db-mixed.txt", MIXED) === "0", "still no team holds two sections");
  const after = db("10-db-a-seats.txt", `select s.name, tm.team_id from team_members tm join students s on s.id = tm.student_id join teams t on t.id = tm.team_id join courses c on c.current_team_set_id = t.team_set_id join course_sections sec on sec.id = s.section_id where c.id = ${COURSE} and sec.name = 'Section A' order by 1`);
  expect(before === after, "Section A's students are on the same team rows as before");
  expect(db("10-db-sets.txt", `select count(*) from team_sets where course_id = ${COURSE}`) === "1", "no second team set was made");

  // ---- Undo puts Section B back
  await f.getByRole("button", { name: "Undo", exact: true }).click();
  await expectVisible(f, f.getByText(/^Undone — moved 5 students back/), "Undo moved the five back");
  expect(db("11-db-b-teams.txt", `select string_agg(distinct t.name, ', ' order by t.name) from team_members tm join students s on s.id = tm.student_id join teams t on t.id = tm.team_id join courses c on c.current_team_set_id = t.team_set_id join course_sections sec on sec.id = s.section_id where c.id = ${COURSE} and sec.name = 'Section B'`) === "Team 3, Team 4", "Section B is back on Team 3 and Team 4");

  // ---- a student moved across is a mixed team, said out loud
  await f.getByRole("radio", { name: "All sections 9" }).click();
  await f.getByRole("combobox", { name: "Section for Ben Okafor" }).selectOption({ label: "Section A" });
  await expectVisible(f, f.getByText(/has people from more than one section/), "the mixed team is named");
  await expectVisible(f, f.getByRole("radio", { name: "Section A 5" }), "Section A now counts 5");
  await proof(f, "12-mixed-team");

  // ---- persisted
  await f.reload();
  await expectVisible(f, f.getByRole("radio", { name: "Section A 5" }), "the sections after a reload");

  // ---- a TF on a section
  await f.getByRole("button", { name: "TFs", exact: true }).click();
  await f.getByRole("textbox", { name: "Add one TF by email" }).fill("sam.tf@verify.example.com");
  await f.getByRole("button", { name: "Add", exact: true }).click();
  const sectionA = f.getByRole("group", { name: "Sections Sam Tf leads" }).getByRole("button", { name: "Section A" });
  await expectVisible(f, sectionA, "the TF's section picks");
  await sectionA.click();
  await f.waitForFunction(() => document.querySelector('[role="group"][aria-label="Sections Sam Tf leads"] button[aria-pressed="true"]'));
  await proof(f, "13-tf-on-section");
  expect(db("14-db-tf.txt", `select t.name, (select string_agg(sec.name, ', ') from course_sections sec where sec.id = any (t.section_ids)) from course_tfs t where t.course_id = ${COURSE}`) === "Sam Tf | Section A", "the TF's row names Section A");
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("button", { name: "Sections" }).click();
  await expectVisible(f, f.getByRole("textbox", { name: "Name of Section A" }), "the Sections panel");
  await expectVisible(f, f.locator(".fv-sectionlist li").filter({ hasText: "Sam Tf" }), "Section A's row names its TF");
  await proof(f, "15-sections-panel");

  step("PASS");
} finally {
  await b.close();
}
