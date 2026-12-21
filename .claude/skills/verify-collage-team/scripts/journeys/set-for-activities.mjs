// Feature: team sets for several activities (features/roster-and-teams.md).
// Two activities and a roster with no teams → Edit teams → the "No team set
// yet" card's pick takes several activities → Create team set → both
// activities point at the one new set (read back from the database).
import { launch, open, signUp, setUpCourse, email, proof, expectVisible, step, EVIDENCE } from "../lib.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const addr = email("faculty");
const b = await launch();
const f = await open(b, "faculty");
await f.setViewportSize({ width: 1440, height: 900 });
try {
  await signUp(f, { side: "teach", name: "Verify Faculty", address: addr });
  await setUpCourse(f, { name: "Verify Course", code: "VC-M" });
  for (const [week, title] of [[1, "Lab"], [2, "Quiz"], [3, "Talk"]]) {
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
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("textbox", { name: "Paste students" }).fill("Ada Lovelace, ada@verify.example.com\nAlan Turing, alan@verify.example.com");
  await f.getByRole("button", { name: "Add to roster" }).click();
  await f.getByRole("button", { name: "Add to roster" }).last().click();
  await f.getByRole("button", { name: "Edit teams" }).click();
  const pick = f.locator(".t-multi");
  await expectVisible(f, pick.locator("summary"), "the activity pick");
  await pick.locator("summary").click();
  await pick.getByRole("checkbox", { name: /Week 1 · Lab/ }).check();
  await pick.getByRole("checkbox", { name: /Week 3 · Talk/ }).check();
  await expectVisible(f, pick.locator("summary").getByText("2 activities"), "two activities ticked");
  await proof(f, "01-two-ticked");
  await f.getByRole("button", { name: "Create team set" }).click();
  await expectVisible(f, f.getByText(/Used by Week 1 · Lab, Week 3 · Talk/), "the set names both activities");
  await proof(f, "02-set-created");
  const sql = `select a.title, a.team_set_id is not null as has_set, count(*) over (partition by a.team_set_id) as sharing from activities a join courses c on c.id = a.course_id join auth.users u on u.id = c.owner_id where u.email = '${addr}' order by a.week`;
  const out = execFileSync("psql", [DB_URL, "-X", "-A", "-F", " | ", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, "02-db.txt"), `-- ${sql}\n${out}`);
  step(out.trim());
  if (!/Lab \| t \| 2/.test(out) || !/Talk \| t \| 2/.test(out) || !/Quiz \| f/.test(out)) throw new Error("Expected Lab and Talk on one set and Quiz on none");
  step("PASS set-for-activities");
} finally {
  await b.close();
}
