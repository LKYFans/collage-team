// Feature: teams-one-activity (features/roster-and-teams.md).
// A class with teams → Form teams "Just for chosen activities and projects" for Week 1 · Lab →
// Apply → the class's teams are unchanged → Lab's check-in sheet runs with its
// own teams while Week 2 · Quiz runs with the class's → a mark on Lab → Lab is
// locked on Teams and in Form teams → the teammate log counts Lab's pairs →
// teams for Quiz, then Undo, put Quiz back on the class's. Proof: screenshots
// and ARIA snapshots of each step, and the rows read back from the database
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
const COURSE = `(select c.id from courses c join auth.users u on u.id = c.owner_id where c.code = 'VC-A' and u.email = '${addr}')`;
function expect(cond, what) {
  if (!cond) throw new Error(`Expected ${what}`);
  step(`ok: ${what}`);
}

const b = await launch();
const f = await open(b, "faculty");
await f.setViewportSize({ width: 1440, height: 900 });

try {
  // ---- an instructor, two activities that are checked in on as teams
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  // An AP 50 course: the Challenge below is one of its types (0071).
  await setUpCourse(f, { name: "Verify Course", code: "VC-A", ap50: true });
  await expectVisible(f, f.getByRole("heading", { name: "Activities", level: 1 }), "Activities");

  for (const [week, title] of [[1, "Lab"], [2, "Quiz"]]) {
    step(`add Week ${week} and the Challenge "${title}"`);
    await f.getByRole("button", { name: "New week" }).click();
    await expectVisible(f, f.getByText(`Week ${week} added`), `Week ${week} added`);
    await f.getByRole("button", { name: "Activity", exact: true }).click();
    await f.getByRole("menuitem", { name: "Activity", exact: true }).click();
    await f.getByRole("textbox", { name: "Activity title" }).fill(title);
    await f.getByRole("combobox", { name: "Week" }).selectOption({ label: `Week ${week}` });
    await f.getByRole("combobox", { name: "Type" }).selectOption({ label: "Challenge · Individual + team" });
    await f.getByRole("button", { name: "Save and continue" }).click();
    await expectVisible(f, f.getByRole("button", { name: "Finish" }), `${title} saved`);
    await f.getByRole("button", { name: "Finish" }).click();
    await expectVisible(f, f.getByRole("button", { name: "Back to activities" }), `${title}'s page`);
    await f.getByRole("button", { name: "Back to activities" }).click();
    await expectVisible(f, f.getByRole("heading", { name: "Activities", level: 1 }), "back on Activities");
  }

  // ---- a class with teams: six students, two teams of three
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Roster and teams", level: 1 }), "Roster and teams");
  const people = ["Ada Lovelace", "Alan Turing", "Grace Hopper", "Dee Ruiz", "Ben Okafor", "Cat Tanaka"];
  await f.getByRole("textbox", { name: "Paste students" }).fill(
    people.map((n, i) => `${n}, ${n.split(" ")[0].toLowerCase()}@verify.example.com, ${i < 3 ? 1 : 2}`).join("\n"),
  );
  await f.getByRole("button", { name: "Add to roster" }).click();
  await f.getByRole("button", { name: "Add to roster and set teams" }).click();
  await expectVisible(f, f.getByText("2 teams of 3.", { exact: true }), "class teams of 3");
  await proof(f, "01-class-teams");
  const before = db("01-db-class-set.txt", `select c.current_team_set_id, s.name from courses c join team_sets s on s.id = c.current_team_set_id where c.id = ${COURSE}`);

  // ---- Form teams, just for Week 1 · Lab
  await f.getByRole("button", { name: "Form teams" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Draft for VC-A" }), "draft for the class");
  const one = f.getByRole("switch", { name: "Just for chosen activities and projects" });
  expect((await one.getAttribute("aria-checked")) === "false", "Just for chosen activities and projects is off by default");
  await one.click();
  await expectVisible(f, f.getByRole("checkbox", { name: /^Week 1 · Lab/ }), "Week 1 · Lab on offer");
  await expectVisible(f, f.getByRole("checkbox", { name: /^Week 2 · Quiz/ }), "Week 2 · Quiz on offer");
  await f.getByRole("checkbox", { name: /^Week 1 · Lab/ }).click();
  await f.getByRole("radio", { name: "2", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Draft for Week 1 · Lab" }), "draft for Week 1 · Lab");
  await f.waitForTimeout(300); // the chips' colour transition, for the picture only
  await proof(f, "02-form-teams-for-lab");
  await f.getByRole("button", { name: "Apply" }).click();
  await expectVisible(f, f.getByText(/^Made 3 teams for Week 1 · Lab, in "Lab teams"\./), "applied for Lab");
  await expectVisible(f, f.getByRole("list", { name: "Activities and projects with their own teams" }), "own-teams list");
  await expectVisible(f, f.getByText("2 teams of 3.", { exact: true }), "class teams unchanged on screen");
  await proof(f, "03-applied-class-unchanged");
  const after = db("03-db-class-set-after.txt", `select c.current_team_set_id, s.name from courses c join team_sets s on s.id = c.current_team_set_id where c.id = ${COURSE}`);
  expect(after === before, "the class's set in use is the same row after Apply");
  db("03-db-activity-sets.txt", `select a.title, s.name as own_set, s.activity_id = a.id as labelled_for_it, (select count(*) from teams t where t.team_set_id = s.id) as teams from activities a left join team_sets s on s.id = a.team_set_id where a.course_id = ${COURSE} order by a.week`);

  // ---- the check-in sheets: Lab on its own teams, Quiz on the class's
  await f.getByRole("button", { name: "Check-in", exact: true }).click();
  await f.getByRole("button", { name: "Open the check-in for Lab" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Lab", level: 1 }), "Lab's sheet");
  await expectVisible(f, f.getByRole("group", { name: "Preparation and understanding, check-in 1, Team 3" }), "a third team on Lab");
  const labTeams = await f.locator(".fv-ckteamname").allTextContents();
  const labCounts = await f.locator(".fv-subject .fv-num").allTextContents();
  expect(labTeams.join(",") === "Team 1,Team 2,Team 3" && labCounts.every((c) => c === "2/2"), `Lab runs with three teams of 2 (${labTeams} ${labCounts})`);
  await proof(f, "04-checkin-lab-own-teams");
  await f.getByRole("button", { name: "Back to all check-ins" }).click();
  await f.getByRole("button", { name: "Open the check-in for Quiz" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Quiz", level: 1 }), "Quiz's sheet");
  await expectVisible(f, f.getByRole("group", { name: "Preparation and understanding, check-in 1, Team 2" }), "Team 2 on Quiz");
  const quizTeams = await f.locator(".fv-ckteamname").allTextContents();
  const quizCounts = await f.locator(".fv-subject .fv-num").allTextContents();
  expect(quizTeams.join(",") === "Team 1,Team 2" && quizCounts.every((c) => c === "3/3"), `Quiz runs with the class's two teams of 3 (${quizTeams} ${quizCounts})`);
  await proof(f, "05-checkin-quiz-class-teams");

  // ---- a mark on Lab freezes its teams
  await f.getByRole("button", { name: "Back to all check-ins" }).click();
  await f.getByRole("button", { name: "Open the check-in for Lab" }).click();
  const scale = f.getByRole("group", { name: "Preparation and understanding, check-in 1, Team 1" });
  await scale.getByRole("button", { name: "4", exact: true }).click();
  await expectVisible(f, scale.locator('button[aria-pressed="true"]'), "a 4 on Lab, Team 1");
  await f.getByRole("status").filter({ hasText: "Saving…" }).waitFor({ state: "detached", timeout: 20_000 }).catch(() => undefined);
  await proof(f, "06-mark-on-lab");
  db("06-db-lab-frozen.txt", `select a.title, t.name as team, st.name as student, s.name as team_set, r.frozen_at is not null as frozen from activity_rosters r join activities a on a.id = r.activity_id join teams t on t.id = r.team_id join team_sets s on s.id = t.team_set_id join students st on st.id = r.student_id where a.course_id = ${COURSE} order by a.title, t.name, st.name`);

  // ---- Teams: Lab is locked, both in the list and in Form teams
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Roster and teams", level: 1 }), "Roster and teams again");
  const labRow = f.getByRole("list", { name: "Activities and projects with their own teams" }).getByRole("listitem").filter({ hasText: "Week 1 · Lab" });
  await expectVisible(f, labRow.getByRole("img", { name: "Locked" }), "Lab locked in the own-teams list");
  expect(await labRow.getByRole("button", { name: "Use class teams" }).isDisabled(), "Use class teams is disabled for locked Lab");
  await proof(f, "07-teams-lab-locked");
  await f.getByRole("button", { name: "Form teams" }).click();
  await f.getByRole("switch", { name: "Just for chosen activities and projects" }).click();
  const labPick = f.getByRole("checkbox", { name: /^Week 1 · Lab/ });
  await expectVisible(f, labPick, "Lab in the pick");
  expect(await labPick.isDisabled(), "Lab cannot be picked once locked");
  await expectVisible(f, labPick.getByRole("img", { name: "Locked" }), "Lab shows its lock");
  expect(!(await f.getByRole("checkbox", { name: /^Week 2 · Quiz/ }).isDisabled()), "Quiz can still be picked");
  // The log counts Lab's three pairs (no ten minutes needed); the class's
  // teams were put in use a minute ago, so they add none.
  await expectVisible(f, f.getByText("3 past pairs", { exact: true }), "3 past pairs from Lab");
  await f.getByRole("checkbox", { name: /^Week 1 · Lab/ }).hover();
  await proof(f, "08-form-teams-lab-locked");

  // ---- Teammates so far: a line for Lab's team, by activity and team
  await f.getByRole("button", { name: "Discard" }).click();
  const labMates = db("09-db-lab-pairs.txt", `select st.name as student, t.name as team from activity_rosters r join activities a on a.id = r.activity_id join teams t on t.id = r.team_id join students st on st.id = r.student_id where a.course_id = ${COURSE} and a.title = 'Lab' order by t.name, st.name`);
  const first = labMates.trim().split("\n")[1].split(" | ");
  await f.getByRole("button", { name: `Teammates so far for ${first[0]}` }).click();
  const line = f.locator(`#${await f.getByRole("button", { name: `Teammates so far for ${first[0]}` }).getAttribute("aria-controls")} li`);
  await expectVisible(f, line.filter({ hasText: new RegExp(`^${first[1]} · Week 1 · Lab · .+ · with `) }), `${first[0]}'s log names Lab's ${first[1]}`);
  step(`log line: ${await line.allTextContents()}`);
  await proof(f, "09-teammates-so-far");

  // ---- Undo: teams for Week 2 · Quiz, then undone, put Quiz back on the class's
  await f.getByRole("button", { name: "Form teams" }).click();
  await f.getByRole("switch", { name: "Just for chosen activities and projects" }).click();
  await f.getByRole("checkbox", { name: /^Week 2 · Quiz/ }).click();
  await f.getByRole("button", { name: "Apply" }).click();
  await expectVisible(f, f.getByText(/^Made \d teams for Week 2 · Quiz, in "Quiz teams"/), "applied for Quiz");
  db("10-db-quiz-own.txt", `select a.title, s.name as own_set from activities a left join team_sets s on s.id = a.team_set_id where a.course_id = ${COURSE} order by a.week`);
  await f.getByRole("button", { name: "Undo", exact: true }).click();
  await expectVisible(f, f.getByText(/^Week 2 · Quiz is back on the teams it had\. Removed the \d teams Apply made\./), "Quiz undone");
  await proof(f, "10-undo-quiz");
  const undone = db("10-db-after-undo.txt", `select a.title, s.name as own_set, (select count(*) from team_sets x where x.course_id = a.course_id and x.name = 'Quiz teams') as quiz_sets, (select s2.name from courses c join team_sets s2 on s2.id = c.current_team_set_id where c.id = a.course_id) as class_set from activities a left join team_sets s on s.id = a.team_set_id where a.course_id = ${COURSE} order by a.week`);
  expect(/Quiz \|  \| 0 \| Whole session · teams of 3/.test(undone), "Quiz is on no set of its own, its set is gone, and the class's set is unchanged");
  step("PASS one-activity-teams");
} finally {
  await b.close();
}
