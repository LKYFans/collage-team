// Feature: teams-one-project (features/roster-and-teams.md).
// A class of 8 on two teams of 4 → two project fairs, Robot fair and Bridge
// build → Form teams "Just for chosen activities and projects" gives Robot fair teams
// of 2 and Bridge build teams of 3, in advance → the class keeps its teams →
// each project's card and page name and grade its own teams → a grader marks
// Ada's Robot fair team done → Robot fair is locked, Bridge build is not → both
// released → Ada, signed up with the class code, sees her Robot fair team's
// scores and her Bridge build team waiting. Proof: screenshots at 1440 and 390
// wide, ARIA snapshots, and the rows read back from the database (read only:
// every write is a button press).
import { launch, open, signUp, setUpCourse, email, proof, expectVisible, step, EVIDENCE } from "../lib.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const addr = email("faculty");
const ada = email("ada");
function db(file, sql) {
  const out = execFileSync("psql", [DB_URL, "-X", "-A", "-F", " | ", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, file), `-- ${sql}\n${out}`);
  step(`db ${file}:\n${out.trim()}`);
  return out;
}
/** The rows of a psql -A read, header dropped, each split on " | ". */
const rowsOf = (out) => out.trim().split("\n").slice(1).filter(Boolean).map((l) => l.split(" | "));
const COURSE = `(select c.id from courses c join auth.users u on u.id = c.owner_id where c.code = 'VC-P' and u.email = '${addr}')`;
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const b = await launch();
const f = await open(b, "faculty");
await f.setViewportSize(DESKTOP);

try {
  // ---- an instructor with a class of 8 on two teams of 4
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Projects", code: "VC-P" });
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Roster and teams", level: 1 }), "Roster and teams");
  const people = ["Ada Lovelace", "Alan Turing", "Grace Hopper", "Dee Ruiz", "Ben Okafor", "Cat Tanaka", "Eve Moss", "Finn Park"];
  const emailOf = (n) => (n === "Ada Lovelace" ? ada : `${n.split(" ")[0].toLowerCase()}@verify.example.com`);
  await f.getByRole("textbox", { name: "Paste students" }).fill(
    people.map((n, i) => `${n}, ${emailOf(n)}, ${i < 4 ? 1 : 2}`).join("\n"),
  );
  await f.getByRole("button", { name: "Add to roster" }).click();
  await f.getByRole("button", { name: "Add to roster and set teams" }).click();
  await expectVisible(f, f.getByText("2 teams of 4.", { exact: true }), "class teams of 4");

  // ---- two project fairs, nothing graded yet
  await f.getByRole("button", { name: "Projects", exact: true }).click();
  for (const title of ["Robot fair", "Bridge build"]) {
    step(`new project "${title}"`);
    await f.getByRole("button", { name: "New project" }).first().click();
    await f.getByRole("textbox", { name: "Project title" }).fill(title);
    await f.getByRole("button", { name: "Create" }).click();
    await expectVisible(f, f.getByRole("heading", { name: title }), `${title}'s page`);
    await f.getByRole("button", { name: /^Back/ }).first().click();
    await expectVisible(f, f.getByRole("button", { name: new RegExp(`^${title}`) }), `${title} on the list`);
  }
  await proof(f, "01-projects-on-class-teams");

  // ---- Form teams, just for each project, in advance
  const before = db("02-db-class-set.txt", `select c.current_team_set_id, s.name from courses c join team_sets s on s.id = c.current_team_set_id where c.id = ${COURSE}`);
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  for (const [title, size, made] of [["Robot fair", "2", 4], ["Bridge build", "3", 3]]) {
    await f.getByRole("button", { name: "Form teams" }).click();
    const one = f.getByRole("switch", { name: "Just for chosen activities and projects" });
    expect((await one.getAttribute("aria-checked")) === "false", "Just for chosen activities and projects is off by default");
    await one.click();
    const pick = f.getByRole("checkbox", { name: new RegExp(`^Project · ${title}`) });
    await expectVisible(f, pick, `Project · ${title} on offer`);
    await pick.click();
    await f.getByRole("radio", { name: size, exact: true }).click();
    await expectVisible(f, f.getByRole("heading", { name: `Draft for Project · ${title}` }), `draft for ${title}`);
    await f.waitForTimeout(300); // the chips' colour transition, for the picture only
    await proof(f, `02-form-teams-for-${title.split(" ")[0].toLowerCase()}`);
    await f.getByRole("button", { name: "Apply" }).click();
    await expectVisible(
      f,
      f.getByText(new RegExp(`^Made ${made} teams for Project · ${title}, in "${title} teams"\\.`)),
      `applied for ${title}`,
    );
  }
  const own = f.getByRole("list", { name: "Activities and projects with their own teams" });
  await expectVisible(f, own.getByRole("listitem").filter({ hasText: "Project · Robot fair" }), "Robot fair in the own-teams list");
  await expectVisible(f, own.getByRole("listitem").filter({ hasText: "Project · Bridge build" }), "Bridge build in the own-teams list");
  await expectVisible(f, f.getByText("2 teams of 4.", { exact: true }), "class teams unchanged on screen");
  await proof(f, "03-teams-two-projects-own-teams");
  await f.setViewportSize(PHONE);
  await own.scrollIntoViewIfNeeded();
  await proof(f, "03-teams-two-projects-own-teams-390");
  await f.setViewportSize(DESKTOP);
  const after = db("03-db-class-set-after.txt", `select c.current_team_set_id, s.name from courses c join team_sets s on s.id = c.current_team_set_id where c.id = ${COURSE}`);
  expect(after === before, "the class's set in use is the same row after both Applies");
  const sets = db(
    "03-db-project-sets.txt",
    `select p.title, s.name as team_set, s.own as made_for_it, (select count(*) from teams t where t.team_set_id = s.id) as teams from projects p join team_sets s on s.id = p.team_set_id where p.course_id = ${COURSE} order by p.title`,
  );
  expect(/Bridge build \| Bridge build teams \| t \| 3/.test(sets) && /Robot fair \| Robot fair teams \| t \| 4/.test(sets), "each project points at a set made for it");
  // Who Ada is with in each arrangement, to check every screen against.
  const adaTeams = rowsOf(
    db(
      "03-db-ada-teams.txt",
      `select s.name as team_set, t.name as team, (select string_agg(x.name, ', ' order by x.position) from team_members m2 join students x on x.id = m2.student_id where m2.team_id = t.id) as members from team_members m join students st on st.id = m.student_id join teams t on t.id = m.team_id join team_sets s on s.id = t.team_set_id where st.course_id = ${COURSE} and st.name = 'Ada Lovelace' order by s.created_at`,
    ),
  );
  const teamIn = (set) => adaTeams.find((r) => r[0] === set);
  const robotTeam = teamIn("Robot fair teams");
  const bridgeTeam = teamIn("Bridge build teams");
  expect(robotTeam && bridgeTeam, "Ada is on a team in each project's set");

  // ---- the project cards and pages
  await f.getByRole("button", { name: "Projects", exact: true }).click();
  const card = (title) => f.getByRole("button", { name: new RegExp(`^${title}`) });
  await expectVisible(f, card("Robot fair").getByText("Own teams"), "Robot fair card says Own teams");
  expect((await card("Robot fair").innerText()).includes("of 4 teams done"), "Robot fair counts its 4 teams");
  expect((await card("Bridge build").innerText()).includes("of 3 teams done"), "Bridge build counts its 3 teams");
  await proof(f, "04-project-cards");
  await f.setViewportSize(PHONE);
  await proof(f, "04-project-cards-390");
  await f.setViewportSize(DESKTOP);
  for (const [title, count] of [["Robot fair", 4], ["Bridge build", 3]]) {
    await card(title).click();
    await expectVisible(f, f.getByRole("note").filter({ hasText: `Own teams · ${title} teams` }), `${title} page names its teams`);
    const rows = f.getByRole("list", { name: "Teams" }).getByRole("listitem");
    expect((await rows.count()) === count, `${title} lists its ${count} teams`);
    const mine = title === "Robot fair" ? robotTeam : bridgeTeam;
    await expectVisible(f, rows.filter({ hasText: mine[2] }).getByText(mine[1], { exact: true }), `${title} shows ${mine[1]}: ${mine[2]}`);
    const slug = title.split(" ")[0].toLowerCase();
    await proof(f, `05-${slug}-page`);
    await f.setViewportSize(PHONE);
    await proof(f, `05-${slug}-page-390`);
    await f.setViewportSize(DESKTOP);
    await f.getByRole("button", { name: /^Back/ }).first().click();
  }

  // ---- grade Ada's Robot fair team: one grader, every category, done
  await card("Robot fair").click();
  await f.getByRole("list", { name: "Teams" }).getByRole("listitem").filter({ hasText: robotTeam[2] }).getByRole("button").first().click();
  await f.getByRole("button", { name: /Grader 1/ }).click();
  for (const cat of ["Robustness", "Design", "Physics", "Presentation"]) {
    const region = f.getByRole("region", { name: cat, exact: true });
    await region.getByRole("radio").filter({ hasText: /^4/ }).click();
    await region.getByRole("textbox").fill(`Solid ${cat.toLowerCase()}`);
  }
  await f.getByRole("button", { name: /Mark done/ }).click();
  await expectVisible(f, f.getByRole("button", { name: /Back to teams|Back/ }).first(), "sheet saved");
  await proof(f, "06-robot-graded");
  const graded = db(
    "06-db-robot-grading.txt",
    `select p.title, s.name as team_set, t.name as team, g.slot, g.grader_name, g.done_at is not null as done from project_gradings g join projects p on p.id = g.project_id join teams t on t.id = g.team_id join team_sets s on s.id = t.team_set_id where p.course_id = ${COURSE}`,
  );
  expect(new RegExp(`Robot fair \\| Robot fair teams \\| ${robotTeam[1]} \\| 1 \\| .+ \\| t`).test(graded), "the grading is on Ada's Robot fair team, in Robot fair teams, done");
  db("06-db-project-sets-after-grade.txt", `select p.title, s.name as team_set from projects p left join team_sets s on s.id = p.team_set_id where p.course_id = ${COURSE} order by p.title`);

  // ---- Robot fair is locked now; Bridge build is not
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  const robotRow = own.getByRole("listitem").filter({ hasText: "Project · Robot fair" });
  await expectVisible(f, robotRow.getByRole("img", { name: "Locked" }), "Robot fair locked in the own-teams list");
  expect(await robotRow.getByRole("button", { name: "Use class teams" }).isDisabled(), "Use class teams is disabled for Robot fair");
  expect(!(await own.getByRole("listitem").filter({ hasText: "Project · Bridge build" }).getByRole("button", { name: "Use class teams" }).isDisabled()), "Bridge build can still go back to the class's teams");
  await f.getByRole("button", { name: "Form teams" }).click();
  await f.getByRole("switch", { name: "Just for chosen activities and projects" }).click();
  const robotPick = f.getByRole("checkbox", { name: /^Project · Robot fair/ });
  expect(await robotPick.isDisabled(), "Robot fair cannot be picked once graded");
  await expectVisible(f, robotPick.getByRole("img", { name: "Locked" }), "Robot fair shows its lock");
  expect(!(await f.getByRole("checkbox", { name: /^Project · Bridge build/ }).isDisabled()), "Bridge build can still be picked");
  await robotPick.hover();
  await proof(f, "07-form-teams-robot-locked");
  await f.getByRole("button", { name: "Discard" }).click();

  // ---- release both, and a class code for Ada
  await f.getByRole("button", { name: "Projects", exact: true }).click();
  for (const title of ["Robot fair", "Bridge build"]) {
    await card(title).click();
    await f.getByRole("button", { name: "Release results" }).first().click();
    await f.getByRole("alertdialog").getByRole("button", { name: "Release results" }).click();
    await expectVisible(f, f.getByRole("button", { name: "Hide results" }), `${title} released`);
    await f.getByRole("button", { name: /^Back/ }).first().click();
  }
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("button", { name: "Class code" }).click();
  const create = f.getByRole("button", { name: "Create code" });
  if (await create.count()) await create.click();
  const codeEl = f.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await expectVisible(f, codeEl, "the class code");
  const code = (await codeEl.first().innerText()).trim();

  // ---- Ada, on her phone: each project shows her team in that project's set
  const s = await open(b, "student");
  await s.setViewportSize(PHONE);
  await signUp(s, { side: "join", name: "Ada Lovelace", address: ada, code });
  await s.getByRole("button", { name: "Continue" }).click();
  await s.getByRole("button", { name: "Projects", exact: true }).click();
  await expectVisible(s, s.getByRole("button", { name: /Robot fair/ }), "Robot fair on Ada's list");
  await proof(s, "08-student-projects-390");
  await s.getByRole("button", { name: /Robot fair/ }).click();
  await expectVisible(s, s.getByText(new RegExp(`· ${robotTeam[1]} ·`)), `Robot fair names ${robotTeam[1]}`);
  await expectVisible(s, s.getByText("Solid robustness"), "Robot fair shows the grader's reason");
  await proof(s, "09-student-robot-390");
  await s.setViewportSize(DESKTOP);
  await proof(s, "09-student-robot");
  await s.setViewportSize(PHONE);
  await s.getByRole("button", { name: /^Back|^Projects/ }).first().click();
  await s.getByRole("button", { name: /Bridge build/ }).click();
  await expectVisible(s, s.getByText(`${bridgeTeam[1]} hasn’t been graded yet.`), `Bridge build names ${bridgeTeam[1]}, not graded`);
  await proof(s, "10-student-bridge-390");
  await s.setViewportSize(DESKTOP);
  await proof(s, "10-student-bridge");
  db(
    "10-db-ada-linked.txt",
    `select st.name, st.user_id is not null as linked, (select t.name from teams t join team_members m on m.team_id = t.id join team_sets s on s.id = t.team_set_id where m.student_id = st.id and s.name = 'Robot fair teams') as robot_team, (select t.name from teams t join team_members m on m.team_id = t.id join team_sets s on s.id = t.team_set_id where m.student_id = st.id and s.name = 'Bridge build teams') as bridge_team from students st where st.course_id = ${COURSE} and st.name = 'Ada Lovelace'`,
  );
  step("PASS project-teams");
} finally {
  await b.close();
}
