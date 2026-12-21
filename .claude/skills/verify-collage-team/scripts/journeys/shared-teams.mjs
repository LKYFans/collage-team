// Feature: teams-shared-set, teams-project-page, teams-log
// (features/roster-and-teams.md).
// A class of 12 in two sections, Mon 3-4:15 (8) and Wed 1-2:15 (4), on class
// teams of 2 → two Assignments, Lab and Essay, and a project fair, Robot fair →
// the project page reads Class teams with Form teams → Form teams opens with
// the switch on and Robot fair ticked → Mon 3-4:15 alone, teams of 4, Lab and
// Essay ticked too → Apply makes ONE set that all three point at → the
// own-teams list, the builder's "Used by" line and the project page show it →
// Form teams for the class counts the project's pairs as past pairs (teams of
// 2 avoid them all; teams of 4 mark the ones they cannot), and "Teammates so
// far" lists them → Use class teams on the project page takes
// them out of the count. Proof: screenshots at 1440 and 390 wide, ARIA
// snapshots, and the rows read back from the database (read only: every write
// is a button press).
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
/** The rows of a psql -A read, header dropped, each split on " | ". */
const rowsOf = (out) => out.trim().split("\n").slice(1).filter(Boolean).map((l) => l.split(" | "));
const COURSE = `(select c.id from courses c join auth.users u on u.id = c.owner_id where c.code = 'VS-A' and u.email = '${addr}')`;
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** A proof at 1440, then the same screen at 390. */
async function both(page, name, focus) {
  await proof(page, name);
  await page.setViewportSize(PHONE);
  if (focus) await focus.first().scrollIntoViewIfNeeded();
  await proof(page, `${name}-390`);
  await page.setViewportSize(DESKTOP);
}

const SET = "Lab, Essay and Robot fair teams";
const b = await launch();
const f = await open(b, "faculty");
await f.setViewportSize(DESKTOP);

try {
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Shared", code: "VS-A" });

  // ---- two Assignments
  for (const [week, title] of [[1, "Lab"], [2, "Essay"]]) {
    await f.getByRole("button", { name: "New week" }).click();
    await expectVisible(f, f.getByText(`Week ${week} added`), `Week ${week} added`);
    await f.getByRole("button", { name: "Activity", exact: true }).click();
    await f.getByRole("menuitem", { name: "Assignment", exact: true }).click();
    await f.getByRole("textbox", { name: "Activity title" }).fill(title);
    await f.getByRole("combobox", { name: "Week" }).selectOption({ label: `Week ${week}` });
    await f.getByRole("button", { name: "Save and continue" }).click();
    await f.getByRole("button", { name: "Finish" }).click();
    await f.getByRole("button", { name: "Back to activities" }).click();
    await expectVisible(f, f.getByRole("heading", { name: "Activities", level: 1 }), "back on Activities");
  }

  // ---- a class of 12 in two sections, on class teams of 2
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Roster and teams", level: 1 }), "Roster and teams");
  const MON = ["Ada Lovelace", "Alan Turing", "Grace Hopper", "Dee Ruiz", "Ben Okafor", "Cat Tanaka", "Eve Moss", "Finn Park"];
  const WED = ["Gia Rossi", "Hal Abe", "Ivy Chen", "Jo Lund"];
  const line = (n, sec, team) => `${n},${n.split(" ")[0].toLowerCase()}@verify.example.com,${sec},${team}`;
  await f.getByRole("textbox", { name: "Paste students" }).fill(
    [
      "Name,Email,Section,Team",
      ...MON.map((n, i) => line(n, "Mon 3-4:15", 1 + Math.floor(i / 2))),
      ...WED.map((n, i) => line(n, "Wed 1-2:15", 5 + Math.floor(i / 2))),
    ].join("\n"),
  );
  await f.getByRole("button", { name: "Add to roster" }).click();
  await f.getByRole("button", { name: /^Add to roster/ }).last().click();
  await expectVisible(f, f.getByText("6 teams of 2.", { exact: true }), "class teams of 2");
  await expectVisible(f, f.getByRole("radio", { name: "Mon 3-4:15 8" }), "a Mon 3-4:15 filter with 8");

  // ---- a project fair, on the class's teams
  await f.getByRole("button", { name: "Projects", exact: true }).click();
  await f.getByRole("button", { name: "New project" }).first().click();
  await f.getByRole("textbox", { name: "Project title" }).fill("Robot fair");
  await f.getByRole("button", { name: "Create" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Robot fair" }), "Robot fair's page");
  const note = f.getByRole("note").filter({ hasText: "Class teams" });
  await expectVisible(f, note.getByRole("button", { name: "Form teams" }), "the project page offers Form teams");
  await both(f, "01-project-page-class-teams", note);

  // ---- Form teams from the project page: the switch on, Robot fair ticked
  await note.getByRole("button", { name: "Form teams" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Roster and teams", level: 1 }), "Roster and teams opened");
  const sw = f.getByRole("switch", { name: "Just for chosen activities and projects" });
  await expectVisible(f, sw, "Form teams is open");
  expect((await sw.getAttribute("aria-checked")) === "true", "the switch is on");
  const robot = f.getByRole("checkbox", { name: /^Project · Robot fair/ });
  expect((await robot.getAttribute("aria-checked")) === "true", "Robot fair is ticked");
  expect((await f.getByRole("checkbox", { name: /^Week 1 · Lab/ }).getAttribute("aria-checked")) === "false", "Lab is not ticked yet");
  await expectVisible(f, f.getByRole("heading", { name: "Draft for Project · Robot fair" }), "a draft for Robot fair");
  await both(f, "02-form-teams-from-project", sw);

  // ---- her case: Mon 3-4:15 alone, teams of 4, both Assignments ticked too
  await f.locator("#fv-ft-section").selectOption({ label: "Mon 3-4:15 · 8 students" });
  await f.getByRole("radio", { name: "4", exact: true }).click();
  await f.getByRole("checkbox", { name: /^Week 1 · Lab/ }).click();
  await f.getByRole("checkbox", { name: /^Week 2 · Essay/ }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Draft for 2 activities and 1 project · Mon 3-4:15" }), "the draft names what is ticked and the section");
  expect((await f.getByRole("region", { name: /^Team \d+$/ }).count()) >= 2, "a draft of teams");
  await f.waitForTimeout(300); // the chips' colour transition, for the picture only
  await both(f, "03-draft-two-assignments-and-project", sw);
  await f.getByRole("button", { name: "Apply" }).click();
  await expectVisible(
    f,
    f.getByText(new RegExp(`^Made 2 teams for 2 activities and 1 project · Mon 3-4:15, in "${SET}"\\.`)),
    "applied for all three",
  );
  await expectVisible(f, f.getByText("6 teams of 2.", { exact: true }), "the class keeps its teams of 2");

  // ---- one set, three pieces of work
  const own = f.getByRole("list", { name: "Activities and projects with their own teams" });
  for (const label of ["Week 1 · Lab", "Week 2 · Essay", "Project · Robot fair"]) {
    await expectVisible(f, own.getByRole("listitem").filter({ hasText: label }).getByText(SET, { exact: true }), `${label} names ${SET}`);
  }
  await both(f, "04-own-teams-list", own);
  const pointers = rowsOf(
    db(
      "05-db-one-set.txt",
      `select 'activity' as kind, a.title, a.team_set_id, s.name, s.own from activities a join team_sets s on s.id = a.team_set_id where a.course_id = ${COURSE}
       union all
       select 'project', p.title, p.team_set_id, s.name, s.own from projects p join team_sets s on s.id = p.team_set_id where p.course_id = ${COURSE}
       order by 1, 2`,
    ),
  );
  expect(pointers.length === 3, "three pieces of work have a set");
  expect(new Set(pointers.map((r) => r[2])).size === 1, "Lab, Essay and Robot fair point at one set");
  expect(pointers.every((r) => r[3] === SET && r[4] === "t"), `that set is "${SET}", made for them (own)`);
  const seats = rowsOf(
    db(
      "05-db-set-teams.txt",
      `select t.name as team, sec.name as section, string_agg(st.name, ', ' order by st.name) as members, count(*) as size
         from teams t join team_members m on m.team_id = t.id join students st on st.id = m.student_id
         left join course_sections sec on sec.id = st.section_id
        where t.team_set_id = '${pointers[0][2]}' group by t.name, sec.name order by t.name`,
    ),
  );
  expect(seats.filter((r) => r[1] === "Mon 3-4:15").map((r) => r[3]).join() === "4,4", "Mon 3-4:15 drawn as two teams of 4");
  expect(seats.filter((r) => r[1] === "Wed 1-2:15").map((r) => r[3]).join() === "2,2", "Wed 1-2:15 carried as its two teams of 2");
  db(
    "05-db-class-set.txt",
    `select s.name, s.own, (select count(*) from teams t where t.team_set_id = s.id) as teams from courses c join team_sets s on s.id = c.current_team_set_id where c.id = ${COURSE}`,
  );

  // ---- the builder shows the one set used by all three
  await f.getByRole("button", { name: "Edit teams" }).click();
  await f.getByRole("button", { name: SET, exact: true }).click();
  await expectVisible(f, f.getByText(`Used by Week 1 · Lab, Week 2 · Essay, Project · Robot fair`), "the set is used by all three");
  await expectVisible(f, f.getByText("Every student is placed."), "the builder has read the set: all 12 seated");
  await both(f, "06-builder-used-by-all-three", f.getByText(/^Used by /));

  // ---- the project page: its own teams, the set shared
  await f.getByRole("button", { name: "Projects", exact: true }).click();
  const card = f.getByRole("button", { name: /^Robot fair/ });
  await card.click();
  const ownNote = f.getByRole("note").filter({ hasText: `Own teams · ${SET}` });
  await expectVisible(f, ownNote, "the project page names the shared set");
  await expectVisible(f, ownNote.getByRole("button", { name: "Change teams" }), "Change teams");
  await expectVisible(f, ownNote.getByRole("button", { name: "Use class teams" }), "Use class teams");
  const rows = f.getByRole("list", { name: "Teams" }).getByRole("listitem");
  expect((await rows.count()) === seats.length, `the project lists the set's ${seats.length} teams`);
  for (const [team, , members] of seats) {
    await expectVisible(f, rows.filter({ hasText: members.split(", ")[0] }).getByText(team, { exact: true }), `${team}: ${members}`);
  }
  await both(f, "07-project-page-own-teams", ownNote);

  // ---- past teammates: the project's teams count
  // Pairs on the set's teams, the number Form teams should report while the
  // class's own teams have been in use under ten minutes.
  const pairs = seats.reduce((n, r) => n + (Number(r[3]) * (Number(r[3]) - 1)) / 2, 0);
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("button", { name: "Form teams" }).click();
  await expectVisible(f, f.getByText(`${pairs} past pairs`, { exact: true }), `${pairs} past pairs from the shared set`);
  await f.getByRole("radio", { name: "2", exact: true }).click();
  const avoid = f.getByRole("switch", { name: "Avoid repeat teammates" });
  if ((await avoid.getAttribute("aria-checked")) !== "true") await avoid.click();
  await expectVisible(f, f.getByRole("heading", { name: "Draft for VS-A" }), "a draft for the class");
  expect((await f.locator(".fv-repeats").count()) === 0, "with Avoid repeat on, teams of 2 repeat nobody from the project");
  await f.waitForTimeout(300);
  await both(f, "08-form-teams-avoid-on", avoid);
  // Teams of 4 cannot keep the project's teams of 4 apart: the repeats it
  // marks are the project's pairs.
  await f.getByRole("radio", { name: "4", exact: true }).click();
  const repeats = f.locator(".fv-repeats");
  await expectVisible(f, repeats, "teams of 4 mark repeats");
  const said = await repeats.getAttribute("title");
  step(`repeats at teams of 4: ${await repeats.innerText()} — ${said}`);
  const projectPair = seats.some((r) => {
    const names = r[2].split(", ");
    return names.some((a) => names.some((b) => a !== b && said.includes(a) && said.includes(b)));
  });
  expect(projectPair, "the repeats named are pairs from the shared set's teams");
  await f.waitForTimeout(300);
  await both(f, "09-form-teams-size-4-repeats", repeats);
  await f.getByRole("button", { name: "Discard" }).click();

  // ---- Teammates so far: the shared set's team, named and dated
  const ada = seats.find((r) => r[2].split(", ").includes("Ada Lovelace"));
  const mates = ada[2].split(", ").filter((n) => n !== "Ada Lovelace");
  const open1 = f.getByRole("button", { name: "Teammates so far for Ada Lovelace" });
  await open1.click();
  const lines = f.locator(`#${await open1.getAttribute("aria-controls")} li`);
  await expectVisible(f, lines.filter({ hasText: new RegExp(`^${ada[0]} · ${SET} · .+ · with `) }), `Ada's log names ${ada[0]} of ${SET}`);
  const text = (await lines.allTextContents()).join("\n");
  step(`Ada's teammates so far:\n${text}`);
  expect(mates.every((m) => text.includes(m)), `Ada's log lists ${mates.join(", ")}`);
  await both(f, "10-teammates-so-far", lines);

  // ---- Use class teams on the project page, and back again
  await f.getByRole("button", { name: "Projects", exact: true }).click();
  await card.click();
  await ownNote.getByRole("button", { name: "Use class teams" }).click();
  const back = f.getByRole("note").filter({ hasText: "Class teams" });
  await expectVisible(f, back.getByRole("button", { name: `Use ${SET} again` }), "the line offers the set again");
  // Pressable again once the course has re-read what changed.
  const settled = (note) => note.getByRole("button", { name: /^(Form teams|Change teams)$/ }).and(f.locator("button:enabled"));
  await expectVisible(f, settled(back), "and Form teams, once the course has caught up");
  await both(f, "11-project-page-back-on-class-teams", back);
  db(
    "11-db-after-class-teams.txt",
    `select 'activity' as kind, a.title, s.name from activities a left join team_sets s on s.id = a.team_set_id where a.course_id = ${COURSE}
     union all
     select 'project', p.title, s.name from projects p left join team_sets s on s.id = p.team_set_id where p.course_id = ${COURSE} order by 1, 2`,
  );
  await back.getByRole("button", { name: `Use ${SET} again` }).click();
  await expectVisible(f, settled(ownNote), "the project is on the shared set again");
  await ownNote.getByRole("button", { name: "Use class teams" }).click();
  await expectVisible(f, settled(back), "and back on the class's teams");

  // With the project off it, the set is only Lab's and Essay's, and nothing is
  // recorded on either: its pairs no longer count.
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("button", { name: "Form teams" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Draft for VS-A" }), "a draft for the class");
  expect((await f.getByText(`${pairs} past pairs`, { exact: true }).count()) === 0, "the project's pairs no longer count");
  await proof(f, "12-form-teams-after-use-class-teams");
  await f.getByRole("button", { name: "Discard" }).click();
  step("PASS shared-teams");
} finally {
  await b.close();
}
