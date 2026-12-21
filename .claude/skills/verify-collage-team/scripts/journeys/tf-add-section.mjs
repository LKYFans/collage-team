// Feature: sections (features/roster-and-teams.md), from the TFs tab.
// TFs and sections → the header's Add section puts the cursor in the Sections
// card's name box → a name and Enter makes the section → it is listed, and the
// row is in the database (read only: every write is a button press).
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
  await setUpCourse(f, { name: "Verify Course", code: "VC-T" });
  await f.getByRole("button", { name: "TFs", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "TFs and sections", level: 1 }), "TFs and sections");
  await proof(f, "01-tfs-tab");
  await f.getByRole("button", { name: "Add section" }).first().click();
  const box = f.getByRole("textbox", { name: "New section name" });
  if (!(await box.evaluate((el) => el === document.activeElement))) throw new Error("Expected the cursor in the new section's name");
  step("ok: the cursor is in the new section's name");
  await box.fill("Section A");
  await box.press("Enter");
  await expectVisible(f, f.getByRole("textbox", { name: "Name of Section A" }), "Section A listed");
  await proof(f, "02-section-added");
  const sql = `select s.name from course_sections s join courses c on c.id = s.course_id join auth.users u on u.id = c.owner_id where u.email = '${addr}'`;
  const out = execFileSync("psql", [DB_URL, "-X", "-A", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, "02-db-sections.txt"), `-- ${sql}\n${out}`);
  if (!/Section A/.test(out)) throw new Error("Expected Section A in course_sections");
  step("ok: Section A is in course_sections");
  step("PASS tf-add-section");
} finally {
  await b.close();
}
